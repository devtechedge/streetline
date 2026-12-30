/**
 * Pure 20 Hz fixed-length ring buffer for rolling action replays (zero per-frame allocations).
 */

export const REPLAY_HZ = 20;
export const REPLAY_DT = 1 / REPLAY_HZ;
export const REPLAY_DURATION_SEC = 18;
export const REPLAY_MAX_FRAMES = REPLAY_HZ * REPLAY_DURATION_SEC; // 360 frames
export const REPLAY_MAX_ACTORS = 8;

export interface ReplayActorSample {
  active: boolean;
  kind: 0 | 1 | 2; // 0 = player, 1 = racer, 2 = cop
  x: number;
  y: number;
  z: number;
  heading: number;
  pitch: number;
  roll: number;
  steer: number;
  speed: number;
  drifting: boolean;
  braking: boolean;
  boostTier: 0 | 1 | 2 | 3;
  hpRatio: number;
}

export interface ReplayFrame {
  time: number;
  player: ReplayActorSample;
  actors: ReplayActorSample[];
}

export interface ReplayBuffer {
  frames: ReplayFrame[];
  head: number;
  count: number;
  accumulator: number;
  elapsed: number;
}

function createActorSample(): ReplayActorSample {
  return {
    active: false,
    kind: 0,
    x: 0,
    y: 0,
    z: 0,
    heading: 0,
    pitch: 0,
    roll: 0,
    steer: 0,
    speed: 0,
    drifting: false,
    braking: false,
    boostTier: 0,
    hpRatio: 1,
  };
}

export function createReplayBuffer(): ReplayBuffer {
  const frames: ReplayFrame[] = [];
  for (let i = 0; i < REPLAY_MAX_FRAMES; i++) {
    const actors: ReplayActorSample[] = [];
    for (let j = 0; j < REPLAY_MAX_ACTORS; j++) {
      actors.push(createActorSample());
    }
    frames.push({
      time: 0,
      player: createActorSample(),
      actors,
    });
  }
  return {
    frames,
    head: 0,
    count: 0,
    accumulator: 0,
    elapsed: 0,
  };
}

export function clearReplayBuffer(buf: ReplayBuffer): void {
  buf.head = 0;
  buf.count = 0;
  buf.accumulator = 0;
  buf.elapsed = 0;
}

export function copyActorSample(dst: ReplayActorSample, src: ReplayActorSample): void {
  dst.active = src.active;
  dst.kind = src.kind;
  dst.x = src.x;
  dst.y = src.y;
  dst.z = src.z;
  dst.heading = src.heading;
  dst.pitch = src.pitch;
  dst.roll = src.roll;
  dst.steer = src.steer;
  dst.speed = src.speed;
  dst.drifting = src.drifting;
  dst.braking = src.braking;
  dst.boostTier = src.boostTier;
  dst.hpRatio = src.hpRatio;
}

/**
 * Records a quantized 20 Hz frame when accumulated dt reaches REPLAY_DT.
 * Uses pre-allocated frame slots so runtime GC allocation stays zero.
 */
export function stepReplayRecorder(
  buf: ReplayBuffer,
  dt: number,
  fillFrame: (slot: ReplayFrame) => void
): boolean {
  buf.elapsed += dt;
  buf.accumulator += dt;
  if (buf.accumulator < REPLAY_DT) return false;
  buf.accumulator -= REPLAY_DT;

  const slot = buf.frames[buf.head];
  slot.time = buf.elapsed;
  for (let i = 0; i < REPLAY_MAX_ACTORS; i++) {
    slot.actors[i].active = false;
  }
  fillFrame(slot);

  buf.head = (buf.head + 1) % REPLAY_MAX_FRAMES;
  if (buf.count < REPLAY_MAX_FRAMES) buf.count++;
  return true;
}

export function getReplayDuration(buf: ReplayBuffer): number {
  if (buf.count < 2) return 0;
  return (buf.count - 1) * REPLAY_DT;
}

function getOrderedFrame(buf: ReplayBuffer, indexFromOldest: number): ReplayFrame {
  const clamped = Math.max(0, Math.min(buf.count - 1, indexFromOldest));
  const start = (buf.head - buf.count + REPLAY_MAX_FRAMES) % REPLAY_MAX_FRAMES;
  return buf.frames[(start + clamped) % REPLAY_MAX_FRAMES];
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

function interpActor(out: ReplayActorSample, a: ReplayActorSample, b: ReplayActorSample, t: number): void {
  out.active = a.active;
  out.kind = a.kind;
  out.x = a.x + (b.x - a.x) * t;
  out.y = a.y + (b.y - a.y) * t;
  out.z = a.z + (b.z - a.z) * t;
  out.heading = lerpAngle(a.heading, b.heading, t);
  out.pitch = a.pitch + (b.pitch - a.pitch) * t;
  out.roll = a.roll + (b.roll - a.roll) * t;
  out.steer = a.steer + (b.steer - a.steer) * t;
  out.speed = a.speed + (b.speed - a.speed) * t;
  out.drifting = t < 0.5 ? a.drifting : b.drifting;
  out.braking = t < 0.5 ? a.braking : b.braking;
  out.boostTier = t < 0.5 ? a.boostTier : b.boostTier;
  out.hpRatio = a.hpRatio + (b.hpRatio - a.hpRatio) * t;
}

/**
 * Samples an interpolated frame at normalized playback position `norm` (0 = oldest, 1 = newest).
 * Writes into caller-supplied `out` to avoid allocations during playback.
 */
export function sampleReplayAt(buf: ReplayBuffer, norm: number, out: ReplayFrame): boolean {
  if (buf.count === 0) return false;
  if (buf.count === 1) {
    const f = getOrderedFrame(buf, 0);
    out.time = f.time;
    copyActorSample(out.player, f.player);
    for (let i = 0; i < REPLAY_MAX_ACTORS; i++) copyActorSample(out.actors[i], f.actors[i]);
    return true;
  }
  const fIdx = Math.max(0, Math.min(1, norm)) * (buf.count - 1);
  const i0 = Math.floor(fIdx);
  const i1 = Math.min(buf.count - 1, i0 + 1);
  const t = fIdx - i0;
  const f0 = getOrderedFrame(buf, i0);
  const f1 = getOrderedFrame(buf, i1);
  out.time = f0.time + (f1.time - f0.time) * t;
  interpActor(out.player, f0.player, f1.player, t);
  for (let i = 0; i < REPLAY_MAX_ACTORS; i++) {
    if (f0.actors[i].active && f1.actors[i].active && f0.actors[i].kind === f1.actors[i].kind) {
      interpActor(out.actors[i], f0.actors[i], f1.actors[i], t);
    } else {
      copyActorSample(out.actors[i], f0.actors[i]);
    }
  }
  return true;
}
