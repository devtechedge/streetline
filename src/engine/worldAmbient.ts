import * as THREE from 'three';
import { BayshoreWorld } from '../core/world';

interface HarborBoat {
  group: THREE.Group;
  centerX: number;
  centerZ: number;
  radius: number;
  speed: number;
  phase: number;
}

/**
 * Living Bayshore world actors:
 * - Heat 5 BPD Police Helicopter hull attached above city.chopperSpotlight
 * - Elevated light-rail monorail gliding across the highway ridge
 * - Bobbing harbor vessels across Bayshore water
 * - Glowing animated LED billboards overlooking Downtown
 * - Repair / cool-down arch bays anchored over gas-station activities
 */
export class WorldAmbientSystem {
  public readonly group = new THREE.Group();
  private readonly chopperHull = new THREE.Group();
  private readonly mainRotor: THREE.Mesh;
  private readonly tailRotor: THREE.Mesh;
  private readonly chopperStrobeRed: THREE.MeshBasicMaterial;
  private readonly chopperStrobeBlue: THREE.MeshBasicMaterial;
  private readonly monorailTrain = new THREE.Group();
  private readonly boats: HarborBoat[] = [];
  private readonly billboardTexes: THREE.CanvasTexture[] = [];
  private readonly repairArchMats: THREE.MeshBasicMaterial[] = [];
  private pedMesh: THREE.InstancedMesh | null = null;
  private umbrellaMesh: THREE.InstancedMesh | null = null;
  private readonly pedData: Array<{ x: number; z: number; dx: number; dz: number; phase: number; speed: number }> = [];
  private readonly pedDummy = new THREE.Object3D();
  private lighthouseBeam: THREE.Group | null = null;

  private readonly geos: THREE.BufferGeometry[] = [];
  private readonly mats: THREE.Material[] = [];

