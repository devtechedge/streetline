import * as THREE from 'three';
import { BayshoreWorld } from '../core/world';
import { StreetArtVfxSystem } from './vfx';
import { ProceduralAudioEngine } from './audio';

interface PropInstance {
  kind: 'hydrant' | 'lamp' | 'cone' | 'shelter';
  mesh: THREE.Object3D;
  x: number;
  z: number;
  baseY: number;
  broken: boolean;
  vx: number;
  vy: number;
  vz: number;
  spin: number;
  geyserTimer: number;
}

/**
 * Interactive destructible Bayshore streetscape: fire hydrants erupting towering pressurized
 * water geysers, knockable streetlamps sparking out, scatter cones, and glass bus shelters.
 */
export class DestructibleManager {
  public readonly group = new THREE.Group();
  private readonly props: PropInstance[] = [];
  private readonly geyserMeshes: Array<{ mesh: THREE.Mesh; x: number; z: number; timer: number }> = [];
  private readonly geyserMat: THREE.MeshBasicMaterial;
  private readonly geyserGeo: THREE.CylinderGeometry;
  private readonly geos: THREE.BufferGeometry[] = [];
  private readonly mats: THREE.Material[] = [];

  constructor(world: BayshoreWorld) {
    const hydrantGeo = this.trackGeo(new THREE.CylinderGeometry(0.16, 0.2, 0.85, 8));
    const hydrantCapGeo = this.trackGeo(new THREE.SphereGeometry(0.17, 8, 6));
    const hydrantMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.42, metalness: 0.35 }));

    const coneGeo = this.trackGeo(new THREE.ConeGeometry(0.22, 0.65, 8));
    const coneMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#f97316', roughness: 0.55 }));

    const lampGeo = this.trackGeo(new THREE.CylinderGeometry(0.06, 0.1, 4.4, 6));
    const lampMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.4, metalness: 0.72 }));

    const glassGeo = this.trackGeo(new THREE.BoxGeometry(3.2, 2.2, 0.12));
    const glassMat = this.trackMat(new THREE.MeshBasicMaterial({ color: '#bae6fd', transparent: true, opacity: 0.38 }));

    this.geyserGeo = this.trackGeo(new THREE.CylinderGeometry(0.55, 0.14, 7.2, 10, 1, true));
    this.geyserMat = this.trackMat(new THREE.MeshBasicMaterial({
      color: '#e0f2fe',
      transparent: true,
      opacity: 0.7,
      side: THREE.DoubleSide,
      depthWrite: false,
    }));

    // Seed props systematically along Downtown & Harbor sidewalks (well clear of spawn)
    let count = 0;
    for (let i = 0; i < world.roads.length && count < 64; i++) {
      const seg = world.roads[i];
      if (seg.isHighway || seg.y1 !== 0 || seg.y2 !== 0) continue;
      const dx = seg.x2 - seg.x1;
      const dz = seg.z2 - seg.z1;
      const len = Math.hypot(dx, dz);
      if (len < 60) continue;
      const nx = -dz / len;
      const nz = dx / len;
      const side = count % 2 === 0 ? 1 : -1;
      const offset = seg.width * 0.5 + 1.8;
      const px = seg.x1 + dx * 0.32 + nx * offset * side;
      const pz = seg.z1 + dz * 0.32 + nz * offset * side;
      if (Math.hypot(px, pz - 42) < 28) continue;

      const mod = count % 4;
      if (mod === 0) {
        const g = new THREE.Group();
        const body = new THREE.Mesh(hydrantGeo, hydrantMat);
        body.position.y = 0.42;
        const cap = new THREE.Mesh(hydrantCapGeo, hydrantMat);
        cap.position.y = 0.86;
        g.add(body, cap);
        g.position.set(px, 0, pz);
        this.group.add(g);
        this.props.push({ kind: 'hydrant', mesh: g, x: px, z: pz, baseY: 0, broken: false, vx: 0, vy: 0, vz: 0, spin: 0, geyserTimer: 0 });
      } else if (mod === 1) {
        const cone = new THREE.Mesh(coneGeo, coneMat);
        cone.position.set(px, 0.32, pz);
        this.group.add(cone);
        this.props.push({ kind: 'cone', mesh: cone, x: px, z: pz, baseY: 0.32, broken: false, vx: 0, vy: 0, vz: 0, spin: 0, geyserTimer: 0 });
      } else if (mod === 2) {
        const lamp = new THREE.Mesh(lampGeo, lampMat);
        lamp.position.set(px, 2.2, pz);
        this.group.add(lamp);
        this.props.push({ kind: 'lamp', mesh: lamp, x: px, z: pz, baseY: 2.2, broken: false, vx: 0, vy: 0, vz: 0, spin: 0, geyserTimer: 0 });
      } else {
        const shelter = new THREE.Mesh(glassGeo, glassMat);
        shelter.position.set(px, 1.1, pz);
        shelter.rotation.y = Math.atan2(dx, dz);
        this.group.add(shelter);
        this.props.push({ kind: 'shelter', mesh: shelter, x: px, z: pz, baseY: 1.1, broken: false, vx: 0, vy: 0, vz: 0, spin: 0, geyserTimer: 0 });
      }
      count++;
    }
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.geos.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.mats.push(m);
    return m;
  }

  public step(
    dt: number,
    simTime: number,
    px: number,
    pz: number,
    speed: number,
    heading: number,
    vfx: StreetArtVfxSystem,
    audio: ProceduralAudioEngine
  ): { inHydrantSpray: boolean; hitCount: number } {
    let hitCount = 0;
    let inHydrantSpray = false;
    const fx = -Math.sin(heading);
    const fz = -Math.cos(heading);

    for (let i = 0; i < this.props.length; i++) {
      const p = this.props[i];
      if (!p.broken) {
        const d = Math.hypot(p.x - px, p.z - pz);
        const radius = p.kind === 'shelter' ? 2.4 : 1.7;
        if (d < radius && Math.abs(speed) > 4.5) {
          p.broken = true;
          hitCount++;
          const launch = Math.max(8, Math.abs(speed) * 0.65);
          p.vx = fx * launch + (p.x - px) * 3.5;
          p.vz = fz * launch + (p.z - pz) * 3.5;
          p.vy = p.kind === 'lamp' ? 3.5 : 7.5;
          p.spin = (Math.random() > 0.5 ? 1 : -1) * 7.5;
          audio.playCrash(p.kind === 'cone' ? 0.2 : 0.45);
          if (p.kind === 'hydrant') {
            p.geyserTimer = 14.0;
            const geyser = new THREE.Mesh(this.geyserGeo, this.geyserMat);
            geyser.position.set(p.x, 3.6, p.z);
            this.group.add(geyser);
            this.geyserMeshes.push({ mesh: geyser, x: p.x, z: p.z, timer: 14.0 });
            vfx.emitDebris(p.x, 1.2, p.z, '#bae6fd', 18);
          } else if (p.kind === 'lamp') {
            vfx.emitImpactSparks(p.x, 2.5, p.z, 16);
          } else if (p.kind === 'shelter') {
            p.mesh.visible = false;
            vfx.emitDebris(p.x, 1.4, p.z, '#bae6fd', 22);
          }
        }
      } else if (p.mesh.visible && p.mesh.position.y > -0.2) {
        p.vy -= 22 * dt;
        p.mesh.position.x += p.vx * dt;
        p.mesh.position.y = Math.max(0.15, p.mesh.position.y + p.vy * dt);
        p.mesh.position.z += p.vz * dt;
        p.mesh.rotation.x += p.spin * dt;
        p.mesh.rotation.z += p.spin * 0.5 * dt;
        if (p.mesh.position.y <= 0.16) {
          p.vx *= 0.85;
          p.vz *= 0.85;
          p.vy = 0;
          p.spin *= 0.72;
        }
      }
    }

    for (let i = this.geyserMeshes.length - 1; i >= 0; i--) {
      const g = this.geyserMeshes[i];
      g.timer -= dt;
      g.mesh.rotation.y = simTime * 9;
      g.mesh.scale.set(0.92 + Math.sin(simTime * 18) * 0.1, Math.min(1, g.timer * 0.5), 0.92 + Math.cos(simTime * 18) * 0.1);
      if (Math.hypot(g.x - px, g.z - pz) < 4.5) inHydrantSpray = true;
      if (g.timer <= 0) {
        this.group.remove(g.mesh);
        this.geyserMeshes.splice(i, 1);
      }
    }

    return { inHydrantSpray, hitCount };
  }

  public dispose(): void {
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
    this.geos.length = 0;
    this.mats.length = 0;
  }
}
