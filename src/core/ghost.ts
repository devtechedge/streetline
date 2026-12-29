export const GHOST_SAMPLE_INTERVAL_SEC = 0.1; // 10 Hz compact sampling
export const GHOST_MAX_FRAMES = 900; // Up to 90s of crisp PB ghost playback (~10 KB max)

export interface GhostFrame {
  x: number;
  y: number;
  z: number;
  heading: number;
}

export interface GhostTrack {
  vehicleId: string;
  intervalSec: number;
  timeSec: number;
  frames: GhostFrame[];
}

export interface GhostRecorder {
  vehicleId: string;
  accum: number;
  elapsed: number;
  frames: GhostFrame[];
}

export function createGhostRecorder(vehicleId: string): GhostRecorder {
  return {
    vehicleId,
    accum: 0,
    elapsed: 0,
    frames: [],
  };
}

export function stepGhostRecorder(
  rec: GhostRecorder,
  x: number,
  y: number,
  z: number,
  heading: number,
  dt: number
): void {
  if (rec.frames.length >= GHOST_MAX_FRAMES) {
    rec.elapsed += dt;
    return;
  }
  rec.elapsed += dt;
  rec.accum += dt;
  if (rec.frames.length === 0 || rec.accum >= GHOST_SAMPLE_INTERVAL_SEC) {
    rec.accum = Math.max(0, rec.accum - GHOST_SAMPLE_INTERVAL_SEC);
    rec.frames.push({ x, y, z, heading });
  }
}

export function finalizeGhost(rec: GhostRecorder): GhostTrack | null {
  if (rec.frames.length < 3) return null;
  return {
    vehicleId: rec.vehicleId,
    intervalSec: GHOST_SAMPLE_INTERVAL_SEC,
    timeSec: Number(rec.elapsed.toFixed(2)),
    frames: rec.frames,
  };
}

/**
 * Compact flat-array encoding quantized to decimeters (pos) and milliradians (heading).
 * Format: `G1:<vehicleId>:<timeSec>:<x0,y0,z0,h0,...>`
 */
export function encodeGhost(track: GhostTrack): string {
  const safeId = track.vehicleId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'solara_sc';
  const clamped = track.frames.slice(0, GHOST_MAX_FRAMES);
  const packed: number[] = new Array(clamped.length * 4);
  for (let i = 0; i < clamped.length; i++) {
    const f = clamped[i];
    const base = i * 4;
    packed[base] = Math.round(f.x * 10);
    packed[base + 1] = Math.round(f.y * 10);
    packed[base + 2] = Math.round(f.z * 10);
    packed[base + 3] = Math.round(f.heading * 1000);
  }
  return `G1:${safeId}:${track.timeSec.toFixed(2)}:${packed.join(',')}`;
}

export function decodeGhost(raw: string): GhostTrack | null {
  if (typeof raw !== 'string' || !raw.startsWith('G1:')) return null;
  const parts = raw.split(':');
  if (parts.length !== 4) return null;
  const vehicleId = parts[1] || 'solara_sc';
  const timeSec = Number(parts[2]);
  if (!Number.isFinite(timeSec) || timeSec <= 0) return null;
  const nums = parts[3].length > 0 ? parts[3].split(',').map(Number) : [];
  if (nums.length < 12 || nums.length % 4 !== 0 || nums.length > GHOST_MAX_FRAMES * 4) return null;
  const frames: GhostFrame[] = [];
  for (let i = 0; i < nums.length; i += 4) {
    const x = nums[i];
    const y = nums[i + 1];
    const z = nums[i + 2];
    const h = nums[i + 3];
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z) || !Number.isFinite(h)) {
      return null;
    }
    frames.push({ x: x / 10, y: y / 10, z: z / 10, heading: h / 1000 });
  }
  return {
    vehicleId,
    intervalSec: GHOST_SAMPLE_INTERVAL_SEC,
    timeSec,
    frames,
  };
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = b - a;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

export function sampleGhostAt(track: GhostTrack, timeSec: number): GhostFrame | null {
  const { frames, intervalSec } = track;
  if (frames.length === 0) return null;
  if (timeSec <= 0) return frames[0];
  const fIdx = timeSec / Math.max(0.02, intervalSec);
  const idx0 = Math.floor(fIdx);
  if (idx0 >= frames.length - 1) return frames[frames.length - 1];
  const t = fIdx - idx0;
  const a = frames[idx0];
  const b = frames[idx0 + 1];
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
    heading: lerpAngle(a.heading, b.heading, t),
  };
}
