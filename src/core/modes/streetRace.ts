import { ActiveEventHud, ModeResultSummary, RacerAiState, TrackCourse, VehicleState } from '../types';
import { getVehicleSpec } from '../customize';
import { createVehicleState } from '../physics';

export interface StreetRaceState {
  course: TrackCourse;
  racers: RacerAiState[];
  playerWaypoint: number;
  playerLap: number;
  elapsed: number;
  finished: boolean;
  playerPosition: number;
  sideBetRival: string | null;
  sideBetAmount: number;
  result: ModeResultSummary | null;
}

const RIVAL_NAMES = ['Koda V.', 'Mira K.', 'Jules T.', 'Ren S.', 'Nova D.'];
const RIVAL_CARS = ['volta_hatch', 'tundra_wr', 'ironclad_v8', 'ronin_drift', 'corteza_v10'];
const RIVAL_COLORS = ['#00d9f5', '#ff2e93', '#f59e0b', '#10b981', '#a855f7'];

export function createStreetRace(
  course: TrackCourse,
  sideBetRival: string | null = null,
  sideBetAmount = 0,
  rivalCount = 4
): StreetRaceState {
  const wp0 = course.waypoints[0];
  const wp1 = course.waypoints[1] ?? wp0;
  const heading = Math.atan2(-(wp1.x - wp0.x), -(wp1.z - wp0.z));
  const rx = Math.cos(heading);
  const rz = -Math.sin(heading);

  const racers: RacerAiState[] = [];
  for (let i = 0; i < Math.min(5, Math.max(4, rivalCount)); i++) {
    const spec = getVehicleSpec(RIVAL_CARS[i % RIVAL_CARS.length]);
    const row = Math.floor(i / 2);
    const col = i % 2 === 0 ? -1 : 1;
    const x = wp0.x + rx * col * 4.5 + Math.sin(heading) * (8 + row * 9);
    const z = wp0.z + rz * col * 4.5 + Math.cos(heading) * (8 + row * 9);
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
      aggression: 0.9 + i * 0.035,
    });
  }

  return {
    course,
    racers,
    playerWaypoint: 1,
    playerLap: 0,
    elapsed: 0,
    finished: false,
    playerPosition: racers.length + 1,
    sideBetRival,
    sideBetAmount,
    result: null,
  };
}

export function stepStreetRace(state: StreetRaceState, player: VehicleState, dt: number): { checkpointHit: boolean; completed: boolean } {
  if (state.finished) return { checkpointHit: false, completed: true };
  state.elapsed += dt;

  const wps = state.course.waypoints;
  const target = wps[state.playerWaypoint % wps.length];
  const dist = Math.hypot(target.x - player.x, target.z - player.z);
  let checkpointHit = false;

  if (dist < 30) {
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
  for (const r of state.racers) {
    if (r.lap >= state.course.laps && !r.finished) {
      r.finished = true;
      r.finishTime = state.elapsed;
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

export function getStreetRaceHud(state: StreetRaceState): ActiveEventHud {
  return {
    mode: 'streetRace',
    title: state.course.name,
    objective: state.course.isSprint
      ? `Checkpoint ${state.playerWaypoint}/${state.course.waypoints.length}`
      : `Lap ${Math.min(state.course.laps, state.playerLap + 1)}/${state.course.laps}`,
    timerSec: state.elapsed,
    position: state.playerPosition,
    totalRacers: state.racers.length + 1,
    lap: Math.min(state.course.laps, state.playerLap + 1),
    totalLaps: state.course.laps,
    sideBetRival: state.sideBetRival ?? undefined,
    sideBetAmount: state.sideBetAmount || undefined,
  };
}
