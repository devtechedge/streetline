import { EffectiveStats } from './customize';
import { addBurstCharge, createInitialNitrousState, stepNitrous } from './nitrous';
import {
  InputState,
  SurfaceKind,
  TireCompound,
  TransmissionMode,
  VehicleSpec,
  VehicleState,
  VehicleTuning,
} from './types';
import { createDefaultTuning, stepFourCornerDynamics } from './vehicleDynamics';
import {
  BayshoreWorld,
  getSurfaceProfileAt,
  isPointOnOncomingLane,
  isPointUnderCover,
  queryGroundHeight,
  resolveBuildingCollision,
} from './world';

export const FIXED_DT = 1 / 60;
export const MAX_FRAME_DT = 0.05;
const GRAVITY = 26;

// Progressive 6-speed gear ceilings (ratio of vehicle topSpeedMps)
const GEAR_MAX_RATIOS = [0, 0.22, 0.37, 0.52, 0.68, 0.84, 1.08];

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
    frontWheelSpin: 0,
    rearWheelSpin: 0,
    lastImpactTorque: 0,
    lastSafeX: x,
    lastSafeY: y,
    lastSafeZ: z,
    lastSafeHeading: heading,
    exhaustPop: 0,
    distanceTraveled: 0,
    surfaceKind: 'tarmac',
    loadTransferLong: 0,
    loadTransferLat: 0,
    brakeHeat: 0,
    revLimiterCut: 0,
    shiftClunkTimer: 0,
  };
}

