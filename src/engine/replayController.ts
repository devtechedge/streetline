import {
  ReplayBuffer,
  REPLAY_MAX_ACTORS,
  clearReplayBuffer,
  createReplayBuffer,
  getReplayDuration,
  sampleReplayAt,
  stepReplayRecorder,
} from '../core/replay';
import { CopUnit, RacerAiState, ReplayCameraMode, VehicleState } from '../core/types';
import { StreetlineRenderer } from './renderer';

interface SavedPose {
  x: number;
  y: number;
  z: number;
  heading: number;
  pitch: number;
  roll: number;
  speed: number;
  drifting: boolean;
  steerAngle: number;
}

/**
 * Multi-actor action replay recorder & playback controller (player + up to 7 nearest rivals/cops).
 * Uses pre-allocated frame slots so active driving produces zero heap allocations.
 */
export class ReplayController {
  public readonly buffer: ReplayBuffer = createReplayBuffer();
  public active = false;
  public paused = false;
  public speed = 1.0;
  public progress = 0;
  public cameraMode: ReplayCameraMode = 'chase';
  public letterbox = true;

  private readonly sampleFrame = createReplayBuffer().frames[0];
  private savedPlayer: SavedPose | null = null;
  private savedActors: Array<{ ref: VehicleState; pose: SavedPose }> = [];
  private actorRefs: Array<{ kind: 1 | 2; ref: VehicleState }> = [];
  private tracksideAnchor: { x: number; y: number; z: number } = { x: 0, y: 4, z: 0 };

  public clear(): void {
    clearReplayBuffer(this.buffer);
    this.active = false;
    this.paused = false;
    this.progress = 0;
    this.savedPlayer = null;
    this.savedActors.length = 0;
    this.actorRefs.length = 0;
  }

  public getDuration(): number {
    return getReplayDuration(this.buffer);
  }

  public recordStep(
    dt: number,
    player: VehicleState,
    racers: ReadonlyArray<RacerAiState>,
    cops: ReadonlyArray<CopUnit>
  ): void {
    stepReplayRecorder(this.buffer, dt, (slot) => {
      const p = slot.player;
      p.active = true;
      p.kind = 0;
      p.x = player.x;
      p.y = player.y;
      p.z = player.z;
      p.heading = player.heading;
      p.pitch = player.pitch;
      p.roll = player.roll;
      p.steer = player.steerAngle;
      p.speed = player.speed;
      p.drifting = player.drifting;
      p.braking = (player.brakeHeat ?? 0) > 0.25 || (player.loadTransferLong ?? 0) < -0.3;
      p.boostTier = player.nitrous.burstActiveTier;
      p.hpRatio = player.hp / Math.max(1, player.maxHp);

      // Snapshot up to 7 active rivals/cops deterministically
      let outIdx = 0;
      this.actorRefs.length = 0;
      for (let i = 0; i < racers.length && outIdx < REPLAY_MAX_ACTORS - 1; i++) {
        const rv = racers[i].vehicle;
        const dst = slot.actors[outIdx++];
        dst.active = true;
        dst.kind = 1;
        dst.x = rv.x;
        dst.y = rv.y;
        dst.z = rv.z;
        dst.heading = rv.heading;
        dst.pitch = rv.pitch;
        dst.roll = rv.roll;
        dst.steer = rv.steerAngle;
        dst.speed = rv.speed;
        dst.drifting = rv.drifting;
        dst.braking = (rv.brakeHeat ?? 0) > 0.25;
        dst.boostTier = rv.nitrous.burstActiveTier;
        dst.hpRatio = rv.hp / Math.max(1, rv.maxHp);
        this.actorRefs.push({ kind: 1, ref: rv });
      }
      for (let i = 0; i < cops.length && outIdx < REPLAY_MAX_ACTORS - 1; i++) {
        const cv = cops[i].vehicle;
        const dst = slot.actors[outIdx++];
        dst.active = true;
        dst.kind = 2;
        dst.x = cv.x;
        dst.y = cv.y;
        dst.z = cv.z;
        dst.heading = cv.heading;
        dst.pitch = cv.pitch;
        dst.roll = cv.roll;
        dst.steer = cv.steerAngle;
        dst.speed = cv.speed;
        dst.drifting = cv.drifting;
        dst.braking = (cv.brakeHeat ?? 0) > 0.25;
        dst.boostTier = 0;
        dst.hpRatio = cv.hp / Math.max(1, cv.maxHp);
        this.actorRefs.push({ kind: 2, ref: cv });
      }
    });
  }

