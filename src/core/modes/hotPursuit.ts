import { ActiveEventHud, HotPursuitRole, ModeResultSummary, RacerAiState, TrackCourse, VehicleState } from '../types';
import { getVehicleSpec } from '../customize';
import { createVehicleState } from '../physics';

export interface HotPursuitState {
  course: TrackCourse;
  role: HotPursuitRole;
  racers: RacerAiState[];
  playerWaypoint: number;
  elapsed: number;
  timeRemaining: number;
  takedowns: number;
  finished: boolean;
  result: ModeResultSummary | null;
}

const FLEEING_NAMES = ['Vex', 'Sable', 'Cipher'];
const FLEEING_CARS = ['ronin_drift', 'corteza_v10', 'phantom_x05'];

export function createHotPursuit(course: TrackCourse, role: HotPursuitRole): HotPursuitState {
  const wp0 = course.waypoints[0];
  const wp1 = course.waypoints[1] ?? wp0;
  const heading = Math.atan2(-(wp1.x - wp0.x), -(wp1.z - wp0.z));
  const rx = Math.cos(heading);
  const rz = -Math.sin(heading);

  const racers: RacerAiState[] = [];
  if (role === 'cop') {
    for (let i = 0; i < 3; i++) {
      const spec = getVehicleSpec(FLEEING_CARS[i % FLEEING_CARS.length]);
      const x = wp0.x + rx * (i - 1) * 5.2 - Math.sin(heading) * (32 + i * 14);
      const z = wp0.z + rz * (i - 1) * 5.2 - Math.cos(heading) * (32 + i * 14);
      racers.push({
        id: `suspect_${i}`,
        name: FLEEING_NAMES[i],
        vehicle: createVehicleState(`suspect_${i}`, spec, x, z, heading, 0),
        color: i === 2 ? '#e5e7eb' : '#ff2e93',
        accentColor: '#00f0ff',
        targetWaypoint: 1,
        lap: 0,
        progress: 0,
        finished: false,
        finishTime: 0,
        aggression: 0.94 + i * 0.03,
      });
    }
  }

  return {
    course,
    role,
    racers,
    playerWaypoint: 1,
    elapsed: 0,
    timeRemaining: 140,
    takedowns: 0,
    finished: false,
    result: null,
  };
}

export function stepHotPursuit(
  state: HotPursuitState,
  player: VehicleState,
  dt: number
): { checkpointHit: boolean; completed: boolean } {
  if (state.finished) return { checkpointHit: false, completed: true };
  state.elapsed += dt;
  state.timeRemaining = Math.max(0, state.timeRemaining - dt);
  let checkpointHit = false;

  if (state.role === 'racer') {
    const wps = state.course.waypoints;
    const wp = wps[state.playerWaypoint % wps.length];
    if (Math.hypot(wp.x - player.x, wp.z - player.z) < 34) {
      checkpointHit = true;
      state.playerWaypoint++;
      if (state.playerWaypoint >= wps.length) {
        state.finished = true;
        state.result = {
          mode: 'hotPursuit',
          title: 'Hot Pursuit · Racer',
          won: true,
          reason: 'Outran the BPD Interceptor task force!',
          cashEarned: state.course.rewardCash,
          xpEarned: state.course.rewardXp,
          heatDelta: 90,
          timeSec: state.elapsed,
        };
        return { checkpointHit, completed: true };
      }
    }
    if (player.hp <= 0 || state.timeRemaining <= 0) {
      state.finished = true;
      state.result = {
        mode: 'hotPursuit',
        title: 'Hot Pursuit · Racer',
        won: false,
        reason: player.hp <= 0 ? 'Vehicle wrecked by Interceptors!' : 'Time expired before finish',
        cashEarned: 4500,
        xpEarned: 180,
        heatDelta: 45,
        timeSec: state.elapsed,
      };
      return { checkpointHit, completed: true };
    }
  } else {
    // Cop Interceptor Role: wreck or pin fleeing suspects!
    let remaining = 0;
    for (const s of state.racers) {
      if (s.finished) continue;
      if (s.vehicle.hp <= 0) {
        s.finished = true;
        state.takedowns++;
        continue;
      }
      remaining++;
      const d = Math.hypot(s.vehicle.x - player.x, s.vehicle.z - player.z);
      if (d < 9.5 && Math.abs(player.speed) > 10) {
        const relSpeed = Math.hypot(player.vx - s.vehicle.vx, player.vz - s.vehicle.vz);
        s.vehicle.hp = Math.max(0, s.vehicle.hp - (20 + Math.min(28, relSpeed * 0.65)) * dt);
      }
    }
    if (remaining === 0) {
      state.finished = true;
      state.result = {
        mode: 'hotPursuit',
        title: 'Hot Pursuit · Interceptor',
        won: true,
        reason: `All ${state.takedowns} racers busted!`,
        cashEarned: Math.round(state.course.rewardCash * 1.15),
        xpEarned: state.course.rewardXp,
        heatDelta: 0,
        timeSec: state.elapsed,
      };
      return { checkpointHit, completed: true };
    }
    if (state.timeRemaining <= 0) {
      state.finished = true;
      state.result = {
        mode: 'hotPursuit',
        title: 'Hot Pursuit · Interceptor',
        won: state.takedowns >= 2,
        reason: `Stopped ${state.takedowns}/${state.racers.length} fleeing racers`,
        cashEarned: Math.round(state.course.rewardCash * (state.takedowns / state.racers.length)),
        xpEarned: Math.round(state.course.rewardXp * 0.55),
        heatDelta: 0,
        timeSec: state.elapsed,
      };
      return { checkpointHit, completed: true };
    }
  }

  return { checkpointHit, completed: false };
}

export function getHotPursuitHud(state: HotPursuitState, player?: VehicleState): ActiveEventHud {
  const remaining = state.racers.filter((r) => !r.finished).length;
  const wps = state.course.waypoints;
  const idx = state.playerWaypoint % wps.length;
  const wp = wps[idx];
  const dist = player && wp && state.role === 'racer' ? Math.round(Math.hypot(wp.x - player.x, wp.z - player.z)) : undefined;
  let nearestDist: number | undefined;
  if (state.role === 'cop' && player) {
    let best = Infinity;
    for (const r of state.racers) {
      if (r.finished) continue;
      const d = Math.hypot(r.vehicle.x - player.x, r.vehicle.z - player.z);
      if (d < best) best = d;
    }
    if (Number.isFinite(best)) nearestDist = Math.round(best);
  }
  return {
    mode: 'hotPursuit',
    title: state.role === 'cop' ? 'Hot Pursuit · Cop' : 'Hot Pursuit · Racer',
    objective:
      state.role === 'cop'
        ? `BUST RACERS (${remaining} LEFT${nearestDist !== undefined ? ` · ${nearestDist}m` : ''}) · [1] SPIKE [2] EMP [3] ESF`
        : `FINISH ${state.playerWaypoint}/${wps.length}${dist !== undefined ? ` · ${dist}m` : ''} · EVADE COPS`,
    timerSec: state.timeRemaining,
    role: state.role,
    racersRemaining: remaining,
    routeWaypoints: state.role === 'racer' ? wps : undefined,
    nextWaypointIndex: idx,
    nextCheckpointDist: dist,
    routeIsLoop: false,
  };
}
