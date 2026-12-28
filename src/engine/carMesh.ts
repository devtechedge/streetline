import * as THREE from 'three';
import { RimStyle, VehicleCustomization, VehicleSpec, WrapLayer } from '../core/types';
import {
  createBrakeRotorTexture,
  createCarbonFiberTexture,
  createHeadlightBeamTexture,
} from './proceduralTextures';

export interface VehicleMeshBundle {
  group: THREE.Group;
  bodyPivot: THREE.Group;
  wheels: THREE.Object3D[];
  frontWheelPivots: THREE.Object3D[];
  underglow?: THREE.Mesh;
  lightbarRed?: THREE.Mesh;
  lightbarBlue?: THREE.Mesh;
  headlightMat: THREE.MeshStandardMaterial;
  taillightMat: THREE.MeshStandardMaterial;
  exhaustFlames: THREE.Mesh[];
  headlightCones: THREE.Mesh[];
  esfDome?: THREE.Mesh;
  wrapTexture?: THREE.CanvasTexture;
}

// Shared procedural assets cached lazily across vehicles
let cachedCarbonTex: THREE.CanvasTexture | null = null;
let cachedRotorTex: THREE.CanvasTexture | null = null;
let cachedBeamTex: THREE.CanvasTexture | null = null;
let cachedShadowTex: THREE.CanvasTexture | null = null;

