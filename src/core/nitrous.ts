import { NitrousState, VehicleState } from './types';

export function createInitialNitrousState(): NitrousState {
  return {
    standard: 60,
    burstCharge: 0,
    burstTier: 0,
    burstActiveTimer: 0,
    burstActiveTier: 0,
    standardActive: false,
    draftTimer: 0,
    lastGainTag: '',
    lastGainAmount: 0,
  };
}

export type BurstGainSource =
  | 'drift'
  | 'draft'
  | 'oncoming'
  | 'nearMiss'
  | 'bigAir'
  | 'smash';

const BURST_TIER_LABEL: Record<1 | 2 | 3, string> = {
  1: 'BURST T1',
  2: 'BURST T2',
  3: 'BURST T3',
};

export function getBurstTier(charge: number): 0 | 1 | 2 | 3 {
  if (charge >= 295) return 3;
  if (charge >= 200) return 2;
  if (charge >= 100) return 1;
  return 0;
}

export function addBurstCharge(
  state: NitrousState,
  amount: number,
  source: BurstGainSource,
  multiplier = 1
): void {
  const scaled = amount * multiplier;
  state.burstCharge = Math.max(0, Math.min(300, state.burstCharge + scaled));
  state.burstTier = getBurstTier(state.burstCharge);
  state.lastGainTag = source;
  state.lastGainAmount = scaled;
}

export interface NitrousStepResult {
  accelBonus: number;
  topSpeedBonus: number;
  gripSurge: number;
  triggeredBurstTier: 0 | 1 | 2 | 3;
  burstLabel: string | null;
}

export function stepNitrous(
  vehicle: VehicleState,
  wantsStandard: boolean,
  wantsBurst: boolean,
  dt: number,
  burstGainMult = 1
): NitrousStepResult {
  const n = vehicle.nitrous;
  let triggeredBurstTier: 0 | 1 | 2 | 3 = 0;
  let burstLabel: string | null = null;

  // Slow passive refill for standard nitrous (faster at speed)
  const speedRatio = Math.min(1, Math.abs(vehicle.speed) / 55);
  n.standard = Math.min(100, n.standard + (2.4 + speedRatio * 3.2) * dt);

  // Burst charge from continuous driving stunts
  if (vehicle.drifting && Math.abs(vehicle.speed) > 10) {
    const angleFactor = Math.min(1.8, Math.max(0.4, vehicle.driftAngleDeg / 26));
    addBurstCharge(n, 38 * angleFactor * dt, 'drift', burstGainMult);
  }
  if (vehicle.oncoming && Math.abs(vehicle.speed) > 16) {
    addBurstCharge(n, 22 * dt, 'oncoming', burstGainMult);
  }
  if (n.draftTimer > 0) {
    n.draftTimer = Math.max(0, n.draftTimer - dt);
    addBurstCharge(n, 28 * dt, 'draft', burstGainMult);
  }

  // Trigger 3-tier Burst Nitrous
  if (wantsBurst && n.burstTier !== 0 && n.burstActiveTimer <= 0.1) {
    const tier: 1 | 2 | 3 = n.burstTier;
    n.burstActiveTier = tier;
    n.burstActiveTimer = tier === 3 ? 1.55 : tier === 2 ? 1.1 : 0.72;
    n.burstCharge = Math.max(0, n.burstCharge - tier * 100);
    n.burstTier = getBurstTier(n.burstCharge);
    triggeredBurstTier = tier;
    burstLabel = BURST_TIER_LABEL[tier];

    // Instant micro-boost punch along heading
    const punch = tier === 3 ? 15.5 : tier === 2 ? 10.5 : 6.2;
    const fx = -Math.sin(vehicle.heading);
    const fz = -Math.cos(vehicle.heading);
    vehicle.vx += fx * punch;
    vehicle.vz += fz * punch;
    vehicle.exhaustPop = 0.25;
  }

  // Active burst decay
  let accelBonus = 0;
  let topSpeedBonus = 0;
  let gripSurge = 0;

  if (n.burstActiveTimer > 0) {
    n.burstActiveTimer = Math.max(0, n.burstActiveTimer - dt);
    const t = n.burstActiveTier;
    accelBonus += t === 3 ? 28 : t === 2 ? 19 : 12;
    topSpeedBonus += t === 3 ? 22 : t === 2 ? 14 : 8;
    gripSurge += t === 3 ? 0.5 : t === 2 ? 0.35 : 0.2;
    if (n.burstActiveTimer === 0) n.burstActiveTier = 0;
  }

  // Standard nitrous consumption
  if (wantsStandard && n.standard > 1 && vehicle.speed >= -1) {
    n.standardActive = true;
    n.standard = Math.max(0, n.standard - 24 * dt);
    accelBonus += 13.5;
    topSpeedBonus += 11.0;
  } else {
    n.standardActive = false;
  }

  // Decay unused burst charge very gently only when parked
  if (Math.abs(vehicle.speed) < 3 && n.burstCharge > 0) {
    n.burstCharge = Math.max(0, n.burstCharge - 2.5 * dt);
    n.burstTier = getBurstTier(n.burstCharge);
  }

  return {
    accelBonus,
    topSpeedBonus,
    gripSurge,
    triggeredBurstTier,
    burstLabel,
  };
}
