import { ActiveEventHud, InputState, ModeResultSummary, TrackCourse, VehicleState } from '../types';

export interface DragRaceState {
  course: TrackCourse;
  phase: 'staging' | 'launch' | 'racing' | 'done';
  stagingTimer: number;
  elapsed: number;
  raceTime: number;
  totalDistance: number; // 402m quarter mile or 805m half mile
  startX: number;
  startZ: number;
  rpm: number;
  launchZone: [number, number];
  gear: number;
  engineHeat: number; // 0..100 overheat risk
  burnoutHeat: number; // 0..1 tire-warm staging grip bonus
  blownShifts: number;
  shiftFeedback: string;
  shiftFeedbackTimer: number;
  rivalProgress: number;
  rivalSpeed: number;
  rivalTime: number;
  reactionGrade?: 'PERFECT' | 'GOOD' | 'WHEELSPIN';
  reactionTimeSec?: number;
  finished: boolean;
  result: ModeResultSummary | null;
}

export function createDragRace(course: TrackCourse): DragRaceState {
  const start = course.waypoints[0];
  const end = course.waypoints[1] ?? { x: start.x, z: start.z - 402 };
  const totalDistance = Math.hypot(end.x - start.x, end.z - start.z);
  return {
    course,
    phase: 'staging',
    stagingTimer: 2.8,
    elapsed: 0,
    raceTime: 0,
    totalDistance,
    startX: start.x,
    startZ: start.z,
    rpm: 0.2,
    launchZone: [0.68, 0.84],
    gear: 1,
    engineHeat: 15,
    burnoutHeat: 0,
    blownShifts: 0,
    shiftFeedback: 'HOLD THROTTLE IN GREEN ZONE',
    shiftFeedbackTimer: 3.0,
    rivalProgress: 0,
    rivalSpeed: 0,
    rivalTime: 0,
    finished: false,
    result: null,
  };
}

