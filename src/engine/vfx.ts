import * as THREE from 'three';
import { VfxTagPreset } from '../core/types';
import { createSmokePuffTexture } from './proceduralTextures';

interface SparkItem {
  active: boolean;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  age: number; ttl: number;
  color: THREE.Color;
}

interface SmokeItem {
  active: boolean;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  age: number; ttl: number;
  baseScale: number;
  tint: THREE.Color;
}

const SPARK_POOL = 96;
const SMOKE_POOL = 110;
const SKID_POOL = 180;

export class StreetArtVfxSystem {
  public readonly group = new THREE.Group();

  // Velocity-aligned elongated metallic spark streaks
  private readonly sparkInst: THREE.InstancedMesh;
  private readonly sparks: SparkItem[] = [];
  private sparkCursor = 0;

  // Volumetric soft billboard tire smoke puffs
  private readonly smokeInst: THREE.InstancedMesh;
  private readonly smokes: SmokeItem[] = [];
  private smokeCursor = 0;
  private readonly smokeEmitAccum = { val: 0 };

  // Persistent dark rubber skid marks on wet asphalt
  private readonly skidInst: THREE.InstancedMesh;
  private skidCursor = 0;
  private lastRearL = new THREE.Vector3();
  private lastRearR = new THREE.Vector3();
  private hadSkid = false;

  // Subtle expanding nitrous shockwave ring
  private readonly burstRing: THREE.Mesh;
  private burstRingAge = 99;

  // Animated diagonal falling rain streaks
  private readonly rainLines: THREE.LineSegments;
  private readonly rainOffsets: Float32Array;
  private readonly rainBasePos: Float32Array;

  // Reusable GC-free scratch objects
  private readonly dummy = new THREE.Object3D();
  private readonly tmpVec = new THREE.Vector3();
  private readonly upVec = new THREE.Vector3(0, 1, 0);
  private readonly tmpQuat = new THREE.Quaternion();

