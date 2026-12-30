import * as THREE from 'three';
import { RoadblockDef, SpikeStripHazard } from '../core/types';

export interface HazardTelegraph {
  x: number;
  z: number;
  color: string;
}

interface RoadblockSlot {
  group: THREE.Group;
  flareMats: THREE.MeshBasicMaterial[];
  lightRedMats: THREE.MeshBasicMaterial[];
  lightBlueMats: THREE.MeshBasicMaterial[];
  gapBarrier: THREE.Group;
  breached: boolean;
}

const MAX_SPIKES = 12;
const MAX_TELEGRAPHS = 8;
const MAX_ROADBLOCKS = 4;

/**
 * Zero-leak reusable GPU mesh pools for tactical hazards:
 * spike strips, EMP/spike ground telegraphs, and full 3D Heat 4-5 roadblock assemblies.
 */
export class HazardPoolManager {
  private readonly spikeSlots: THREE.Mesh[] = [];
  private readonly telegraphSlots: THREE.Mesh[] = [];
  private readonly roadblockSlots: RoadblockSlot[] = [];

  private readonly sharedGeos: THREE.BufferGeometry[] = [];
  private readonly sharedMats: THREE.Material[] = [];

  private readonly spikePool: THREE.Group;
  private readonly telegraphPool: THREE.Group;
  private readonly roadblockPool: THREE.Group;

  constructor(
    spikePool: THREE.Group,
    telegraphPool: THREE.Group,
    roadblockPool: THREE.Group
  ) {
    this.spikePool = spikePool;
    this.telegraphPool = telegraphPool;
    this.roadblockPool = roadblockPool;

    this.initSpikePool();
    this.initTelegraphPool();
    this.initRoadblockPool();
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.sharedGeos.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.sharedMats.push(m);
    return m;
  }

  private initSpikePool(): void {
    const baseGeo = this.trackGeo(new THREE.BoxGeometry(7.2, 0.14, 0.95));
    const teethGeo = this.trackGeo(new THREE.BoxGeometry(6.8, 0.16, 0.22));
    const baseMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#1a1f29', roughness: 0.72, metalness: 0.45 }));
    const teethMat = this.trackMat(new THREE.MeshBasicMaterial({ color: '#ff1f5a' }));

    for (let i = 0; i < MAX_SPIKES; i++) {
      const m = new THREE.Mesh(baseGeo, baseMat);
      const t = new THREE.Mesh(teethGeo, teethMat);
      t.position.y = 0.12;
      m.add(t);
      m.visible = false;
      this.spikePool.add(m);
      this.spikeSlots.push(m);
    }
  }

  private initTelegraphPool(): void {
    const ringGeo = this.trackGeo(new THREE.RingGeometry(2.6, 3.6, 28));
    for (let i = 0; i < MAX_TELEGRAPHS; i++) {
      const mat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: '#ff1f5a',
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.72,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      const ring = new THREE.Mesh(ringGeo, mat);
      ring.rotation.x = -Math.PI / 2;
      ring.visible = false;
      this.telegraphPool.add(ring);
      this.telegraphSlots.push(ring);
    }
  }

