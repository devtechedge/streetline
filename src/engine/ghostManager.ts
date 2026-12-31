import * as THREE from 'three';
import { createDefaultCustomization, getVehicleSpec } from '../core/customize';
import {
  GhostRecorder,
  GhostTrack,
  createGhostRecorder,
  decodeGhost,
  encodeGhost,
  finalizeGhost,
  sampleGhostAt,
  stepGhostRecorder,
} from '../core/ghost';
import { computeSplitDeltaSec } from '../core/activities';
import { ModeResultSummary, SaveDataV1 } from '../core/types';
import { buildVehicleMesh, getSharedVehicleTextures } from './carMesh';
import { disposeObject3D } from './dispose';

export class GhostManager {
  private readonly scene: THREE.Scene;
  private ghostKey: string | null = null;
  private ghostRecorder: GhostRecorder | null = null;
  private playbackGhost: GhostTrack | null = null;
  private ghostMesh: THREE.Group | null = null;
  private holoMat: THREE.MeshBasicMaterial | null = null;
  private lastEncodedCode: string | null = null;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  public getPlaybackTrack(): GhostTrack | null {
    return this.playbackGhost;
  }

  public getLastEncodedCode(): string | null {
    return this.lastEncodedCode;
  }

  public getSplitDeltaSec(elapsedSec: number, px: number, pz: number): number | null {
    if (!this.playbackGhost) return null;
    return computeSplitDeltaSec(this.playbackGhost, elapsedSec, px, pz);
  }

  public setImportedTrack(track: GhostTrack): void {
    this.playbackGhost = track;
    this.rebuildGhostMesh(track);
  }

  public clear(): void {
    this.ghostKey = null;
    this.ghostRecorder = null;
    this.playbackGhost = null;
    this.lastEncodedCode = null;
    if (this.ghostMesh) {
      this.scene.remove(this.ghostMesh);
      disposeObject3D(this.ghostMesh, { skipTextures: getSharedVehicleTextures() });
      this.ghostMesh = null;
    }
    if (this.holoMat) {
      this.holoMat.dispose();
      this.holoMat = null;
    }
  }

  public initForEvent(key: string, save: SaveDataV1): void {
    this.clear();
    this.ghostKey = key;
    this.ghostRecorder = createGhostRecorder(save.selectedVehicleId);

    const raw = save.bestGhosts?.[key];
    const decoded = raw ? decodeGhost(raw) : null;
    this.playbackGhost = decoded;
    if (!decoded) return;
    this.rebuildGhostMesh(decoded);
  }

  private rebuildGhostMesh(decoded: GhostTrack): void {
    if (this.ghostMesh) {
      this.scene.remove(this.ghostMesh);
      disposeObject3D(this.ghostMesh, { skipTextures: getSharedVehicleTextures() });
      this.ghostMesh = null;
    }
    if (this.holoMat) {
      this.holoMat.dispose();
      this.holoMat = null;
    }

    const spec = getVehicleSpec(decoded.vehicleId);
    const cust = createDefaultCustomization(spec);
    const bundle = buildVehicleMesh(spec, cust, { maxAnisotropy: 1 });

    // Strip non-body FX helpers (headlight cones, exhaust flames, brake streaks, shadow decal)
    for (const helper of [
      ...bundle.headlightCones,
      ...bundle.exhaustFlames,
      ...bundle.brakeStreakMeshes,
    ]) {
      helper.visible = false;
      helper.parent?.remove(helper);
    }
    if (bundle.policeGlowMesh) bundle.policeGlowMesh.parent?.remove(bundle.policeGlowMesh);
    if (bundle.esfDome) bundle.esfDome.parent?.remove(bundle.esfDome);

    // Build shared translucent holographic cyan silhouette material
    const holoMat = new THREE.MeshBasicMaterial({
      color: '#00f0ff',
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.FrontSide,
    });
    this.holoMat = holoMat;

    // Dispose original per-instance wrap texture & materials before assigning holographic material
    if (bundle.wrapTexture) {
      bundle.wrapTexture.dispose();
      bundle.wrapTexture = undefined;
    }

    const oldMats = new Set<THREE.Material>();
    bundle.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = false;
        obj.receiveShadow = false;
        const m = obj.material;
        if (Array.isArray(m)) m.forEach((im) => oldMats.add(im));
        else if (m) oldMats.add(m);
        obj.material = holoMat;
      }
    });
    oldMats.forEach((m) => m.dispose());

    bundle.group.visible = false;
    this.scene.add(bundle.group);
    this.ghostMesh = bundle.group;
  }

  public recordAndPlayback(
    elapsedSec: number,
    playerX: number,
    playerY: number,
    playerZ: number,
    playerHeading: number,
    dt: number,
    camPos: THREE.Vector3
  ): void {
    if (this.ghostRecorder) {
      stepGhostRecorder(this.ghostRecorder, playerX, playerY, playerZ, playerHeading, dt);
    }
    if (this.ghostMesh && this.playbackGhost && this.holoMat) {
      const gf = sampleGhostAt(this.playbackGhost, elapsedSec);
      if (gf) {
        this.ghostMesh.visible = true;
        this.ghostMesh.position.set(gf.x, gf.y, gf.z);
        this.ghostMesh.rotation.y = gf.heading;
        // Smoothly fade alpha out when closer than 4m to camera so it never obscures view
        const camDist = Math.hypot(gf.x - camPos.x, gf.y + 0.8 - camPos.y, gf.z - camPos.z);
        const fade = Math.max(0.0, Math.min(1.0, (camDist - 1.2) / 2.8));
        this.holoMat.opacity = 0.24 * fade;
        this.ghostMesh.visible = fade > 0.02;
      } else {
        this.ghostMesh.visible = false;
      }
    }
  }

  public persistIfBetter(summary: ModeResultSummary, save: SaveDataV1): string | null {
    if (!this.ghostKey || !this.ghostRecorder) return null;
    const recorded = finalizeGhost(this.ghostRecorder);
    if (!recorded) return null;
    const encoded = encodeGhost(recorded);
    this.lastEncodedCode = encoded;
    const prev = this.playbackGhost;
    const isScoreMode = summary.mode === 'driftPro';
    const prevBestScore = save.bestScores[summary.mode] ?? 0;
    const better =
      !prev ||
      (isScoreMode
        ? (summary.score ?? 0) >= prevBestScore
        : summary.won && summary.timeSec < prev.timeSec);
    if (better) {
      save.bestGhosts = { ...(save.bestGhosts ?? {}), [this.ghostKey]: encoded };
    }
    return encoded;
  }

  public dispose(): void {
    this.clear();
  }
}
