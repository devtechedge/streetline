import { ActiveEventHud, LockupVaultDef, ModeResultSummary, RacerAiState, Vec2, VehicleState } from '../types';
import { getVehicleSpec } from '../customize';
import { createVehicleState } from '../physics';

export interface LockupRuntimeState extends LockupVaultDef {
  opened: boolean;
  claimed: boolean;
}

export interface LockdownState {
  elapsed: number;
  maxTime: number;
  zoneCenter: Vec2;
  zoneRadius: number;
  minZoneRadius: number;
  blackoutActive: boolean;
  lockups: LockupRuntimeState[];
  rivalCrews: RacerAiState[];
  carriedHotRide: string | null;
  lootCash: number;
  extractionActive: boolean;
  extractionRouteIdx: number;
  extractionTruckPos: Vec2;
  extractionTruckHeading: number;
  extractionTimer: number;
  extractionClaimProgress: number; // 0..1
  extractionBlastWarned: boolean;
  finished: boolean;
  result: ModeResultSummary | null;
}

export function createLockdown(lockupDefs: LockupVaultDef[], route: Vec2[]): LockdownState {
  const startPos = route[0] ?? { x: -420, z: -420 };
  const rivalCrews: RacerAiState[] = [
    {
      id: 'crew_alpha',
      name: 'Crew Alpha',
      vehicle: createVehicleState('crew_alpha', getVehicleSpec('ironclad_v8'), 360, -340, 0, 0),
      color: '#ff5f00',
      accentColor: '#111418',
      targetWaypoint: 2,
      lap: 0,
      progress: 0,
      finished: false,
      finishTime: 0,
      aggression: 0.92,
      isRivalCrew: true,
    },
    {
      id: 'crew_beta',
      name: 'Crew Beta',
      vehicle: createVehicleState('crew_beta', getVehicleSpec('tundra_wr'), -360, 320, 0, 0),
      color: '#ff2e93',
      accentColor: '#f5d000',
      targetWaypoint: 5,
      lap: 0,
      progress: 0,
      finished: false,
      finishTime: 0,
      aggression: 0.88,
      isRivalCrew: true,
    },
  ];

  return {
    elapsed: 0,
    maxTime: 240,
    zoneCenter: { x: 0, z: 0 },
    zoneRadius: 1120,
    minZoneRadius: 210,
    blackoutActive: true,
    lockups: lockupDefs.map((l) => ({ ...l, opened: false, claimed: false })),
    rivalCrews,
    carriedHotRide: null,
    lootCash: 10000,
    extractionActive: true,
    extractionRouteIdx: 0,
    extractionTruckPos: { x: startPos.x, z: startPos.z },
    extractionTruckHeading: 0,
    extractionTimer: 72,
    extractionClaimProgress: 0,
    extractionBlastWarned: false,
    finished: false,
    result: null,
  };
}

export interface LockdownStepEvents {
  openedLockup: LockupRuntimeState | null;
  empBlastWarning: boolean;
  empBlastDetonated: boolean;
  extracted: boolean;
  failed: boolean;
  deniedVaultFee: LockupRuntimeState | null;
}