function getSharedCarbon(maxAnisotropy: number): THREE.CanvasTexture {
  if (!cachedCarbonTex) cachedCarbonTex = createCarbonFiberTexture(maxAnisotropy);
  return cachedCarbonTex;
}
function getSharedRotor(maxAnisotropy: number): THREE.CanvasTexture {
  if (!cachedRotorTex) cachedRotorTex = createBrakeRotorTexture(maxAnisotropy);
  return cachedRotorTex;
}
function getSharedBeam(): THREE.CanvasTexture {
  if (!cachedBeamTex) cachedBeamTex = createHeadlightBeamTexture();
  return cachedBeamTex;
}
function getSharedContactShadowTex(): THREE.CanvasTexture {
  if (cachedShadowTex) return cachedShadowTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(128, 128, 18, 128, 128, 120);
  g.addColorStop(0, 'rgba(0,0,0,0.88)');
  g.addColorStop(0.48, 'rgba(0,0,0,0.56)');
  g.addColorStop(0.78, 'rgba(0,0,0,0.2)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  cachedShadowTex = new THREE.CanvasTexture(c);
  return cachedShadowTex;
}

function drawWrapShape(ctx: CanvasRenderingContext2D, layer: WrapLayer, w: number, h: number): void {
  ctx.save();
  ctx.globalAlpha = layer.opacity;
  ctx.fillStyle = layer.color;
  ctx.translate(layer.x * w, layer.y * h);
  ctx.rotate((layer.rotation * Math.PI) / 180);
  const s = layer.scale;
  switch (layer.shape) {
    case 'stripe':
      ctx.fillRect(-26 * s, -h * 0.65 * s, 52 * s, h * 1.3 * s);
      break;
    case 'slash':
      ctx.beginPath();
      ctx.moveTo(-180 * s, -36 * s);
      ctx.lineTo(180 * s, -8 * s);
      ctx.lineTo(180 * s, 28 * s);
      ctx.lineTo(-180 * s, 0);
      ctx.closePath();
      ctx.fill();
      break;
    case 'chevron':
      ctx.beginPath();
      ctx.moveTo(0, -100 * s);
      ctx.lineTo(140 * s, 60 * s);
      ctx.lineTo(90 * s, 60 * s);
      ctx.lineTo(0, -40 * s);
      ctx.lineTo(-90 * s, 60 * s);
      ctx.lineTo(-140 * s, 60 * s);
      ctx.closePath();
      ctx.fill();
      break;
    case 'bolt':
      ctx.beginPath();
      ctx.moveTo(-20 * s, -120 * s);
      ctx.lineTo(50 * s, -10 * s);
      ctx.lineTo(0, -10 * s);
      ctx.lineTo(28 * s, 120 * s);
      ctx.lineTo(-55 * s, 8 * s);
      ctx.lineTo(-4 * s, 8 * s);
      ctx.closePath();
      ctx.fill();
      break;
    case 'block':
      ctx.fillRect(-90 * s, -55 * s, 180 * s, 110 * s);
      break;
    case 'circle':
      ctx.beginPath();
      ctx.arc(0, 0, 72 * s, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'checkers':
      for (let r = -2; r < 2; r++) {
        for (let c = -3; c < 3; c++) {
          if ((r + c) % 2 === 0) ctx.fillRect(c * 28 * s, r * 28 * s, 28 * s, 28 * s);
        }
      }
      break;
  }
  ctx.restore();
}

export function createWrapCanvasTexture(cust: VehicleCustomization, maxAnisotropy = 4): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = cust.primaryColor;
  ctx.fillRect(0, 0, 512, 512);

  if (cust.finish === 'colorShift') {
    const grad = ctx.createLinearGradient(0, 0, 512, 512);
    grad.addColorStop(0, cust.primaryColor);
    grad.addColorStop(0.55, cust.accentColor);
    grad.addColorStop(1, cust.secondaryColor);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);
  }

  for (const layer of cust.wraps) {
    drawWrapShape(ctx, layer, 512, 512);
  }

  // Subtle metallic micro-flake shimmer for automotive clearcoat depth
  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  for (let i = 0; i < 650; i++) {
    ctx.fillRect(Math.random() * 512, Math.random() * 512, 1.5, 1.5);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function createPlateTexture(text: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0e1420';
  ctx.fillRect(0, 0, 256, 64);
  ctx.strokeStyle = '#f5d000';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 248, 56);
  ctx.fillStyle = '#f5d000';
  ctx.font = 'bold 12px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('BAYSHORE', 128, 17);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 30px ui-sans-serif, system-ui, monospace';
  ctx.textBaseline = 'middle';
  ctx.fillText((text || 'STRTLNE').slice(0, 8), 128, 41);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createContactShadow(w: number, l: number): THREE.Mesh {
  const mat = new THREE.MeshBasicMaterial({
    map: getSharedContactShadowTex(),
    transparent: true,
    depthWrite: false,
    opacity: 0.92,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, l), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.025;
  return mesh;
}

function getFinishProps(finish: VehicleCustomization['finish']) {
  switch (finish) {
    case 'matte':
      return { roughness: 0.68, metalness: 0.22, clearcoat: 0.05, clearcoatRoughness: 0.45, envMapIntensity: 0.7 };
    case 'pearl':
      return { roughness: 0.16, metalness: 0.65, clearcoat: 1.0, clearcoatRoughness: 0.04, envMapIntensity: 1.5 };
    case 'chrome':
      return { roughness: 0.06, metalness: 0.98, clearcoat: 1.0, clearcoatRoughness: 0.02, envMapIntensity: 1.85 };
    case 'colorShift':
      return { roughness: 0.14, metalness: 0.88, clearcoat: 1.0, clearcoatRoughness: 0.03, envMapIntensity: 1.65 };
    default:
      // Realistic glossy factory metallic clearcoat
      return { roughness: 0.18, metalness: 0.62, clearcoat: 1.0, clearcoatRoughness: 0.05, envMapIntensity: 1.45 };
  }
}

/**
 * Generates lower body-only tub silhouette (below beltline) so painted lower hull sits solidly
 * around the sculpted recessed cabin glasshouse.
 */
function buildLowerTubProfile(spec: VehicleSpec, l: number, h: number): THREE.Shape {
  const half = l * 0.5;
  const s = new THREE.Shape();
  const frontNose = spec.archetype === 'supercar' || spec.archetype === 'hypercar' ? 0.24 : 0.34;
  const beltH = spec.archetype === 'supercar' || spec.archetype === 'hypercar' ? h * 0.48 : h * 0.5;

  s.moveTo(-half, 0.02);
  s.lineTo(-half + 0.06, frontNose);
  s.quadraticCurveTo(-half + 0.36, beltH * 0.9, -half + 1.15, beltH * 0.96);
  s.lineTo(half - 0.55, beltH * 1.04);
  s.quadraticCurveTo(half - 0.12, beltH * 1.02, half, frontNose + 0.08);
  s.lineTo(half - 0.06, 0.04);
  s.closePath();
  return s;
}

/**
 * Detailed multi-part wheel with Lathe-profiled tire, deep alloy barrel,
 * distinct spokes per RimStyle, hubcap, drilled brake rotor disc, and tucked caliper!
 */
function buildDetailedWheel(
  radius: number,
  width: number,
  rimStyle: RimStyle,
  tireMat: THREE.Material,
  rimMat: THREE.Material,
  rotorMat: THREE.Material,
  caliperMat: THREE.Material,
  isLeft: boolean
): { pivot: THREE.Group; wheel: THREE.Group } {
  const pivot = new THREE.Group();
  const wheel = new THREE.Group();
  const side = isLeft ? -1 : 1;

  // Rounded-shoulder Lathe tire profile for authentic rubber bulge
  const hw = width * 0.5;
  const rInner = radius * 0.68;
  const pts = [
    new THREE.Vector2(rInner, -hw * 0.86),
    new THREE.Vector2(radius * 0.85, -hw * 0.98),
    new THREE.Vector2(radius * 0.98, -hw * 0.86),
    new THREE.Vector2(radius, -hw * 0.65),
    new THREE.Vector2(radius, hw * 0.65),
    new THREE.Vector2(radius * 0.98, hw * 0.86),
    new THREE.Vector2(radius * 0.85, hw * 0.98),
    new THREE.Vector2(rInner, hw * 0.86),
  ];
  const tireGeo = new THREE.LatheGeometry(pts, 28);
  tireGeo.rotateZ(Math.PI / 2);
  const tireMesh = new THREE.Mesh(tireGeo, tireMat);
  tireMesh.castShadow = true;
  wheel.add(tireMesh);

  // Outer alloy barrel lip ring
  const barrelGeo = new THREE.CylinderGeometry(rInner * 1.03, rInner * 1.03, width * 0.86, 24, 1, true);
  barrelGeo.rotateZ(Math.PI / 2);
  const barrel = new THREE.Mesh(barrelGeo, rimMat);
  wheel.add(barrel);

  // Inner dark wheel barrel backplate
  const backDiscGeo = new THREE.CylinderGeometry(rInner * 0.96, rInner * 0.96, 0.04, 18);
  backDiscGeo.rotateZ(Math.PI / 2);
  const backDisc = new THREE.Mesh(backDiscGeo, new THREE.MeshStandardMaterial({ color: '#0b0d10', roughness: 0.9 }));
  backDisc.position.x = -side * (hw * 0.35);
  wheel.add(backDisc);

  // Outer face spoke assembly positioned cleanly inside the rim lip
  const faceX = side * (hw * 0.68);
  const spokeCount =
    rimStyle === 'split5' ? 5 :
    rimStyle === 'deepdish' ? 6 :
    rimStyle === 'mesh' ? 10 :
    rimStyle === 'turbofan' ? 12 : 7;

  const spokeGroup = new THREE.Group();
  spokeGroup.position.x = faceX;
  const spokeGeo = new THREE.BoxGeometry(
    0.025,
    rInner * (rimStyle === 'mesh' ? 0.92 : 0.88),
    rimStyle === 'mesh' ? 0.022 : rimStyle === 'split5' ? 0.058 : 0.036
  );
  for (let i = 0; i < spokeCount; i++) {
    const a = (i / spokeCount) * Math.PI * 2;
    const sp = new THREE.Mesh(spokeGeo, rimMat);
    sp.position.set(0, Math.cos(a) * rInner * 0.45, Math.sin(a) * rInner * 0.45);
    sp.rotation.x = -a;
    spokeGroup.add(sp);
  }
  // Center hubcap + chrome lip ring
  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(rInner * 0.28, rInner * 0.3, 0.05, 14).rotateZ(Math.PI / 2),
    rimMat
  );
  spokeGroup.add(hub);
  const lipRing = new THREE.Mesh(
    new THREE.TorusGeometry(rInner * 0.97, 0.024, 8, 28).rotateY(Math.PI / 2),
    rimMat
  );
  spokeGroup.add(lipRing);
  wheel.add(spokeGroup);

  // Drilled ventilated brake rotor disc tucked behind the spokes (spins with wheel)
  const rotorGeo = new THREE.CylinderGeometry(rInner * 0.78, rInner * 0.78, 0.032, 24);
  rotorGeo.rotateZ(Math.PI / 2);
  const rotor = new THREE.Mesh(rotorGeo, rotorMat);
  rotor.position.x = side * (hw * 0.32);
  wheel.add(rotor);

  pivot.add(wheel);

  // Brake caliper tucked *inside* the barrel on the rotor edge (never poking outside!)
  const caliperGeo = new THREE.BoxGeometry(0.065, rInner * 0.44, rInner * 0.26);
  const caliper = new THREE.Mesh(caliperGeo, caliperMat);
  caliper.position.set(side * (hw * 0.34), rInner * 0.14, -rInner * 0.56);
  pivot.add(caliper);

  return { pivot, wheel };
}

export function buildVehicleMesh(
  spec: VehicleSpec,
  cust: VehicleCustomization,
  options: { isCop?: boolean; maxAnisotropy?: number } = {}
): VehicleMeshBundle {
  const maxAniso = options.maxAnisotropy ?? 4;
  const group = new THREE.Group();
  const bodyPivot = new THREE.Group();
  group.add(bodyPivot);

  const shadow = createContactShadow(spec.width * 1.5, spec.length * 1.28);
  group.add(shadow);

  const fp = getFinishProps(cust.finish);
  const wrapTexture = createWrapCanvasTexture(cust, maxAniso);

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: wrapTexture,
    roughness: fp.roughness,
    metalness: fp.metalness,
    clearcoat: fp.clearcoat,
    clearcoatRoughness: fp.clearcoatRoughness,
    envMapIntensity: fp.envMapIntensity,
  });

  const carbonMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: getSharedCarbon(maxAniso),
    roughness: 0.28,
    metalness: 0.35,
    clearcoat: 0.9,
    clearcoatRoughness: 0.12,
  });

  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: '#111419',
    roughness: 0.72,
    metalness: 0.2,
  });

  const accentMat = new THREE.MeshPhysicalMaterial({
    color: cust.accentColor,
    roughness: 0.24,
    metalness: 0.65,
    clearcoat: 0.9,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#060c14',
    roughness: 0.05,
    metalness: 0.35,
    transparent: true,
    opacity: 0.72 + cust.windowTint * 0.24,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    envMapIntensity: 1.75,
  });

  const tireMat = new THREE.MeshStandardMaterial({
    color: '#13161b',
    roughness: 0.86,
    metalness: 0.06,
  });

  const rimMat = new THREE.MeshStandardMaterial({
    color: cust.rimColor,
    roughness: 0.18,
    metalness: 0.94,
    envMapIntensity: 1.6,
  });

  const rotorMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: getSharedRotor(maxAniso),
    roughness: 0.34,
    metalness: 0.88,
  });

  const caliperMat = new THREE.MeshStandardMaterial({
    color: cust.caliperColor,
    roughness: 0.28,
    metalness: 0.62,
  });

  const exhaustMat = new THREE.MeshStandardMaterial({
    color: '#c4cdd8',
    roughness: 0.18,
    metalness: 0.96,
  });

  const headlightMat = new THREE.MeshStandardMaterial({
    color: cust.headlightTint,
    emissive: cust.headlightTint,
    emissiveIntensity: 3.4,
    roughness: 0.1,
    toneMapped: false,
  });

  const taillightMat = new THREE.MeshStandardMaterial({
    color: '#ff1f3a',
    emissive: '#ff142c',
    emissiveIntensity: 2.6,
    roughness: 0.12,
    toneMapped: false,
  });

  const wheels: THREE.Object3D[] = [];
  const frontWheelPivots: THREE.Object3D[] = [];
  const exhaustFlames: THREE.Mesh[] = [];
  const headlightCones: THREE.Mesh[] = [];
  const rideOffset = cust.rideHeight;

  const flameGeo = new THREE.ConeGeometry(0.11, 0.95, 10);
  flameGeo.rotateX(Math.PI / 2);
  flameGeo.translate(0, 0, 0.48);
  const flameMat = new THREE.MeshBasicMaterial({
    color: '#38d9ff',
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });

  if (spec.isBike) {
    // Detailed leaning Superbike ("Apex-R1000")
    const baseY = 0.28 + rideOffset;
    const fairingShape = new THREE.Shape();
    fairingShape.moveTo(-0.85, 0.28);
    fairingShape.lineTo(-0.45, 0.72);
    fairingShape.quadraticCurveTo(-0.08, 0.88, 0.35, 0.62);
    fairingShape.lineTo(0.95, 0.82);
    fairingShape.lineTo(0.75, 0.54);
    fairingShape.lineTo(0.15, 0.18);
    fairingShape.lineTo(-0.62, 0.14);
    fairingShape.closePath();

    const fairingGeo = new THREE.ExtrudeGeometry(fairingShape, {
      depth: 0.46,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.06,
      bevelSegments: 3,
    });
    fairingGeo.translate(0, 0, -0.23);
    fairingGeo.rotateY(-Math.PI / 2);
    const fairing = new THREE.Mesh(fairingGeo, bodyMat);
    fairing.position.y = baseY;
    fairing.castShadow = true;
    bodyPivot.add(fairing);

    const visor = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), glassMat);
    visor.scale.set(0.95, 0.72, 1.45);
    visor.position.set(0, baseY + 0.66, -0.58);
    visor.rotation.x = -0.35;
    bodyPivot.add(visor);

    // Dual front fork tubes
    [-0.14, 0.14].forEach((fx) => {
      const fork = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.028, 0.72, 10), exhaustMat);
      fork.position.set(fx, baseY + 0.34, -0.68);
      fork.rotation.x = -0.32;
      bodyPivot.add(fork);
    });

    // Rider torso & helmet with dark reflective visor
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.38, 8, 12), darkTrimMat);
    torso.position.set(0, baseY + 0.88, 0.06);
    torso.rotation.x = -0.78;
    bodyPivot.add(torso);
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.175, 18, 14), accentMat);
    helmet.position.set(0, baseY + 1.12, -0.22);
    bodyPivot.add(helmet);
    const hVisor = new THREE.Mesh(
      new THREE.SphereGeometry(0.165, 14, 10, -Math.PI * 0.4, Math.PI * 0.8, Math.PI * 0.3, Math.PI * 0.35),
      glassMat
    );
    hVisor.position.copy(helmet.position).add(new THREE.Vector3(0, 0.01, -0.02));
    hVisor.rotation.y = Math.PI;
    bodyPivot.add(hVisor);

    // Side exhaust canister + flame
    const canister = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.045, 0.56, 12).rotateX(Math.PI / 2), exhaustMat);
    canister.position.set(0.24, baseY + 0.28, 0.62);
    canister.rotation.x = -0.18;
    bodyPivot.add(canister);
    const bf = new THREE.Mesh(flameGeo, flameMat.clone());
    bf.position.set(0.24, baseY + 0.33, 0.9);
    bf.visible = false;
    bodyPivot.add(bf);
    exhaustFlames.push(bf);

    // Headlight & tail LED
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.06), headlightMat);
    hl.position.set(0, baseY + 0.52, -0.92);
    bodyPivot.add(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.055, 0.06), taillightMat);
    tl.position.set(0, baseY + 0.72, 0.96);
    bodyPivot.add(tl);

    [-0.78, 0.76].forEach((wz, idx) => {
      const built = buildDetailedWheel(
        spec.wheelRadius, 0.2, cust.rimStyle, tireMat, rimMat, rotorMat, caliperMat, false
      );
      built.pivot.position.set(0, spec.wheelRadius, wz);
      bodyPivot.add(built.pivot);
      wheels.push(built.wheel);
      if (idx === 0) frontWheelPivots.push(built.pivot);
    });
  } else {
    // Hyper-detailed multi-part sculpted sports car
    const kitWidthMult = cust.bodyKit === 'widebody' ? 1.1 : cust.bodyKit === 'track' ? 1.06 : cust.bodyKit === 'street' ? 1.03 : 1.0;
    const w = spec.width * kitWidthMult;
    const l = spec.length;
    const h = spec.height;
    const sillY = spec.wheelRadius * 0.52 + rideOffset;

    // 1. Sculpted beveled lower body tub (ExtrudeGeometry side silhouette)
    const tubShape = buildLowerTubProfile(spec, l, h);
    const tubGeo = new THREE.ExtrudeGeometry(tubShape, {
      depth: w * 0.86,
      bevelEnabled: true,
      bevelThickness: w * 0.075,
      bevelSize: 0.065,
      bevelSegments: 4,
      curveSegments: 16,
    });
    tubGeo.translate(0, 0, -(w * 0.43));
    tubGeo.rotateY(-Math.PI / 2);
    // Top-down planar UV normalization so livery stripes & wraps align straight down the car body
    {
      const pos = tubGeo.attributes.position as THREE.BufferAttribute;
      const uv = tubGeo.attributes.uv as THREE.BufferAttribute;
      const halfW = Math.max(0.01, w * 0.54);
      const halfL = Math.max(0.01, l * 0.54);
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i);
        const vz = pos.getZ(i);
        uv.setXY(i, (vx / (halfW * 2)) + 0.5, (vz / (halfL * 2)) + 0.5);
      }
      uv.needsUpdate = true;
    }
    const tubMesh = new THREE.Mesh(tubGeo, bodyMat);
    tubMesh.position.y = sillY;
    tubMesh.castShadow = true;
    tubMesh.receiveShadow = true;
    bodyPivot.add(tubMesh);

    // 2. Smooth curved fastback glasshouse cabin (replaces flat boxy trapezoid roof!)
    const glassCabinLen = spec.archetype === 'hatch' ? l * 0.52 : spec.archetype === 'supercar' || spec.archetype === 'hypercar' ? l * 0.48 : l * 0.5;
    const glassCabinZ = spec.archetype === 'supercar' || spec.archetype === 'hypercar' ? -0.02 : 0.14;
    const cabinShape = new THREE.Shape();
    cabinShape.moveTo(-glassCabinLen * 0.56, 0.0);
    cabinShape.quadraticCurveTo(-glassCabinLen * 0.36, h * 0.38, -glassCabinLen * 0.12, h * 0.44);
    cabinShape.quadraticCurveTo(glassCabinLen * 0.16, h * 0.46, glassCabinLen * 0.4, h * 0.18);
    cabinShape.quadraticCurveTo(glassCabinLen * 0.52, h * 0.06, glassCabinLen * 0.58, 0.0);
    cabinShape.closePath();

    const cabinGeo = new THREE.ExtrudeGeometry(cabinShape, {
      depth: w * 0.68,
      bevelEnabled: true,
      bevelThickness: 0.085,
      bevelSize: 0.035,
      bevelSegments: 4,
      curveSegments: 16,
    });
    cabinGeo.translate(0, 0, -(w * 0.34));
    cabinGeo.rotateY(-Math.PI / 2);
    const cabinGlass = new THREE.Mesh(cabinGeo, glassMat);
    cabinGlass.position.set(0, sillY + h * 0.46, glassCabinZ);
    cabinGlass.castShadow = true;
    bodyPivot.add(cabinGlass);

    // Sculpted arched painted roof cap matching fastback crown
    const roofShape = new THREE.Shape();
    roofShape.moveTo(-glassCabinLen * 0.24, 0.0);
    roofShape.quadraticCurveTo(0.0, 0.075, glassCabinLen * 0.26, -0.01);
    roofShape.lineTo(glassCabinLen * 0.24, -0.045);
    roofShape.quadraticCurveTo(0.0, 0.035, -glassCabinLen * 0.22, -0.035);
    roofShape.closePath();
    const roofGeo = new THREE.ExtrudeGeometry(roofShape, {
      depth: w * 0.64,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.018,
      bevelSegments: 3,
      curveSegments: 12,
    });
    roofGeo.translate(0, 0, -(w * 0.32));
    roofGeo.rotateY(-Math.PI / 2);
    const roofCap = new THREE.Mesh(roofGeo, spec.archetype === 'hypercar' ? carbonMat : bodyMat);
    roofCap.position.set(0, sillY + h * 0.895, glassCabinZ + 0.02);
    roofCap.castShadow = true;
    bodyPivot.add(roofCap);

    // Subtle interior silhouettes visible through windshield (dash + dual bucket seats!)
    const seatGeo = new THREE.BoxGeometry(0.42, 0.4, 0.22);
    [-0.35, 0.35].forEach((sx) => {
      const seat = new THREE.Mesh(seatGeo, darkTrimMat);
      seat.position.set(sx, sillY + h * 0.6, glassCabinZ + 0.16);
      seat.rotation.x = -0.25;
      bodyPivot.add(seat);
    });
    const dash = new THREE.Mesh(new THREE.BoxGeometry(w * 0.64, 0.16, 0.34), darkTrimMat);
    dash.position.set(0, sillY + h * 0.54, glassCabinZ - glassCabinLen * 0.32);
    bodyPivot.add(dash);

    // 3. Flush painted A-pillars, sloping fastback C-pillars & door handles
    [-1, 1].forEach((side) => {
      const aPillar = new THREE.Mesh(new THREE.BoxGeometry(0.052, h * 0.44, 0.068), bodyMat);
      aPillar.position.set(side * w * 0.345, sillY + h * 0.655, glassCabinZ - glassCabinLen * 0.32);
      aPillar.rotation.x = 0.82;
      aPillar.rotation.z = side * 0.16;
      bodyPivot.add(aPillar);

      const cPillar = new THREE.Mesh(new THREE.BoxGeometry(0.068, h * 0.46, 0.15), bodyMat);
      cPillar.position.set(side * w * 0.352, sillY + h * 0.645, glassCabinZ + glassCabinLen * 0.31);
      cPillar.rotation.x = -0.96;
      cPillar.rotation.z = side * 0.18;
      bodyPivot.add(cPillar);

      // Flush dark door handle & subtle lower crease trim
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.032, 0.18), darkTrimMat);
      handle.position.set(side * w * 0.506, sillY + h * 0.42, 0.22);
      bodyPivot.add(handle);
    });

    // Subtle recessed carbon hood extractor vents sitting flush with the sculpted nose slope
    [-0.32, 0.32].forEach((vx) => {
      const vent = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.025, 0.38), darkTrimMat);
      vent.position.set(vx, sillY + h * 0.455, -l * 0.24);
      vent.rotation.x = -0.04;
      bodyPivot.add(vent);
    });

    // 4. Inboard wheel-well dark liners (never obscuring alloy spokes!) & widebody/sport fender arches
    const axleZ = [-spec.wheelbase * 0.5, spec.wheelbase * 0.5];
    axleZ.forEach((wz) => {
      [-1, 1].forEach((side) => {
        const well = new THREE.Mesh(
          new THREE.CylinderGeometry(spec.wheelRadius * 1.1, spec.wheelRadius * 1.1, 0.16, 18).rotateZ(Math.PI / 2),
          new THREE.MeshStandardMaterial({ color: '#07080a', roughness: 0.95 })
        );
        well.position.set(side * (w * 0.24), spec.wheelRadius * 1.02 + rideOffset * 0.5, wz);
        bodyPivot.add(well);

        const flareThickness = cust.bodyKit === 'widebody' || cust.bodyKit === 'track' ? 0.115 : 0.06;
        const flare = new THREE.Mesh(
          new THREE.TorusGeometry(spec.wheelRadius * 1.17, flareThickness, 8, 24, Math.PI).rotateY(Math.PI / 2),
          bodyMat
        );
        flare.position.set(side * (w * 0.49), spec.wheelRadius * 1.02 + rideOffset * 0.5, wz);
        bodyPivot.add(flare);
      });
    });

    // 5. Aggressive front aero splitter, recessed intake grille & side canards
    const splitter = new THREE.Mesh(new THREE.BoxGeometry(w * 1.06, 0.048, 0.52), carbonMat);
    splitter.position.set(0, sillY + 0.02, -l * 0.495);
    splitter.castShadow = true;
    bodyPivot.add(splitter);

    const grille = new THREE.Mesh(new THREE.BoxGeometry(w * 0.56, 0.19, 0.08), darkTrimMat);
    grille.position.set(0, sillY + 0.18, -l * 0.515);
    bodyPivot.add(grille);

    const grilleBar = new THREE.Mesh(new THREE.BoxGeometry(w * 0.52, 0.022, 0.095), exhaustMat);
    grilleBar.position.set(0, sillY + 0.2, -l * 0.516);
    bodyPivot.add(grilleBar);

    [-1, 1].forEach((side) => {
      // Side intakes
      const intake = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.09), darkTrimMat);
      intake.position.set(side * (w * 0.36), sillY + 0.17, -l * 0.51);
      bodyPivot.add(intake);

      // Carbon side rocker skirts
      const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.075, l * 0.5), carbonMat);
      skirt.position.set(side * (w * 0.505), sillY + 0.035, 0);
      bodyPivot.add(skirt);

      // Wing mirrors on sleek stems
      const stem = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.035, 0.06), darkTrimMat);
      stem.position.set(side * (w * 0.45), sillY + h * 0.54, glassCabinZ - glassCabinLen * 0.3);
      bodyPivot.add(stem);
      const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.085, 0.2), bodyMat);
      mirror.position.set(side * (w * 0.535), sillY + h * 0.57, glassCabinZ - glassCabinLen * 0.27);
      mirror.rotation.y = side * -0.25;
      bodyPivot.add(mirror);
    });

    // 6. Sculpted rear carbon diffuser with vertical aero strakes + quad/dual titanium exhausts + flame cones
    const diffuser = new THREE.Mesh(new THREE.BoxGeometry(w * 0.88, 0.18, 0.26), carbonMat);
    diffuser.position.set(0, sillY + 0.1, l * 0.485);
    bodyPivot.add(diffuser);
    [-0.42, -0.14, 0.14, 0.42].forEach((fx) => {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.16, 0.28), darkTrimMat);
      fin.position.set(fx * w * 0.8, sillY + 0.08, l * 0.495);
      bodyPivot.add(fin);
    });

    const tipGeo = new THREE.CylinderGeometry(0.056, 0.052, 0.24, 14).rotateX(Math.PI / 2);
    const tipHoleGeo = new THREE.CylinderGeometry(0.044, 0.044, 0.25, 12).rotateX(Math.PI / 2);
    const holeMat = new THREE.MeshBasicMaterial({ color: '#050608' });
    const tipPositions = spec.archetype === 'supercar' || spec.archetype === 'hypercar'
      ? [-0.52, -0.38, 0.38, 0.52]
      : [-0.52, 0.52];
    tipPositions.forEach((px) => {
      const tip = new THREE.Mesh(tipGeo, exhaustMat);
      tip.position.set(px, sillY + 0.11, l * 0.515);
      bodyPivot.add(tip);
      const hole = new THREE.Mesh(tipHoleGeo, holeMat);
      hole.position.set(px, sillY + 0.11, l * 0.518);
      bodyPivot.add(hole);
      const flame = new THREE.Mesh(flameGeo, flameMat.clone());
      flame.position.set(px, sillY + 0.11, l * 0.53);
      flame.visible = false;
      bodyPivot.add(flame);
      exhaustFlames.push(flame);
    });

    // 7. Sleek airfoil carbon GT/Swan-neck spoiler with sculpted chamfered endplates
    if (cust.spoiler === 'gt' || cust.spoiler === 'swan') {
      const wingY = sillY + (cust.spoiler === 'swan' ? h * 0.88 : h * 0.76);
      const wingShape = new THREE.Shape();
      wingShape.moveTo(-0.15, 0.0);
      wingShape.quadraticCurveTo(0.0, 0.032, 0.18, 0.042);
      wingShape.lineTo(0.18, 0.018);
      wingShape.quadraticCurveTo(0.0, 0.005, -0.15, -0.012);
      wingShape.closePath();
      const wingGeo = new THREE.ExtrudeGeometry(wingShape, { depth: w * 0.96, bevelEnabled: false, curveSegments: 8 });
      wingGeo.translate(0, 0, -(w * 0.48));
      wingGeo.rotateY(-Math.PI / 2);
      const wing = new THREE.Mesh(wingGeo, carbonMat);
      wing.position.set(0, wingY, l * 0.435);
      wing.castShadow = true;
      bodyPivot.add(wing);
      [-w * 0.485, w * 0.485].forEach((ex) => {
        const endplate = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.19, 0.38), accentMat);
        endplate.position.set(ex, wingY - 0.01, l * 0.44);
        bodyPivot.add(endplate);
      });
      [-0.36, 0.36].forEach((sx) => {
        const strut = new THREE.Mesh(new THREE.BoxGeometry(0.028, cust.spoiler === 'swan' ? 0.34 : 0.25, 0.12), darkTrimMat);
        strut.position.set(sx, wingY - 0.13, l * 0.415);
        strut.rotation.x = 0.22;
        bodyPivot.add(strut);
      });
    } else if (cust.spoiler === 'lip' || cust.spoiler === 'ducktail') {
      const lip = new THREE.Mesh(new THREE.BoxGeometry(w * 0.86, 0.075, 0.15), carbonMat);
      lip.position.set(0, sillY + h * 0.53, l * 0.465);
      lip.rotation.x = cust.spoiler === 'ducktail' ? -0.52 : -0.22;
      bodyPivot.add(lip);
    }

    // 8. Projector LED headlights + DRL light blades + volumetric road beam cones
    [-1, 1].forEach((side) => {
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.125, 0.08), darkTrimMat);
      housing.position.set(side * w * 0.33, sillY + h * 0.32, -l * 0.502);
      bodyPivot.add(housing);
      const drl = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.038, 0.09), headlightMat);
      drl.position.set(side * w * 0.33, sillY + h * 0.31, -l * 0.51);
      drl.rotation.z = side * 0.12;
      bodyPivot.add(drl);
      const lens = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), headlightMat);
      lens.position.set(side * w * 0.36, sillY + h * 0.33, -l * 0.518);
      bodyPivot.add(lens);

      // Ground-projected additive headlight beam cone
      const beamMat = new THREE.MeshBasicMaterial({
        color: cust.headlightTint,
        map: getSharedBeam(),
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const cone = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 12.5), beamMat);
      cone.rotation.x = -Math.PI / 2;
      cone.position.set(side * w * 0.34, 0.055, -l * 0.52 - 6.2);
      group.add(cone);
      headlightCones.push(cone);
    });

    // 9. Smoked full-width taillight bar + crisp twin segmented LED optical blades + lower reflectors
    const tailHousing = new THREE.Mesh(new THREE.BoxGeometry(w * 0.88, 0.115, 0.072), darkTrimMat);
    tailHousing.position.set(0, sillY + h * 0.385, l * 0.501);
    bodyPivot.add(tailHousing);

    const tailBar = new THREE.Mesh(new THREE.BoxGeometry(w * 0.82, 0.022, 0.082), taillightMat);
    tailBar.position.set(0, sillY + h * 0.395, l * 0.509);
    bodyPivot.add(tailBar);

    [-w * 0.36, -w * 0.26, w * 0.26, w * 0.36].forEach((tx) => {
      const seg = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.068, 0.086), taillightMat);
      seg.position.set(tx, sillY + h * 0.38, l * 0.51);
      bodyPivot.add(seg);
    });

    // Lower bumper safety reflectors
    const reflMat = new THREE.MeshBasicMaterial({ color: '#991b1b' });
    [-w * 0.36, w * 0.36].forEach((rx) => {
      const refl = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.022, 0.02), reflMat);
      refl.position.set(rx, sillY + 0.19, l * 0.508);
      bodyPivot.add(refl);
    });

    // 10. License plate in black pocket frame
    const plateFrame = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.16, 0.03), darkTrimMat);
    plateFrame.position.set(0, sillY + 0.24, l * 0.51);
    bodyPivot.add(plateFrame);
    const plate = new THREE.Mesh(
      new THREE.PlaneGeometry(0.51, 0.13),
      new THREE.MeshBasicMaterial({ map: createPlateTexture(cust.plateText) })
    );
    plate.position.set(0, sillY + 0.24, l * 0.528);
    bodyPivot.add(plate);

    // 11. Four detailed Lathe-tire / spoked-rim / drilled-rotor wheels with camber
    const camberRad = (cust.camber * Math.PI) / 180;
    const xPos = [-w * 0.465, w * 0.465];
    axleZ.forEach((wz, zi) => {
      xPos.forEach((wx, xi) => {
        const built = buildDetailedWheel(
          spec.wheelRadius,
          zi === 1 ? 0.34 : 0.29,
          cust.rimStyle,
          tireMat,
          rimMat,
          rotorMat,
          caliperMat,
          xi === 0
        );
        built.pivot.position.set(wx, spec.wheelRadius, wz);
        built.pivot.rotation.z = xi === 0 ? camberRad : -camberRad;
        group.add(built.pivot);
        wheels.push(built.wheel);
        if (zi === 0) frontWheelPivots.push(built.pivot);
      });
    });
  }

  // Optional soft diffused neon underglow pool
  let underglow: THREE.Mesh | undefined;
  if (cust.underglowEnabled) {
    const ugMat = new THREE.MeshBasicMaterial({
      color: cust.underglowColor,
      map: getSharedContactShadowTex(),
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    underglow = new THREE.Mesh(new THREE.PlaneGeometry(spec.width * 1.45, spec.length * 1.15), ugMat);
    underglow.rotation.x = -Math.PI / 2;
    underglow.position.y = 0.032;
    group.add(underglow);
  }

  // Police flashing LED lightbar
  let lightbarRed: THREE.Mesh | undefined;
  let lightbarBlue: THREE.Mesh | undefined;
  if (options.isCop || spec.isCopSpec) {
    const barY = spec.wheelRadius * 0.52 + spec.height * 0.96 + rideOffset;
    const barBase = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.08, 0.22), darkTrimMat);
    barBase.position.set(0, barY, 0.14);
    bodyPivot.add(barBase);
    lightbarRed = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.1, 0.2),
      new THREE.MeshStandardMaterial({ color: '#ff1122', emissive: '#ff1122', emissiveIntensity: 3.8, toneMapped: false })
    );
    lightbarRed.position.set(-0.33, barY + 0.03, 0.14);
    bodyPivot.add(lightbarRed);
    lightbarBlue = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.1, 0.2),
      new THREE.MeshStandardMaterial({ color: '#00aaff', emissive: '#0088ff', emissiveIntensity: 3.8, toneMapped: false })
    );
    lightbarBlue.position.set(0.33, barY + 0.03, 0.14);
    bodyPivot.add(lightbarBlue);
  }

  const esfDome = new THREE.Mesh(
    new THREE.SphereGeometry(Math.max(spec.length, spec.width) * 0.62, 16, 12),
    new THREE.MeshBasicMaterial({
      color: '#00f0ff',
      transparent: true,
      opacity: 0.22,
      wireframe: true,
      depthWrite: false,
    })
  );
  esfDome.position.y = 0.9;
  esfDome.visible = false;
  group.add(esfDome);

  return {
    group,
    bodyPivot,
    wheels,
    frontWheelPivots,
    underglow,
    lightbarRed,
    lightbarBlue,
    headlightMat,
    taillightMat,
    exhaustFlames,
    headlightCones,
    esfDome,
    wrapTexture,
  };
}

