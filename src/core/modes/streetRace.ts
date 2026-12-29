import { ActiveEventHud, ModeResultSummary, RacerAiState, TrackCourse, VehicleState } from '../types';
import { getVehicleSpec } from '../customize';
import { createVehicleState } from '../physics';

export interface StreetRaceState {
  course: TrackCourse;
  racers: RacerAiState[];
  playerWaypoint: number;
  playerLap: number;
  elapsed: number;
  countdownTimer: number;
  finished: boolean;
  playerPosition: number;
  sideBetRival: string | null;
  sideBetAmount: number;
  result: ModeResultSummary | null;
}

const RIVAL_NAMES = ['Koda V.', 'Mira K.', 'Jules T.', 'Ren S.', 'Nova D.'];
const RIVAL_CARS = ['volta_hatch', 'tundra_wr', 'ironclad_v8', 'ronin_drift', 'corteza_v10'];
const RIVAL_COLORS = ['#00d9f5', '#ff2e93', '#f59e0b', '#10b981', '#a855f7'];

/**
 * Bounded, subtle rubber-banding multiplier so street races stay tense without teleporting.
 * Returns < 1 when the rival is far ahead of the player, > 1 when far behind.
 */
export function computeRubberBandFactor(playerProgress: number, rivalProgress: number): number {
  const delta = playerProgress - rivalProgress;
  // delta > 0 means player leads -> rival gets gentle catch-up boost; delta < 0 -> rival eases slightly
  const raw = 1 + Math.max(-0.85, Math.min(0.95, delta * 0.045)) * 0.095;
  return Math.max(0.92, Math.min(1.09, raw));
}

export function createStreetRace(
  course: TrackCourse,
  sideBetRival: string | null = null,
  sideBetAmount = 0,
  rivalCount = 4
): StreetRaceState {
  const wp0 = course.waypoints[0];
  const wp1 = course.waypoints[1] ?? wp0;
  const heading = Math.atan2(-(wp1.x - wp0.x), -(wp1.z - wp0.z));
  const fx = -Math.sin(heading);
  const fz = -Math.cos(heading);
  const rx = Math.cos(heading);
  const rz = -Math.sin(heading);

  const count = Math.min(5, Math.max(4, rivalCount));
  const racers: RacerAiState[] = [];
  // Proper staggered 2x2 F1/street starting grid ahead of player's slot (no rear-ending!)
  for (let i = 0; i < count; i++) {
    const spec = getVehicleSpec(RIVAL_CARS[i % RIVAL_CARS.length]);
    const row = Math.floor(i / 2);
    const col = i % 2 === 0 ? -1 : 1;
    // Place rivals slightly ahead in staggered left/right lanes so player sees the whole pack immediately!
    const forwardOff = 18 - row * 9.5;
    const x = wp0.x + rx * col * 4.4 + fx * forwardOff;
    const z = wp0.z + rz * col * 4.4 + fz * forwardOff;
    racers.push({
      id: `rival_${i}`,
      name: RIVAL_NAMES[i % RIVAL_NAMES.length],
      vehicle: createVehicleState(`rival_${i}`, spec, x, z, heading, 0),
      color: RIVAL_COLORS[i % RIVAL_COLORS.length],
      accentColor: '#111418',
      targetWaypoint: 1,
      lap: 0,
      progress: 0,
      finished: false,
      finishTime: 0,
      aggression: 0.88 + i * 0.035,
    });
  }

  return {
    course,
    racers,
    playerWaypoint: 1,
    playerLap: 0,
    elapsed: 0,
    countdownTimer: 2.7,
    finished: false,
    playerPosition: count + 1,
    sideBetRival,
    sideBetAmount,
    result: null,
  };
}

