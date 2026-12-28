import { EffectiveStats } from './customize';
import { addBurstCharge, createInitialNitrousState, stepNitrous } from './nitrous';
import { InputState, VehicleSpec, VehicleState } from './types';
import { BayshoreWorld, isPointOnOncomingLane, isPointUnderCover, queryGroundHeight, resolveBuildingCollision } from './world';

export const FIXED_DT = 1 / 60;
export const MAX_FRAME_DT = 0.05;
const GRAVITY = 26;

export function createVehicleState(
  id: string,
  spec: VehicleSpec,
  x: number,
  z: number,
  heading = 0,
  y = 0
): VehicleState {
  return {
    id,
    specId: spec.id,
    x,
    y,
    z,
    vx: 0,
    vy: 0,
    vz: 0,
    heading,
    angularVel: 0,
    speed: 0,
    lateralSpeed: 0,
    slipAngle: 0,
    steerAngle: 0,
    pitch: 0,
    roll: 0,
    airborne: false,
    airTime: 0,
    groundY: y,
    hp: spec.maxHp,
    maxHp: spec.maxHp,
    gear: 1,
    rpm: 0.14,
    drifting: false,
    driftTimer: 0,
    driftDistance: 0,
    driftAngleDeg: 0,
    nitrous: createInitialNitrousState(),
    puncturedTimer: 0,
    empSlowTimer: 0,
    empGlitch: 0,
    esfActiveTimer: 0,
    oncoming: false,
    underCover: false,
    heatImmuneTimer: 0,
    hitCooldown: 0,
    lastImpactForce: 0,
    wheelSpin: 0,
    lastSafeX: x,
    lastSafeY: y,
    lastSafeZ: z,
    lastSafeHeading: heading,
    exhaustPop: 0,
    distanceTraveled: 0,
  };
}

export interface PhysicsStepEvents {
  triggeredBurstTier: 0 | 1 | 2 | 3;
  burstLabel: string | null;
  wallImpact: number;
  bigAirLanded: number; // airTime seconds if >= 0.7
  driftEndedDistance: number;
  oncomingTick: boolean;
}