  public enter(player: VehicleState, racers: ReadonlyArray<RacerAiState>, cops: ReadonlyArray<CopUnit>): boolean {
    if (this.buffer.count < 10) return false;
    this.active = true;
    this.paused = false;
    this.speed = 1.0;
    this.progress = 0;
    this.savedPlayer = {
      x: player.x,
      y: player.y,
      z: player.z,
      heading: player.heading,
      pitch: player.pitch,
      roll: player.roll,
      speed: player.speed,
      drifting: player.drifting,
      steerAngle: player.steerAngle,
    };
    this.savedActors.length = 0;
    const capture = (v: VehicleState) => {
      this.savedActors.push({
        ref: v,
        pose: {
          x: v.x,
          y: v.y,
          z: v.z,
          heading: v.heading,
          pitch: v.pitch,
          roll: v.roll,
          speed: v.speed,
          drifting: v.drifting,
          steerAngle: v.steerAngle,
        },
      });
    };
    racers.forEach((r) => capture(r.vehicle));
    cops.forEach((c) => capture(c.vehicle));
    this.tracksideAnchor = {
      x: player.x + Math.cos(player.heading) * 14,
      y: Math.max(2.2, player.y + 3.2),
      z: player.z - Math.sin(player.heading) * 14,
    };
    return true;
  }

  public exit(player: VehicleState, renderer: StreetlineRenderer): void {
    this.active = false;
    if (this.savedPlayer) {
      Object.assign(player, this.savedPlayer);
      this.savedPlayer = null;
    }
    for (let i = 0; i < this.savedActors.length; i++) {
      const entry = this.savedActors[i];
      Object.assign(entry.ref, entry.pose);
    }
    this.savedActors.length = 0;
    renderer.snapCameraToNext();
  }

  public step(dt: number, player: VehicleState, racers: ReadonlyArray<RacerAiState>, cops: ReadonlyArray<CopUnit>): void {
    if (!this.active) return;
    if (!this.paused) {
      const dur = Math.max(0.5, this.getDuration());
      this.progress = (this.progress + (dt * this.speed) / dur) % 1;
    }
    if (!sampleReplayAt(this.buffer, this.progress, this.sampleFrame)) return;

    const p = this.sampleFrame.player;
    player.x = p.x;
    player.y = p.y;
    player.z = p.z;
    player.heading = p.heading;
    player.pitch = p.pitch;
    player.roll = p.roll;
    player.steerAngle = p.steer;
    player.speed = p.speed;
    player.drifting = p.drifting;
    player.brakeHeat = p.braking ? 0.65 : 0;

    let rIdx = 0;
    let cIdx = 0;
    for (let i = 0; i < REPLAY_MAX_ACTORS; i++) {
      const a = this.sampleFrame.actors[i];
      if (!a.active) continue;
      const target = a.kind === 1 ? racers[rIdx++]?.vehicle : cops[cIdx++]?.vehicle;
      if (!target) continue;
      target.x = a.x;
      target.y = a.y;
      target.z = a.z;
      target.heading = a.heading;
      target.pitch = a.pitch;
      target.roll = a.roll;
      target.steerAngle = a.steer;
      target.speed = a.speed;
      target.drifting = a.drifting;
      target.brakeHeat = a.braking ? 0.65 : 0;
    }
  }

  public applyCamera(renderer: StreetlineRenderer, player: VehicleState, simTime: number): boolean {
    if (!this.active || this.cameraMode === 'chase' || this.cameraMode === 'hood') return false;
    const cam = renderer.camera;
    if (this.cameraMode === 'heli') {
      const ang = simTime * 0.25 + player.heading;
      cam.position.set(player.x + Math.sin(ang) * 26, player.y + 18, player.z + Math.cos(ang) * 26);
      cam.fov = 52;
      cam.lookAt(player.x, player.y + 1.0, player.z);
      cam.updateProjectionMatrix();
      return true;
    }
    // Trackside fixed crane camera that pans smoothly toward the car
    const dist = Math.hypot(player.x - this.tracksideAnchor.x, player.z - this.tracksideAnchor.z);
    if (dist > 78) {
      this.tracksideAnchor.x = player.x + Math.cos(player.heading) * 14 - Math.sin(player.heading) * 24;
      this.tracksideAnchor.y = Math.max(2.4, player.y + 3.4);
      this.tracksideAnchor.z = player.z - Math.sin(player.heading) * 14 - Math.cos(player.heading) * 24;
    }
    cam.position.set(this.tracksideAnchor.x, this.tracksideAnchor.y, this.tracksideAnchor.z);
    cam.fov = Math.max(28, Math.min(58, 52 - Math.min(22, dist * 0.35)));
    cam.lookAt(player.x, player.y + 0.9, player.z);
    cam.updateProjectionMatrix();
    return true;
  }
}