export function buildExtractionTruckMesh(): THREE.Group {
  const g = new THREE.Group();
  g.add(createContactShadow(5.4, 15.0));

  const cabMat = new THREE.MeshPhysicalMaterial({ color: '#171f2c', roughness: 0.32, metalness: 0.65, clearcoat: 0.8 });
  const trailerMat = new THREE.MeshStandardMaterial({ color: '#242c38', roughness: 0.48, metalness: 0.5 });
  const glassMat = new THREE.MeshPhysicalMaterial({ color: '#0a121c', roughness: 0.08, metalness: 0.4, clearcoat: 1 });
  const beaconMat = new THREE.MeshStandardMaterial({
    color: '#00e5ff',
    emissive: '#00e5ff',
    emissiveIntensity: 3.0,
    toneMapped: false,
  });

  const cab = new THREE.Mesh(new THREE.BoxGeometry(3.1, 2.8, 3.6), cabMat);
  cab.position.set(0, 1.9, -5.2);
  cab.castShadow = true;
  g.add(cab);
  const wind = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.9, 0.14), glassMat);
  wind.position.set(0, 2.45, -7.02);
  g.add(wind);

  const trailer = new THREE.Mesh(new THREE.BoxGeometry(3.4, 3.4, 9.6), trailerMat);
  trailer.position.set(0, 2.25, 1.7);
  trailer.castShadow = true;
  g.add(trailer);

  const beacon = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.22, 0.45), beaconMat);
  beacon.position.set(0, 3.45, -5.2);
  g.add(beacon);

  const bayRing = new THREE.Mesh(
    new THREE.RingGeometry(4.2, 5.1, 32),
    new THREE.MeshBasicMaterial({ color: '#00e5ff', side: THREE.DoubleSide, transparent: true, opacity: 0.65, depthWrite: false })
  );
  bayRing.rotation.x = -Math.PI / 2;
  bayRing.position.set(0, 0.08, 9.5);
  g.add(bayRing);

  const wheelGeo = new THREE.CylinderGeometry(0.62, 0.62, 0.45, 16).rotateZ(Math.PI / 2);
  const wheelMat = new THREE.MeshStandardMaterial({ color: '#101216', roughness: 0.88 });
  [-5.2, 0.4, 4.8].forEach((wz) => {
    [-1.65, 1.65].forEach((wx) => {
      const w = new THREE.Mesh(wheelGeo, wheelMat);
      w.position.set(wx, 0.62, wz);
      g.add(w);
    });
  });
  return g;
}

