import { ActiveEventHud, ModeResultSummary, RacerAiState, TrackCourse, VehicleState } from '../types';
import { getVehicleSpec } from '../customize';
import { createVehicleState } from '../physics';

export interface DriftProState {
  course: TrackCourse;
  paceRival: RacerAiState;
  timeRemaining: number;
  elapsed: number;
  score: number;
  pendingPoints: number;
  combo: number;
  comboTimer: number;
  targetScore: number;
  currentWaypoint: number;
  tandemBonusActive: boolean;
  tandemDistance: number;
  finished: boolean;
  result: ModeResultSummary | null;
}

export function createDriftPro(course: TrackCourse): DriftProState {
  const wp0 = course.waypoints[0];
  const wp1 = course.waypoints[1] ?? wp0;
  const heading = Math.atan2(-(wp1.x - wp0.x), -(wp1.z - wp0.z));
  const spec = getVehicleSpec('ronin_drift');
  const paceRival: RacerAiState = {
    id: 'pace_tandem',
    name: 'Tatsu (Pace)',
    vehicle: createVehicleState('pace_tandem', spec, wp0.x + 5, wp0.z - 6, heading, 0),
    color: '#ff2e93',
    accentColor: '#00f0ff',
    targetWaypoint: 1,
    lap: 0,
    progress: 0,
    finished: false,
    finishTime: 0,
    aggression: 0.9,
    isTandemPace: true,
  };

  return {
    course,
    paceRival,
    timeRemaining: 95,
    elapsed: 0,
    score: 0,
    pendingPoints: 0,
    combo: 1,
    comboTimer: 0,
    targetScore: course.targetScore ?? 18000,
    currentWaypoint: 1,
    tandemBonusActive: false,
    tandemDistance: 8,
    finished: false,
    result: null,
  };
}

export function stepDriftPro(state: DriftProState, player: VehicleState, dt: number): boolean {
  if (state.finished) return true;
  state.elapsed += dt;
  state.timeRemaining = Math.max(0, state.timeRemaining - dt);

  const wps = state.course.waypoints;
  const wp = wps[state.currentWaypoint % wps.length];
  if (Math.hypot(wp.x - player.x, wp.z - player.z) < 34) {
    state.currentWaypoint++;
    // Clipping zone bonus if drifting past checkpoint!
    if (player.drifting) {
      state.pendingPoints += 1200;
      state.combo = Math.min(10, state.combo + 1);
      state.comboTimer = 3.8;
    }
  }

  // Tandem distance check against AI pace rival
  const distPace = Math.hypot(
    player.x - state.paceRival.vehicle.x,
    player.z - state.paceRival.vehicle.z
  );
  state.tandemDistance = distPace;
  state.tandemBonusActive = distPace < 34 && player.drifting;

  if (player.drifting && Math.abs(player.speed) > 9) {
    const angleMult = 1 + Math.min(2.5, player.driftAngleDeg / 24);
    const tandemMult = state.tandemBonusActive ? 1.85 : 1.0;
    state.pendingPoints += 360 * angleMult * tandemMult * dt;
    state.comboTimer = 3.4;
    // Gradually climb combo multiplier for sustained slides
    if (player.driftTimer > 1.5 && state.combo < 10) {
      state.combo = Math.min(10, 1 + Math.floor(player.driftTimer / 1.4));
    }
  }

  if (state.comboTimer > 0) {
    state.comboTimer = Math.max(0, state.comboTimer - dt);
    if (state.comboTimer === 0 && state.pendingPoints > 0) {
      state.score += Math.round(state.pendingPoints * state.combo);
      state.pendingPoints = 0;
      state.combo = 1;
    }
  }

  if (state.currentWaypoint >= wps.length || state.timeRemaining <= 0) {
    if (state.pendingPoints > 0) {
      state.score += Math.round(state.pendingPoints * state.combo);
      state.pendingPoints = 0;
    }
    state.finished = true;
    const won = state.score >= state.targetScore;
    state.result = {
      mode: 'driftPro',
      title: state.course.name,
      won,
      reason: won
        ? `Drift Pro Trophy! ${state.score.toLocaleString()} pts`
        : `Scored ${state.score.toLocaleString()} / ${state.targetScore.toLocaleString()} pts`,
      cashEarned: Math.round(state.course.rewardCash * (won ? 1.0 : 0.4)),
      xpEarned: Math.round(state.course.rewardXp * (won ? 1.15 : 0.45)),
      heatDelta: 20,
      timeSec: state.elapsed,
      score: state.score,
      bestScore: state.targetScore,
    };
    return true;
  }

  return false;
}

export function getDriftProHud(state: DriftProState, player?: VehicleState): ActiveEventHud {
  const wps = state.course.waypoints;
  const idx = state.currentWaypoint % wps.length;
  const wp = wps[idx];
  const dist = player && wp ? Math.round(Math.hypot(wp.x - player.x, wp.z - player.z)) : undefined;
  const objective = state.tandemBonusActive
    ? `TANDEM DRIFT BONUS x1.85! (${Math.round(state.tandemDistance)}m)`
    : state.tandemDistance < 50
      ? `TATSU ${Math.round(state.tandemDistance)}m · SLIDE FOR x1.85!`
      : `Target: ${state.targetScore.toLocaleString()} pts`;
  return {
    mode: 'driftPro',
    title: state.course.name,
    objective,
    timerSec: state.timeRemaining,
    score: state.score + Math.round(state.pendingPoints * state.combo),
    combo: state.combo,
    comboTimer: state.comboTimer / 3.4,
    routeWaypoints: wps,
    nextWaypointIndex: idx,
    nextCheckpointDist: dist,
    routeIsLoop: false,
  };
}