export function stepDragRace(
  state: DragRaceState,
  player: VehicleState,
  input: InputState,
  dt: number
): boolean {
  if (state.finished) return true;
  state.elapsed += dt;
  if (state.shiftFeedbackTimer > 0) {
    state.shiftFeedbackTimer = Math.max(0, state.shiftFeedbackTimer - dt);
  }

  if (state.phase === 'staging') {
    // Player revs engine during countdown to hit green launch zone & warm slicks
    if (input.throttle > 0.1) {
      state.rpm = Math.min(1, state.rpm + dt * 0.92 * input.throttle);
      if (state.rpm >= state.launchZone[0] || input.brake > 0.2) {
        state.burnoutHeat = Math.min(1, state.burnoutHeat + dt * 0.55);
      }
    } else {
      state.rpm = Math.max(0.16, state.rpm - dt * 0.65);
      state.burnoutHeat = Math.max(0, state.burnoutHeat - dt * 0.18);
    }
    // Pin player at start line while staging
    player.vx = 0;
    player.vz = 0;
    player.speed = 0;
    player.rpm = state.rpm;
    state.stagingTimer -= dt;
    if (state.stagingTimer <= 0) {
      state.phase = 'racing';
      const inGreen = state.rpm >= state.launchZone[0] && state.rpm <= state.launchZone[1];
      const warmGripBonus = state.burnoutHeat >= 0.45 ? 4.5 : state.burnoutHeat * 4.0;
      if (inGreen) {
        state.reactionGrade = 'PERFECT';
        state.reactionTimeSec = Math.max(0.01, Math.abs(state.rpm - 0.76) * 0.25);
        state.shiftFeedback = state.burnoutHeat >= 0.45
          ? `PERFECT ${state.reactionTimeSec.toFixed(3)}s · HOT SLICKS!`
          : `PERFECT ${state.reactionTimeSec.toFixed(3)}s LAUNCH!`;
        player.vx = -Math.sin(player.heading) * (24 + warmGripBonus);
        player.vz = -Math.cos(player.heading) * (24 + warmGripBonus);
        player.loadTransferLong = 0.95;
        player.nitrous.burstCharge = Math.min(300, player.nitrous.burstCharge + 100);
      } else if (state.rpm > state.launchZone[1]) {
        state.reactionGrade = 'WHEELSPIN';
        state.reactionTimeSec = Math.min(0.45, (state.rpm - state.launchZone[1]) * 0.9 + 0.14);
        state.shiftFeedback = `WHEELSPIN! +${state.reactionTimeSec.toFixed(3)}s`;
        state.engineHeat += 14;
        player.vx = -Math.sin(player.heading) * (10 + warmGripBonus * 0.5);
        player.vz = -Math.cos(player.heading) * (10 + warmGripBonus * 0.5);
        player.loadTransferLong = 0.55;
      } else {
        state.reactionGrade = 'GOOD';
        state.reactionTimeSec = Math.max(0.05, (state.launchZone[0] - state.rpm) * 0.45 + 0.06);
        state.shiftFeedback = `GOOD LAUNCH · ${state.reactionTimeSec.toFixed(3)}s`;
        player.vx = -Math.sin(player.heading) * (15 + warmGripBonus * 0.65);
        player.vz = -Math.cos(player.heading) * (15 + warmGripBonus * 0.65);
        player.loadTransferLong = 0.72;
      }
      state.shiftFeedbackTimer = 1.6;
      state.gear = 1;
    }
    return false;
  }

  state.raceTime += dt;
  const dist = Math.hypot(player.x - state.startX, player.z - state.startZ);

  // Manual upshift bonus via Q/F or ShiftUp key
  const manualShift = input.shiftUpJustPressed;
  const gearTop = 20 + state.gear * 16.5; // Reaches 200+ MPH in 6th gear!
  const speedAbs = Math.abs(player.speed);
  state.rpm = Math.max(0.18, Math.min(1.0, speedAbs / gearTop));

  if (manualShift && state.gear < 6) {
    if (state.rpm >= 0.78 && state.rpm <= 0.94) {
      state.gear++;
      state.shiftFeedback = 'PERFECT SHIFT!';
      state.shiftFeedbackTimer = 1.1;
      const boost = 11.5;
      player.vx += -Math.sin(player.heading) * boost;
      player.vz += -Math.cos(player.heading) * boost;
      player.exhaustPop = 0.25;
      state.engineHeat = Math.max(10, state.engineHeat - 4);
    } else if (state.rpm >= 0.56) {
      state.gear++;
      state.shiftFeedback = 'GOOD SHIFT';
      state.shiftFeedbackTimer = 0.9;
      player.vx += -Math.sin(player.heading) * 5.2;
      player.vz += -Math.cos(player.heading) * 5.2;
    } else {
      state.gear++;
      state.shiftFeedback = 'EARLY SHIFT';
      state.shiftFeedbackTimer = 0.9;
      state.blownShifts++;
      state.engineHeat += 8;
    }
  } else if (state.rpm >= 0.99 && input.throttle > 0.2) {
    // Overheating at redline without shifting!
    state.engineHeat = Math.min(100, state.engineHeat + 22 * dt);
    if (state.engineHeat >= 100 && state.gear < 6) {
      state.gear++;
      state.blownShifts++;
      state.shiftFeedback = 'BLOWN SHIFT · OVERHEAT!';
      state.shiftFeedbackTimer = 1.3;
      player.vx *= 0.82;
      player.vz *= 0.82;
      state.engineHeat = 65;
    }
  } else {
    state.engineHeat = Math.max(10, state.engineHeat - 5 * dt);
  }

  player.gear = state.gear;
  player.rpm = state.rpm;

  // Rival drag pace
  const rivalAccel = state.totalDistance > 600 ? 18.2 : 19.6;
  const rivalTop = state.totalDistance > 600 ? 100 : 90;
  state.rivalSpeed = Math.min(rivalTop, state.rivalSpeed + rivalAccel * dt);
  state.rivalProgress += state.rivalSpeed * dt;
  if (state.rivalProgress >= state.totalDistance && state.rivalTime === 0) {
    state.rivalTime = state.raceTime;
  }

  if (dist >= state.totalDistance) {
    state.finished = true;
    state.phase = 'done';
    const won = state.rivalProgress < state.totalDistance;
    state.result = {
      mode: 'dragRace',
      title: state.course.name,
      won,
      reason: won
        ? `Won in ${state.raceTime.toFixed(2)}s!`
        : `Beat by rival (${state.raceTime.toFixed(2)}s)`,
      cashEarned: Math.round(state.course.rewardCash * (won ? 1.0 : 0.35)),
      xpEarned: Math.round(state.course.rewardXp * (won ? 1.0 : 0.4)),
      heatDelta: 25,
      timeSec: state.raceTime,
      position: won ? 1 : 2,
      totalRacers: 2,
    };
    return true;
  }

  return false;
}

export function getDragRaceHud(state: DragRaceState, player: VehicleState): ActiveEventHud {
  const dist = Math.hypot(player.x - state.startX, player.z - state.startZ);
  const rem = Math.max(0, Math.round(state.totalDistance - dist));
  const treeStage =
    state.stagingTimer > 1.8 ? 'RED' : state.stagingTimer > 0.9 ? 'AMBER' : state.stagingTimer > 0 ? 'SET!' : 'GREEN!';
  const tireLabel = state.burnoutHeat >= 0.45 ? ' · HOT TIRES' : '';
  return {
    mode: 'dragRace',
    title: state.course.name,
    objective:
      state.phase === 'staging'
        ? `${treeStage} · LAUNCH ${Math.max(0, state.stagingTimer).toFixed(1)}s${tireLabel}`
        : `SHIFT [Q / F] IN GREEN · ${rem}m LEFT`,
    timerSec: state.raceTime,
    dragPhase: state.phase,
    dragRpmZone: state.launchZone,
    dragShiftFeedback: state.shiftFeedbackTimer > 0 ? state.shiftFeedback : undefined,
    dragHeat: state.engineHeat,
    dragDistance: Math.min(state.totalDistance, dist),
    dragTotalDistance: state.totalDistance,
    dragElapsed: state.raceTime,
    position: dist >= state.rivalProgress ? 1 : 2,
    totalRacers: 2,
    countdownSec: state.phase === 'staging' ? state.stagingTimer : 0,
    routeWaypoints: state.course.waypoints,
    nextWaypointIndex: 1,
    nextCheckpointDist: rem,
    routeIsLoop: false,
  };
}
