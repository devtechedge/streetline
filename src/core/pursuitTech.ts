import { PursuitTechId, PursuitTechSlotState, SpikeStripHazard, VehicleState } from './types';

export const PURSUIT_TECH_CONFIG: Record<
  PursuitTechId,
  { label: string; maxCooldown: number; duration: number; lockTime: number; range: number }
> = {
  spikeStrip: {
    label: 'SPIKE STRIP',
    maxCooldown: 12,
    duration: 18,
    lockTime: 0,
    range: 0,
  },
  emp: {
    label: 'EMP LOCK',
    maxCooldown: 14,
    duration: 2.8,
    lockTime: 1.35,
    range: 75,
  },
  esf: {
    label: 'ESF SHIELD',
    maxCooldown: 16,
    duration: 4.5,
    lockTime: 0,
    range: 0,
  },
};

export function createPursuitTechSlots(): PursuitTechSlotState[] {
  return (['spikeStrip', 'emp', 'esf'] as PursuitTechId[]).map((id) => ({
    id,
    cooldown: 0,
    maxCooldown: PURSUIT_TECH_CONFIG[id].maxCooldown,
    charges: 99,
    activeTimer: 0,
    lockProgress: 0,
    lockTargetId: null,
  }));
}

export function stepPursuitTechCooldowns(slots: PursuitTechSlotState[], dt: number): void {
  for (const s of slots) {
    if (s.cooldown > 0) s.cooldown = Math.max(0, s.cooldown - dt);
    if (s.activeTimer > 0) s.activeTimer = Math.max(0, s.activeTimer - dt);
  }
}

export function deploySpikeStrip(
  owner: VehicleState,
  slot: PursuitTechSlotState,
  hazards: SpikeStripHazard[],
  seq: number
): SpikeStripHazard | null {
  if (slot.cooldown > 0 || slot.charges <= 0) return null;
  slot.cooldown = slot.maxCooldown;
  const backX = owner.x + Math.sin(owner.heading) * 4.2;
  const backZ = owner.z + Math.cos(owner.heading) * 4.2;
  const hazard: SpikeStripHazard = {
    id: `spike_${owner.id}_${seq}`,
    x: backX,
    z: backZ,
    heading: owner.heading,
    width: 7.5,
    ownerId: owner.id,
    ttl: PURSUIT_TECH_CONFIG.spikeStrip.duration,
    triggeredIds: [owner.id],
  };
  hazards.push(hazard);
  return hazard;
}

export function activateEsfShield(owner: VehicleState, slot: PursuitTechSlotState): boolean {
  if (slot.cooldown > 0 || slot.charges <= 0) return false;
  slot.cooldown = slot.maxCooldown;
  slot.activeTimer = PURSUIT_TECH_CONFIG.esf.duration;
  owner.esfActiveTimer = PURSUIT_TECH_CONFIG.esf.duration;
  // ESF immediately purges any active spike puncture / EMP glitch
  owner.puncturedTimer = 0;
  owner.empSlowTimer = 0;
  owner.empGlitch = 0;
  return true;
}

