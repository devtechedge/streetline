import { ActiveEventHud, ModeResultSummary, TrackCourse, VehicleState } from '../types';

export interface LinkupState {
  course: TrackCourse;
  round: 1 | 2 | 3;
  maxRounds: 3;
  roundTarget: number;
  roundProgress: number;
  momentumStreak: number;
  momentumTimer: number;
  timeRemaining: number;
  elapsed: number;
  finished: boolean;
  result: ModeResultSummary | null;
}

export function createLinkup(course: TrackCourse): LinkupState {
  return {
    course,
    round: 1,
    maxRounds: 3,
    roundTarget: 4, // Round 1: Smash 4 destructibles
    roundProgress: 0,
    momentumStreak: 0,
    momentumTimer: 0,
    timeRemaining: 50,
    elapsed: 0,
    finished: false,
    result: null,
  };
}

export function recordLinkupSmash(state: LinkupState): void {
  if (state.finished || state.round !== 1) return;
  state.momentumStreak = Math.min(5, state.momentumStreak + 1);
  state.momentumTimer = 6.0;
  state.roundProgress = Math.min(state.roundTarget, state.roundProgress + 1);
}

export function recordLinkupJump(state: LinkupState, airTimeSec: number): void {
  if (state.finished || state.round !== 2) return;
  state.momentumStreak = Math.min(5, state.momentumStreak + 1);
  state.momentumTimer = 6.0;
  const mult = 1 + state.momentumStreak * 0.1;
  state.roundProgress = Math.min(state.roundTarget, state.roundProgress + Math.round(airTimeSec * 45 * mult));
}

export function stepLinkup(state: LinkupState, player: VehicleState, dt: number): { roundCleared: boolean; completed: boolean } {
  if (state.finished) return { roundCleared: false, completed: true };
  state.elapsed += dt;
  state.timeRemaining = Math.max(0, state.timeRemaining - dt);
  if (state.momentumTimer > 0) {
    state.momentumTimer = Math.max(0, state.momentumTimer - dt);
    if (state.momentumTimer === 0) state.momentumStreak = 0;
  }

  if (state.round === 3) {
    const mult = 1 + state.momentumStreak * 0.1;
    if (player.drifting && Math.abs(player.speed) > 9) {
      state.roundProgress = Math.min(state.roundTarget, state.roundProgress + 280 * mult * dt);
      state.momentumTimer = 4.0;
    }
    if (Math.abs(player.speed) > 54) {
      state.roundProgress = Math.min(state.roundTarget, state.roundProgress + 180 * mult * dt);
    }
  }

  let roundCleared = false;
  if (state.roundProgress >= state.roundTarget) {
    roundCleared = true;
    if (state.round < 3) {
      state.round = (state.round + 1) as 1 | 2 | 3;
      state.roundProgress = 0;
      state.timeRemaining = 50;
      state.roundTarget = state.round === 2 ? 100 : 2600;
    } else {
      state.finished = true;
      state.result = {
        mode: 'linkup',
        title: state.course.name,
        won: true,
        reason: 'All 3 Linkup rounds dominated! Heat 5!',
        cashEarned: state.course.rewardCash,
        xpEarned: state.course.rewardXp,
        heatDelta: 120,
        timeSec: state.elapsed,
      };
      return { roundCleared, completed: true };
    }
  }

  if (state.timeRemaining <= 0) {
    state.finished = true;
    state.result = {
      mode: 'linkup',
      title: state.course.name,
      won: false,
      reason: `Round ${state.round} timed out`,
      cashEarned: Math.round(state.course.rewardCash * ((state.round - 1) * 0.28)),
      xpEarned: Math.round(state.course.rewardXp * 0.35),
      heatDelta: 65,
      timeSec: state.elapsed,
    };
    return { roundCleared, completed: true };
  }

  return { roundCleared, completed: false };
}

export function getLinkupHud(state: LinkupState): ActiveEventHud {
  const streakBadge = state.momentumStreak >= 2 ? ` · x${(1 + state.momentumStreak * 0.1).toFixed(1)}` : '';
  const objective =
    state.round === 1
      ? `ROUND 1: SMASH PROPS (${Math.floor(state.roundProgress)}/${state.roundTarget})${streakBadge}`
      : state.round === 2
        ? `ROUND 2: BIG AIR METERS (${Math.floor(state.roundProgress)}/${state.roundTarget}m)${streakBadge}`
        : `ROUND 3: DRIFT / SPEED (${Math.floor(state.roundProgress)}/${state.roundTarget})${streakBadge}`;
  return {
    mode: 'linkup',
    title: state.course.name,
    objective,
    timerSec: state.timeRemaining,
    round: state.round,
    maxRounds: state.maxRounds,
    roundTarget: state.roundTarget,
    roundProgress: state.roundProgress,
  };
}