export function resetVehicleToSafe(v: VehicleState): void {
  v.x = v.lastSafeX;
  v.y = v.lastSafeY + 0.3;
  v.z = v.lastSafeZ;
  v.heading = v.lastSafeHeading;
  v.vx = 0;
  v.vy = 0;
  v.vz = 0;
  v.angularVel = 0;
  v.pitch = 0;
  v.roll = 0;
  v.airborne = false;
  v.airTime = 0;
  v.speed = 0;
  v.lateralSpeed = 0;
  v.slipAngle = 0;
  v.drifting = false;
  v.driftTimer = 0;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

export function stepVehiclePhysics(
  v: VehicleState,
  spec: VehicleSpec,
  stats: EffectiveStats,
  input: InputState,
  world: BayshoreWorld,
  dt: number,
  driftProTires: boolean,
  isPlayer = false
): PhysicsStepEvents {
  const safeDt = Math.min(dt, MAX_FRAME_DT);

  if (input.resetJustPressed) {
    resetVehicleToSafe(v);
    return {
      triggeredBurstTier: 0,
      burstLabel: null,
      wallImpact: 0,
      bigAirLanded: 0,
      driftEndedDistance: 0,
      oncomingTick: false,
    };
  }

  // Decay timers
  if (v.puncturedTimer > 0) v.puncturedTimer = Math.max(0, v.puncturedTimer - safeDt);
  if (v.empSlowTimer > 0) v.empSlowTimer = Math.max(0, v.empSlowTimer - safeDt);
  if (v.empGlitch > 0) v.empGlitch = Math.max(0, v.empGlitch - safeDt * 0.55);
  if (v.esfActiveTimer > 0) v.esfActiveTimer = Math.max(0, v.esfActiveTimer - safeDt);
  if (v.hitCooldown > 0) v.hitCooldown = Math.max(0, v.hitCooldown - safeDt);
  if (v.heatImmuneTimer > 0) v.heatImmuneTimer = Math.max(0, v.heatImmuneTimer - safeDt);
  if (v.exhaustPop > 0) v.exhaustPop = Math.max(0, v.exhaustPop - safeDt);
  v.lastImpactForce = 0;

  // Step dual nitrous system
  const nitrousRes = stepNitrous(v, input.nitrous, input.burstJustPressed, safeDt, stats.burstGainMult);

  // Basis vectors: heading = 0 faces -Z
  const fx = -Math.sin(v.heading);
  const fz = -Math.cos(v.heading);
  const rx = Math.cos(v.heading);
  const rz = -Math.sin(v.heading);

  // Decompose current velocity into forward & lateral
  let forwardSpeed = v.vx * fx + v.vz * fz;
  let lateralSpeed = v.vx * rx + v.vz * rz;

  // Penalties from Spike Strips / EMP
  const punctureMult = v.puncturedTimer > 0 ? 0.58 : 1.0;
  const empMult = v.empSlowTimer > 0 ? 0.64 : 1.0;
  const topSpeed = (stats.topSpeedMps + nitrousRes.topSpeedBonus) * punctureMult * empMult;

  // Visual steer smoothing
  const targetSteer = input.steer * (spec.isBike ? 0.5 : 0.58);
  v.steerAngle += (targetSteer - v.steerAngle) * Math.min(1, safeDt * 12);

  // Engine drive & braking force
  let accelForce = 0;
  if (!v.airborne) {
    if (input.throttle > 0.01) {
      accelForce += (stats.accel + nitrousRes.accelBonus) * input.throttle * punctureMult * empMult;
      // Soft top-speed taper
      if (forwardSpeed > topSpeed * 0.78) {
        const over = (forwardSpeed - topSpeed * 0.78) / Math.max(10, topSpeed * 0.22);
        accelForce *= Math.max(0.08, 1 - over);
      }
    }
    if (input.brake > 0.01) {
      if (forwardSpeed > 2.0) {
        accelForce -= stats.brake * input.brake;
      } else {
        // Reverse
        accelForce -= stats.accel * 0.52 * input.brake;
      }
    }
    // Drag / rolling resistance
    const drag = input.handbrake ? 1.8 : 0.22 + Math.abs(forwardSpeed) * 0.0042;
    accelForce -= forwardSpeed * drag;
    forwardSpeed += accelForce * safeDt;
    forwardSpeed = clamp(forwardSpeed, -22, topSpeed * 1.18);
  }

  // Brake-to-drift & Handbrake drift initiation
  const absSpeed = Math.abs(forwardSpeed);
  const brakeToDrift = input.brake > 0.3 && Math.abs(input.steer) > 0.45 && absSpeed > 16;
  const wantsDrift = !v.airborne && absSpeed > 9 && (input.handbrake || brakeToDrift || Math.abs(lateralSpeed) > 6.5);

  const gripBonus = nitrousRes.gripSurge;
  const latGrip = clamp(
    (stats.grip + gripBonus) * (v.puncturedTimer > 0 ? 0.55 : 1.0) * (wantsDrift ? (driftProTires ? 0.28 : 0.34) : 1.0),
    0.18,
    1.45
  );

  // Steering angular rate
  const steerSpeedFactor = clamp(absSpeed / 14, 0, 1) * (1 / (1 + absSpeed * 0.0095));
  const dirSign = forwardSpeed >= -0.5 ? 1 : -1;
  const driftTurnBoost = wantsDrift ? 1.15 + stats.driftFactor * (driftProTires ? 0.42 : 0.28) : 1.0;
  const targetAngVel = -input.steer * stats.handling * 2.95 * steerSpeedFactor * driftTurnBoost * dirSign;

  // Drift Pro smooth countersteer stability
  const angLerp = driftProTires && wantsDrift ? 9.0 : wantsDrift ? 7.2 : 11.5;
  v.angularVel += (targetAngVel - v.angularVel) * Math.min(1, safeDt * angLerp);

  if (!v.airborne) {
    v.heading += v.angularVel * safeDt;
  }

  // Re-evaluate lateral decay & drift slip angle
  const newFx = -Math.sin(v.heading);
  const newFz = -Math.cos(v.heading);
  const newRx = Math.cos(v.heading);
  const newRz = -Math.sin(v.heading);

  // When turning sharply in drift mode, kick the tail out proportionally
  if (!v.airborne && wantsDrift && Math.abs(input.steer) > 0.15) {
    lateralSpeed += -input.steer * stats.driftFactor * (driftProTires ? 9.5 : 6.2) * Math.min(1, absSpeed / 26) * safeDt;
  }
  const latDecay = Math.exp(-latGrip * (driftProTires && wantsDrift ? 2.6 : 5.2) * safeDt);
  lateralSpeed *= latDecay;

  // Cap wild sideways spinout
  const maxLat = driftProTires ? 38 : 28;
  lateralSpeed = clamp(lateralSpeed, -maxLat, maxLat);

  // Combine back to world velocity
  if (!v.airborne) {
    v.vx = newFx * forwardSpeed + newRx * lateralSpeed;
    v.vz = newFz * forwardSpeed + newRz * lateralSpeed;
  }

  // Integrate position
  const prevX = v.x;
  const prevZ = v.z;
  v.x += v.vx * safeDt;
  v.z += v.vz * safeDt;
  v.distanceTraveled += Math.hypot(v.x - prevX, v.z - prevZ);

  // Query ground height & ramps
  const prevGroundY = v.groundY;
  const ground = queryGroundHeight(world, v.x, v.z);
  v.groundY = ground.y;

  let bigAirLanded = 0;
  if (v.y > ground.y + 0.25 || v.vy > 0.5) {
    v.airborne = true;
    v.airTime += safeDt;
    v.vy -= GRAVITY * safeDt;
    v.y += v.vy * safeDt;
    if (v.y <= ground.y) {
      v.y = ground.y;
      if (v.airTime >= 0.7) {
        bigAirLanded = v.airTime;
        addBurstCharge(v.nitrous, Math.min(120, v.airTime * 68), 'bigAir', stats.burstGainMult);
      }
      v.vy = 0;
      v.airborne = false;
      v.airTime = 0;
    }
  } else {
    // Grounded: launch off ramp lip if rising quickly!
    const slopeVy = (ground.y - prevGroundY) / safeDt;
    v.y = ground.y;
    if (ground.onRamp && forwardSpeed > 18 && slopeVy > 3.5) {
      v.vy = clamp(slopeVy * 1.12, 4.5, 19.5);
      v.airborne = true;
    } else if (prevGroundY > ground.y + 0.7 && forwardSpeed > 12) {
      // Dropped off elevated ramp edge
      v.vy = Math.max(2.0, slopeVy * 0.2);
      v.airborne = true;
    } else {
      v.vy = 0;
      v.airborne = false;
    }
  }

  // Building & perimeter wall collision with bounce-slide (never sticks!)
  const radius = spec.isBike ? 0.95 : Math.max(spec.width * 0.55, 1.35);
  const col = resolveBuildingCollision(world, v.x, v.z, radius);
  let wallImpact = 0;
  if (col.collided) {
    v.x += col.nx * (col.penetration + 0.08);
    v.z += col.nz * (col.penetration + 0.08);
    const vn = v.vx * col.nx + v.vz * col.nz;
    if (vn < 0) {
      wallImpact = -vn;
      const restitution = 0.28;
      v.vx -= (1 + restitution) * vn * col.nx;
      v.vz -= (1 + restitution) * vn * col.nz;
      // Preserve tangential sliding speed smoothly
      v.vx *= 0.92;
      v.vz *= 0.92;
      if (wallImpact > 14 && v.hitCooldown <= 0) {
        const dmg = (wallImpact - 12) * 0.52 * (v.esfActiveTimer > 0 ? 0.25 : 1.0);
        v.hp = Math.max(0, v.hp - dmg);
        v.hitCooldown = 0.28;
        v.lastImpactForce = wallImpact;
      }
    }
  } else if (!v.airborne && absSpeed < 38) {
    // Update last safe unstuck position periodically when clearly off walls
    v.lastSafeX = v.x;
    v.lastSafeY = v.y;
    v.lastSafeZ = v.z;
    v.lastSafeHeading = v.heading;
  }

  // Recompute telemetry values
  v.speed = v.vx * newFx + v.vz * newFz;
  v.lateralSpeed = v.vx * newRx + v.vz * newRz;
  v.slipAngle = Math.atan2(v.lateralSpeed, Math.max(3, Math.abs(v.speed)));
  v.driftAngleDeg = Math.abs((v.slipAngle * 180) / Math.PI);

  // Drift state tracking
  const wasDrifting = v.drifting;
  v.drifting = !v.airborne && Math.abs(v.speed) > 10 && v.driftAngleDeg > (driftProTires ? 10 : 14);
  let driftEndedDistance = 0;
  if (v.drifting) {
    v.driftTimer += safeDt;
    v.driftDistance += Math.abs(v.speed) * safeDt;
  } else if (wasDrifting) {
    if (v.driftDistance > 16) driftEndedDistance = v.driftDistance;
    v.driftTimer = 0;
    v.driftDistance = 0;
  }

  // Check oncoming lane & overhead cover
  v.oncoming = isPointOnOncomingLane(world, v.x, v.z, v.heading);
  v.underCover = isPointUnderCover(world, v.x, v.z, v.y);

  // Suspension pitch/roll & anti-flip bike lean
  const targetPitch = v.airborne
    ? clamp(v.vy * 0.032, -0.35, 0.35)
    : clamp(-accelForce * 0.0028, -0.09, 0.09);
  const targetRoll = spec.isBike
    ? clamp(v.angularVel * clamp(absSpeed / 16, 0, 1) * 0.42, -0.68, 0.68)
    : clamp(v.lateralSpeed * 0.012 + input.steer * 0.04, -0.14, 0.14);

  v.pitch += (targetPitch - v.pitch) * Math.min(1, safeDt * 10);
  v.roll += (targetRoll - v.roll) * Math.min(1, safeDt * 11);

  // Anti-flip recovery safeguard
  v.pitch = clamp(v.pitch, -0.45, 0.45);
  v.roll = clamp(v.roll, -0.78, 0.78);

  // Automatic 6-speed gearbox & RPM curve
  const speedRatio = Math.max(0, Math.abs(v.speed) / Math.max(18, stats.topSpeedMps));
  if (v.speed < -0.5) {
    v.gear = 0;
    v.rpm = clamp(0.2 + Math.abs(v.speed) / 22, 0.2, 0.96);
  } else {
    const newGear = Math.min(6, Math.max(1, Math.floor(speedRatio * 6) + 1));
    if (newGear < v.gear && isPlayer && v.speed > 18) {
      v.exhaustPop = 0.18;
    }
    v.gear = newGear;
    const gearMin = (v.gear - 1) / 6;
    const gearMax = v.gear / 6;
    const inGear = (speedRatio - gearMin) / Math.max(0.05, gearMax - gearMin);
    v.rpm = clamp(0.18 + inGear * 0.78 + (input.throttle > 0.2 ? 0.04 : -0.04), 0.14, 1.0);
  }

  // Wheel rotation
  v.wheelSpin += (v.speed / Math.max(0.25, spec.wheelRadius)) * safeDt;

  return {
    triggeredBurstTier: nitrousRes.triggeredBurstTier,
    burstLabel: nitrousRes.burstLabel,
    wallImpact,
    bigAirLanded,
    driftEndedDistance,
    oncomingTick: v.oncoming && Math.abs(v.speed) > 16,
  };
}

export function resolveVehicleToVehicleCollision(a: VehicleState, b: VehicleState, radiusA: number, radiusB: number): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const dist = Math.hypot(dx, dz);
  const minDist = radiusA + radiusB;
  if (dist >= minDist || dist < 0.001) return 0;

  const nx = dx / dist;
  const nz = dz / dist;
  const pen = minDist - dist;
  const aShield = a.esfActiveTimer > 0;
  const bShield = b.esfActiveTimer > 0;

  a.x -= nx * pen * (bShield && !aShield ? 0.78 : 0.5);
  a.z -= nz * pen * (bShield && !aShield ? 0.78 : 0.5);
  b.x += nx * pen * (aShield && !bShield ? 0.78 : 0.5);
  b.z += nz * pen * (aShield && !bShield ? 0.78 : 0.5);

  const rvx = b.vx - a.vx;
  const rvz = b.vz - a.vz;
  const vn = rvx * nx + rvz * nz;
  if (vn > 0) return 0;

  const impact = -vn;
  const bounce = 0.55;
  const j = (1 + bounce) * impact * 0.5;
  const aMult = aShield ? 0.25 : bShield ? 1.85 : 1.0;
  const bMult = bShield ? 0.25 : aShield ? 1.85 : 1.0;

  a.vx -= nx * j * aMult;
  a.vz -= nz * j * aMult;
  b.vx += nx * j * bMult;
  b.vz += nz * j * bMult;

  if (impact > 9) {
    if (a.hitCooldown <= 0 && !aShield) {
      a.hp = Math.max(0, a.hp - impact * 0.45 * (bShield ? 1.9 : 1.0));
      a.hitCooldown = 0.3;
    }
    if (b.hitCooldown <= 0 && !bShield) {
      b.hp = Math.max(0, b.hp - impact * 0.45 * (aShield ? 1.9 : 1.0));
      b.hitCooldown = 0.3;
    }
  }
  return impact;
}
