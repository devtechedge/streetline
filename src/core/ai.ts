import {
  CopFsmState,
  CopUnit,
  CopUnitType,
  HeatLevel,
  InputState,
  PursuitSystemState,
  RacerAiState,
  RoadblockDef,
  SpikeStripHazard,
  TrafficCar,
  Vec2,
  VehicleState,
} from './types';
import { createDefaultCustomization, computeEffectiveStats, getVehicleSpec } from './customize';
import { createVehicleState, stepVehiclePhysics } from './physics';
import { BayshoreWorld, getTrafficSignalState, resolveBuildingCollision } from './world';

export function createEmptyInput(): InputState {
  return {
    throttle: 0,
    brake: 0,
    steer: 0,
    handbrake: false,
    nitrous: false,
    burstJustPressed: false,
    shiftUpJustPressed: false,
    shiftDownJustPressed: false,
    resetJustPressed: false,
    techJustPressed: { spikeStrip: false, emp: false, esf: false },
  };
}

function normalizeAngle(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

export function computeSteerToward(v: VehicleState, targetX: number, targetZ: number): { steer: number; angleDiff: number; dist: number } {
  const dx = targetX - v.x;
  const dz = targetZ - v.z;
  const dist = Math.hypot(dx, dz);
  // heading = 0 faces -Z, heading = +PI/2 faces -X
  const desiredHeading = Math.atan2(-dx, -dz);
  const diff = normalizeAngle(desiredHeading - v.heading);
  // Positive steer turns right (negative heading delta)
  const steer = Math.max(-1, Math.min(1, -diff * 1.9));
  return { steer, angleDiff: diff, dist };
}

/**
 * Probes forward, left, and right feelers against building AABBs so AI steers cleanly around corners
 * instead of driving straight into skyscrapers. Returns steer bias in [-1, 1] and danger in [0, 1].
 */
function probeObstacleAvoidance(
  v: VehicleState,
  world: BayshoreWorld,
  lookDist: number
): { steerBias: number; danger: number } {
  const angles = [0, -0.42, 0.42];
  const radius = 2.9;
  let hitC = false;
  let hitL = false;
  let hitR = false;

  for (let i = 0; i < angles.length; i++) {
    const a = v.heading + angles[i]; // +angle is left, -angle is right
    const fx = -Math.sin(a);
    const fz = -Math.cos(a);
    for (let frac = 0.35; frac <= 1.01; frac += 0.32) {
      const px = v.x + fx * lookDist * frac;
      const pz = v.z + fz * lookDist * frac;
      if (resolveBuildingCollision(world, px, pz, radius).collided) {
        if (i === 0) hitC = true;
        else if (i === 1) hitL = true; // right side in world (negative heading angle turns right)
        else hitR = true; // left side in world
        break;
      }
    }
  }

  // Remember: steer > 0 turns RIGHT (decreases heading), steer < 0 turns LEFT (increases heading)
  if (!hitC && !hitL && !hitR) return { steerBias: 0, danger: 0 };
  if (hitC && hitL && !hitR) return { steerBias: -0.9, danger: 0.9 };
  if (hitC && hitR && !hitL) return { steerBias: 0.9, danger: 0.9 };
  if (hitL && !hitR) return { steerBias: -0.65, danger: 0.55 };
  if (hitR && !hitL) return { steerBias: 0.65, danger: 0.55 };
  if (hitC) return { steerBias: 0.85, danger: 1.0 };
  return { steerBias: 0, danger: 0.3 };
}

export function stepRacerAi(
  racer: RacerAiState,
  waypoints: Vec2[],
  isLoop: boolean,
  player: VehicleState,
  world: BayshoreWorld,
  dt: number,
  totalLaps = 1
): void {
  if (waypoints.length === 0) return;

  const spec = getVehicleSpec(racer.vehicle.specId);
  const cust = createDefaultCustomization(spec);
  if ((racer.upgradeTier ?? 0) > 0) {
    const t = Math.min(4, Math.max(0, Math.round(racer.upgradeTier ?? 0)));
    cust.upgrades.engine = t;
    cust.upgrades.turbo = Math.max(0, t - 1);
    cust.upgrades.ecu = t;
    cust.upgrades.suspension = t;
    cust.upgrades.brakes = t;
    cust.upgrades.drivetrain = Math.max(0, t - 1);
    if (racer.style === 'apexDrifter' || racer.isTandemPace) cust.upgrades.tires = 'driftPro';
    else if (racer.style === 'cleanLine') cust.upgrades.tires = 'grip';
  }
  const stats = computeEffectiveStats(spec, cust);

  // Smoothly brake to a stop after crossing finish line
  if (racer.finished) {
    const inp = createEmptyInput();
    inp.brake = Math.abs(racer.vehicle.speed) > 4 ? 0.65 : 0;
    stepVehiclePhysics(racer.vehicle, spec, stats, inp, world, dt, false, false);
    return;
  }

  const wpIdx = racer.targetWaypoint % waypoints.length;
  const wp = waypoints[wpIdx];
  const prevIdx = (wpIdx - 1 + waypoints.length) % waypoints.length;
  const prevWp = waypoints[prevIdx];
  const distToWp = Math.hypot(wp.x - racer.vehicle.x, wp.z - racer.vehicle.z);

  // Gate-crossing check so fast cars never miss a waypoint or loop back for it
  const segX = wp.x - prevWp.x;
  const segZ = wp.z - prevWp.z;
  const segLen = Math.max(1, Math.hypot(segX, segZ));
  const passedGate =
    distToWp < 42 &&
    ((racer.vehicle.x - wp.x) * (segX / segLen) + (racer.vehicle.z - wp.z) * (segZ / segLen)) > -6;

  if (distToWp < 32 || passedGate) {
    if (!isLoop && racer.targetWaypoint >= waypoints.length - 1) {
      racer.finished = true;
      racer.progress = (racer.lap + 1) * waypoints.length;
      return;
    }
    racer.targetWaypoint++;
    if (racer.targetWaypoint >= waypoints.length) {
      if (isLoop) {
        racer.targetWaypoint = 0;
        racer.lap++;
      } else {
        racer.targetWaypoint = waypoints.length - 1;
      }
    }
  }

  // Handle active stuck-reverse recovery cleanly
  if ((racer.unstuckTimer ?? 0) > 0) {
    racer.unstuckTimer = Math.max(0, (racer.unstuckTimer ?? 0) - dt);
    const inp = createEmptyInput();
    inp.brake = 1.0;
    inp.steer = racer.unstuckSteer ?? 0.6;
    stepVehiclePhysics(racer.vehicle, spec, stats, inp, world, dt, false, false);
    return;
  }

  // Detect being wedged against a corner or another vehicle
  const absSpeed = Math.abs(racer.vehicle.speed);
  if (absSpeed < 3.0 && distToWp > 22) {
    racer.stuckTimer = (racer.stuckTimer ?? 0) + dt;
    if (racer.stuckTimer > 1.05) {
      const { steer } = computeSteerToward(racer.vehicle, wp.x, wp.z);
      racer.unstuckTimer = 0.72;
      racer.unstuckSteer = steer >= 0 ? -0.85 : 0.85;
      racer.stuckTimer = 0;
      return;
    }
  } else {
    racer.stuckTimer = Math.max(0, (racer.stuckTimer ?? 0) - dt * 2);
  }

  const activeWp = waypoints[racer.targetWaypoint % waypoints.length];
  const activeNext = waypoints[
    isLoop ? (racer.targetWaypoint + 1) % waypoints.length : Math.min(waypoints.length - 1, racer.targetWaypoint + 1)
  ];
  const activeDist = Math.hypot(activeWp.x - racer.vehicle.x, activeWp.z - racer.vehicle.z);

  // Style-driven lane spread, apex blend & defensive blocking
  const style = racer.style ?? 'sprinter';
  const baseLaneSpread = racer.isTandemPace
    ? 0
    : style === 'cleanLine'
      ? 0
      : ((parseInt(racer.id.replace(/\D/g, ''), 10) || 0) % 3 - 1) * 3.2;
  const rdx = activeWp.x - racer.vehicle.x;
  const rdz = activeWp.z - racer.vehicle.z;
  const rLen = Math.max(1, Math.hypot(rdx, rdz));
  const perpX = -rdz / rLen;
  const perpZ = rdx / rLen;

  // Blocker mirrors player's lateral position when player closes within 18m behind
  let laneSpread = baseLaneSpread;
  const toPlayerX = player.x - racer.vehicle.x;
  const toPlayerZ = player.z - racer.vehicle.z;
  const distToPlayer = Math.hypot(toPlayerX, toPlayerZ);
  if (style === 'blocker' && !racer.isTandemPace && distToPlayer > 3 && distToPlayer < 18) {
    const alongBack = toPlayerX * (-rdx / rLen) + toPlayerZ * (-rdz / rLen);
    if (alongBack > 1.5) {
      const playerLat = toPlayerX * perpX + toPlayerZ * perpZ;
      laneSpread = Math.max(-5.5, Math.min(5.5, playerLat * 0.9));
    }
  }

  const blend =
    activeDist < (style === 'cleanLine' ? 30 : 24) && (isLoop || racer.targetWaypoint < waypoints.length - 1)
      ? style === 'cleanLine'
        ? 0.24
        : style === 'apexDrifter'
          ? 0.12
          : 0.16
      : 0.0;
  const lookX = activeWp.x + (activeNext.x - activeWp.x) * blend + perpX * laneSpread;
  const lookZ = activeWp.z + (activeNext.z - activeWp.z) * blend + perpZ * laneSpread;
  const { steer: baseSteer, angleDiff } = computeSteerToward(racer.vehicle, lookX, lookZ);

  // Look ahead at the upcoming corner angle between current leg and next leg to brake BEFORE turning!
  const inDirX = (activeWp.x - racer.vehicle.x) / rLen;
  const inDirZ = (activeWp.z - racer.vehicle.z) / rLen;
  const outDx = activeNext.x - activeWp.x;
  const outDz = activeNext.z - activeWp.z;
  const outLen = Math.max(1, Math.hypot(outDx, outDz));
  const cornerDot = inDirX * (outDx / outLen) + inDirZ * (outDz / outLen);
  const upcomingSharpness = activeWp !== activeNext ? Math.max(0, 1 - cornerDot) : 0; // 0 = straight, 1 = 90deg, 2 = U-turn

  // Dynamic obstacle avoidance feelers
  const avoid = probeObstacleAvoidance(racer.vehicle, world, Math.max(16, Math.min(34, absSpeed * 0.72)));
  const combinedSteer = Math.max(-1, Math.min(1, baseSteer * (1 - avoid.danger * 0.45) + avoid.steerBias * 0.75));

  const absAngle = Math.abs(angleDiff);

  // Fair competitive speed target with gentle rubberbanding so races feel alive & neck-and-neck
  const aheadOfPlayer = racer.progress > (player.distanceTraveled * 0.001);
  let targetSpeed = stats.topSpeedMps * Math.max(0.7, Math.min(0.96, racer.aggression * 0.89));
  if (style === 'cleanLine') targetSpeed *= 1.03;
  if (distToPlayer > 160 && !aheadOfPlayer) targetSpeed *= 1.08;
  if (absAngle > 0.35) targetSpeed = Math.min(targetSpeed, (style === 'cleanLine' ? 30 : 28) + (1 - Math.min(1, absAngle)) * 18);
  if (absAngle > 0.85) targetSpeed = Math.min(targetSpeed, 20);
  // Pre-brake when approaching a sharp 90° intersection
  if (upcomingSharpness > 0.65 && activeDist < 78) {
    const cornerSpeed = upcomingSharpness > 1.2 ? 19 : style === 'cleanLine' ? 27 : 25;
    targetSpeed = Math.min(targetSpeed, cornerSpeed + Math.max(0, activeDist - 22) * 0.34);
  }
  if (avoid.danger > 0.65) targetSpeed = Math.min(targetSpeed, 20);

  const input = createEmptyInput();
  input.steer = combinedSteer;

  if (racer.vehicle.speed > targetSpeed + 4) {
    input.throttle = 0;
    input.brake = Math.min(1, (racer.vehicle.speed - targetSpeed) * 0.08);
  } else if (racer.vehicle.speed > targetSpeed) {
    input.throttle = 0.25;
    input.brake = 0;
  } else {
    input.throttle = absAngle > 1.2 ? 0.45 : Math.min(1, 0.75 + (targetSpeed - racer.vehicle.speed) * 0.04);
    input.brake = 0;
  }

  // Tandem pace OR apexDrifter style intentionally slides corners for exit burst
  const driftBias = Boolean(racer.isTandemPace) || style === 'apexDrifter';
  input.handbrake =
    driftBias &&
    absAngle > (racer.isTandemPace ? 0.55 : 0.46) &&
    absSpeed > 16 &&
    absSpeed < 38;

  // Closer style saves nitrous until final 25% of race distance, then unleashes it aggressively!
  const totalDistWp = Math.max(1, waypoints.length * Math.max(1, totalLaps));
  const raceFrac = Math.min(1, Math.max(0, racer.progress / totalDistWp));
  const closerCanBoost = style !== 'closer' || raceFrac >= 0.75;
  const closerBurst = style === 'closer' && raceFrac >= 0.75 && racer.vehicle.nitrous.standard > 15;

  input.nitrous =
    closerCanBoost &&
    absAngle < 0.16 &&
    (upcomingSharpness < 0.4 || activeDist > 120) &&
    avoid.danger < 0.2 &&
    (closerBurst || (racer.vehicle.nitrous.standard > 45 && distToPlayer > 75));

  stepVehiclePhysics(racer.vehicle, spec, stats, input, world, dt, driftBias, false, 'auto', cust.upgrades.tires);
  racer.progress = racer.lap * waypoints.length + racer.targetWaypoint - activeDist * 0.001;
}

export function spawnTrafficCars(world: BayshoreWorld, count = 26): TrafficCar[] {
  const colors = ['#64748b', '#94a3b8', '#475569', '#dc2626', '#2563eb', '#e2e8f0', '#ca8a04', '#0f766e'];
  const cars: TrafficCar[] = [];
  for (let i = 0; i < count; i++) {
    const segIdx = i % world.roads.length;
    const seg = world.roads[segIdx];
    const t = ((i * 37) % 100) / 100;
    const dx = seg.x2 - seg.x1;
    const dz = seg.z2 - seg.z1;
    const len = Math.max(1, Math.hypot(dx, dz));
    const nx = dx / len;
    const nz = dz / len;
    const dir: 1 | -1 = i % 2 === 0 ? 1 : -1;
    const laneOffset = 5.4 * dir;
    const x = seg.x1 + dx * t + nz * laneOffset;
    const z = seg.z1 + dz * t - nx * laneOffset;
    const heading = Math.atan2(-nx * dir, -nz * dir);
    cars.push({
      id: `traffic_${i}`,
      x,
      z,
      y: seg.y1 + (seg.y2 - seg.y1) * t,
      heading,
      speed: 14 + (i % 5) * 2.5,
      targetSpeed: 16 + (i % 4) * 2.5,
      segmentIndex: segIdx,
      laneOffset,
      baseLaneOffset: laneOffset,
      direction: dir,
      color: colors[i % colors.length],
      length: 4.3,
      width: 1.9,
      height: 1.45,
      nearMissCooldown: 0,
      turnSignal: 0,
      isBraking: false,
      panicTimer: 0,
    });
  }
  return cars;
}

export function stepTrafficCars(
  traffic: TrafficCar[],
  world: BayshoreWorld,
  dt: number,
  player?: VehicleState,
  pursuitActive = false,
  simTime?: number
): void {
  for (let i = 0; i < traffic.length; i++) {
    const car = traffic[i];
    if (car.nearMissCooldown > 0) car.nearMissCooldown = Math.max(0, car.nearMissCooldown - dt);
    const seg = world.roads[car.segmentIndex % world.roads.length];
    const dx = seg.x2 - seg.x1;
    const dz = seg.z2 - seg.z1;
    const len = Math.max(1, Math.hypot(dx, dz));
    const nx = dx / len;
    const nz = dz / len;

    const baseLane = car.baseLaneOffset ?? 5.4 * car.direction;
    let targetLane = baseLane;
    let targetSpd = car.targetSpeed;
    car.isBraking = false;

    const prevProj = (car.x - seg.x1) * nx + (car.z - seg.z1) * nz;
    const distToEnd = car.direction === 1 ? len - prevProj : prevProj;

    // Synchronized traffic signal obedience near intersection stop lines
    if (simTime !== undefined && distToEnd < 36 && distToEnd > 10) {
      const endX = car.direction === 1 ? seg.x2 : seg.x1;
      const endZ = car.direction === 1 ? seg.z2 : seg.z1;
      const axis: 'ns' | 'ew' = Math.abs(nx) > Math.abs(nz) ? 'ew' : 'ns';
      const sig = getTrafficSignalState(simTime, endX, endZ, axis);
      if (sig === 'red' || (sig === 'amber' && distToEnd > 16)) {
        targetSpd = distToEnd <= 17 ? 0 : Math.min(targetSpd, Math.max(0, (distToEnd - 15) * 0.65));
        car.isBraking = true;
      }
    }

    // Longitudinal headway braking behind other traffic cars in the same lane/direction
    for (let j = 0; j < traffic.length; j++) {
      if (i === j) continue;
      const other = traffic[j];
      if (other.segmentIndex !== car.segmentIndex || other.direction !== car.direction) continue;
      const oProj = (other.x - seg.x1) * nx + (other.z - seg.z1) * nz;
      const ahead = (oProj - prevProj) * car.direction;
      const myLane = car.laneOffset ?? car.baseLaneOffset ?? 0;
      const otherLane = other.laneOffset ?? other.baseLaneOffset ?? 0;
      if (ahead > 0 && ahead < 18 && Math.abs(otherLane - myLane) < 2.6) {
        if (ahead < 9.5) {
          targetSpd = 0;
        } else {
          targetSpd = Math.min(targetSpd, other.speed * ((ahead - 8) / 10));
        }
        car.isBraking = true;
      }
    }

    // Panic swerving & defensive braking when a fast player or active pursuit approaches
    if (player) {
      const pdx = car.x - player.x;
      const pdz = car.z - player.z;
      const pDist = Math.hypot(pdx, pdz);
      const pSpd = Math.abs(player.speed);
      const threatRange = pursuitActive ? 44 : 30;
      if (pDist < threatRange && pSpd > 22) {
        car.panicTimer = 0.85;
        // Pick lateral side away from player relative to road axis
        const relLat = (player.x - (seg.x1 + nx * ((player.x - seg.x1) * nx + (player.z - seg.z1) * nz))) * nz
          - (player.z - (seg.z1 + nz * ((player.x - seg.x1) * nx + (player.z - seg.z1) * nz))) * nx;
        const dodgeDir = relLat > baseLane ? -1.8 : 1.8;
        targetLane = Math.max(-8.2, Math.min(8.2, baseLane + dodgeDir));
        targetSpd = Math.min(targetSpd, Math.max(8, car.targetSpeed * 0.62));
        car.isBraking = true;
      } else if ((car.panicTimer ?? 0) > 0) {
        car.panicTimer = Math.max(0, (car.panicTimer ?? 0) - dt);
        car.isBraking = (car.panicTimer ?? 0) > 0.35;
      }
    }

    // Smooth speed & lane adjustment
    const decelRate = car.isBraking ? 7.5 : 4.2;
    car.speed += (targetSpd - car.speed) * Math.min(1, dt * decelRate);
    if (car.speed < 0.08 && targetSpd === 0) car.speed = 0;
    car.laneOffset += (targetLane - car.laneOffset) * Math.min(1, dt * 4.2);

    const nextProj = prevProj + car.direction * car.speed * dt;
    car.x = seg.x1 + nx * nextProj + nz * car.laneOffset;
    car.z = seg.z1 + nz * nextProj - nx * car.laneOffset;
    car.heading = Math.atan2(-nx * car.direction, -nz * car.direction);

    // Signal intent near segment ends
    const remToEnd = car.direction === 1 ? len - nextProj : nextProj;
    if (remToEnd < 38) {
      car.turnSignal = i % 2 === 0 ? 1 : -1;
      if (!car.isBraking) car.speed = Math.max(10, car.speed - dt * 2.5);
    } else if ((car.panicTimer ?? 0) <= 0) {
      car.turnSignal = 0;
    }

    if (nextProj > len - 12 || nextProj < 12) {
      // Look for a connected road segment near this endpoint for natural city turns
      const endX = nextProj > len - 12 ? seg.x2 : seg.x1;
      const endZ = nextProj > len - 12 ? seg.z2 : seg.z1;
      let turned = false;
      const candidates: Array<{ idx: number; dir: 1 | -1 }> = [];
      for (let ri = 0; ri < world.roads.length; ri++) {
        if (ri === car.segmentIndex) continue;
        const r = world.roads[ri];
        if (Math.hypot(r.x1 - endX, r.z1 - endZ) < 42) candidates.push({ idx: ri, dir: 1 });
        else if (Math.hypot(r.x2 - endX, r.z2 - endZ) < 42) candidates.push({ idx: ri, dir: -1 });
      }
      if (candidates.length > 0) {
        const pick = candidates[(i + Math.floor(Math.abs(endX + endZ))) % candidates.length];
        const nextSeg = world.roads[pick.idx];
        const ndx = nextSeg.x2 - nextSeg.x1;
        const ndz = nextSeg.z2 - nextSeg.z1;
        const nLen = Math.max(1, Math.hypot(ndx, ndz));
        const nnx = ndx / nLen;
        const nnz = ndz / nLen;
        const newLane = 5.4 * pick.dir;
        const startProj = pick.dir === 1 ? 14 : nLen - 14;
        car.segmentIndex = pick.idx;
        car.direction = pick.dir;
        car.baseLaneOffset = newLane;
        car.laneOffset = newLane;
        car.x = nextSeg.x1 + nnx * startProj + nnz * newLane;
        car.z = nextSeg.z1 + nnz * startProj - nnx * newLane;
        car.heading = Math.atan2(-nnx * pick.dir, -nnz * pick.dir);
        car.y = nextSeg.y1 + (nextSeg.y2 - nextSeg.y1) * (startProj / nLen);
        car.turnSignal = 0;
        turned = true;
      }

      if (!turned) {
        car.direction = car.direction === 1 ? -1 : 1;
        const clampedProj = Math.max(14, Math.min(len - 14, nextProj));
        const newLane = 5.4 * car.direction;
        car.baseLaneOffset = newLane;
        car.laneOffset = newLane;
        car.x = seg.x1 + nx * clampedProj + nz * newLane;
        car.z = seg.z1 + nz * clampedProj - nx * newLane;
        car.turnSignal = 0;
      }
    } else {
      const t = Math.max(0, Math.min(1, nextProj / len));
      car.y = seg.y1 + (seg.y2 - seg.y1) * t;
    }
  }
}

export function createInitialPursuitState(): PursuitSystemState {
  return {
    heat: 0,
    heatScore: 0,
    fsm: 'patrol',
    alertTimer: 0,
    cooldownTimer: 0,
    cooldownDuration: 18,
    bustTimer: 0,
    spotterActive: false,
    chopperBeamOnPlayer: false,
    escapeBonus: 0,
    gasStationUsedThisCooldown: [],
    takedowns: 0,
    lastPursuitEvent: '',
  };
}

export function heatFromScore(score: number): HeatLevel {
  if (score >= 420) return 5;
  if (score >= 300) return 4;
  if (score >= 190) return 3;
  if (score >= 95) return 2;
  if (score >= 30) return 1;
  return 0;
}

export function addHeat(state: PursuitSystemState, delta: number): void {
  state.heatScore = Math.max(0, Math.min(500, state.heatScore + delta));
  const nextHeat = heatFromScore(state.heatScore);
  if (nextHeat > state.heat) state.heat = nextHeat;
}

export function getDesiredCopMix(heat: HeatLevel): CopUnitType[] {
  switch (heat) {
    case 0:
      return ['cruiser'];
    case 1:
      return ['cruiser', 'cruiser'];
    case 2:
      return ['cruiser', 'interceptor', 'interceptor'];
    case 3:
      return ['interceptor', 'rhino', 'rhino'];
    case 4:
      return ['interceptor', 'rhino', 'undercover', 'interceptor'];
    case 5:
      return ['undercover', 'undercover', 'rhino', 'interceptor', 'undercover'];
  }
}

export function spawnCopUnit(id: string, type: CopUnitType, x: number, z: number, heading = 0): CopUnit {
  const specId = type === 'rhino' ? 'vanguard_p7' : type === 'undercover' ? 'corteza_v10' : type === 'interceptor' ? 'vanguard_p7' : 'solara_sc';
  const spec = getVehicleSpec(specId);
  const maxHp = type === 'rhino' ? 210 : type === 'undercover' ? 140 : type === 'interceptor' ? 125 : 95;
  const v = createVehicleState(id, spec, x, z, heading, 0);
  v.maxHp = maxHp;
  v.hp = maxHp;
  return {
    id,
    type,
    vehicle: v,
    fsm: 'patrol',
    visionRange: type === 'undercover' ? 135 : type === 'interceptor' ? 120 : 100,
    visionHalfAngle: 0.72,
    seesPlayer: false,
    ramChargeTimer: 0,
    ramTelegraphTimer: 0,
    spikeCooldown: 8,
    empCooldown: 11,
    esfCooldown: 12,
    spotlightX: x,
    spotlightZ: z,
    spotlightRadius: 22,
    disabledTimer: 0,
  };
}

export interface PursuitStepOutput {
  fsmChanged: CopFsmState | null;
  evadedBonus: number;
  busted: boolean;
  spawnedRoadblock: RoadblockDef | null;
  deployedSpike: SpikeStripHazard | null;
  spikeTelegraph: { x: number; z: number } | null;
  empTelegraph: { x: number; z: number } | null;
  chopperSweepX: number;
  chopperSweepZ: number;
}

export function stepPursuitSystem(
  pursuit: PursuitSystemState,
  cops: CopUnit[],
  player: VehicleState,
  world: BayshoreWorld,
  spikeHazards: SpikeStripHazard[],
  roadblocks: RoadblockDef[],
  dt: number,
  seq: number,
  forcePursuit = false,
  simTime?: number
): PursuitStepOutput {
  let fsmChanged: CopFsmState | null = null;
  let evadedBonus = 0;
  let busted = false;
  let spawnedRoadblock: RoadblockDef | null = null;
  let deployedSpike: SpikeStripHazard | null = null;
  let spikeTelegraph: { x: number; z: number } | null = null;
  let empTelegraph: { x: number; z: number } | null = null;

  const tSim = simTime ?? seq * dt;
  const prevFsm = pursuit.fsm;

  // Update active roadblocks TTL
  for (let i = roadblocks.length - 1; i >= 0; i--) {
    roadblocks[i].ttl -= dt;
    if (roadblocks[i].ttl <= 0) roadblocks.splice(i, 1);
  }

  // Heat 5 Chopper spotlight sweeping search pattern (blocked when player is under overpass/cover!)
  pursuit.spotterActive = pursuit.heat >= 5 && (pursuit.fsm === 'pursuit' || pursuit.fsm === 'cooldown');
  pursuit.chopperBeamOnPlayer = false;
  const chopperSweepX = player.x + Math.sin(tSim * 0.9) * (Math.abs(player.speed) > 74 ? 26 : 6);
  const chopperSweepZ = player.z + Math.cos(tSim * 0.65) * (Math.abs(player.speed) > 74 ? 22 : 5);
  if (pursuit.spotterActive && !player.underCover) {
    const chopperDist = Math.hypot(chopperSweepX - player.x, chopperSweepZ - player.z);
    if (chopperDist < 16) {
      pursuit.chopperBeamOnPlayer = true;
    }
  }

  let anySeesPlayer = pursuit.chopperBeamOnPlayer;
  let nearestCopDist = Infinity;

  // Step each cop AI unit
  for (const cop of cops) {
    if (cop.disabledTimer > 0) {
      cop.disabledTimer = Math.max(0, cop.disabledTimer - dt);
      continue;
    }
    if (cop.vehicle.hp <= 0) {
      cop.disabledTimer = 18;
      pursuit.takedowns++;
      continue;
    }

    const dx = player.x - cop.vehicle.x;
    const dz = player.z - cop.vehicle.z;
    const dist = Math.hypot(dx, dz);
    nearestCopDist = Math.min(nearestCopDist, dist);

    // Line-of-sight cone check (shorter if player is parked low/hidden)
    const fx = -Math.sin(cop.vehicle.heading);
    const fz = -Math.cos(cop.vehicle.heading);
    const dot = dist > 0.1 ? (dx / dist) * fx + (dz / dist) * fz : 1;
    const sees =
      dist < 32 ||
      (dist < cop.visionRange && dot > Math.cos(cop.visionHalfAngle)) ||
      (pursuit.fsm === 'pursuit' && dist < 115);

    cop.seesPlayer = sees;
    if (sees) anySeesPlayer = true;

    const input = createEmptyInput();
    const spec = getVehicleSpec(cop.vehicle.specId);
    const cust = createDefaultCustomization(spec);
    const stats = computeEffectiveStats(spec, cust);

    // Boost cop stats by unit class
    const speedFactor =
      cop.type === 'undercover' ? 1.1 : cop.type === 'interceptor' ? 1.0 : cop.type === 'rhino' ? 0.94 : 0.88;
    stats.topSpeedMps *= speedFactor;

    if (pursuit.fsm === 'pursuit' || forcePursuit) {
      // Distinct behavior per Heat archetype!
      let targetX = player.x + player.vx * 0.45;
      let targetZ = player.z + player.vz * 0.45;

      if (cop.type === 'interceptor' || cop.type === 'undercover') {
        // Flanking arc to box in the player
        const side = parseInt(cop.id.replace(/\D/g, ''), 10) % 2 === 0 ? 1 : -1;
        targetX += Math.cos(player.heading) * side * 9;
        targetZ -= Math.sin(player.heading) * side * 9;
      } else if (cop.type === 'rhino') {
        // Telegraphed heavy ram charge!
        if (cop.ramTelegraphTimer > 0) {
          cop.ramTelegraphTimer = Math.max(0, cop.ramTelegraphTimer - dt);
          if (cop.ramTelegraphTimer === 0) cop.ramChargeTimer = 1.6;
        } else if (cop.ramChargeTimer > 0) {
          cop.ramChargeTimer = Math.max(0, cop.ramChargeTimer - dt);
          stats.accel *= 1.45;
          stats.topSpeedMps *= 1.2;
        } else if (dist < 48 && dist > 12 && dot > 0.72) {
          cop.ramTelegraphTimer = 0.65;
        }
      }

      const { steer: baseSteer, angleDiff } = computeSteerToward(cop.vehicle, targetX, targetZ);
      const avoid = probeObstacleAvoidance(cop.vehicle, world, Math.max(16, Math.min(30, Math.abs(cop.vehicle.speed) * 0.65)));
      input.steer = Math.max(-1, Math.min(1, baseSteer * (1 - avoid.danger * 0.45) + avoid.steerBias * 0.78));
      input.throttle = Math.abs(angleDiff) > 1.3 ? 0.4 : avoid.danger > 0.6 ? 0.55 : 1.0;
      input.brake = Math.abs(angleDiff) > 1.5 && cop.vehicle.speed > 20 ? 0.6 : 0;
      input.nitrous = dist > 55 && Math.abs(angleDiff) < 0.25 && avoid.danger < 0.2;

      // Heat 4+ Spike Strip deployment with pre-arm ground telegraph
      cop.spikeCooldown = Math.max(0, cop.spikeCooldown - dt);
      if (pursuit.heat >= 4 && cop.spikeCooldown > 0 && cop.spikeCooldown < 1.1 && dist < 50 && dot < 0.25) {
        spikeTelegraph = {
          x: cop.vehicle.x + Math.sin(cop.vehicle.heading) * 4.5,
          z: cop.vehicle.z + Math.cos(cop.vehicle.heading) * 4.5,
        };
      }
      if (pursuit.heat >= 4 && !deployedSpike && cop.spikeCooldown <= 0 && dist < 38 && dist > 14 && dot < 0.2) {
        cop.spikeCooldown = 18;
        const hazard: SpikeStripHazard = {
          id: `cop_spike_${seq}`,
          x: cop.vehicle.x + Math.sin(cop.vehicle.heading) * 4.5,
          z: cop.vehicle.z + Math.cos(cop.vehicle.heading) * 4.5,
          heading: cop.vehicle.heading,
          width: 9.0,
          ownerId: cop.id,
          ttl: 16,
          triggeredIds: [cop.id],
        };
        spikeHazards.push(hazard);
        deployedSpike = hazard;
      }

      // Heat 3+ Interceptor / Undercover EMP pre-arm telegraph when close
      cop.empCooldown = Math.max(0, cop.empCooldown - dt);
      if ((cop.type === 'interceptor' || cop.type === 'undercover') && pursuit.heat >= 3 && dist < 30) {
        if (cop.empCooldown > 0 && cop.empCooldown < 1.35) {
          empTelegraph = { x: cop.vehicle.x, z: cop.vehicle.z };
        } else if (cop.empCooldown <= 0) {
          cop.empCooldown = 16;
          empTelegraph = { x: cop.vehicle.x, z: cop.vehicle.z };
          // Apply light emp slowdown pulse
          player.vx *= 0.88;
          player.vz *= 0.88;
        }
      }
    } else {
      // Road-constrained Bayshore avenue patrol loop (never cuts through downtown blocks!)
      const patrolLoop: Vec2[] = [
        { x: -420, z: -420 },
        { x: 420, z: -420 },
        { x: 420, z: 420 },
        { x: -420, z: 420 },
      ];
      const copIdx = parseInt(cop.id.replace(/\D/g, ''), 10) || 0;
      const segProgress = ((tSim * 0.05 + copIdx * 0.9) % patrolLoop.length + patrolLoop.length) % patrolLoop.length;
      const i0 = Math.floor(segProgress) % patrolLoop.length;
      const i1 = (i0 + 1) % patrolLoop.length;
      const frac = segProgress - Math.floor(segProgress);
      const px = patrolLoop[i0].x + (patrolLoop[i1].x - patrolLoop[i0].x) * frac;
      const pz = patrolLoop[i0].z + (patrolLoop[i1].z - patrolLoop[i0].z) * frac;
      const { steer } = computeSteerToward(cop.vehicle, px, pz);
      const avoid = probeObstacleAvoidance(cop.vehicle, world, 24);
      input.steer = Math.max(-1, Math.min(1, steer * (1 - avoid.danger * 0.5) + avoid.steerBias * 0.8));
      input.throttle = cop.vehicle.speed < 18 ? 0.55 : 0.22;
    }

    // Deterministic catch-up reposition when far behind during active pursuit
    if (pursuit.fsm === 'pursuit' && dist > 380) {
      const copIdx = parseInt(cop.id.replace(/\D/g, ''), 10) || 0;
      const jitter = Math.sin(seq * 0.37 + copIdx * 2.1) * 0.25;
      const ang = player.heading + Math.PI + jitter;
      cop.vehicle.x = player.x - Math.sin(ang) * 165;
      cop.vehicle.z = player.z - Math.cos(ang) * 165;
      cop.vehicle.heading = player.heading;
      cop.vehicle.vx = player.vx * 0.7;
      cop.vehicle.vz = player.vz * 0.7;
    }

    stepVehiclePhysics(cop.vehicle, spec, stats, input, world, dt, false, false);
  }

  // Heat 4+ Roadblock spawner (deterministic cadence)
  if (pursuit.heat >= 4 && pursuit.fsm === 'pursuit' && roadblocks.length < 2 && seq % 900 === 450) {
    const rbX = player.x - Math.sin(player.heading) * 170;
    const rbZ = player.z - Math.cos(player.heading) * 170;
    const rb: RoadblockDef = {
      id: `rb_${seq}`,
      x: rbX,
      z: rbZ,
      heading: player.heading,
      gapOffset: ((seq / 900) % 2 === 0 ? 1 : -1) * 5.2,
      ttl: 28,
    };
    roadblocks.push(rb);
    spawnedRoadblock = rb;
  }

  // Pursuit FSM transitions
  if (forcePursuit || (pursuit.heat >= 1 && anySeesPlayer)) {
    if (pursuit.fsm === 'patrol' || pursuit.fsm === 'evaded' || pursuit.fsm === 'cooldown') {
      pursuit.fsm = 'pursuit';
      pursuit.cooldownTimer = 0;
      pursuit.bustTimer = 0;
      pursuit.gasStationUsedThisCooldown = [];
    } else if (pursuit.fsm === 'alert') {
      pursuit.alertTimer -= dt;
      if (pursuit.alertTimer <= 0) pursuit.fsm = 'pursuit';
    }
  } else if (pursuit.fsm === 'pursuit') {
    if (!anySeesPlayer && nearestCopDist > 95) {
      pursuit.fsm = 'cooldown';
      pursuit.cooldownDuration = 12 + pursuit.heat * 4;
      pursuit.cooldownTimer = 0;
    }
  } else if (pursuit.fsm === 'cooldown') {
    if (anySeesPlayer) {
      pursuit.fsm = 'pursuit';
      pursuit.cooldownTimer = 0;
    } else {
      const bonusRate = player.underCover ? 2.2 : 1.0;
      pursuit.cooldownTimer += dt * bonusRate;
      if (pursuit.cooldownTimer >= pursuit.cooldownDuration) {
        pursuit.fsm = 'evaded';
        evadedBonus = 3000 + pursuit.heat * 3500;
        pursuit.escapeBonus = evadedBonus;
        pursuit.heat = 0;
        pursuit.heatScore = 0;
        pursuit.cooldownTimer = 0;
        pursuit.bustTimer = 0;
      }
    }
  } else if (pursuit.fsm === 'evaded' && !forcePursuit) {
    pursuit.fsm = 'patrol';
  }

  // Bust check: 0 HP OR pinned at low speed near cops for 4 seconds
  if (pursuit.fsm === 'pursuit') {
    if (player.hp <= 0) {
      pursuit.fsm = 'busted';
      busted = true;
    } else if (nearestCopDist < 12.5 && Math.abs(player.speed) < 5.2) {
      pursuit.bustTimer += dt;
      if (pursuit.bustTimer >= 4.0) {
        pursuit.fsm = 'busted';
        busted = true;
      }
    } else {
      pursuit.bustTimer = Math.max(0, pursuit.bustTimer - dt * 1.5);
    }
  }

  if (pursuit.fsm !== prevFsm) fsmChanged = pursuit.fsm;

  return {
    fsmChanged,
    evadedBonus,
    busted,
    spawnedRoadblock,
    deployedSpike,
    spikeTelegraph,
    empTelegraph,
    chopperSweepX,
    chopperSweepZ,
  };
}

export interface RoadblockHitEvent {
  roadblockId: string;
  breachedGap: boolean;
  impactStrength: number;
}

/**
 * Pure collision check against Heat 4-5 roadblock assemblies.
 * Driving through the gap lane shatters the yellow polymer barrier cleanly with light slowdown;
 * slamming into the flanking cruisers/concrete causes heavy knockback and damage.
 */
export function stepRoadblockCollisions(
  roadblocks: RoadblockDef[],
  player: VehicleState
): RoadblockHitEvent[] {
  const hits: RoadblockHitEvent[] = [];
  for (const rb of roadblocks) {
    const dx = player.x - rb.x;
    const dz = player.z - rb.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 14) continue;

    const cos = Math.cos(-rb.heading);
    const sin = Math.sin(-rb.heading);
    const localX = dx * cos - dz * sin;
    const localZ = dx * sin + dz * cos;

    if (Math.abs(localX) > 9.8 || Math.abs(localZ) > 2.0) continue;

    const gapDist = Math.abs(localX - rb.gapOffset);
    if (gapDist <= 2.35) {
      if (!rb.breached) {
        rb.breached = true;
        player.vx *= 0.88;
        player.vz *= 0.88;
        player.speed = Math.hypot(player.vx, player.vz);
        hits.push({ roadblockId: rb.id, breachedGap: true, impactStrength: Math.max(8, player.speed * 0.35) });
      }
    } else {
      const speed = Math.max(6, Math.abs(player.speed));
      const pushZ = localZ >= 0 ? 1 : -1;
      const worldPushX = pushZ * Math.sin(rb.heading);
      const worldPushZ = pushZ * Math.cos(rb.heading);
      player.x += worldPushX * (2.2 - Math.abs(localZ));
      player.z += worldPushZ * (2.2 - Math.abs(localZ));
      player.vx = player.vx * -0.25 + worldPushX * 6;
      player.vz = player.vz * -0.25 + worldPushZ * 6;
      player.speed = Math.hypot(player.vx, player.vz);
      const dmg = Math.min(28, 8 + speed * 0.32);
      player.hp = Math.max(0, player.hp - dmg);
      hits.push({ roadblockId: rb.id, breachedGap: false, impactStrength: speed });
    }
  }
  return hits;
}
