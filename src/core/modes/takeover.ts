import { ActiveEventHud, ModeResultSummary, TrackCourse, VehicleState } from '../types';

export interface TakeoverState {
  course: TrackCourse;
  timeRemaining: number;
  elapsed: number;
  score: number;
  pendingPoints: number;
  combo: number;
  comboTimer: number;
  targetScore: number;
  smashes: number;
  bigAirs: number;
  finished: boolean;
  result: ModeResultSummary | null;
}

export function createTakeover(course: TrackCourse): TakeoverState {
  return {
    course,
    timeRemaining: 75,
    elapsed: 0,
    score: 0,
    pendingPoints: 0,
    combo: 1,
    comboTimer: 0,
    targetScore: course.targetScore ?? 12000,
    smashes: 0,
    bigAirs: 0,
    finished: false,
    result: null,
  };
}

export function awardTakeoverPoints(state: TakeoverState, basePoints: number, comboBump = 0): void {
  if (state.finished) return;
  state.pendingPoints += basePoints;
  state.combo = Math.min(10, state.combo + comboBump);
  state.comboTimer = 3.2;
}

export function stepTakeover(
  state: TakeoverState,
  player: VehicleState,
  dt: number
): boolean {
  if (state.finished) return true;
  state.elapsed += dt;
  state.timeRemaining = Math.max(0, state.timeRemaining - dt);

  // Continuous drift points
  if (player.drifting && Math.abs(player.speed) > 9) {
    const rate = 220 + Math.min(350, player.driftAngleDeg * 9);
    awardTakeoverPoints(state, rate * dt, 0);
  }

  // Airborne bonus
  if (player.airborne && player.airTime > 0.25) {
    awardTakeoverPoints(state, 420 * dt, 0);
  }

  if (state.comboTimer > 0) {
    state.comboTimer = Math.max(0, state.comboTimer - dt);
    if (state.comboTimer === 0 && state.pendingPoints > 0) {
      state.score += Math.round(state.pendingPoints * state.combo);
      state.pendingPoints = 0;
      state.combo = 1;
    }
  }

  if (state.timeRemaining <= 0) {
    if (state.pendingPoints > 0) {
      state.score += Math.round(state.pendingPoints * state.combo);
      state.pendingPoints = 0;
    }
    state.finished = true;
    const won = state.score >= state.targetScore;
    const ratio = Math.min(1.5, state.score / Math.max(1, state.targetScore));
    state.result = {
      mode: 'takeover',
      title: state.course.name,
      won,
      reason: won ? `Target shattered with ${state.score.toLocaleString()} pts!` : `Scored ${state.score.toLocaleString()} / ${state.targetScore.toLocaleString()} pts`,
      cashEarned: Math.round(state.course.rewardCash * (won ? Math.max(1, ratio) : 0.35)),
      xpEarned: Math.round(state.course.rewardXp * (won ? 1.1 : 0.4)),
      heatDelta: 30,
      timeSec: state.elapsed,
      score: state.score,
      bestScore: state.targetScore,
    };
    return true;
  }

  return false;
}

export function getTakeoverHud(state: TakeoverState): ActiveEventHud {
  return {
    mode: 'takeover',
    title: state.course.name,
    objective: `Target: ${state.targetScore.toLocaleString()} pts`,
    timerSec: state.timeRemaining,
    score: state.score + Math.round(state.pendingPoints * state.combo),
    combo: state.combo,
    comboTimer: state.comboTimer / 3.2,
  };
}