  constructor() {
    // 1. Metallic collision spark streaks (thin glowing needles, NOT octahedrons!)
    const sparkGeo = new THREE.BoxGeometry(0.045, 0.045, 0.92);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.sparkInst = new THREE.InstancedMesh(sparkGeo, sparkMat, SPARK_POOL);
    this.sparkInst.frustumCulled = false;
    for (let i = 0; i < SPARK_POOL; i++) {
      this.sparks.push({
        active: false, x: 0, y: -100, z: 0, vx: 0, vy: 0, vz: 0,
        age: 0, ttl: 1, color: new THREE.Color('#ffbe55'),
      });
      this.dummy.position.set(0, -100, 0);
      this.dummy.scale.set(0, 0, 0);
      this.dummy.updateMatrix();
      this.sparkInst.setMatrixAt(i, this.dummy.matrix);
      this.sparkInst.setColorAt(i, new THREE.Color('#ffbe55'));
    }
    this.group.add(this.sparkInst);

    // 2. Soft volumetric tire smoke puffs (using smooth radial alpha texture)
    const smokeGeo = new THREE.PlaneGeometry(1.4, 1.4);
    const smokeTex = createSmokePuffTexture();
    const smokeMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: smokeTex,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.smokeInst = new THREE.InstancedMesh(smokeGeo, smokeMat, SMOKE_POOL);
    this.smokeInst.frustumCulled = false;
    for (let i = 0; i < SMOKE_POOL; i++) {
      this.smokes.push({
        active: false, x: 0, y: -100, z: 0, vx: 0, vy: 0, vz: 0,
        age: 0, ttl: 1, baseScale: 1, tint: new THREE.Color('#d2d8e0'),
      });
      this.dummy.position.set(0, -100, 0);
      this.dummy.scale.set(0, 0, 0);
      this.dummy.updateMatrix();
      this.smokeInst.setMatrixAt(i, this.dummy.matrix);
      this.smokeInst.setColorAt(i, new THREE.Color('#d2d8e0'));
    }
    this.group.add(this.smokeInst);

    // 3. Persistent tire rubber skid marks laid flat on wet asphalt
    const skidGeo = new THREE.PlaneGeometry(0.32, 1.35);
    skidGeo.rotateX(-Math.PI / 2);
    const skidMat = new THREE.MeshBasicMaterial({
      color: '#07090d',
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    this.skidInst = new THREE.InstancedMesh(skidGeo, skidMat, SKID_POOL);
    this.skidInst.frustumCulled = false;
    for (let i = 0; i < SKID_POOL; i++) {
      this.dummy.position.set(0, -100, 0);
      this.dummy.scale.set(0, 0, 0);
      this.dummy.updateMatrix();
      this.skidInst.setMatrixAt(i, this.dummy.matrix);
    }
    this.group.add(this.skidInst);

    // 4. Sleek nitrous Burst shockwave halo
    this.burstRing = new THREE.Mesh(
      new THREE.RingGeometry(1.1, 1.75, 40),
      new THREE.MeshBasicMaterial({
        color: '#38d9ff',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      })
    );
    this.burstRing.rotation.x = -Math.PI / 2;
    this.burstRing.visible = false;
    this.group.add(this.burstRing);

    // 5. Dynamic falling rain streaks
    const rainCount = 260;
    this.rainBasePos = new Float32Array(rainCount * 3);
    this.rainOffsets = new Float32Array(rainCount);
    const rainVerts = new Float32Array(rainCount * 6);
    for (let i = 0; i < rainCount; i++) {
      const rx = (Math.random() - 0.5) * 78;
      const ry = Math.random() * 34;
      const rz = (Math.random() - 0.5) * 78;
      this.rainBasePos[i * 3] = rx;
      this.rainBasePos[i * 3 + 1] = ry;
      this.rainBasePos[i * 3 + 2] = rz;
      this.rainOffsets[i] = Math.random() * 34;
      rainVerts[i * 6] = rx;
      rainVerts[i * 6 + 1] = ry;
      rainVerts[i * 6 + 2] = rz;
      rainVerts[i * 6 + 3] = rx + 0.12;
      rainVerts[i * 6 + 4] = ry - 2.3;
      rainVerts[i * 6 + 5] = rz + 0.2;
    }
    const rGeo = new THREE.BufferGeometry();
    rGeo.setAttribute('position', new THREE.BufferAttribute(rainVerts, 3));
    const rMat = new THREE.LineBasicMaterial({
      color: '#a8cbf0',
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(rGeo, rMat);
    this.rainLines.frustumCulled = false;
    this.group.add(this.rainLines);
  }

  private getSmokeTint(preset: VfxTagPreset, tier: 0 | 1 | 2 | 3, cloaked: boolean): string {
    if (cloaked || preset === 'cloaked') return '#cfd6e0';
    if (tier === 3) return '#7be7ff';
    if (tier === 2) return '#ffb273';
    if (tier === 1) return '#ffe48a';
    switch (preset) {
      case 'lightning':
        return '#b8e8ff';
      case 'halftone':
        return '#e2c8dc';
      case 'neonGraffiti':
        return '#b8e6d5';
      default:
        return '#cfd6e0'; // realistic crisp tire smoke grey-white!
    }
  }

  private emitSpark(x: number, y: number, z: number, vx: number, vy: number, vz: number, colorHex: string, ttl = 0.42): void {
    const p = this.sparks[this.sparkCursor];
    this.sparkCursor = (this.sparkCursor + 1) % SPARK_POOL;
    p.active = true;
    p.x = x; p.y = y; p.z = z;
    p.vx = vx; p.vy = vy; p.vz = vz;
    p.age = 0; p.ttl = ttl;
    p.color.set(colorHex);
  }

  private emitSmoke(x: number, y: number, z: number, vx: number, vy: number, vz: number, colorHex: string, baseScale = 1.0, ttl = 0.85): void {
    const s = this.smokes[this.smokeCursor];
    this.smokeCursor = (this.smokeCursor + 1) % SMOKE_POOL;
    s.active = true;
    s.x = x; s.y = y; s.z = z;
    s.vx = vx; s.vy = vy; s.vz = vz;
    s.age = 0; s.ttl = ttl;
    s.baseScale = baseScale;
    s.tint.set(colorHex);
  }

  private laySkid(x: number, y: number, z: number, heading: number): void {
    const idx = this.skidCursor;
    this.skidCursor = (this.skidCursor + 1) % SKID_POOL;
    this.dummy.position.set(x, y + 0.036, z);
    this.dummy.rotation.set(0, heading, 0);
    this.dummy.scale.set(1, 1, 1);
    this.dummy.updateMatrix();
    this.skidInst.setMatrixAt(idx, this.dummy.matrix);
    this.skidInst.instanceMatrix.needsUpdate = true;
  }

  public emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, colorHex: string, _scale = 0.85, ttl = 0.45): void {
    this.emitSpark(x, y, z, vx, vy, vz, colorHex, ttl);
  }

  public emitBurstShockwave(x: number, y: number, z: number, tier: 1 | 2 | 3, cloaked: boolean): void {
    if (cloaked) return;
    const color = tier === 3 ? '#38d9ff' : tier === 2 ? '#ff7b24' : '#ffd84d';
    this.burstRing.position.set(x, y + 0.28, z);
    this.burstRing.visible = true;
    (this.burstRing.material as THREE.MeshBasicMaterial).color.set(color);
    this.burstRingAge = 0;
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      this.emitSpark(x, y + 0.35, z, Math.cos(a) * 16, 2.5 + Math.random() * 5, Math.sin(a) * 16, color, 0.38);
    }
  }

  public emitImpactSparks(x: number, y: number, z: number, count = 16): void {
    for (let i = 0; i < count; i++) {
      this.emitSpark(
        x, y + 0.55, z,
        (Math.random() - 0.5) * 22,
        2.5 + Math.random() * 9,
        (Math.random() - 0.5) * 22,
        i % 3 === 0 ? '#fff5cc' : '#ff942e',
        0.34 + Math.random() * 0.22
      );
    }
  }

  public step(
    dt: number,
    playerX: number,
    playerY: number,
    playerZ: number,
    playerHeading: number,
    drifting: boolean,
    burstActiveTier: 0 | 1 | 2 | 3,
    preset: VfxTagPreset,
    cloaked: boolean,
    isNight: boolean,
    camPos?: THREE.Vector3
  ): void {
    const bx = Math.sin(playerHeading) * 1.65;
    const bz = Math.cos(playerHeading) * 1.65;
    const rx = Math.cos(playerHeading) * 0.88;
    const rz = -Math.sin(playerHeading) * 0.88;

    const rlX = playerX + bx - rx;
    const rlZ = playerZ + bz - rz;
    const rrX = playerX + bx + rx;
    const rrZ = playerZ + bz + rz;

    // Emit realistic billowing tire smoke & dark asphalt skid marks when drifting or bursting
    this.smokeEmitAccum.val += dt;
    if ((drifting || burstActiveTier > 0) && this.smokeEmitAccum.val >= 0.032) {
      this.smokeEmitAccum.val = 0;
      const tint = this.getSmokeTint(preset, burstActiveTier, cloaked);
      const scale = burstActiveTier > 0 ? 1.15 : 1.55;
      this.emitSmoke(rlX, playerY + 0.28, rlZ, (Math.random() - 0.5) * 1.6, 0.9 + Math.random() * 0.8, (Math.random() - 0.5) * 1.6, tint, scale, 0.78);
      this.emitSmoke(rrX, playerY + 0.28, rrZ, (Math.random() - 0.5) * 1.6, 0.9 + Math.random() * 0.8, (Math.random() - 0.5) * 1.6, tint, scale, 0.78);

      if (drifting) {
        if (!this.hadSkid || Math.hypot(rlX - this.lastRearL.x, rlZ - this.lastRearL.z) > 0.75) {
          this.laySkid(rlX, playerY, rlZ, playerHeading);
          this.laySkid(rrX, playerY, rrZ, playerHeading);
          this.lastRearL.set(rlX, playerY, rlZ);
          this.lastRearR.set(rrX, playerY, rrZ);
          this.hadSkid = true;
        }
      }
      if (burstActiveTier > 0 && Math.random() > 0.4) {
        this.emitSpark(
          playerX + bx * 1.35 + (Math.random() - 0.5) * 0.6,
          playerY + 0.24,
          playerZ + bz * 1.35 + (Math.random() - 0.5) * 0.6,
          Math.sin(playerHeading) * 12 + (Math.random() - 0.5) * 3,
          0.6 + Math.random() * 2.2,
          Math.cos(playerHeading) * 12 + (Math.random() - 0.5) * 3,
          burstActiveTier === 3 ? '#7be7ff' : '#ffaa44',
          0.26
        );
      }
    } else if (!drifting) {
      this.hadSkid = false;
    }

    // Expanding nitrous shockwave halo
    if (this.burstRing.visible) {
      this.burstRingAge += dt;
      const t = this.burstRingAge / 0.42;
      if (t >= 1) {
        this.burstRing.visible = false;
      } else {
        const s = 1 + t * 9.5;
        this.burstRing.scale.set(s, s, 1);
        (this.burstRing.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.72;
      }
    }

    // Step velocity-aligned metallic sparks
    for (let i = 0; i < SPARK_POOL; i++) {
      const p = this.sparks[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.ttl) {
        p.active = false;
        this.dummy.position.set(0, -100, 0);
        this.dummy.scale.set(0, 0, 0);
        this.dummy.updateMatrix();
        this.sparkInst.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vy -= 14 * dt;
      if (p.y < 0.08) {
        p.y = 0.08;
        p.vy = Math.abs(p.vy) * 0.45;
        p.vx *= 0.8;
        p.vz *= 0.8;
      }
      const life = 1 - p.age / p.ttl;
      this.dummy.position.set(p.x, p.y, p.z);
      this.tmpVec.set(p.x + p.vx, p.y + p.vy, p.z + p.vz);
      this.dummy.lookAt(this.tmpVec);
      this.dummy.scale.set(life, life, 0.7 + life * 1.4);
      this.dummy.updateMatrix();
      this.sparkInst.setMatrixAt(i, this.dummy.matrix);
      this.sparkInst.setColorAt(i, p.color);
    }
    this.sparkInst.instanceMatrix.needsUpdate = true;
    if (this.sparkInst.instanceColor) this.sparkInst.instanceColor.needsUpdate = true;

    // Step soft billboard smoke puffs facing camera
    for (let i = 0; i < SMOKE_POOL; i++) {
      const s = this.smokes[i];
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.ttl) {
        s.active = false;
        this.dummy.position.set(0, -100, 0);
        this.dummy.scale.set(0, 0, 0);
        this.dummy.updateMatrix();
        this.smokeInst.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      s.vy += 0.6 * dt;
      const t = s.age / s.ttl;
      const size = s.baseScale * (0.55 + t * 2.1) * (1 - Math.max(0, t - 0.65) * 1.8);
      this.dummy.position.set(s.x, s.y, s.z);
      if (camPos) {
        this.dummy.lookAt(camPos);
      } else {
        this.tmpQuat.setFromAxisAngle(this.upVec, playerHeading);
        this.dummy.quaternion.copy(this.tmpQuat);
      }
      this.dummy.scale.set(size, size, size);
      this.dummy.updateMatrix();
      this.smokeInst.setMatrixAt(i, this.dummy.matrix);
      this.smokeInst.setColorAt(i, s.tint);
    }
    this.smokeInst.instanceMatrix.needsUpdate = true;
    if (this.smokeInst.instanceColor) this.smokeInst.instanceColor.needsUpdate = true;

    // Dynamic animated falling rain streaks at dusk/night/blackout
    this.rainLines.visible = isNight;
    if (isNight) {
      this.rainLines.position.set(playerX, playerY, playerZ);
      const pos = this.rainLines.geometry.attributes.position as THREE.BufferAttribute;
      const arr = pos.array as Float32Array;
      const count = this.rainOffsets.length;
      for (let i = 0; i < count; i++) {
        this.rainOffsets[i] = (this.rainOffsets[i] + dt * 36) % 34;
        const bx0 = this.rainBasePos[i * 3];
        const by0 = 34 - this.rainOffsets[i];
        const bz0 = this.rainBasePos[i * 3 + 2];
        arr[i * 6] = bx0;
        arr[i * 6 + 1] = by0;
        arr[i * 6 + 2] = bz0;
        arr[i * 6 + 3] = bx0 + 0.14;
        arr[i * 6 + 4] = by0 - 2.3;
        arr[i * 6 + 5] = bz0 + 0.22;
      }
      pos.needsUpdate = true;
    }
  }
}