export function findEmpTarget(
  owner: VehicleState,
  candidates: VehicleState[],
  range = PURSUIT_TECH_CONFIG.emp.range
): VehicleState | null {
  const fx = -Math.sin(owner.heading);
  const fz = -Math.cos(owner.heading);
  let best: VehicleState | null = null;
  let bestScore = Infinity;

  for (const c of candidates) {
    if (c.id === owner.id) continue;
    const dx = c.x - owner.x;
    const dz = c.z - owner.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 4 || dist > range) continue;
    const dot = (dx / dist) * fx + (dz / dist) * fz;
    // Cone ~35 degrees half-angle
    if (dot < 0.8) continue;
    const score = dist * (1.2 - dot * 0.4);
    if (score < bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}

export interface EmpStepResult {
  fired: boolean;
  hitTarget: VehicleState | null;
}

export function stepEmpLock(
  owner: VehicleState,
  slot: PursuitTechSlotState,
  triggerPressed: boolean,
  candidates: VehicleState[],
  dt: number
): EmpStepResult {
  if (slot.cooldown > 0) {
    slot.lockProgress = 0;
    slot.lockTargetId = null;
    return { fired: false, hitTarget: null };
  }

  const target = findEmpTarget(owner, candidates);
  if (!target) {
    slot.lockProgress = Math.max(0, slot.lockProgress - dt * 1.4);
    if (slot.lockProgress === 0) slot.lockTargetId = null;
    return { fired: false, hitTarget: null };
  }

  if (triggerPressed && slot.lockTargetId === null) {
    slot.lockTargetId = target.id;
    slot.lockProgress = 0.08;
    return { fired: false, hitTarget: null };
  }

  if (slot.lockTargetId) {
    const locked = candidates.find((c) => c.id === slot.lockTargetId) ?? target;
    const dx = locked.x - owner.x;
    const dz = locked.z - owner.z;
    const dist = Math.hypot(dx, dz);
    if (dist > PURSUIT_TECH_CONFIG.emp.range * 1.2) {
      slot.lockProgress = 0;
      slot.lockTargetId = null;
      return { fired: false, hitTarget: null };
    }
    slot.lockProgress = Math.min(1, slot.lockProgress + dt / PURSUIT_TECH_CONFIG.emp.lockTime);
    if (slot.lockProgress >= 1) {
      slot.cooldown = slot.maxCooldown;
      slot.lockProgress = 0;
      slot.lockTargetId = null;
      if (locked.esfActiveTimer <= 0) {
        locked.empSlowTimer = PURSUIT_TECH_CONFIG.emp.duration;
        locked.empGlitch = 1.0;
        locked.hp = Math.max(0, locked.hp - 18);
        locked.vx *= 0.62;
        locked.vz *= 0.62;
      }
      return { fired: true, hitTarget: locked };
    }
  } else {
    // Soft auto-hint progress when lining up in cone
    slot.lockProgress = Math.min(0.35, slot.lockProgress + dt * 0.25);
  }
  return { fired: false, hitTarget: null };
}

export function stepSpikeStrips(
  hazards: SpikeStripHazard[],
  vehicles: VehicleState[],
  dt: number
): Array<{ hazard: SpikeStripHazard; vehicle: VehicleState; blockedByEsf: boolean }> {
  const hits: Array<{ hazard: SpikeStripHazard; vehicle: VehicleState; blockedByEsf: boolean }> = [];

  for (let i = hazards.length - 1; i >= 0; i--) {
    const h = hazards[i];
    h.ttl -= dt;
    if (h.ttl <= 0) {
      hazards.splice(i, 1);
      continue;
    }

    const rx = Math.cos(h.heading);
    const rz = -Math.sin(h.heading);
    const fx = -Math.sin(h.heading);
    const fz = -Math.cos(h.heading);

    for (const v of vehicles) {
      if (h.triggeredIds.includes(v.id)) continue;
      if (v.airborne && v.y > v.groundY + 0.8) continue;
      const dx = v.x - h.x;
      const dz = v.z - h.z;
      const along = Math.abs(dx * fx + dz * fz);
      const across = Math.abs(dx * rx + dz * rz);
      if (along < 1.8 && across < h.width * 0.52) {
        h.triggeredIds.push(v.id);
        if (v.esfActiveTimer > 0) {
          hits.push({ hazard: h, vehicle: v, blockedByEsf: true });
        } else {
          v.puncturedTimer = 5.5;
          v.hp = Math.max(0, v.hp - 14);
          v.vx *= 0.72;
          v.vz *= 0.72;
          hits.push({ hazard: h, vehicle: v, blockedByEsf: false });
        }
      }
    }
  }
  return hits;
}