  private initRoadblockPool(): void {
    const cruiserBodyGeo = this.trackGeo(new THREE.BoxGeometry(4.5, 0.78, 1.98));
    const cruiserCabinGeo = this.trackGeo(new THREE.BoxGeometry(2.35, 0.56, 1.72));
    const cruiserWheelGeo = this.trackGeo(new THREE.CylinderGeometry(0.36, 0.36, 0.28, 10));
    cruiserWheelGeo.rotateX(Math.PI / 2);
    const barGeo = this.trackGeo(new THREE.BoxGeometry(0.28, 0.18, 1.25));
    const barrierBoardGeo = this.trackGeo(new THREE.BoxGeometry(3.4, 0.92, 0.28));
    const barrierLegGeo = this.trackGeo(new THREE.BoxGeometry(0.22, 1.05, 0.65));
    const gapBoardGeo = this.trackGeo(new THREE.BoxGeometry(4.4, 0.85, 0.22));
    const flareGeo = this.trackGeo(new THREE.CylinderGeometry(0.14, 0.22, 0.32, 8));
    const stripeGeo = this.trackGeo(new THREE.BoxGeometry(0.65, 0.94, 0.32));

    const cruiserBodyMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.35, metalness: 0.65 }));
    const cruiserRoofMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.42, metalness: 0.25 }));
    const wheelMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#111418', roughness: 0.88, metalness: 0.1 }));
    const barrierMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.55, metalness: 0.15 }));
    const orangeMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#ff5f00', roughness: 0.45, metalness: 0.1 }));
    const gapMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#f5d000', roughness: 0.6, metalness: 0.1, transparent: true, opacity: 0.9 }));

    for (let i = 0; i < MAX_ROADBLOCKS; i++) {
      const group = new THREE.Group();
      const flareMats: THREE.MeshBasicMaterial[] = [];
      const lightRedMats: THREE.MeshBasicMaterial[] = [];
      const lightBlueMats: THREE.MeshBasicMaterial[] = [];

      const redMat = this.trackMat(new THREE.MeshBasicMaterial({ color: '#ff1f5a' }));
      const blueMat = this.trackMat(new THREE.MeshBasicMaterial({ color: '#00aaff' }));
      const flareMat = this.trackMat(new THREE.MeshBasicMaterial({ color: '#ff7a00' }));
      lightRedMats.push(redMat);
      lightBlueMats.push(blueMat);
      flareMats.push(flareMat);

      // Build two angled BPD interceptor silhouettes flanking the breach gap
      [-7.2, 7.2].forEach((offsetX, sideIdx) => {
        const unit = new THREE.Group();
        unit.position.set(offsetX, 0, sideIdx === 0 ? -0.4 : 0.4);
        unit.rotation.y = sideIdx === 0 ? 0.28 : -0.28;

        const body = new THREE.Mesh(cruiserBodyGeo, cruiserBodyMat);
        body.position.y = 0.68;
        const cabin = new THREE.Mesh(cruiserCabinGeo, cruiserRoofMat);
        cabin.position.set(-0.15, 1.32, 0);
        const lbR = new THREE.Mesh(barGeo, redMat);
        lbR.position.set(-0.1, 1.68, -0.35);
        const lbB = new THREE.Mesh(barGeo, blueMat);
        lbB.position.set(-0.1, 1.68, 0.35);

        unit.add(body, cabin, lbR, lbB);
        [-1.4, 1.4].forEach((wx) => {
          [-0.98, 0.98].forEach((wz) => {
            const w = new THREE.Mesh(cruiserWheelGeo, wheelMat);
            w.position.set(wx, 0.36, wz);
            unit.add(w);
          });
        });
        group.add(unit);
      });

      // Heavy concrete/steel chevron barricades adjacent to interceptors
      [-3.9, 3.9].forEach((bx) => {
        const board = new THREE.Mesh(barrierBoardGeo, barrierMat);
        board.position.set(bx, 0.72, 0.85);
        group.add(board);
        for (const sx of [-1.0, 0.0, 1.0]) {
          const st = new THREE.Mesh(stripeGeo, orangeMat);
          st.position.set(bx + sx, 0.72, 0.85);
          group.add(st);
        }
        for (const lx of [-1.35, 1.35]) {
          const leg = new THREE.Mesh(barrierLegGeo, wheelMat);
          leg.position.set(bx + lx, 0.52, 0.85);
          group.add(leg);
        }
      });

      // Breakable yellow polymer gap lane (repositioned per roadblock gapOffset)
      const gapBarrier = new THREE.Group();
      const gb = new THREE.Mesh(gapBoardGeo, gapMat);
      gb.position.y = 0.52;
      gapBarrier.add(gb);
      for (const lx of [-1.8, 1.8]) {
        const leg = new THREE.Mesh(barrierLegGeo, orangeMat);
        leg.position.set(lx, 0.48, 0);
        gapBarrier.add(leg);
      }
      group.add(gapBarrier);

      // Blinking road flares ahead of the barricade line so readable at 250 km/h
      [-9.5, -5.2, -1.5, 1.5, 5.2, 9.5].forEach((fx) => {
        const flare = new THREE.Mesh(flareGeo, flareMat);
        flare.position.set(fx, 0.16, 4.6);
        group.add(flare);
      });

      group.visible = false;
      this.roadblockPool.add(group);
      this.roadblockSlots.push({
        group,
        flareMats,
        lightRedMats,
        lightBlueMats,
        gapBarrier,
        breached: false,
      });
    }
  }

  public sync(
    spikes: SpikeStripHazard[],
    telegraphs: HazardTelegraph[],
    roadblocks: RoadblockDef[],
    simTime: number
  ): void {
    // Sync spike strips
    for (let i = 0; i < this.spikeSlots.length; i++) {
      const slot = this.spikeSlots[i];
      if (i < spikes.length) {
        const h = spikes[i];
        slot.visible = true;
        slot.position.set(h.x, 0.08, h.z);
        slot.rotation.y = h.heading;
      } else {
        slot.visible = false;
      }
    }

    // Sync ground telegraph rings
    const pulse = 1 + 0.45 * Math.sin(simTime * 14);
    for (let i = 0; i < this.telegraphSlots.length; i++) {
      const ring = this.telegraphSlots[i];
      if (i < telegraphs.length) {
        const tg = telegraphs[i];
        ring.visible = true;
        ring.position.set(tg.x, 0.14, tg.z);
        ring.scale.set(pulse, pulse, 1);
        (ring.material as THREE.MeshBasicMaterial).color.set(tg.color);
      } else {
        ring.visible = false;
      }
    }

    // Sync Heat 4-5 roadblock assemblies
    const strobe = Math.floor(simTime * 10) % 2 === 0;
    const flarePulse = 0.55 + 0.45 * Math.sin(simTime * 16);
    for (let i = 0; i < this.roadblockSlots.length; i++) {
      const slot = this.roadblockSlots[i];
      if (i < roadblocks.length) {
        const rb = roadblocks[i];
        slot.group.visible = true;
        slot.group.position.set(rb.x, 0, rb.z);
        slot.group.rotation.y = rb.heading;
        slot.gapBarrier.position.set(rb.gapOffset, 0, 0.85);
        slot.gapBarrier.visible = !rb.breached;
        for (const m of slot.lightRedMats) {
          m.color.set(strobe ? '#ff1f5a' : '#4a0717');
        }
        for (const m of slot.lightBlueMats) {
          m.color.set(strobe ? '#06334d' : '#00b4ff');
        }
        for (const m of slot.flareMats) {
          m.color.setRGB(1.0 * flarePulse, 0.45 * flarePulse, 0.05);
        }
      } else {
        slot.group.visible = false;
      }
    }
  }

  public dispose(): void {
    for (const s of this.spikeSlots) this.spikePool.remove(s);
    for (const t of this.telegraphSlots) this.telegraphPool.remove(t);
    for (const r of this.roadblockSlots) this.roadblockPool.remove(r.group);
    for (const g of this.sharedGeos) g.dispose();
    for (const m of this.sharedMats) m.dispose();
    this.spikeSlots.length = 0;
    this.telegraphSlots.length = 0;
    this.roadblockSlots.length = 0;
    this.sharedGeos.length = 0;
    this.sharedMats.length = 0;
  }
}