  constructor(world: BayshoreWorld, chopperSpotlight: THREE.Group) {
    // 1) Attach circling BPD Chopper 3D hull directly above the spotlight cone
    const bodyMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.35, metalness: 0.65 }));
    const accentMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.45, metalness: 0.25 }));
    const canopyMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#0ea5e9', roughness: 0.14, metalness: 0.85, transparent: true, opacity: 0.82 }));
    const bladeMat = this.trackMat(new THREE.MeshBasicMaterial({ color: '#0b0f17', transparent: true, opacity: 0.72 }));
    this.chopperStrobeRed = this.trackMat(new THREE.MeshBasicMaterial({ color: '#ff1f5a' }));
    this.chopperStrobeBlue = this.trackMat(new THREE.MeshBasicMaterial({ color: '#00aaff' }));

    const fuselage = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.4, 1.9, 6.2)), bodyMat);
    const nose = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.0, 1.25, 2.2)), canopyMat);
    nose.position.set(0, -0.1, -3.5);
    nose.rotation.x = 0.25;
    const stripe = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.5, 0.42, 4.6)), accentMat);
    stripe.position.set(0, 0.15, 0.2);
    const boom = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.75, 0.78, 6.8)), bodyMat);
    boom.position.set(0, 0.22, 6.0);
    const tailFin = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.24, 2.1, 1.5)), accentMat);
    tailFin.position.set(0, 0.9, 8.9);

    // Landing skids
    [-1.4, 1.4].forEach((sx) => {
      const skid = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.18, 0.18, 5.2)), accentMat);
      skid.position.set(sx, -1.45, -0.2);
      const strutF = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.12, 0.9, 0.16)), bodyMat);
      strutF.position.set(sx * 0.85, -1.0, -1.6);
      strutF.rotation.z = sx > 0 ? -0.35 : 0.35;
      const strutB = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.12, 0.9, 0.16)), bodyMat);
      strutB.position.set(sx * 0.85, -1.0, 1.2);
      strutB.rotation.z = sx > 0 ? -0.35 : 0.35;
      this.chopperHull.add(skid, strutF, strutB);
    });

    this.mainRotor = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(13.5, 0.1, 0.55)), bladeMat);
    const mainRotorCross = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.55, 0.1, 13.5)), bladeMat);
    this.mainRotor.add(mainRotorCross);
    this.mainRotor.position.set(0, 1.55, 0);

    this.tailRotor = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.12, 2.8, 0.28)), bladeMat);
    this.tailRotor.position.set(0.45, 0.9, 9.2);

    const strobeR = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.28, 8, 8)), this.chopperStrobeRed);
    strobeR.position.set(-1.35, -0.45, -1.2);
    const strobeB = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.28, 8, 8)), this.chopperStrobeBlue);
    strobeB.position.set(1.35, -0.45, -1.2);

    const searchLens = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(0.42, 8, 8)),
      this.trackMat(new THREE.MeshBasicMaterial({ color: '#e6f4ff' }))
    );
    searchLens.position.set(0, -1.05, -2.8);

    this.chopperHull.add(fuselage, nose, stripe, boom, tailFin, this.mainRotor, this.tailRotor, strobeR, strobeB, searchLens);
    this.chopperHull.position.set(0, 62, 0);
    chopperSpotlight.add(this.chopperHull);

    // 2) Elevated Bayshore Monorail gliding along the northern ridge viaduct
    this.buildMonorailViaduct();

    // 3) Harbor vessels drifting around the outer water perimeter
    this.buildHarborBoats();

    // 4) Animated Downtown LED Billboards
    this.buildDowntownBillboards();

    // 5) Glowing Repair / Cool-Down arch bays anchored over gas stations
    this.buildRepairBays(world);

    // 6) GPU-instanced sidewalk pedestrian silhouettes (umbrella-equipped during rain!)
    this.buildPedestrians(world);

    // 7) Rotating harbor lighthouse beacon overlooking Bayshore Docks
    this.buildLighthouse();
  }

  private buildPedestrians(world: BayshoreWorld): void {
    const count = 44;
    const pedGeo = this.trackGeo(new THREE.CylinderGeometry(0.22, 0.28, 1.65, 6));
    const pedMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.78 }));
    this.pedMesh = new THREE.InstancedMesh(pedGeo, pedMat, count);
    this.pedMesh.frustumCulled = false;

    const umbGeo = this.trackGeo(new THREE.ConeGeometry(0.62, 0.26, 7));
    const umbMat = this.trackMat(new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.85 }));
    this.umbrellaMesh = new THREE.InstancedMesh(umbGeo, umbMat, count);
    this.umbrellaMesh.visible = false;
    this.umbrellaMesh.frustumCulled = false;

    const palette = ['#f43f5e', '#38bdf8', '#facc15', '#a78bfa', '#e2e8f0', '#fb923c', '#34d399'];
    const c = new THREE.Color();
    let placed = 0;
    for (let i = 0; i < world.roads.length && placed < count; i++) {
      const seg = world.roads[i];
      if (seg.isHighway || seg.y1 !== 0 || seg.y2 !== 0) continue;
      const dx = seg.x2 - seg.x1;
      const dz = seg.z2 - seg.z1;
      const len = Math.hypot(dx, dz);
      if (len < 70) continue;
      const nx = -dz / len;
      const nz = dx / len;
      const side = placed % 2 === 0 ? 1 : -1;
      const sx = seg.x1 + dx * 0.25 + nx * (seg.width * 0.5 + 3.2) * side;
      const sz = seg.z1 + dz * 0.25 + nz * (seg.width * 0.5 + 3.2) * side;
      this.pedData.push({
        x: sx,
        z: sz,
        dx: (dx / len) * (placed % 2 === 0 ? 1 : -1),
        dz: (dz / len) * (placed % 2 === 0 ? 1 : -1),
        phase: placed * 0.7,
        speed: 1.1 + (placed % 5) * 0.2,
      });
      c.set(palette[placed % palette.length]);
      this.pedMesh.setColorAt(placed, c);
      placed++;
    }
    this.pedMesh.count = placed;
    this.umbrellaMesh.count = placed;
    if (this.pedMesh.instanceColor) this.pedMesh.instanceColor.needsUpdate = true;
    this.group.add(this.pedMesh, this.umbrellaMesh);
  }

  private buildLighthouse(): void {
    const tower = new THREE.Group();
    const base = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(2.8, 4.4, 34, 12)),
      this.trackMat(new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.7 }))
    );
    base.position.y = 17;
    const band = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(3.35, 3.85, 7, 12)),
      this.trackMat(new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.6 }))
    );
    band.position.y = 20;
    this.lighthouseBeam = new THREE.Group();
    this.lighthouseBeam.position.y = 34.5;
    const beamGeo = this.trackGeo(new THREE.ConeGeometry(8, 120, 12, 1, true));
    beamGeo.rotateX(Math.PI / 2);
    beamGeo.translate(0, 0, 60);
    const beamMat = this.trackMat(new THREE.MeshBasicMaterial({
      color: '#fef08a',
      transparent: true,
      opacity: 0.14,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }));
    const beam = new THREE.Mesh(beamGeo, beamMat);
    this.lighthouseBeam.add(beam);
    tower.add(base, band, this.lighthouseBeam);
    tower.position.set(840, 0, 740);
    this.group.add(tower);
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.geos.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.mats.push(m);
    return m;
  }

  private buildMonorailViaduct(): void {
    const railMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#1f2937', roughness: 0.72, metalness: 0.35 }));
    const trainMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#e5e7eb', roughness: 0.28, metalness: 0.6 }));
    const windowGlowMat = this.trackMat(new THREE.MeshBasicMaterial({ color: '#00f0ff' }));

    // Elevated guideway spanning east-west across the north skyline ridge
    const beam = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1180, 1.4, 3.8)), railMat);
    beam.position.set(0, 26, -340);
    this.group.add(beam);

    const pillarGeo = this.trackGeo(new THREE.BoxGeometry(2.4, 26, 2.4));
    for (let x = -540; x <= 540; x += 120) {
      const p = new THREE.Mesh(pillarGeo, railMat);
      p.position.set(x, 13, -340);
      this.group.add(p);
    }

    // 3-car sleek monorail consist
    const carGeo = this.trackGeo(new THREE.BoxGeometry(18, 3.2, 3.2));
    const winGeo = this.trackGeo(new THREE.BoxGeometry(15, 0.9, 3.35));
    for (let i = -1; i <= 1; i++) {
      const car = new THREE.Mesh(carGeo, trainMat);
      car.position.x = i * 20;
      const win = new THREE.Mesh(winGeo, windowGlowMat);
      win.position.set(i * 20, 0.35, 0);
      this.monorailTrain.add(car, win);
    }
    this.monorailTrain.position.set(0, 28.4, -340);
    this.group.add(this.monorailTrain);
  }

  private buildHarborBoats(): void {
    const hullMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.65, metalness: 0.25 }));
    const deckMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.55, metalness: 0.1 }));
    const mastGlow = this.trackMat(new THREE.MeshBasicMaterial({ color: '#ffd166' }));
    const hullGeo = this.trackGeo(new THREE.BoxGeometry(6.5, 2.2, 18));
    const cabinGeo = this.trackGeo(new THREE.BoxGeometry(4.4, 2.6, 6.2));
    const lightGeo = this.trackGeo(new THREE.SphereGeometry(0.45, 6, 6));

    const spots = [
      { cx: 1180, cz: 260, r: 90, spd: 0.08, ph: 0.2 },
      { cx: -1160, cz: -180, r: 120, spd: -0.06, ph: 1.9 },
      { cx: 340, cz: 1200, r: 130, spd: 0.07, ph: 3.4 },
      { cx: -320, cz: -1240, r: 115, spd: -0.065, ph: 5.0 },
    ];
    for (const s of spots) {
      const g = new THREE.Group();
      const hull = new THREE.Mesh(hullGeo, hullMat);
      hull.position.y = -0.2;
      const cabin = new THREE.Mesh(cabinGeo, deckMat);
      cabin.position.set(0, 1.8, -1.8);
      const light = new THREE.Mesh(lightGeo, mastGlow);
      light.position.set(0, 3.8, -1.8);
      g.add(hull, cabin, light);
      this.group.add(g);
      this.boats.push({ group: g, centerX: s.cx, centerZ: s.cz, radius: s.r, speed: s.spd, phase: s.ph });
    }
  }

  private buildDowntownBillboards(): void {
    const configs = [
      { x: 54, y: 24, z: -135, ry: 0.2, title: 'BAYSHORE GRAND', sub: 'WEEK 4 SHOWDOWN', bg: '#0b1020', fg: '#f5d000', accent: '#ff1f5a' },
      { x: -58, y: 22, z: -90, ry: -0.35, title: 'OVERDRIVE GT', sub: 'ZERO LIMITS', bg: '#0d0924', fg: '#00f0ff', accent: '#ff2e93' },
      { x: 56, y: 20, z: 125, ry: -Math.PI + 0.25, title: 'NOCTURNE RADIO', sub: 'SYNTH · PHONK · BREAKS', bg: '#150819', fg: '#ff5f00', accent: '#00f0ff' },
    ];
    const frameGeo = this.trackGeo(new THREE.BoxGeometry(18.8, 7.8, 0.8));
    const screenGeo = this.trackGeo(new THREE.PlaneGeometry(18, 7));
    const frameMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.6, metalness: 0.5 }));

    for (const c of configs) {
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 192;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = c.bg;
        ctx.fillRect(0, 0, 512, 192);
        ctx.strokeStyle = c.accent;
        ctx.lineWidth = 8;
        ctx.strokeRect(8, 8, 496, 176);
        ctx.fillStyle = c.fg;
        ctx.font = 'italic bold 46px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(c.title, 256, 92);
        ctx.fillStyle = '#e2e8f0';
        ctx.font = 'bold 24px monospace';
        ctx.fillText(c.sub, 256, 142);
      }
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      this.billboardTexes.push(tex);
      const sMat = this.trackMat(new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
      const g = new THREE.Group();
      const frame = new THREE.Mesh(frameGeo, frameMat);
      const screen = new THREE.Mesh(screenGeo, sMat);
      screen.position.z = 0.45;
      g.add(frame, screen);
      g.position.set(c.x, c.y, c.z);
      g.rotation.y = c.ry;
      this.group.add(g);
    }
  }

  private buildRepairBays(world: BayshoreWorld): void {
    const pillarGeo = this.trackGeo(new THREE.BoxGeometry(0.9, 6.2, 0.9));
    const headerGeo = this.trackGeo(new THREE.BoxGeometry(11.6, 1.0, 1.3));
    const ringGeo = this.trackGeo(new THREE.RingGeometry(4.8, 5.8, 32));
    const pillarMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.45, metalness: 0.6 }));

    for (const act of world.activities) {
      if (act.kind !== 'gasStation') continue;
      const glowMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: '#10b981',
          transparent: true,
          opacity: 0.72,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      this.repairArchMats.push(glowMat);
      const arch = new THREE.Group();
      const pL = new THREE.Mesh(pillarGeo, pillarMat);
      pL.position.set(-5.3, 3.1, 0);
      const pR = new THREE.Mesh(pillarGeo, pillarMat);
      pR.position.set(5.3, 3.1, 0);
      const top = new THREE.Mesh(headerGeo, glowMat);
      top.position.set(0, 6.4, 0);
      const ring = new THREE.Mesh(ringGeo, glowMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.08;
      arch.add(pL, pR, top, ring);
      arch.position.set(act.x, 0, act.z);
      this.group.add(arch);
    }
  }

  public update(simTime: number, chopperActive: boolean, isPursuit: boolean): void {
    // Chopper rotor spin & circling bank angle
    if (chopperActive) {
      this.mainRotor.rotation.y = simTime * 28;
      this.tailRotor.rotation.x = simTime * 36;
      const flash = Math.floor(simTime * 8) % 2 === 0;
      this.chopperStrobeRed.color.set(flash ? '#ff1f5a' : '#3a0612');
      this.chopperStrobeBlue.color.set(flash ? '#042a40' : '#00b8ff');
      this.chopperHull.rotation.y = simTime * 0.55;
      this.chopperHull.rotation.z = Math.sin(simTime * 0.9) * 0.14;
    }

    // Monorail glides smoothly end-to-end across the skyline ridge
    const railSpan = 560;
    const tRail = Math.sin(simTime * 0.085);
    this.monorailTrain.position.x = tRail * railSpan;

    // Boats cruise in wide harbor ovals with gentle roll
    for (const b of this.boats) {
      const a = simTime * b.speed + b.phase;
      const nx = b.centerX + Math.cos(a) * b.radius;
      const nz = b.centerZ + Math.sin(a) * b.radius * 0.65;
      b.group.position.set(nx, Math.sin(simTime * 1.4 + b.phase) * 0.25, nz);
      b.group.rotation.y = -a + (b.speed > 0 ? 0 : Math.PI);
      b.group.rotation.z = Math.sin(simTime * 1.8 + b.phase) * 0.04;
    }

    // Subtle LED ticker scroll across downtown billboards
    for (let i = 0; i < this.billboardTexes.length; i++) {
      this.billboardTexes[i].offset.x = Math.sin(simTime * 0.18 + i) * 0.04;
    }

    // Pulse repair arch bay color (cyan while in cooldown/pursuit, emerald ready)
    const archPulse = 0.58 + 0.28 * Math.sin(simTime * 3.5);
    for (const m of this.repairArchMats) {
      m.opacity = archPulse;
      m.color.set(isPursuit ? '#00f0ff' : '#10b981');
    }

    // Rotate harbor lighthouse beacon
    if (this.lighthouseBeam) {
      this.lighthouseBeam.rotation.y = simTime * 0.65;
    }

    // Update GPU-instanced pedestrians & rain umbrellas
    if (this.pedMesh && this.umbrellaMesh) {
      for (let i = 0; i < this.pedData.length; i++) {
        const pd = this.pedData[i];
        const stroll = Math.sin(simTime * 0.35 + pd.phase) * 14 * pd.speed;
        const bob = Math.abs(Math.sin(simTime * 5.2 + pd.phase)) * 0.08;
        const px = pd.x + pd.dx * stroll;
        const pz = pd.z + pd.dz * stroll;
        this.pedDummy.position.set(px, 0.85 + bob, pz);
        this.pedDummy.rotation.set(0, Math.atan2(pd.dx, pd.dz), 0);
        this.pedDummy.scale.set(1, 1, 1);
        this.pedDummy.updateMatrix();
        this.pedMesh.setMatrixAt(i, this.pedDummy.matrix);
        if (this.umbrellaMesh.visible) {
          this.pedDummy.position.set(px, 2.02 + bob, pz);
          this.pedDummy.updateMatrix();
          this.umbrellaMesh.setMatrixAt(i, this.pedDummy.matrix);
        }
      }
      this.pedMesh.instanceMatrix.needsUpdate = true;
      if (this.umbrellaMesh.visible) this.umbrellaMesh.instanceMatrix.needsUpdate = true;
    }
  }

  public setRainActive(active: boolean): void {
    if (this.umbrellaMesh) this.umbrellaMesh.visible = active;
  }

  public dispose(): void {
    this.chopperHull.parent?.remove(this.chopperHull);
    for (const tex of this.billboardTexes) tex.dispose();
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
    this.billboardTexes.length = 0;
    this.geos.length = 0;
    this.mats.length = 0;
    this.boats.length = 0;
  }
}
