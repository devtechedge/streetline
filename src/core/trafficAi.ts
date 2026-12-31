import { TrafficCar, TrafficVehicleClass } from './types';

export interface TrafficClassMeta {
  kind: TrafficVehicleClass;
  length: number;
  width: number;
  height: number;
  cruiseMult: number;
  colors: string[];
}

export const TRAFFIC_CLASS_META: Record<TrafficVehicleClass, TrafficClassMeta> = {
  sedan: {
    kind: 'sedan',
    length: 4.5,
    width: 1.9,
    height: 1.48,
    cruiseMult: 1.0,
    colors: ['#64748b', '#94a3b8', '#334155', '#475569', '#e2e8f0', '#7c2d12', '#1e3a5f'],
  },
  taxi: {
    kind: 'taxi',
    length: 4.6,
    width: 1.92,
    height: 1.52,
    cruiseMult: 1.08,
    colors: ['#facc15'],
  },
  van: {
    kind: 'van',
    length: 5.1,
    width: 2.08,
    height: 2.05,
    cruiseMult: 0.9,
    colors: ['#e2e8f0', '#cbd5e1', '#1e293b', '#0f766e'],
  },
  boxTruck: {
    kind: 'boxTruck',
    length: 7.4,
    width: 2.38,
    height: 3.1,
    cruiseMult: 0.72,
    colors: ['#f8fafc', '#cbd5e1', '#64748b'],
  },
  bus: {
    kind: 'bus',
    length: 10.6,
    width: 2.52,
    height: 3.05,
    cruiseMult: 0.65,
    colors: ['#0284c7', '#1d4ed8', '#0f766e'],
  },
  ambulance: {
    kind: 'ambulance',
    length: 6.1,
    width: 2.24,
    height: 2.65,
    cruiseMult: 1.15,
    colors: ['#f8fafc'],
  },
};

export interface ExtendedTrafficCar extends TrafficCar {
  vehicleClass: TrafficVehicleClass;
  baseSpeed: number;
  hitTimer: number;
  yieldTimer: number;
  hazardLights: boolean;
  blinkerDir: -1 | 0 | 1;
  targetLaneOffset: number;
  laneOffset: number;
  honkCooldown: number;
  sirenActive: boolean;
}

const CLASS_POOL: TrafficVehicleClass[] = [
  'sedan', 'sedan', 'sedan', 'sedan',
  'taxi', 'taxi',
  'van', 'van',
  'boxTruck',
  'bus',
  'ambulance',
];

export function assignTrafficClasses(cars: TrafficCar[]): ExtendedTrafficCar[] {
  return cars.map((car, idx) => {
    const vehicleClass = CLASS_POOL[idx % CLASS_POOL.length];
    const meta = TRAFFIC_CLASS_META[vehicleClass];
    const baseLane = car.baseLaneOffset ?? car.laneOffset;
    const scaledTarget = car.targetSpeed * meta.cruiseMult;
    return {
      ...car,
      color: meta.colors[idx % meta.colors.length],
      length: meta.length,
      width: meta.width,
      height: meta.height,
      speed: scaledTarget,
      targetSpeed: scaledTarget,
      baseSpeed: scaledTarget,
      baseLaneOffset: baseLane,
      vehicleClass,
      hitTimer: 0,
      yieldTimer: 0,
      hazardLights: false,
      blinkerDir: 0,
      targetLaneOffset: baseLane,
      laneOffset: car.laneOffset,
      honkCooldown: 0,
      sirenActive: vehicleClass === 'ambulance',
    };
  });
}

/**
 * Steps smart traffic behaviors: yielding gently toward shoulder when player or sirens
 * approach, activating hazard flashers after impacts, and smooth lane-offset recovery.
 */
export function stepTrafficEcology(
  cars: ExtendedTrafficCar[],
  playerX: number,
  playerZ: number,
  playerSpeed: number,
  sirensNearby: boolean,
  dt: number
): { honkTriggered: boolean; honkX: number; honkZ: number } {
  let honkTriggered = false;
  let honkX = 0;
  let honkZ = 0;

  for (let i = 0; i < cars.length; i++) {
    const c = cars[i];
    if (c.honkCooldown > 0) c.honkCooldown = Math.max(0, c.honkCooldown - dt);
    if (c.hitTimer > 0) c.hitTimer = Math.max(0, c.hitTimer - dt);
    const dx = c.x - playerX;
    const dz = c.z - playerZ;
    const dist = Math.hypot(dx, dz);
    const baseLane = c.baseLaneOffset ?? 0;

    // Yield right when pursuit sirens approach nearby
    if (sirensNearby && dist < 58 && !c.sirenActive) {
      c.yieldTimer = 1.6;
      c.targetLaneOffset = baseLane + 2.6;
      c.blinkerDir = 1;
      c.turnSignal = 1;
      c.speed = Math.min(c.speed, c.baseSpeed * 0.45);
    } else if (c.yieldTimer > 0) {
      c.yieldTimer = Math.max(0, c.yieldTimer - dt);
      if (c.yieldTimer <= 0) {
        c.targetLaneOffset = baseLane;
        c.blinkerDir = 0;
        c.turnSignal = 0;
      }
    }

    // Activate hazard lights temporarily when startled or clipped
    const panic = c.panicTimer ?? 0;
    if (c.hitTimer > 0.1 || panic > 0.1) {
      c.hazardLights = true;
      c.blinkerDir = 0;
    } else if (c.hazardLights && c.hitTimer <= 0 && panic <= 0) {
      c.hazardLights = false;
    }

    // Honk alert when player rockets straight at the car
    if (!honkTriggered && dist < 24 && Math.abs(playerSpeed) > 22 && c.honkCooldown <= 0) {
      honkTriggered = true;
      honkX = c.x;
      honkZ = c.z;
      c.honkCooldown = 4.5;
    }

    c.laneOffset += (c.targetLaneOffset - c.laneOffset) * Math.min(1, dt * 2.2);
  }

  return { honkTriggered, honkX, honkZ };
}
