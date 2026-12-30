import * as THREE from 'three';
import { SurfaceKind, VfxTagPreset } from '../core/types';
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

interface DebrisItem {
  active: boolean;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  rx: number; ry: number; rz: number;
  rvx: number; rvy: number; rvz: number;
  age: number; ttl: number;
  color: THREE.Color;
}

const SPARK_POOL = 96;
const SMOKE_POOL = 110;
const SKID_POOL = 180;
const DEBRIS_POOL = 48;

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

  // Persistent dark rubber / surface-tinted skid marks
  private readonly skidInst: THREE.InstancedMesh;
  private skidCursor = 0;
  private readonly skidPositions = new Float32Array(SKID_POOL * 2);
  private lastRearL = new THREE.Vector3();
  private lastRearR = new THREE.Vector3();
  private hadSkid = false;
  private skidDirty = false;
  private sparkDirty = false;
  private smokeDirty = false;
  private debrisDirty = false;
  private readonly vehicleSkidLast = new Map<string, { x: number; z: number }>();
  private readonly tmpSkidColor = new THREE.Color('#07090d');
  private readonly tmpLitSmoke = new THREE.Color();

  // Pooled shattering debris chunks for smashable billboards & crates
  private readonly debrisInst: THREE.InstancedMesh;
  private readonly debris: DebrisItem[] = [];
  private debrisCursor = 0;

  // Subtle expanding nitrous shockwave ring
  private readonly burstRing: THREE.Mesh;
  private burstRingAge = 99;

  // GPU vertex-shader infinite falling rain streaks (zero CPU vertex uploads!)
  private readonly rainLines: THREE.LineSegments;
  private readonly rainMat: THREE.ShaderMaterial;
  private rainTime = 0;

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

    // 3. Persistent tire rubber / dust / wet skid marks laid flat on road
    const skidGeo = new THREE.PlaneGeometry(0.32, 1.35);
    skidGeo.rotateX(-Math.PI / 2);
    const skidMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.54,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    this.skidInst = new THREE.InstancedMesh(skidGeo, skidMat, SKID_POOL);
    this.skidInst.frustumCulled = false;
    for (let i = 0; i < SKID_POOL; i++) {
      this.skidPositions[i * 2] = 0;
      this.skidPositions[i * 2 + 1] = -99999;
      this.dummy.position.set(0, -100, 0);
      this.dummy.scale.set(0, 0, 0);
      this.dummy.updateMatrix();
      this.skidInst.setMatrixAt(i, this.dummy.matrix);
      this.skidInst.setColorAt(i, this.tmpSkidColor);
    }
    this.group.add(this.skidInst);

    // 3b. Shattering debris chunks for smashed billboards/crates
    const debrisGeo = new THREE.BoxGeometry(0.42, 0.24, 0.58);
    const debrisMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.65,
      metalness: 0.25,
    });
    this.debrisInst = new THREE.InstancedMesh(debrisGeo, debrisMat, DEBRIS_POOL);
    this.debrisInst.frustumCulled = false;
    for (let i = 0; i < DEBRIS_POOL; i++) {
      this.debris.push({
        active: false, x: 0, y: -100, z: 0, vx: 0, vy: 0, vz: 0,
        rx: 0, ry: 0, rz: 0, rvx: 0, rvy: 0, rvz: 0,
        age: 0, ttl: 1, color: new THREE.Color('#d9a400'),
      });
      this.dummy.position.set(0, -100, 0);
      this.dummy.scale.set(0, 0, 0);
      this.dummy.updateMatrix();
      this.debrisInst.setMatrixAt(i, this.dummy.matrix);
      this.debrisInst.setColorAt(i, new THREE.Color('#d9a400'));
    }
    this.group.add(this.debrisInst);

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

    // 5. GPU vertex-shader infinite falling rain streaks (zero CPU vertex uploads per frame!)
    const rainCount = 340;
    const rainVerts = new Float32Array(rainCount * 6);
    const rainEndFlag = new Float32Array(rainCount * 2);
    for (let i = 0; i < rainCount; i++) {
      const rx = (Math.random() - 0.5) * 86;
      const ry = Math.random() * 36;
      const rz = (Math.random() - 0.5) * 86;
      rainVerts[i * 6] = rx;
      rainVerts[i * 6 + 1] = ry;
      rainVerts[i * 6 + 2] = rz;
      rainVerts[i * 6 + 3] = rx;
      rainVerts[i * 6 + 4] = ry;
      rainVerts[i * 6 + 5] = rz;
      rainEndFlag[i * 2] = 0;
      rainEndFlag[i * 2 + 1] = 1;
    }
    const rGeo = new THREE.BufferGeometry();
    rGeo.setAttribute('position', new THREE.BufferAttribute(rainVerts, 3));
    rGeo.setAttribute('aEnd', new THREE.BufferAttribute(rainEndFlag, 1));
    this.rainMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0.28 },
        uColor: { value: new THREE.Color('#a8cbf0') },
        uWind: { value: new THREE.Vector2(0.14, 0.24) },
      },
      vertexShader: `
        attribute float aEnd;
        uniform float uTime;
        uniform vec2 uWind;
        varying float vFade;
        void main() {
          vec3 p = position;
          float drop = mod(p.y - uTime * 40.0, 36.0);
          p.y = drop - aEnd * 2.55;
          p.x += aEnd * uWind.x * 2.2;
          p.z += aEnd * uWind.y * 2.2;
          vFade = smoothstep(0.0, 3.5, drop) * smoothstep(36.0, 29.0, drop) * (1.0 - aEnd * 0.45);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying float vFade;
        void main() {
          gl_FragColor = vec4(uColor, uOpacity * vFade);
        }
      `,
    });
    this.rainLines = new THREE.LineSegments(rGeo, this.rainMat);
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

  private laySkid(x: number, y: number, z: number, heading: number, intensity = 1, surface: SurfaceKind = 'tarmac'): void {
    const idx = this.skidCursor;
    this.skidCursor = (this.skidCursor + 1) % SKID_POOL;
    this.skidPositions[idx * 2] = x;
    this.skidPositions[idx * 2 + 1] = z;
    this.dummy.position.set(x, y + 0.036, z);
    this.dummy.rotation.set(0, heading, 0);
    const widthScale = 0.72 + Math.min(1, intensity) * 0.55;
    this.dummy.scale.set(widthScale, 1, 1);
    this.dummy.updateMatrix();
    this.skidInst.setMatrixAt(idx, this.dummy.matrix);
    if (surface === 'dust') this.tmpSkidColor.set('#5c4b39');
    else if (surface === 'wet') this.tmpSkidColor.set('#1e293b');
    else if (surface === 'cobble') this.tmpSkidColor.set('#181c24');
    else this.tmpSkidColor.set('#07090d');
    this.skidInst.setColorAt(idx, this.tmpSkidColor);
    this.skidDirty = true;
  }

  public emitVehicleTireFx(
    id: string,
    x: number,
    y: number,
    z: number,
    heading: number,
    drifting: boolean,
    surface: SurfaceKind,
    isNight: boolean
  ): void {
    if (!drifting) {
      this.vehicleSkidLast.delete(id);
      return;
    }
    const bx = Math.sin(heading) * 1.55;
    const bz = Math.cos(heading) * 1.55;
    const rx = Math.cos(heading) * 0.85;
    const rz = -Math.sin(heading) * 0.85;
    const rlX = x + bx - rx;
    const rlZ = z + bz - rz;
    const rrX = x + bx + rx;
    const rrZ = z + bz + rz;

    const prev = this.vehicleSkidLast.get(id);
    if (!prev || Math.hypot(rlX - prev.x, rlZ - prev.z) > 1.15) {
      this.laySkid(rlX, y, rlZ, heading, 0.78, surface);
      this.laySkid(rrX, y, rrZ, heading, 0.78, surface);
      this.vehicleSkidLast.set(id, { x: rlX, z: rlZ });
      const tint = surface === 'dust' ? '#a68d70' : isNight ? '#7a879e' : '#cfd6e0';
      this.emitSmoke(rlX, y + 0.22, rlZ, (Math.random() - 0.5) * 1.2, 0.8, (Math.random() - 0.5) * 1.2, tint, 1.15, 0.55);
      this.emitSmoke(rrX, y + 0.22, rrZ, (Math.random() - 0.5) * 1.2, 0.8, (Math.random() - 0.5) * 1.2, tint, 1.15, 0.55);
    }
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

  public emitDirectionalSparks(
    x: number,
    y: number,
    z: number,
    dirX: number,
    dirZ: number,
    speed = 18,
    count = 14
  ): void {
    const len = Math.hypot(dirX, dirZ) || 1;
    const nx = dirX / len;
    const nz = dirZ / len;
    const baseSpd = Math.max(8, Math.min(28, speed));
    for (let i = 0; i < count; i++) {
      const spread = (Math.random() - 0.5) * 1.15;
      const cos = Math.cos(spread);
      const sin = Math.sin(spread);
      const vx = (nx * cos - nz * sin) * baseSpd * (0.55 + Math.random() * 0.8);
      const vz = (nx * sin + nz * cos) * baseSpd * (0.55 + Math.random() * 0.8);
      this.emitSpark(
        x, y + 0.48, z,
        vx,
        1.8 + Math.random() * 7.5,
        vz,
        i % 3 === 0 ? '#fff5cc' : '#ff8c24',
        0.28 + Math.random() * 0.22
      );
    }
  }

  public emitDebris(x: number, y: number, z: number, colorHex: string, count = 12): void {
    for (let i = 0; i < count; i++) {
      const d = this.debris[this.debrisCursor];
      this.debrisCursor = (this.debrisCursor + 1) % DEBRIS_POOL;
      d.active = true;
      d.x = x + (Math.random() - 0.5) * 2.2;
      d.y = y + 0.6 + Math.random() * 2.2;
      d.z = z + (Math.random() - 0.5) * 2.2;
      d.vx = (Math.random() - 0.5) * 24;
      d.vy = 5 + Math.random() * 12;
      d.vz = (Math.random() - 0.5) * 24;
      d.rx = Math.random() * Math.PI;
      d.ry = Math.random() * Math.PI;
      d.rz = Math.random() * Math.PI;
      d.rvx = (Math.random() - 0.5) * 12;
      d.rvy = (Math.random() - 0.5) * 12;
      d.rvz = (Math.random() - 0.5) * 12;
      d.age = 0;
      d.ttl = 1.2 + Math.random() * 0.9;
      d.color.set(colorHex);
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
    camPos?: THREE.Vector3,
    skidIntensity = 0,
    surfaceKind: SurfaceKind = 'tarmac',
    playerSpeed = 0,
    groundHeightFn?: (x: number, z: number) => number,
    underCover = false,
    rainDensity = 0,
    wetness = 0,
    windX = 0.14,
    windZ = 0.24
  ): void {
    const bx = Math.sin(playerHeading) * 1.65;
    const bz = Math.cos(playerHeading) * 1.65;
    const rx = Math.cos(playerHeading) * 0.88;
    const rz = -Math.sin(playerHeading) * 0.88;

    const rlX = playerX + bx - rx;
    const rlZ = playerZ + bz - rz;
    const rrX = playerX + bx + rx;
    const rrZ = playerZ + bz + rz;

    const shouldSkid = drifting || skidIntensity > 0.36;
    const isWetSpray = (surfaceKind === 'wet' || wetness > 0.48) && Math.abs(playerSpeed) > 22;

    // Emit realistic billowing tire smoke, dust plumes, wet road spray & surface-modulated skid marks
    this.smokeEmitAccum.val += dt;
    if ((shouldSkid || burstActiveTier > 0 || isWetSpray) && this.smokeEmitAccum.val >= 0.032) {
      this.smokeEmitAccum.val = 0;
      const baseTint = surfaceKind === 'dust'
        ? '#b8a084'
        : isWetSpray && !shouldSkid && burstActiveTier === 0
          ? '#a8c2d8'
          : this.getSmokeTint(preset, burstActiveTier, cloaked);
      const scale = burstActiveTier > 0 ? 1.15 : shouldSkid ? 1.5 : 0.95;
      const ttl = isWetSpray && !shouldSkid ? 0.42 : 0.78;
      this.emitSmoke(rlX, playerY + 0.24, rlZ, (Math.random() - 0.5) * 1.8, 0.85 + Math.random() * 0.9, (Math.random() - 0.5) * 1.8, baseTint, scale, ttl);
      this.emitSmoke(rrX, playerY + 0.24, rrZ, (Math.random() - 0.5) * 1.8, 0.85 + Math.random() * 0.9, (Math.random() - 0.5) * 1.8, baseTint, scale, ttl);

      if (shouldSkid) {
        if (!this.hadSkid || Math.hypot(rlX - this.lastRearL.x, rlZ - this.lastRearL.z) > 0.72) {
          const eff = Math.max(drifting ? 0.85 : 0.4, skidIntensity);
          this.laySkid(rlX, playerY, rlZ, playerHeading, eff, surfaceKind);
          this.laySkid(rrX, playerY, rrZ, playerHeading, eff, surfaceKind);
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
    } else if (!shouldSkid) {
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

    // Step velocity-aligned metallic sparks (dirty-flagged + ground-height aware)
    this.sparkDirty = false;
    for (let i = 0; i < SPARK_POOL; i++) {
      const p = this.sparks[i];
      if (!p.active) continue;
      this.sparkDirty = true;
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
      const gY = groundHeightFn ? groundHeightFn(p.x, p.z) : 0;
      if (p.y < gY + 0.08) {
        p.y = gY + 0.08;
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
    if (this.sparkDirty) {
      this.sparkInst.instanceMatrix.needsUpdate = true;
      if (this.sparkInst.instanceColor) this.sparkInst.instanceColor.needsUpdate = true;
    }

    // Step soft billboard smoke puffs facing camera (dirty-flagged + ambient light tinting)
    this.smokeDirty = false;
    const smokeDim = isNight ? 0.62 : 1.0;
    for (let i = 0; i < SMOKE_POOL; i++) {
      const s = this.smokes[i];
      if (!s.active) continue;
      this.smokeDirty = true;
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
      this.tmpLitSmoke.copy(s.tint).multiplyScalar(smokeDim);
      this.smokeInst.setColorAt(i, this.tmpLitSmoke);
    }
    if (this.smokeDirty) {
      this.smokeInst.instanceMatrix.needsUpdate = true;
      if (this.smokeInst.instanceColor) this.smokeInst.instanceColor.needsUpdate = true;
    }

    // Step shattering smashable debris chunks (dirty-flagged + ground-height aware)
    this.debrisDirty = false;
    for (let i = 0; i < DEBRIS_POOL; i++) {
      const d = this.debris[i];
      if (!d.active) continue;
      this.debrisDirty = true;
      d.age += dt;
      if (d.age >= d.ttl) {
        d.active = false;
        this.dummy.position.set(0, -100, 0);
        this.dummy.scale.set(0, 0, 0);
        this.dummy.updateMatrix();
        this.debrisInst.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      d.vy -= 22 * dt;
      const gY = groundHeightFn ? groundHeightFn(d.x, d.z) : 0;
      if (d.y < gY + 0.14) {
        d.y = gY + 0.14;
        d.vy = Math.abs(d.vy) * 0.36;
        d.vx *= 0.72;
        d.vz *= 0.72;
        d.rvx *= 0.7;
        d.rvy *= 0.7;
        d.rvz *= 0.7;
      }
      d.rx += d.rvx * dt;
      d.ry += d.rvy * dt;
      d.rz += d.rvz * dt;
      const life = 1 - Math.max(0, (d.age / d.ttl - 0.7) / 0.3);
      this.dummy.position.set(d.x, d.y, d.z);
      this.dummy.rotation.set(d.rx, d.ry, d.rz);
      this.dummy.scale.set(life, life, life);
      this.dummy.updateMatrix();
      this.debrisInst.setMatrixAt(i, this.dummy.matrix);
      this.debrisInst.setColorAt(i, d.color);
    }
    if (this.debrisDirty) {
      this.debrisInst.instanceMatrix.needsUpdate = true;
      if (this.debrisInst.instanceColor) this.debrisInst.instanceColor.needsUpdate = true;
    }

    // Distance-cull very old far skid marks (> 260m from player)
    for (let i = 0; i < SKID_POOL; i++) {
      const sx = this.skidPositions[i * 2];
      const sz = this.skidPositions[i * 2 + 1];
      if (sz < -90000) continue;
      if (Math.hypot(sx - playerX, sz - playerZ) > 260) {
        this.skidPositions[i * 2 + 1] = -99999;
        this.dummy.position.set(0, -100, 0);
        this.dummy.scale.set(0, 0, 0);
        this.dummy.updateMatrix();
        this.skidInst.setMatrixAt(i, this.dummy.matrix);
        this.skidDirty = true;
      }
    }
    if (this.skidDirty) {
      this.skidInst.instanceMatrix.needsUpdate = true;
      if (this.skidInst.instanceColor) this.skidInst.instanceColor.needsUpdate = true;
      this.skidDirty = false;
    }

    // GPU shader-driven infinite falling rain (works day or night, scaled by rainDensity & wind, suppressed under overpasses)
    const activeRain = Math.max(0, Math.min(1, rainDensity));
    this.rainLines.visible = activeRain > 0.04 && !underCover;
    if (this.rainLines.visible) {
      this.rainTime += dt * (0.85 + activeRain * 0.45);
      this.rainLines.position.set(playerX, playerY, playerZ);
      this.rainMat.uniforms.uTime.value = this.rainTime;
      this.rainMat.uniforms.uOpacity.value = (isNight ? 0.34 : 0.24) * activeRain;
      (this.rainMat.uniforms.uWind.value as THREE.Vector2).set(windX, windZ);
    }
  }
}
