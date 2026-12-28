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
import { BayshoreWorld } from './world';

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

export function stepRacerAi(
  racer: RacerAiState,
  waypoints: Vec2[],
  isLoop: boolean,
  player: VehicleState,
  world: BayshoreWorld,
  dt: number
): void {
  if (waypoints.length === 0 || racer.finished) return;
  const wp = waypoints[racer.targetWaypoint % waypoints.length];
  const nextWp = waypoints[(racer.targetWaypoint + 1) % waypoints.length];
  const distToWp = Math.hypot(wp.x - racer.vehicle.x, wp.z - racer.vehicle.z);

  if (distToWp < 28) {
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

  // Lookahead point blends current and next waypoint for smooth racing lines
  const blend = distToWp < 42 ? 0.55 : 0.15;
  const lookX = wp.x + (nextWp.x - wp.x) * blend;
  const lookZ = wp.z + (nextWp.z - wp.z) * blend;
  const { steer, angleDiff } = computeSteerToward(racer.vehicle, lookX, lookZ);

  const absAngle = Math.abs(angleDiff);
  const spec = getVehicleSpec(racer.vehicle.specId);
  const cust = createDefaultCustomization(spec);
  const stats = computeEffectiveStats(spec, cust);

  // Subtle fair catch-up rubberbanding
  const distToPlayer = Math.hypot(player.x - racer.vehicle.x, player.z - racer.vehicle.z);
  const speedScale = Math.max(0.84, Math.min(1.12, racer.aggression + (distToPlayer > 140 ? 0.08 : 0)));

  const input = createEmptyInput();
  input.steer = steer;
  input.throttle = absAngle > 1.15 ? 0.45 : Math.min(1, speedScale);
  input.brake = absAngle > 1.35 && racer.vehicle.speed > 26 ? 0.65 : 0;
  input.handbrake = racer.isTandemPace ? absAngle > 0.62 && racer.vehicle.speed > 18 : absAngle > 1.5;
  input.nitrous = absAngle < 0.2 && racer.vehicle.nitrous.standard > 45 && distToPlayer > 50;

  stepVehiclePhysics(racer.vehicle, spec, stats, input, world, dt, Boolean(racer.isTandemPace), false);
  racer.progress = racer.lap * waypoints.length + racer.targetWaypoint - distToWp * 0.001;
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
      direction: dir,
      color: colors[i % colors.length],
      length: 4.3,
      width: 1.9,
      height: 1.45,
      nearMissCooldown: 0,
    });
  }
  return cars;
}

export function stepTrafficCars(traffic: TrafficCar[], world: BayshoreWorld, dt: number): void {
  for (const car of traffic) {
    if (car.nearMissCooldown > 0) car.nearMissCooldown = Math.max(0, car.nearMissCooldown - dt);
    const seg = world.roads[car.segmentIndex % world.roads.length];
    const dx = seg.x2 - seg.x1;
    const dz = seg.z2 - seg.z1;
    const len = Math.max(1, Math.hypot(dx, dz));
    const nx = dx / len;
    const nz = dz / len;

    car.x += nx * car.direction * car.speed * dt;
    car.z += nz * car.direction * car.speed * dt;
    car.heading = Math.atan2(-nx * car.direction, -nz * car.direction);

    const proj = (car.x - seg.x1) * nx + (car.z - seg.z1) * nz;
    if (proj > len - 12 || proj < 12) {
      car.direction = car.direction === 1 ? -1 : 1;
      const clampedProj = Math.max(14, Math.min(len - 14, proj));
      const newLane = 5.4 * car.direction;
      car.x = seg.x1 + nx * clampedProj + nz * newLane;
      car.z = seg.z1 + nz * clampedProj - nx * newLane;
      car.laneOffset = newLane;
    }
    const t = Math.max(0, Math.min(1, proj / len));
    car.y = seg.y1 + (seg.y2 - seg.y1) * t;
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
  forcePursuit = false
): PursuitStepOutput {
  let fsmChanged: CopFsmState | null = null;
  let evadedBonus = 0;
  let busted = false;
  let spawnedRoadblock: RoadblockDef | null = null;
  let deployedSpike: SpikeStripHazard | null = null;

  const prevFsm = pursuit.fsm;

  // Update active roadblocks TTL
  for (let i = roadblocks.length - 1; i >= 0; i--) {
    roadblocks[i].ttl -= dt;
    if (roadblocks[i].ttl <= 0) roadblocks.splice(i, 1);
  }

  // Heat 5 Chopper spotlight tracking (blocked when player is under overpass/cover!)
  pursuit.spotterActive = pursuit.heat >= 5 && (pursuit.fsm === 'pursuit' || pursuit.fsm === 'cooldown');
  pursuit.chopperBeamOnPlayer = false;
  if (pursuit.spotterActive && !player.underCover) {
    // Chopper sweeps slowly and keeps lock if player stays exposed in open road at moderate speed
    const chopperDist = Math.abs(player.speed) > 76 ? 35 : 8;
    if (chopperDist < 24) {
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

      const { steer, angleDiff } = computeSteerToward(cop.vehicle, targetX, targetZ);
      input.steer = steer;
      input.throttle = Math.abs(angleDiff) > 1.3 ? 0.4 : 1.0;
      input.brake = Math.abs(angleDiff) > 1.5 && cop.vehicle.speed > 20 ? 0.6 : 0;
      input.nitrous = dist > 55 && Math.abs(angleDiff) < 0.25;

      // Heat 4+ Spike Strip deployment ahead of player
      cop.spikeCooldown = Math.max(0, cop.spikeCooldown - dt);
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
    } else {
      // Gentle patrol orbit around downtown avenue
      const t = (Date.now() * 0.00018 + parseInt(cop.id.replace(/\D/g, ''), 10) * 1.1) % (Math.PI * 2);
      const px = Math.cos(t) * 420;
      const pz = Math.sin(t) * 420;
      const { steer } = computeSteerToward(cop.vehicle, px, pz);
      input.steer = steer;
      input.throttle = cop.vehicle.speed < 18 ? 0.55 : 0.2;
    }

    // Reposition wayward cops smoothly when far behind during active pursuit
    if (pursuit.fsm === 'pursuit' && dist > 380) {
      const ang = player.heading + Math.PI + (Math.random() - 0.5) * 0.5;
      cop.vehicle.x = player.x - Math.sin(ang) * 165;
      cop.vehicle.z = player.z - Math.cos(ang) * 165;
      cop.vehicle.heading = player.heading;
      cop.vehicle.vx = player.vx * 0.7;
      cop.vehicle.vz = player.vz * 0.7;
    }

    stepVehiclePhysics(cop.vehicle, spec, stats, input, world, dt, false, false);
  }

  // Heat 4+ Roadblock spawner
  if (pursuit.heat >= 4 && pursuit.fsm === 'pursuit' && roadblocks.length < 2 && Math.random() < dt * 0.06) {
    const rbX = player.x - Math.sin(player.heading) * 170;
    const rbZ = player.z - Math.cos(player.heading) * 170;
    const rb: RoadblockDef = {
      id: `rb_${seq}`,
      x: rbX,
      z: rbZ,
      heading: player.heading,
      gapOffset: (Math.random() > 0.5 ? 1 : -1) * 5.2,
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
  };
}
