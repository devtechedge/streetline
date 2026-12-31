import { GhostTrack } from './ghost';
import { WorldActivity } from './types';
import { BayshoreWorld, computeActivityStars } from './world';

export interface DriftZoneTrackerState {
  activeId: string | null;
  activeLabel: string;
  score: number;
  timeInZone: number;
  exitGraceTimer: number;
}

export interface DriftZoneResult {
  completed: boolean;
  activity: WorldActivity | null;
  score: number;
  stars: 0 | 1 | 2 | 3;
}

export function createDriftZoneTracker(): DriftZoneTrackerState {
  return {
    activeId: null,
    activeLabel: '',
    score: 0,
    timeInZone: 0,
    exitGraceTimer: 0,
  };
}

/**
 * Pure Drift Zone scoring accumulator across Bayshore's 8 drift zones.
 * Awards points for sustained drift angle × speed inside the zone radius,
 * finalizing cleanly after leaving the zone for `0.65s`.
 */
export function stepDriftZoneActivity(
  tracker: DriftZoneTrackerState,
  activities: ReadonlyArray<WorldActivity>,
  px: number,
  pz: number,
  speedMps: number,
  driftAngleDeg: number,
  drifting: boolean,
  dt: number
): DriftZoneResult {
  let insideZone: WorldActivity | null = null;
  for (let i = 0; i < activities.length; i++) {
    const act = activities[i];
    if (act.kind !== 'driftZone') continue;
    const d = Math.hypot(act.x - px, act.z - pz);
    if (d <= act.radius + 14) {
      insideZone = act;
      break;
    }
  }

  if (insideZone) {
    if (tracker.activeId !== insideZone.id) {
      tracker.activeId = insideZone.id;
      tracker.activeLabel = insideZone.label;
      tracker.score = 0;
      tracker.timeInZone = 0;
    }
    tracker.exitGraceTimer = 0.65;
    tracker.timeInZone += dt;
    const absSpeed = Math.abs(speedMps);
    const absAngle = Math.abs(driftAngleDeg);
    if (absSpeed > 7 && (drifting || absAngle >= 9)) {
      const rate = (Math.min(55, absAngle) * 18 + Math.min(60, absSpeed) * 9) * (drifting ? 1.35 : 0.85);
      tracker.score += rate * dt;
    }
    return { completed: false, activity: insideZone, score: Math.round(tracker.score), stars: 0 };
  }

  if (tracker.activeId) {
    tracker.exitGraceTimer -= dt;
    if (tracker.exitGraceTimer <= 0) {
      const finishedAct = activities.find((a) => a.id === tracker.activeId) ?? null;
      const finalScore = Math.round(tracker.score);
      const stars = finishedAct && finalScore >= 250 ? computeActivityStars(finishedAct, finalScore) : 0;
      tracker.activeId = null;
      tracker.activeLabel = '';
      tracker.score = 0;
      tracker.timeInZone = 0;
      tracker.exitGraceTimer = 0;
      if (finishedAct && finalScore >= 250) {
        return { completed: true, activity: finishedAct, score: finalScore, stars };
      }
    } else {
      const act = activities.find((a) => a.id === tracker.activeId) ?? null;
      return { completed: false, activity: act, score: Math.round(tracker.score), stars: 0 };
    }
  }

  return { completed: false, activity: null, score: 0, stars: 0 };
}

/**
 * Finds the closest sample along a PB/imported ghost track near the player's current elapsed
 * window and returns split delta in seconds (negative = player ahead, positive = player behind).
 */
export function computeSplitDeltaSec(
  track: GhostTrack | null,
  elapsedSec: number,
  playerX: number,
  playerZ: number
): number | null {
  if (!track || track.frames.length < 4 || elapsedSec < 0.8) return null;
  const interval = Math.max(0.02, track.intervalSec);
  const estIdx = Math.max(0, Math.min(track.frames.length - 1, Math.round(elapsedSec / interval)));
  const searchRadius = Math.max(25, Math.min(180, Math.round(track.frames.length * 0.25)));
  const lo = Math.max(0, estIdx - searchRadius);
  const hi = Math.min(track.frames.length - 1, estIdx + searchRadius);

  let bestIdx = estIdx;
  let bestDistSq = Infinity;
  for (let i = lo; i <= hi; i++) {
    const f = track.frames[i];
    const dx = f.x - playerX;
    const dz = f.z - playerZ;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestIdx = i;
    }
  }

  // Only emit split when near the ghost's path so off-track freeroam never misleads
  if (bestDistSq > 65 * 65) return null;
  const ghostTimeAtPos = bestIdx * interval;
  const delta = elapsedSec - ghostTimeAtPos;
  return Math.max(-99, Math.min(99, Number(delta.toFixed(2))));
}

export interface CopRankPerks {
  rank: number;
  empCooldownMult: number;
  spikeCooldownMult: number;
  badge: string;
}

export function getCopRankPerks(rank: number): CopRankPerks {
  const r = Math.max(1, Math.floor(rank));
  if (r >= 8) {
    return { rank: r, empCooldownMult: 0.72, spikeCooldownMult: 0.74, badge: 'COMMANDER' };
  }
  if (r >= 5) {
    return { rank: r, empCooldownMult: 0.82, spikeCooldownMult: 0.84, badge: 'CAPTAIN' };
  }
  if (r >= 3) {
    return { rank: r, empCooldownMult: 0.9, spikeCooldownMult: 0.92, badge: 'SERGEANT' };
  }
  return { rank: r, empCooldownMult: 1, spikeCooldownMult: 1, badge: 'PATROL' };
}

/**
 * Safely snaps any fast-travel destination onto the nearest unobstructed Bayshore road lane,
 * aligned along the road's forward heading.
 */
export function findFastTravelPose(
  world: BayshoreWorld,
  targetX: number,
  targetZ: number
): { x: number; y: number; z: number; heading: number } {
  let bestDistSq = Infinity;
  let bestX = 4.4;
  let bestY = 0;
  let bestZ = 42;
  let bestHeading = 0;

  for (let i = 0; i < world.roads.length; i++) {
    const seg = world.roads[i];
    const vx = seg.x2 - seg.x1;
    const vz = seg.z2 - seg.z1;
    const lenSq = vx * vx + vz * vz;
    if (lenSq < 1) continue;
    const t = Math.max(0.05, Math.min(0.95, ((targetX - seg.x1) * vx + (targetZ - seg.z1) * vz) / lenSq));
    const px = seg.x1 + vx * t;
    const pz = seg.z1 + vz * t;
    const py = seg.y1 + (seg.y2 - seg.y1) * t;
    const dx = targetX - px;
    const dz = targetZ - pz;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      const len = Math.sqrt(lenSq);
      const nx = vx / len;
      const nz = vz / len;
      // Offset gently into the right lane (+4.2m perpendicular)
      bestX = px + nz * 3.8;
      bestZ = pz - nx * 3.8;
      bestY = py;
      bestHeading = Math.atan2(-nx, -nz);
    }
  }

  return { x: bestX, y: bestY, z: bestZ, heading: bestHeading };
}