export function buildTrafficMesh(color: string): THREE.Group {
  const g = new THREE.Group();
  g.add(createContactShadow(2.4, 4.8));

  const isSuv = Math.random() > 0.65;
  const bodyMat = new THREE.MeshPhysicalMaterial({ color, roughness: 0.28, metalness: 0.52, clearcoat: 0.85, clearcoatRoughness: 0.1 });
  const glassMat = new THREE.MeshPhysicalMaterial({ color: '#0a121d', roughness: 0.08, metalness: 0.35, clearcoat: 1.0 });
  const wheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 14).rotateZ(Math.PI / 2);
  const wheelMat = new THREE.MeshStandardMaterial({ color: '#12151a', roughness: 0.85 });

  const bodyH = isSuv ? 0.78 : 0.62;
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.88, bodyH, 4.3), bodyMat);
  body.position.y = 0.34 + bodyH * 0.5;
  body.castShadow = true;
  g.add(body);

  const cabLen = isSuv ? 2.75 : 2.15;
  const cabH = isSuv ? 0.64 : 0.52;
  const cab = new THREE.Mesh(new THREE.BoxGeometry(1.62, cabH, cabLen), glassMat);
  cab.position.set(0, body.position.y + bodyH * 0.5 + cabH * 0.44, isSuv ? 0.32 : 0.18);
  g.add(cab);

  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.06, cabLen * 0.82), bodyMat);
  roof.position.set(0, cab.position.y + cabH * 0.5, cab.position.z);
  g.add(roof);

  [-1.4, 1.4].forEach((wz) => {
    [-0.92, 0.92].forEach((wx) => {
      const w = new THREE.Mesh(wheelGeo, wheelMat);
      w.position.set(wx, 0.34, wz);
      g.add(w);
    });
  });

  const hlMat = new THREE.MeshBasicMaterial({ color: '#fff3cc', toneMapped: false });
  const tlMat = new THREE.MeshBasicMaterial({ color: '#ff1f3a', toneMapped: false });
  [-0.62, 0.62].forEach((hx) => {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.1, 0.06), hlMat);
    hl.position.set(hx, 0.74, -2.16);
    g.add(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.06), tlMat);
    tl.position.set(hx, 0.78, 2.16);
    g.add(tl);
  });

  return g;
}