export function stepStreetRace(state: StreetRaceState, player: VehicleState, dt: number): { checkpointHit: boolean; completed: boolean } {
  if (state.finished) return { checkpointHit: false, completed: true };

  // Clean grid countdown before race goes green
  if (state.countdownTimer > 0) {
    state.countdownTimer = Math.max(0, state.countdownTimer - dt);
    player.vx = 0;
    player.vz = 0;
    player.speed = 0;
    for (const r of state.racers) {
      r.vehicle.vx = 0;
      r.vehicle.vz = 0;
      r.vehicle.speed = 0;
    }
    return { checkpointHit: false, completed: false };
  }

  state.elapsed += dt;

  const wps = state.course.waypoints;
  const target = wps[state.playerWaypoint % wps.length];
  const dist = Math.hypot(target.x - player.x, target.z - player.z);
  let checkpointHit = false;

  if (dist < 34) {
    checkpointHit = true;
    state.playerWaypoint++;
    if (state.playerWaypoint >= wps.length) {
      if (state.course.isSprint || state.playerLap + 1 >= state.course.laps) {
        state.finished = true;
      } else {
        state.playerWaypoint = 0;
        state.playerLap++;
      }
    }
  }

  const playerProgress = state.playerLap * wps.length + state.playerWaypoint - dist * 0.001;
  let pos = 1;
  for (let i = 0; i < state.racers.length; i++) {
    const r = state.racers[i];
    const aiDoneSprint = state.course.isSprint && r.finished;
    const aiDoneCircuit = !state.course.isSprint && r.lap >= state.course.laps;
    if ((aiDoneSprint || aiDoneCircuit) && !r.finished) {
      r.finished = true;
      r.finishTime = state.elapsed;
    }
    if (!r.finished) {
      const baseAgg = 0.88 + i * 0.035;
      const targetAgg = Math.max(0.78, Math.min(1.12, baseAgg * computeRubberBandFactor(playerProgress, r.progress)));
      r.aggression += (targetAgg - r.aggression) * Math.min(1, dt * 1.5);
    }
    if (r.progress > playerProgress) pos++;
  }
  state.playerPosition = pos;

  if (state.finished) {
    const won = pos === 1;
    const podiumMult = pos === 1 ? 1.0 : pos === 2 ? 0.65 : pos === 3 ? 0.42 : 0.25;
    let cash = Math.round(state.course.rewardCash * podiumMult);
    let sideBetOutcome: string | undefined;

    if (state.sideBetRival && state.sideBetAmount > 0) {
      if (pos === 1) {
        cash += state.sideBetAmount * 2;
        sideBetOutcome = `Won side-bet vs ${state.sideBetRival} (+$${(state.sideBetAmount * 2).toLocaleString()})`;
      } else {
        sideBetOutcome = `Lost side-bet vs ${state.sideBetRival} (-$${state.sideBetAmount.toLocaleString()})`;
      }
    }

    state.result = {
      mode: 'streetRace',
      title: state.course.name,
      won,
      reason: won ? 'Finished 1st place!' : `Finished ${pos}${pos === 2 ? 'nd' : pos === 3 ? 'rd' : 'th'} place`,
      cashEarned: cash,
      xpEarned: Math.round(state.course.rewardXp * podiumMult),
      heatDelta: state.course.heatBonus * 35,
      timeSec: state.elapsed,
      position: pos,
      totalRacers: state.racers.length + 1,
      sideBetOutcome,
    };
    return { checkpointHit, completed: true };
  }

  return { checkpointHit, completed: false };
}

export function getStreetRaceHud(state: StreetRaceState, player?: VehicleState): ActiveEventHud {
  const wps = state.course.waypoints;
  const nextWp = wps[state.playerWaypoint % wps.length];
  const dist = player && nextWp ? Math.round(Math.hypot(nextWp.x - player.x, nextWp.z - player.z)) : undefined;
  return {
    mode: 'streetRace',
    title: state.course.name,
    objective:
      state.countdownTimer > 0
        ? `LAUNCH IN ${Math.ceil(state.countdownTimer)}...`
        : state.course.isSprint
          ? `Checkpoint ${state.playerWaypoint}/${wps.length}${dist !== undefined ? ` · ${dist}m` : ''}`
          : `Lap ${Math.min(state.course.laps, state.playerLap + 1)}/${state.course.laps}${dist !== undefined ? ` · ${dist}m` : ''}`,
    timerSec: state.elapsed,
    position: state.playerPosition,
    totalRacers: state.racers.length + 1,
    lap: Math.min(state.course.laps, state.playerLap + 1),
    totalLaps: state.course.laps,
    sideBetRival: state.sideBetRival ?? undefined,
    sideBetAmount: state.sideBetAmount || undefined,
    countdownSec: state.countdownTimer,
    routeWaypoints: wps,
    nextWaypointIndex: state.playerWaypoint % wps.length,
    nextCheckpointDist: dist,
    routeIsLoop: !state.course.isSprint,
  };
}