export function stepLockdown(
  state: LockdownState,
  player: VehicleState,
  playerIsBike: boolean,
  playerCashAvailable: number,
  route: Vec2[],
  dt: number
): LockdownStepEvents {
  const ev: LockdownStepEvents = {
    openedLockup: null,
    empBlastWarning: false,
    empBlastDetonated: false,
    extracted: false,
    failed: false,
    deniedVaultFee: null,
  };
  if (state.finished) return ev;

  state.elapsed += dt;
  // Shrink the EMP Lockdown Zone steadily across Bayshore
  const shrinkRate = (1120 - state.minZoneRadius) / state.maxTime;
  state.zoneRadius = Math.max(state.minZoneRadius, 1120 - state.elapsed * shrinkRate);
  state.blackoutActive = true;

  // Player EMP Zone tick damage (Superbike Apex-R1000 is strongly resistant!)
  const distFromCenter = Math.hypot(player.x - state.zoneCenter.x, player.z - state.zoneCenter.z);
  if (distFromCenter > state.zoneRadius) {
    const empDmgRate = playerIsBike ? 1.8 : 7.2;
    player.hp = Math.max(0, player.hp - empDmgRate * dt);
    player.empGlitch = Math.max(player.empGlitch, playerIsBike ? 0.25 : 0.72);
  }

  // Check Lockup vaults (3 free bike-accessible, others need fee unless bike)
  for (const lockup of state.lockups) {
    if (lockup.claimed) continue;
    const d = Math.hypot(player.x - lockup.x, player.z - lockup.z);
    if (d < lockup.radius) {
      const canOpenFree = playerIsBike && lockup.bikeFreeEntry;
      if (canOpenFree || playerCashAvailable >= lockup.entryFee || lockup.opened) {
        lockup.opened = true;
        lockup.claimed = true;
        state.carriedHotRide = lockup.hotRideId;
        state.lootCash += canOpenFree ? 22000 : 14000;
        ev.openedLockup = lockup;
      } else {
        ev.deniedVaultFee = lockup;
      }
    }
    // Rival AI crews can also snatch unopened lockups
    for (const crew of state.rivalCrews) {
      const cd = Math.hypot(crew.vehicle.x - lockup.x, crew.vehicle.z - lockup.z);
      if (cd < lockup.radius + 4 && !lockup.claimed) {
        lockup.opened = true;
        lockup.claimed = true;
        crew.hasHotRideLoot = true;
        crew.hotRideId = lockup.hotRideId;
      }
    }
  }

  // Live Extraction Truck driving around route
  if (route.length > 1) {
    const target = route[state.extractionRouteIdx % route.length];
    const dx = target.x - state.extractionTruckPos.x;
    const dz = target.z - state.extractionTruckPos.z;
    const dist = Math.hypot(dx, dz);
    const truckSpeed = 20;
    if (dist < 14) {
      state.extractionRouteIdx = (state.extractionRouteIdx + 1) % route.length;
    } else {
      state.extractionTruckPos.x += (dx / dist) * truckSpeed * dt;
      state.extractionTruckPos.z += (dz / dist) * truckSpeed * dt;
      state.extractionTruckHeading = Math.atan2(-dx, -dz);
    }
  }

  // Extraction truck timer & player claim bay
  state.extractionTimer -= dt;
  const distTruck = Math.hypot(
    player.x - state.extractionTruckPos.x,
    player.z - state.extractionTruckPos.z
  );
  if (distTruck < 20) {
    state.extractionClaimProgress = Math.min(1, state.extractionClaimProgress + dt * 0.42);
    if (state.extractionClaimProgress >= 1) {
      state.finished = true;
      ev.extracted = true;
      const spec = state.carriedHotRide ? getVehicleSpec(state.carriedHotRide) : null;
      state.result = {
        mode: 'lockdown',
        title: 'Lockdown Extraction',
        won: true,
        reason: spec
          ? `Extracted with Hot Ride: ${spec.name}!`
          : 'Extracted safely ahead of the EMP surge!',
        cashEarned: state.lootCash + 25000,
        xpEarned: 950,
        heatDelta: 0,
        timeSec: state.elapsed,
        extractedRideId: state.carriedHotRide ?? undefined,
      };
      return ev;
    }
  } else {
    state.extractionClaimProgress = Math.max(0, state.extractionClaimProgress - dt * 0.15);
  }

  // Warn player 12s before the extraction truck EMP blast surges
  if (state.extractionTimer <= 12 && state.extractionTimer > 0 && !state.extractionBlastWarned) {
    state.extractionBlastWarned = true;
    ev.empBlastWarning = true;
  }

  // Lethal EMP blast when truck departs!
  if (state.extractionTimer <= 0) {
    ev.empBlastDetonated = true;
    if (distTruck < 95) {
      player.hp = Math.max(0, player.hp - (playerIsBike ? 22 : 55));
      player.empGlitch = 1.0;
    }
    state.extractionTimer = 68;
    state.extractionClaimProgress = 0;
    state.extractionBlastWarned = false;
  }

  if (player.hp <= 0 || state.elapsed >= state.maxTime) {
    state.finished = true;
    ev.failed = true;
    state.result = {
      mode: 'lockdown',
      title: 'Lockdown Extraction',
      won: false,
      reason: player.hp <= 0 ? 'Wrecked inside EMP Lockdown! Session loot lost.' : 'Lockdown window collapsed!',
      cashEarned: 0,
      xpEarned: 180,
      heatDelta: 0,
      timeSec: state.elapsed,
    };
  }

  return ev;
}

function bearingLabel(dx: number, dz: number): string {
  const deg = (Math.atan2(dx, -dz) * 180) / Math.PI;
  const norm = (deg + 360) % 360;
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round(norm / 45) % 8];
}

export function getLockdownHud(state: LockdownState, player?: VehicleState): ActiveEventHud {
  let navHint = '';
  if (player) {
    if (state.carriedHotRide) {
      const dx = state.extractionTruckPos.x - player.x;
      const dz = state.extractionTruckPos.z - player.z;
      navHint = ` · TRUCK ${Math.round(Math.hypot(dx, dz))}m ${bearingLabel(dx, dz)}`;
    } else {
      let bestDist = Infinity;
      let bestDx = 0;
      let bestDz = 0;
      for (const l of state.lockups) {
        if (l.claimed) continue;
        const dx = l.x - player.x;
        const dz = l.z - player.z;
        const d = Math.hypot(dx, dz);
        if (d < bestDist) {
          bestDist = d;
          bestDx = dx;
          bestDz = dz;
        }
      }
      if (Number.isFinite(bestDist)) {
        navHint = ` · VAULT ${Math.round(bestDist)}m ${bearingLabel(bestDx, bestDz)}`;
      }
    }
  }
  const baseTarget = state.carriedHotRide
    ? 'CLAIM EXTRACTION TRUCK!'
    : 'RAID LOCKUP VAULT FOR HOT RIDE';
  const empAlert = state.extractionBlastWarned
    ? `EMP BLAST IN ${Math.ceil(state.extractionTimer)}s!`
    : `EMP ${Math.ceil(state.extractionTimer)}s`;
  return {
    mode: 'lockdown',
    title: 'Lockdown Extraction',
    objective: `${baseTarget}${navHint} · ${empAlert}`,
    timerSec: Math.max(0, state.maxTime - state.elapsed),
    lockdownZoneRadius: state.zoneRadius,
    lockdownZoneCenter: state.zoneCenter,
    lockdownBlackout: state.blackoutActive,
    extractionActive: state.extractionActive,
    extractionTimer: state.extractionTimer,
    extractionClaimProgress: state.extractionClaimProgress,
    extractionTruckPos: state.extractionTruckPos,
    carriedHotRide: state.carriedHotRide,
    lockups: state.lockups.map((l) => ({
      id: l.id,
      name: l.name,
      x: l.x,
      z: l.z,
      hotRideId: l.hotRideId,
      entryFee: l.entryFee,
      bikeFreeEntry: l.bikeFreeEntry,
      opened: l.opened,
      claimed: l.claimed,
    })),
  };
}