export interface PhysicsStepEvents {
  triggeredBurstTier: 0 | 1 | 2 | 3;
  burstLabel: string | null;
  wallImpact: number;
  bigAirLanded: number; // airTime seconds if >= 0.7
  landingQuality?: 'clean' | 'rough' | null;
  driftEndedDistance: number;
  oncomingTick: boolean;
  shiftedGear?: boolean;
  hitStopSec?: number;
  impactDirX?: number;
  impactDirZ?: number;
  skidIntensity?: number;
  surfaceKind?: SurfaceKind;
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
  v.loadTransferLong = 0;
  v.loadTransferLat = 0;
  v.revLimiterCut = 0;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function getTireGripParams(compound: TireCompound): { peakGrip: number; slipDropoff: number; driftAngleEase: number } {
  switch (compound) {
    case 'grip':
      return { peakGrip: 1.15, slipDropoff: 0.28, driftAngleEase: 0.85 };
    case 'driftPro':
      return { peakGrip: 0.9, slipDropoff: 0.56, driftAngleEase: 1.38 };
    default:
      return { peakGrip: 1.0, slipDropoff: 0.42, driftAngleEase: 1.0 };
  }
}

export function stepVehiclePhysics(
  v: VehicleState,
  spec: VehicleSpec,
  stats: EffectiveStats,
  input: InputState,
  world: BayshoreWorld,
  dt: number,
  driftProTires: boolean,
  isPlayer = false,
  transmissionMode: TransmissionMode = 'auto',
  tireCompound?: TireCompound,
  weatherEnv?: { gripMultiplier: number; aquaplaneDrag: number; slipstreamBoost?: number; wetness?: number },
  tuning?: VehicleTuning,
  turboLevel = 0
): PhysicsStepEvents {
  const safeDt = Math.min(dt, MAX_FRAME_DT);

  if (input.resetJustPressed) {
    resetVehicleToSafe(v);
    return {
      triggeredBurstTier: 0,
      burstLabel: null,
      wallImpact: 0,
      bigAirLanded: 0,
      landingQuality: null,
      driftEndedDistance: 0,
      oncomingTick: false,
      shiftedGear: false,
      hitStopSec: 0,
      skidIntensity: 0,
      surfaceKind: v.surfaceKind ?? 'tarmac',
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
  if ((v.revLimiterCut ?? 0) > 0) v.revLimiterCut = Math.max(0, (v.revLimiterCut ?? 0) - safeDt);
  if ((v.shiftClunkTimer ?? 0) > 0) v.shiftClunkTimer = Math.max(0, (v.shiftClunkTimer ?? 0) - safeDt);
  v.lastImpactForce = 0;
  v.lastImpactTorque = 0;

  // Resolve active surface profile from Bayshore's 5 districts
  const surface = getSurfaceProfileAt(v.x, v.z);
  v.surfaceKind = surface.kind;

  // Resolve tire compound behavior
  const compound: TireCompound = tireCompound ?? (driftProTires ? 'driftPro' : 'street');
  const tireParams = getTireGripParams(compound);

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
  const absSpeed = Math.abs(forwardSpeed);

  // Penalties from Spike Strips / EMP
  const punctureMult = v.puncturedTimer > 0 ? 0.58 : 1.0;
  const empMult = v.empSlowTimer > 0 ? 0.64 : 1.0;
  const topSpeed = (stats.topSpeedMps + nitrousRes.topSpeedBonus) * punctureMult * empMult;

  // Visual steer smoothing (bikes counter-steer crisply)
  const steerLerpRate = spec.isBike ? 15.5 : 12.0;
  const targetSteer = input.steer * (spec.isBike ? 0.48 : 0.58);
  v.steerAngle += (targetSteer - v.steerAngle) * Math.min(1, safeDt * steerLerpRate);

  // Longitudinal load transfer (-1 braking nose dive, +1 accel rear squat)
  const prevLongLoad = v.loadTransferLong ?? 0;
  const targetLongLoad = v.airborne
    ? 0
    : clamp(input.throttle * 0.72 - input.brake * 0.95 - (input.handbrake ? 0.35 : 0), -1, 1);
  v.loadTransferLong = prevLongLoad + (targetLongLoad - prevLongLoad) * Math.min(1, safeDt * 7.5);

  const prevLatLoad = v.loadTransferLat ?? 0;
  const targetLatLoad = v.airborne ? 0 : clamp(lateralSpeed * 0.045 + input.steer * 0.38, -1, 1);
  v.loadTransferLat = prevLatLoad + (targetLatLoad - prevLatLoad) * Math.min(1, safeDt * 8.0);

  // Brake rotor heat glow accumulation
  const curBrakeHeat = v.brakeHeat ?? 0;
  if (!v.airborne && input.brake > 0.2 && forwardSpeed > 10) {
    v.brakeHeat = Math.min(1, curBrakeHeat + safeDt * input.brake * (0.45 + absSpeed * 0.014));
  } else {
    v.brakeHeat = Math.max(0, curBrakeHeat - safeDt * (0.28 + absSpeed * 0.004));
  }

  // Determine gear & RPM ratio for torque curve & rev limiter
  let shiftedGear = false;
  const speedRatio = Math.max(0, absSpeed / Math.max(18, topSpeed));
  const useManual = isPlayer && transmissionMode === 'manual';

  if (forwardSpeed < -0.5) {
    v.gear = 0;
    v.rpm = clamp(0.2 + absSpeed / 22, 0.2, 0.96);
  } else if (useManual) {
    // True manual shifting with gear holding & short-shifting
    if (v.gear < 1) v.gear = 1;
    if (input.shiftUpJustPressed && v.gear < 6) {
      v.gear++;
      v.shiftClunkTimer = 0.14;
      shiftedGear = true;
      if (v.rpm > 0.76) v.exhaustPop = 0.12;
    } else if (input.shiftDownJustPressed && v.gear > 1) {
      v.gear--;
      v.shiftClunkTimer = 0.14;
      shiftedGear = true;
      if (absSpeed > 12) v.exhaustPop = 0.22;
    }
    const gMin = v.gear === 1 ? 0 : GEAR_MAX_RATIOS[v.gear - 1] * 0.62;
    const gMax = GEAR_MAX_RATIOS[v.gear];
    const inGear = (speedRatio - gMin) / Math.max(0.08, gMax - gMin);
    const revTarget = clamp(0.16 + inGear * 0.86 + (input.throttle > 0.15 ? 0.04 : -0.05), 0.14, 1.0);
    // Rev limiter bounce oscillation near redline
    if (revTarget >= 0.975 && input.throttle > 0.2) {
      v.rpm = 0.955 + Math.sin(v.distanceTraveled * 1.9 + v.rpm * 20) * 0.042;
      if ((v.revLimiterCut ?? 0) <= 0) {
        v.revLimiterCut = 0.085;
        v.exhaustPop = 0.12;
      }
    } else {
      v.rpm = revTarget;
    }
  } else {
    // Automatic 6-speed gearbox with subtle hysteresis + optional paddle override
    let desiredGear = v.gear >= 1 ? v.gear : 1;
    if (input.shiftUpJustPressed && desiredGear < 6 && speedRatio > GEAR_MAX_RATIOS[desiredGear] * 0.55) {
      desiredGear++;
      v.shiftClunkTimer = 0.1;
      shiftedGear = true;
    } else if (input.shiftDownJustPressed && desiredGear > 1) {
      desiredGear--;
      v.shiftClunkTimer = 0.12;
      shiftedGear = true;
      if (absSpeed > 14) v.exhaustPop = 0.18;
    } else {
      while (desiredGear < 6 && speedRatio > GEAR_MAX_RATIOS[desiredGear] * 0.94) desiredGear++;
      while (desiredGear > 1 && speedRatio < GEAR_MAX_RATIOS[desiredGear - 1] * 0.78) desiredGear--;
    }
    if (desiredGear < v.gear && isPlayer && absSpeed > 16) {
      v.exhaustPop = 0.18;
      v.shiftClunkTimer = 0.1;
      shiftedGear = true;
    } else if (desiredGear > v.gear && isPlayer && absSpeed > 12) {
      v.shiftClunkTimer = 0.08;
      shiftedGear = true;
    }
    v.gear = desiredGear;
    const gMin = v.gear === 1 ? 0 : GEAR_MAX_RATIOS[v.gear - 1] * 0.68;
    const gMax = GEAR_MAX_RATIOS[v.gear];
    const inGear = (speedRatio - gMin) / Math.max(0.08, gMax - gMin);
    v.rpm = clamp(0.18 + inGear * 0.78 + (input.throttle > 0.2 ? 0.04 : -0.04), 0.14, 1.0);
  }

  // Torque band scaling by drivetrain & RPM (bikes have fierce acceleration-to-weight punch)
  const rpmBand = v.rpm < 0.25 ? 0.72 + v.rpm * 1.1 : v.rpm < 0.85 ? 1.0 + (0.85 - Math.abs(v.rpm - 0.68)) * 0.14 : 0.86;
  const revCutMult = (v.revLimiterCut ?? 0) > 0 && useManual ? 0.12 : 1.0;
  const awdLaunchBonus = spec.drivetrain === 'AWD' && absSpeed < 22 ? 1.14 : 1.0;
  const bikeAccelBonus = spec.isBike ? 1.16 : 1.0;
  const rearSquatGrip = 1 + Math.max(0, v.loadTransferLong) * (spec.drivetrain === 'FWD' ? -0.06 : 0.12);

  const weatherGrip = weatherEnv ? clamp(weatherEnv.gripMultiplier, 0.72, 1.0) : 1.0;
  const awdWeatherBonus = spec.drivetrain === 'AWD' ? 1 + (1 - weatherGrip) * 0.45 : 1.0;
  const effWeatherGrip = Math.min(1.0, weatherGrip * awdWeatherBonus);
  const aquaplaneDrag = weatherEnv ? clamp(weatherEnv.aquaplaneDrag, 0, 0.08) : 0;
  const slipstreamBonus = weatherEnv?.slipstreamBoost ? clamp(weatherEnv.slipstreamBoost, 0, 1) : 0;
  const effTopSpeed = topSpeed * (1 + slipstreamBonus * 0.11);

  // Engine drive & braking force
  let accelForce = 0;
  if (!v.airborne) {
    if (input.throttle > 0.01) {
      accelForce +=
        (stats.accel + nitrousRes.accelBonus) *
        input.throttle *
        punctureMult *
        empMult *
        rpmBand *
        revCutMult *
        awdLaunchBonus *
        bikeAccelBonus *
        (1 + slipstreamBonus * 0.16) *
        clamp(rearSquatGrip, 0.88, 1.2);
      // Soft top-speed taper
      if (forwardSpeed > effTopSpeed * 0.78) {
        const over = (forwardSpeed - effTopSpeed * 0.78) / Math.max(10, effTopSpeed * 0.22);
        accelForce *= Math.max(0.08, 1 - over);
      }
      // In manual mode, hitting a gear ceiling sharply flattens pull so short-shifting/upshifting matters!
      if (useManual && v.gear < 6 && speedRatio > GEAR_MAX_RATIOS[v.gear] * 0.99) {
        accelForce *= 0.1;
      }
    }
    if (input.brake > 0.01) {
      if (forwardSpeed > 2.0) {
        accelForce -= stats.brake * input.brake * Math.min(1.08, surface.gripMult * effWeatherGrip);
      } else {
        accelForce -= stats.accel * 0.52 * input.brake;
      }
    }
    // Surface rolling resistance, weather aquaplane drag & aero drag
    const drag = input.handbrake ? 1.85 : surface.rollingResistance + aquaplaneDrag + absSpeed * 0.0042;
    accelForce -= forwardSpeed * drag;
    forwardSpeed += accelForce * safeDt;
    forwardSpeed = clamp(forwardSpeed, -22, effTopSpeed * 1.18);
  }

  // Progressive drivetrain-aware grip-to-slip drift curve (no purely binary jump!)
  const noseDiveTurnIn = 1 + Math.max(0, -v.loadTransferLong) * 0.26;
  const brakeSlipPressure = clamp((input.brake - 0.12) * 1.45, 0, 1) * clamp(Math.abs(input.steer) * 1.25, 0, 1) * clamp((absSpeed - 12) / 14, 0, 1);
  const powerOversteerFactor =
    spec.drivetrain === 'RWD' ? 1.0 : spec.drivetrain === 'AWD' ? 0.55 : 0.22;
  const throttleSlide =
    !spec.isBike &&
    input.throttle > 0.65 &&
    Math.abs(input.steer) > 0.5 &&
    absSpeed > 18 &&
    (compound === 'driftPro' || surface.driftBonus > 1.08)
      ? powerOversteerFactor * 0.42 * (v.gear <= 3 ? 1.15 : 0.72)
      : 0;

  const slipIntent = v.airborne
    ? 0
    : clamp(
        Math.max(
          input.handbrake && absSpeed > 8 ? 1.0 : 0,
          brakeSlipPressure * (0.85 + stats.driftFactor * 0.35),
          throttleSlide,
          clamp((Math.abs(lateralSpeed) - 4.0) / 10.0, 0, 1)
        ) * tireParams.driftAngleEase,
        0,
        1
      );
  const wantsDrift = slipIntent > 0.34;

  const gripBonus = nitrousRes.gripSurge;
  const progressiveDrop = 1 - slipIntent * tireParams.slipDropoff * (spec.drivetrain === 'AWD' ? 0.76 : 1.0);
  const latGrip = clamp(
    (stats.grip + gripBonus) *
      tireParams.peakGrip *
      surface.gripMult *
      effWeatherGrip *
      (v.puncturedTimer > 0 ? 0.55 : 1.0) *
      progressiveDrop,
    0.16,
    1.55
  );

  // Steering angular rate (FWD crisp turn-in, bikes agile counter-steer with high-speed stability)
  const dtTurnBias = spec.drivetrain === 'FWD' ? 1.07 : spec.drivetrain === 'AWD' ? 1.03 : 1.0;
  const steerSpeedFactor = clamp(absSpeed / (spec.isBike ? 11 : 14), 0, 1) * (1 / (1 + absSpeed * (spec.isBike ? 0.018 : 0.0095)));
  const dirSign = forwardSpeed >= -0.5 ? 1 : -1;
  const driftTurnBoost = 1.0 + slipIntent * (0.18 + stats.driftFactor * (compound === 'driftPro' ? 0.42 : 0.28));
  const bikeAgility = spec.isBike ? 1.06 : 1.0;
  const targetAngVel =
    -input.steer * stats.handling * 2.95 * steerSpeedFactor * driftTurnBoost * dtTurnBias * bikeAgility * noseDiveTurnIn * dirSign;

  const angLerp = spec.isBike ? 14.0 : compound === 'driftPro' && wantsDrift ? 8.8 : wantsDrift ? 7.2 : 11.5;
  v.angularVel += (targetAngVel - v.angularVel) * Math.min(1, safeDt * angLerp);

  if (!v.airborne) {
    v.heading += v.angularVel * safeDt;
  }

  // Re-evaluate forward/right basis after yaw step
  const newFx = -Math.sin(v.heading);
  const newFz = -Math.cos(v.heading);
  const newRx = Math.cos(v.heading);
  const newRz = -Math.sin(v.heading);

  // Smooth lateral slide kick scaled by drivetrain & district surface
  if (!v.airborne && slipIntent > 0.2 && Math.abs(input.steer) > 0.12) {
    const kickPower = (compound === 'driftPro' ? 9.8 : 6.4) * surface.driftBonus * (0.45 + 0.55 * powerOversteerFactor);
    lateralSpeed += -input.steer * stats.driftFactor * kickPower * slipIntent * Math.min(1, absSpeed / 25) * safeDt;
  }
  const dampRate = (compound === 'driftPro' && wantsDrift ? 2.45 : wantsDrift ? 3.8 : 5.3) * surface.lateralDamping;
  lateralSpeed *= Math.exp(-latGrip * dampRate * safeDt);

  const maxLat = compound === 'driftPro' ? 39 : 29;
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

  // Query ground height & ramps with seam smoothing & clean/rough landing feedback
  const prevGroundY = v.groundY;
  const ground = queryGroundHeight(world, v.x, v.z);
  v.groundY = ground.y;

  let bigAirLanded = 0;
  let landingQuality: 'clean' | 'rough' | null = null;
  let hitStopSec = 0;
  let impactDirX = 0;
  let impactDirZ = 0;

  if (v.y > ground.y + 0.25 || v.vy > 0.5) {
    v.airborne = true;
    v.airTime += safeDt;
    v.vy -= GRAVITY * safeDt;
    v.y += v.vy * safeDt;
    if (v.y <= ground.y) {
      v.y = ground.y;
      if (v.airTime >= 0.7) {
        bigAirLanded = v.airTime;
        const speedHeadingDot = Math.abs(v.slipAngle);
        if (speedHeadingDot < 0.42 && v.pitch > -0.22) {
          landingQuality = 'clean';
          v.loadTransferLong = 0.65;
          addBurstCharge(v.nitrous, Math.min(145, v.airTime * 82), 'bigAir', stats.burstGainMult);
        } else {
          landingQuality = 'rough';
          v.pitch = -0.28;
          v.vx *= 0.88;
          v.vz *= 0.88;
          addBurstCharge(v.nitrous, Math.min(80, v.airTime * 42), 'bigAir', stats.burstGainMult);
        }
      }
      v.vy = 0;
      v.airborne = false;
      v.airTime = 0;
    }
  } else {
    // Grounded: smooth ramp entry so cars never snag on seams
    const slopeVy = (ground.y - prevGroundY) / safeDt;
    v.y = ground.y;
    if (ground.onRamp && forwardSpeed > 18 && slopeVy > 3.5) {
      // Smooth upward blend off ramp lip
      const targetVy = clamp(slopeVy * 1.14, 4.8, 20.0);
      v.vy = v.vy > 0 ? v.vy * 0.35 + targetVy * 0.65 : targetVy;
      v.airborne = true;
    } else if (prevGroundY > ground.y + 0.7 && forwardSpeed > 12) {
      v.vy = Math.max(2.0, slopeVy * 0.22);
      v.airborne = true;
    } else {
      v.vy = 0;
      v.airborne = false;
    }
  }

  // Oriented dual-circle wall collision (accurate nose/tail bumpers vs narrow bikes!)
  const wallRadius = spec.isBike ? 0.56 : clamp(spec.width * 0.48, 0.92, 1.18);
  const halfOffset = spec.isBike ? 0.52 : Math.max(0.5, spec.length * 0.34);
  const colF = resolveBuildingCollision(world, v.x + newFx * halfOffset, v.z + newFz * halfOffset, wallRadius);
  const colR = resolveBuildingCollision(world, v.x - newFx * halfOffset, v.z - newFz * halfOffset, wallRadius);
  const col = colF.penetration >= colR.penetration ? colF : colR;

  let wallImpact = 0;
  if (col.collided) {
    v.x += col.nx * (col.penetration + 0.08);
    v.z += col.nz * (col.penetration + 0.08);
    const vn = v.vx * col.nx + v.vz * col.nz;
    if (vn < 0) {
      wallImpact = -vn;
      impactDirX = col.nx;
      impactDirZ = col.nz;
      const restitution = 0.24;
      v.vx -= (1 + restitution) * vn * col.nx;
      v.vz -= (1 + restitution) * vn * col.nz;
      // Preserve tangential wall-grind speed so side-swipes feel fast and recoverable
      v.vx *= 0.94;
      v.vz *= 0.94;
      if (wallImpact > 14 && v.hitCooldown <= 0) {
        const dmg = (wallImpact - 12) * 0.5 * (v.esfActiveTimer > 0 ? 0.25 : 1.0);
        v.hp = Math.max(0, v.hp - dmg);
        v.hitCooldown = 0.28;
        v.lastImpactForce = wallImpact;
        if (wallImpact > 24 && isPlayer) {
          hitStopSec = clamp((wallImpact - 18) * 0.0012, 0.02, 0.038);
        }
      }
    }
  } else if (!v.airborne && absSpeed < 38) {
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
  v.drifting = !v.airborne && Math.abs(v.speed) > 10 && v.driftAngleDeg > (compound === 'driftPro' ? 10 : 13.5);
  let driftEndedDistance = 0;
  if (v.drifting) {
    v.driftTimer += safeDt;
    v.driftDistance += Math.abs(v.speed) * safeDt;
  } else if (wasDrifting) {
    if (v.driftDistance > 16) driftEndedDistance = v.driftDistance;
    v.driftTimer = 0;
    v.driftDistance = 0;
  }

  // Skid intensity for surface-modulated persistent tire marks
  const skidIntensity = v.airborne
    ? 0
    : clamp(
        (v.drifting ? clamp(v.driftAngleDeg / 32, 0.35, 1) : 0) +
          (input.handbrake && absSpeed > 12 ? 0.6 : 0) +
          (input.brake > 0.75 && absSpeed > 24 ? 0.45 : 0),
        0,
        1
      );

  // Check oncoming lane & overhead cover
  v.oncoming = isPointOnOncomingLane(world, v.x, v.z, v.heading);
  v.underCover = isPointUnderCover(world, v.x, v.z, v.y);

  // Step 4-corner spring-damper suspension, tire thermals/wear, turbo spool, aero & directional blowouts
  const activeTuning = tuning ?? createDefaultTuning(spec);
  const dyn = stepFourCornerDynamics(
    v,
    spec,
    activeTuning,
    compound,
    surface.kind,
    weatherEnv?.wetness ?? (surface.kind === 'wet' ? 0.6 : 0),
    input.throttle,
    input.brake,
    input.handbrake,
    input.steer,
    (weatherEnv?.slipstreamBoost ?? 0) > 0.05,
    turboLevel,
    safeDt
  );
  if (Math.abs(dyn.yawTorqueBias) > 0.001 && !v.airborne) {
    v.angularVel += dyn.yawTorqueBias * safeDt * 1.4;
  }
  if (dyn.dragExtra > 0.02 && !v.airborne) {
    const sign = v.speed >= 0 ? 1 : -1;
    v.speed = sign * Math.max(0, Math.abs(v.speed) - dyn.dragExtra * safeDt * 0.45);
  }

  // Suspension pitch/roll from real longitudinal/lateral load transfer, bike wheelie/stoppie & anti-flip lean
  const bikeWheeliePitch =
    spec.isBike && !v.airborne
      ? (input.throttle > 0.72 && (v.nitrous.burstActiveTimer > 0 || (absSpeed < 24 && v.gear <= 2))
          ? clamp(0.16 + (v.nitrous.burstActiveTimer > 0 ? 0.14 : 0), 0, 0.3)
          : input.brake > 0.65 && forwardSpeed > 14
            ? -clamp(input.brake * 0.22, 0, 0.22)
            : 0)
      : 0;
  const targetPitch = v.airborne
    ? clamp(v.vy * 0.032, -0.35, 0.35)
    : clamp(
        -accelForce * 0.0024 + (v.loadTransferLong ?? 0) * 0.025 + bikeWheeliePitch,
        spec.isBike ? -0.28 : -0.095,
        spec.isBike ? 0.34 : 0.095
      );
  const targetRoll = spec.isBike
    ? clamp(v.angularVel * clamp(absSpeed / 14, 0, 1) * 0.46, -0.68, 0.68)
    : clamp((v.loadTransferLat ?? 0) * 0.085 + v.lateralSpeed * 0.007, -0.145, 0.145);

  v.pitch += (targetPitch - v.pitch) * Math.min(1, safeDt * 10);
  v.roll += (targetRoll - v.roll) * Math.min(1, safeDt * 11);
  v.pitch = clamp(v.pitch, -0.45, 0.45);
  v.roll = clamp(v.roll, -0.78, 0.78);

  // Split front/rear wheel rotation (burnouts, launch spin, handbrake rear lockup)
  const baseWheelRate = (v.speed / Math.max(0.25, spec.wheelRadius)) * safeDt;
  const rearBurnoutBoost =
    !v.airborne && spec.drivetrain !== 'FWD' && input.throttle > 0.5 && (absSpeed < 16 || v.nitrous.burstActiveTimer > 0)
      ? (1 + (v.drifting ? 0.55 : 0.85) * input.throttle)
      : 1.0;
  const frontSlipFactor = !v.airborne && input.brake > 0.7 && absSpeed > 12 ? 0.35 : 1.0;
  const rearLockFactor = !v.airborne && input.handbrake && absSpeed > 4 ? 0.0 : rearBurnoutBoost;
  v.wheelSpin += baseWheelRate;
  v.frontWheelSpin = (v.frontWheelSpin ?? v.wheelSpin - baseWheelRate) + baseWheelRate * frontSlipFactor;
  v.rearWheelSpin = (v.rearWheelSpin ?? v.wheelSpin - baseWheelRate) + baseWheelRate * rearLockFactor;

  return {
    triggeredBurstTier: nitrousRes.triggeredBurstTier,
    burstLabel: nitrousRes.burstLabel,
    wallImpact,
    bigAirLanded,
    landingQuality,
    driftEndedDistance,
    oncomingTick: v.oncoming && Math.abs(v.speed) > 16,
    shiftedGear,
    hitStopSec,
    impactDirX,
    impactDirZ,
    skidIntensity,
    surfaceKind: surface.kind,
  };
}

/**
 * Oriented Dual-Circle (Capsule) Vehicle Collision with mass-ratio knockback.
 * Accurately separates long hypercars/muscle cars, wide interceptors, and narrow bikes
 * along their actual bumpers and fenders without phantom side-bounces.
 */
export function resolveVehicleToVehicleCollision(
  a: VehicleState,
  b: VehicleState,
  radiusA: number,
  radiusB: number,
  specA?: Pick<VehicleSpec, 'length' | 'width' | 'mass' | 'isBike'>,
  specB?: Pick<VehicleSpec, 'length' | 'width' | 'mass' | 'isBike'>
): number {
  const radA = specA ? (specA.isBike ? 0.56 : clamp(specA.width * 0.49, 0.86, 1.15)) : radiusA;
  const radB = specB ? (specB.isBike ? 0.56 : clamp(specB.width * 0.49, 0.86, 1.15)) : radiusB;
  const offA = specA ? (specA.isBike ? 0.52 : Math.max(0.55, specA.length * 0.31)) : 0;
  const offB = specB ? (specB.isBike ? 0.52 : Math.max(0.55, specB.length * 0.31)) : 0;
  const massA = specA ? specA.mass : 1300;
  const massB = specB ? specB.mass : 1300;

  const afx = -Math.sin(a.heading);
  const afz = -Math.cos(a.heading);
  const bfx = -Math.sin(b.heading);
  const bfz = -Math.cos(b.heading);

  const aPts: Array<[number, number]> = offA > 0
    ? [[a.x + afx * offA, a.z + afz * offA], [a.x - afx * offA, a.z - afz * offA]]
    : [[a.x, a.z]];
  const bPts: Array<[number, number]> = offB > 0
    ? [[b.x + bfx * offB, b.z + bfz * offB], [b.x - bfx * offB, b.z - bfz * offB]]
    : [[b.x, b.z]];

  let maxPen = 0;
  let nx = 0;
  let nz = 0;
  let contactX = (a.x + b.x) * 0.5;
  let contactZ = (a.z + b.z) * 0.5;
  const minDist = radA + radB;

  for (const [ax, az] of aPts) {
    for (const [bx, bz] of bPts) {
      const dx = bx - ax;
      const dz = bz - az;
      const dist = Math.hypot(dx, dz);
      if (dist < minDist && dist > 0.001) {
        const pen = minDist - dist;
        if (pen > maxPen) {
          maxPen = pen;
          nx = dx / dist;
          nz = dz / dist;
          contactX = ax + nx * radA;
          contactZ = az + nz * radA;
        }
      }
    }
  }

  if (maxPen <= 0) return 0;

  const aShield = a.esfActiveTimer > 0;
  const bShield = b.esfActiveTimer > 0;
  const invMassA = (aShield ? 0.35 : 1) / Math.max(250, massA);
  const invMassB = (bShield ? 0.35 : 1) / Math.max(250, massB);
  const totalInv = invMassA + invMassB;
  const shareA = invMassA / totalInv;
  const shareB = invMassB / totalInv;

  a.x -= nx * maxPen * shareA;
  a.z -= nz * maxPen * shareA;
  b.x += nx * maxPen * shareB;
  b.z += nz * maxPen * shareB;

  const rvx = b.vx - a.vx;
  const rvz = b.vz - a.vz;
  const vn = rvx * nx + rvz * nz;
  if (vn > 0) return 0;

  const impact = -vn;
  const bounce = 0.44;
  const j = (1 + bounce) * impact;
  const aMult = aShield ? 0.25 : bShield ? 1.85 : 1.0;
  const bMult = bShield ? 0.25 : aShield ? 1.85 : 1.0;

  const jAx = -nx * j * shareA * aMult;
  const jAz = -nz * j * shareA * aMult;
  const jBx = nx * j * shareB * bMult;
  const jBz = nz * j * shareB * bMult;

  a.vx += jAx;
  a.vz += jAz;
  b.vx += jBx;
  b.vz += jBz;

  // Rotational yaw torque (r x J) so corner clips & PIT maneuvers swing rear ends dramatically!
  // Coordinate frame: heading=0 faces -Z, +heading turns CCW (left) from above, so 2D yaw torque = (rz * Jx - rx * Jz)
  const rAx = contactX - a.x;
  const rAz = contactZ - a.z;
  const rBx = contactX - b.x;
  const rBz = contactZ - b.z;
  const lenA = specA?.length ?? 4.4;
  const widA = specA?.width ?? 1.9;
  const lenB = specB?.length ?? 4.4;
  const widB = specB?.width ?? 1.9;
  const normInertiaA = Math.max(2.2, (lenA * lenA + widA * widA) / 12);
  const normInertiaB = Math.max(2.2, (lenB * lenB + widB * widB) / 12);

  const torqueA = (rAz * jAx - rAx * jAz) * 0.42;
  const torqueB = (rBz * jBx - rBx * jBz) * 0.42;
  a.angularVel = clamp(a.angularVel + torqueA / normInertiaA, -5.2, 5.2);
  b.angularVel = clamp(b.angularVel + torqueB / normInertiaB, -5.2, 5.2);
  a.lastImpactTorque = Math.abs(torqueA);
  b.lastImpactTorque = Math.abs(torqueB);

  if (impact > 9) {
    // Bikes take sharper wipeout knockback from heavy units
    const bikeDmgA = specA?.isBike ? 1.25 : 1.0;
    const bikeDmgB = specB?.isBike ? 1.25 : 1.0;
    if (a.hitCooldown <= 0 && !aShield) {
      a.hp = Math.max(0, a.hp - impact * 0.42 * bikeDmgA * (bShield ? 1.9 : 1.0));
      a.hitCooldown = 0.3;
    }
    if (b.hitCooldown <= 0 && !bShield) {
      b.hp = Math.max(0, b.hp - impact * 0.42 * bikeDmgB * (aShield ? 1.9 : 1.0));
      b.hitCooldown = 0.3;
    }
  }
  return impact;
}

/**
 * Pure aerodynamic slipstream drafting calculation.
 * Returns normalized draft strength (0..1) when tucked 5m..32m behind a moving vehicle aligned within ±14°.
 */
export function computeSlipstreamBoost(
  player: Pick<VehicleState, 'x' | 'z' | 'heading' | 'speed'>,
  targets: ReadonlyArray<{ x: number; z: number; heading: number; speed: number }>
): number {
  if (player.speed < 20) return 0;
  const fx = -Math.sin(player.heading);
  const fz = -Math.cos(player.heading);
  let best = 0;
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    if (t.speed < 12) continue;
    const dx = t.x - player.x;
    const dz = t.z - player.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 5 || dist > 32) continue;
    const ahead = (dx * fx + dz * fz) / dist;
    if (ahead < 0.94) continue;
    const tfx = -Math.sin(t.heading);
    const tfz = -Math.cos(t.heading);
    const align = tfx * fx + tfz * fz;
    if (align < 0.72) continue;
    const distFactor = 1 - Math.abs(dist - 16) / 18;
    const score = clamp(distFactor * ((ahead - 0.94) / 0.06) * 0.9 + 0.15, 0, 1);
    if (score > best) best = score;
  }
  return best;
}

