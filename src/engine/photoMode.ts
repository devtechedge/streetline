import * as THREE from 'three';
import { PhotoModeState } from '../core/types';

export interface PhotoCameraPose {
  yaw: number;
  pitch: number;
  distance: number;
  heightOffset: number;
  fov: number;
  tiltDeg: number;
  exposureBias: number;
  vignette: boolean;
  letterbox: boolean;
  hideUi: boolean;
  grid: boolean;
  headlights: boolean;
}

export class PhotoModeController {
  public active = false;
  public pose: PhotoCameraPose = {
    yaw: 0.65,
    pitch: 0.16,
    distance: 7.2,
    heightOffset: 0.9,
    fov: 46,
    tiltDeg: 0,
    exposureBias: 0,
    vignette: true,
    letterbox: false,
    hideUi: false,
    grid: false,
    headlights: true,
  };

  private readonly _up = new THREE.Vector3(0, 1, 0);
  private readonly _dir = new THREE.Vector3();
  private readonly _right = new THREE.Vector3();

  public enter(playerHeading: number): void {
    this.active = true;
    this.pose.yaw = playerHeading + 0.58;
    this.pose.pitch = 0.14;
    this.pose.distance = 6.8;
    this.pose.heightOffset = 0.95;
    this.pose.fov = 44;
    this.pose.tiltDeg = 0;
    this.pose.exposureBias = 0;
    this.pose.hideUi = false;
    this.pose.grid = false;
    this.pose.headlights = true;
  }

  public exit(): void {
    this.active = false;
  }

  public orbit(deltaYaw: number, deltaPitch: number): void {
    this.pose.yaw += deltaYaw;
    this.pose.pitch = Math.max(-0.08, Math.min(1.08, this.pose.pitch + deltaPitch));
  }

  public zoom(deltaDist: number): void {
    this.pose.distance = Math.max(2.8, Math.min(26, this.pose.distance + deltaDist));
  }

  public updatePose(patch: Partial<PhotoCameraPose>): void {
    Object.assign(this.pose, patch);
    this.pose.fov = Math.max(24, Math.min(90, this.pose.fov));
    this.pose.tiltDeg = Math.max(-20, Math.min(20, this.pose.tiltDeg));
    this.pose.exposureBias = Math.max(-0.5, Math.min(0.6, this.pose.exposureBias));
    this.pose.distance = Math.max(2.8, Math.min(26, this.pose.distance));
  }

  public applyCamera(camera: THREE.PerspectiveCamera, px: number, py: number, pz: number): void {
    const cosP = Math.cos(this.pose.pitch);
    const cx = px + Math.sin(this.pose.yaw) * cosP * this.pose.distance;
    const cy = py + this.pose.heightOffset + Math.sin(this.pose.pitch) * this.pose.distance;
    const cz = pz + Math.cos(this.pose.yaw) * cosP * this.pose.distance;

    camera.position.set(cx, Math.max(py + 0.35, cy), cz);
    camera.fov = this.pose.fov;
    camera.up.copy(this._up);

    if (Math.abs(this.pose.tiltDeg) > 0.05) {
      this._dir.set(px - cx, py + this.pose.heightOffset - cy, pz - cz).normalize();
      this._right.crossVectors(this._dir, this._up).normalize();
      const rad = (this.pose.tiltDeg * Math.PI) / 180;
      camera.up.set(0, Math.cos(rad), 0).addScaledVector(this._right, Math.sin(rad)).normalize();
    }

    camera.lookAt(px, py + this.pose.heightOffset, pz);
    camera.updateProjectionMatrix();
  }

  public getState(): PhotoModeState {
    return {
      active: this.active,
      fov: this.pose.fov,
      tiltDeg: this.pose.tiltDeg,
      exposureBias: this.pose.exposureBias,
      vignette: this.pose.vignette,
      letterbox: this.pose.letterbox,
      hideUi: this.pose.hideUi,
      grid: this.pose.grid,
      headlights: this.pose.headlights,
    };
  }
}
