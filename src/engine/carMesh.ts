import * as THREE from 'three';
import { RimStyle, VehicleCustomization, VehicleSpec, WrapLayer } from '../core/types';
import {
  createBrakeRotorTexture,
  createCarbonFiberTexture,
  createHeadlightBeamTexture,
  createMetallicFlakeNormalMap,
  createTireTreadTexture,
} from './proceduralTextures';

export interface VehicleMeshBundle {
  group: THREE.Group;
  bodyPivot: THREE.Group;
  wheels: THREE.Object3D[];
  frontWheelPivots: THREE.Object3D[];
  underglow?: THREE.Mesh;
  lightbarRed?: THREE.Mesh;
  lightbarBlue?: THREE.Mesh;
  policeGlowMesh?: THREE.Mesh;
  rotorMat?: THREE.MeshStandardMaterial;
  brakeStreakMeshes: THREE.Mesh[];
  headlightMat: THREE.MeshStandardMaterial;
  taillightMat: THREE.MeshStandardMaterial;
  exhaustFlames: THREE.Mesh[];
  headlightCones: THREE.Mesh[];
  esfDome?: THREE.Mesh;
  wrapTexture?: THREE.CanvasTexture;
  bodyMat?: THREE.MeshPhysicalMaterial;
  glassMat?: THREE.MeshPhysicalMaterial;
  baseRoughness?: number;
  baseClearcoat?: number;
  baseGlassRoughness?: number;
  baseBodyPosY?: number;
}

// Shared procedural assets cached lazily across vehicles
let cachedCarbonTex: THREE.CanvasTexture | null = null;
let cachedRotorTex: THREE.CanvasTexture | null = null;
let cachedBeamTex: THREE.CanvasTexture | null = null;
let cachedShadowTex: THREE.CanvasTexture | null = null;
let cachedFlakeNormTex: THREE.CanvasTexture | null = null;
let cachedTireTreadTex: THREE.CanvasTexture | null = null;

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
function getSharedFlakeNorm(maxAnisotropy: number): THREE.CanvasTexture {
  if (!cachedFlakeNormTex) cachedFlakeNormTex = createMetallicFlakeNormalMap(maxAnisotropy);
  return cachedFlakeNormTex;
}
function getSharedTireTread(maxAnisotropy: number): THREE.CanvasTexture {
  if (!cachedTireTreadTex) cachedTireTreadTex = createTireTreadTexture(maxAnisotropy);
  return cachedTireTreadTex;
}

export function getSharedVehicleTextures(): Set<THREE.Texture> {
  const set = new Set<THREE.Texture>();
  if (cachedCarbonTex) set.add(cachedCarbonTex);
  if (cachedRotorTex) set.add(cachedRotorTex);
  if (cachedBeamTex) set.add(cachedBeamTex);
  if (cachedShadowTex) set.add(cachedShadowTex);
  if (cachedFlakeNormTex) set.add(cachedFlakeNormTex);
  if (cachedTireTreadTex) set.add(cachedTireTreadTex);
  return set;
}
function getSharedContactShadowTex(): THREE.CanvasTexture {
  if (cachedShadowTex) return cachedShadowTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(128, 128, 16, 128, 128, 120);
  g.addColorStop(0, 'rgba(0,0,0,0.92)');
  g.addColorStop(0.45, 'rgba(0,0,0,0.65)');
  g.addColorStop(0.76, 'rgba(0,0,0,0.24)');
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
    case 'number':
      ctx.font = `italic bold ${Math.round(112 * s)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(layer.label || '07', 0, 0);
      break;
    case 'star':
      ctx.beginPath();
      for (let k = 0; k < 10; k++) {
        const ang = (k * Math.PI) / 5 - Math.PI / 2;
        const rad = (k % 2 === 0 ? 78 : 32) * s;
        if (k === 0) ctx.moveTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
        else ctx.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
      }
      ctx.closePath();
      ctx.fill();
      break;
    case 'wing':
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(145 * s, -48 * s);
      ctx.lineTo(120 * s, -12 * s);
      ctx.lineTo(80 * s, 18 * s);
      ctx.lineTo(0, 28 * s);
      ctx.closePath();
      ctx.fill();
      break;
  }
  ctx.restore();
  if (layer.mirror && layer.x !== 0.5) {
    drawWrapShape(ctx, { ...layer, x: 1 - layer.x, rotation: -layer.rotation, mirror: false }, w, h);
  }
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

  // Subtle automotive panel gap seam shading down doors/hood/trunk for crisp realism
  ctx.strokeStyle = 'rgba(0,0,0,0.38)';
  ctx.lineWidth = 2;
  ctx.strokeRect(108, 62, 296, 128); // hood panel gap hint
  ctx.strokeRect(114, 344, 284, 108); // trunk panel gap hint

  // Subtle metallic micro-flake shimmer
  ctx.fillStyle = 'rgba(255,255,255,0.035)';
  for (let i = 0; i < 900; i++) {
    ctx.fillRect(Math.random() * 512, Math.random() * 512, 1.4, 1.4);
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
  ctx.fillStyle = '#0c121e';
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
    opacity: 0.94,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, l), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.025;
  return mesh;
}

function getFinishProps(finish: VehicleCustomization['finish']) {
  switch (finish) {
    case 'matte':
      return { roughness: 0.66, metalness: 0.24, clearcoat: 0.06, clearcoatRoughness: 0.42, envMapIntensity: 0.75, iridescence: 0 };
    case 'pearl':
      return { roughness: 0.14, metalness: 0.68, clearcoat: 1.0, clearcoatRoughness: 0.03, envMapIntensity: 1.65, iridescence: 0.45 };
    case 'chrome':
      return { roughness: 0.05, metalness: 0.98, clearcoat: 1.0, clearcoatRoughness: 0.02, envMapIntensity: 1.95, iridescence: 0 };
    case 'colorShift':
      return { roughness: 0.12, metalness: 0.88, clearcoat: 1.0, clearcoatRoughness: 0.025, envMapIntensity: 1.75, iridescence: 0.9 };
    default:
      // Deep glossy factory metallic clearcoat
      return { roughness: 0.15, metalness: 0.66, clearcoat: 1.0, clearcoatRoughness: 0.035, envMapIntensity: 1.6, iridescence: 0.12 };
  }
}

interface LoftStation {
  z: number;
  halfW: number;      // lower sill/fender outer half-width
  midW: number;       // widest haunch crease half-width
  shoulderW: number;  // upper beltline half-width (tumblehome!)
  yBottom: number;    // underbody clearance height
  yMid: number;       // widest sculpted crease height
  yBelt: number;      // outer fender/door top height
  yCenter: number;    // center hood/roof/deck crown height
}

/**
 * Generates a smooth, organically curved multi-station lofted BufferGeometry with true automotive
 * tumblehome, muscular fender haunches, curved clamshell hood & beveled rear tail!
 * Produces continuous outward-facing vertex normals so reflections sweep like liquid glass.
 */
function buildSculptedLoftGeometry(stations: LoftStation[], maxW: number, maxL: number): THREE.BufferGeometry {
  const ringPts = 18; // closed symmetric cross-section around perimeter
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const getStationRing = (s: LoftStation): Array<[number, number]> => {
    // 18 clockwise points looking from +Z (rear) toward -Z (front): ensures outward normals
    const topBlend = (t: number) => s.yBelt + (s.yCenter - s.yBelt) * Math.cos(t * Math.PI * 0.5);
    const bot = s.yBottom;
    const mid = s.yMid;
    const belt = s.yBelt;
    return [
      [0, bot],
      [s.halfW * 0.62, bot],
      [s.halfW * 0.94, bot + (mid - bot) * 0.22],
      [s.midW, mid],
      [s.midW * 0.985, mid + (belt - mid) * 0.55],
      [s.shoulderW, belt - 0.015],
      [s.shoulderW * 0.86, topBlend(0.72)],
      [s.shoulderW * 0.58, topBlend(0.42)],
      [s.shoulderW * 0.26, topBlend(0.16)],
      [0, s.yCenter],
      [-s.shoulderW * 0.26, topBlend(0.16)],
      [-s.shoulderW * 0.58, topBlend(0.42)],
      [-s.shoulderW * 0.86, topBlend(0.72)],
      [-s.shoulderW, belt - 0.015],
      [-s.midW * 0.985, mid + (belt - mid) * 0.55],
      [-s.midW, mid],
      [-s.halfW * 0.94, bot + (mid - bot) * 0.22],
      [-s.halfW * 0.62, bot],
    ];
  };

  for (let si = 0; si < stations.length; si++) {
    const s = stations[si];
    const ring = getStationRing(s);
    for (let ri = 0; ri < ringPts; ri++) {
      const [px, py] = ring[ri];
      positions.push(px, py, s.z);
      uvs.push(px / Math.max(0.01, maxW) + 0.5, s.z / Math.max(0.01, maxL) + 0.5);
    }
  }

  for (let si = 0; si < stations.length - 1; si++) {
    const rowA = si * ringPts;
    const rowB = (si + 1) * ringPts;
    for (let ri = 0; ri < ringPts; ri++) {
      const next = (ri + 1) % ringPts;
      const a = rowA + ri;
      const b = rowA + next;
      const c = rowB + next;
      const d = rowB + ri;
      // CCW outward winding (+Y x +Z = +X on right flank)
      indices.push(a, b, c);
      indices.push(a, c, d);
    }
  }

  // Front cap (-Z outward normal)
  const frontCenterIdx = positions.length / 3;
  const s0 = stations[0];
  positions.push(0, (s0.yBottom + s0.yCenter) * 0.5, s0.z - 0.03);
  uvs.push(0.5, 0.02);
  for (let ri = 0; ri < ringPts; ri++) {
    const next = (ri + 1) % ringPts;
    indices.push(frontCenterIdx, next, ri);
  }

  // Rear cap (+Z outward normal)
  const rearCenterIdx = positions.length / 3;
  const sLast = stations[stations.length - 1];
  const lastRow = (stations.length - 1) * ringPts;
  positions.push(0, (sLast.yBottom + sLast.yCenter) * 0.5, sLast.z + 0.02);
  uvs.push(0.5, 0.98);
  for (let ri = 0; ri < ringPts; ri++) {
    const next = (ri + 1) % ringPts;
    indices.push(rearCenterIdx, lastRow + ri, lastRow + next);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates curved sports-car / supercar lower body loft stations with Coke-bottle waist
 * and muscular flared haunches over both axles!
 */
function createCarBodyStations(spec: VehicleSpec, w: number, l: number, h: number): LoftStation[] {
  const hw = w * 0.5;
  const hl = l * 0.5;
  const isMidEngine = spec.archetype === 'supercar' || spec.archetype === 'hypercar';
  const beltH = isMidEngine ? h * 0.49 : h * 0.52;
  const noseH = isMidEngine ? h * 0.25 : h * 0.34;

  return [
    // Front nose splitter lip
    { z: -hl * 1.0,  halfW: hw * 0.72, midW: hw * 0.76, shoulderW: hw * 0.66, yBottom: 0.05, yMid: noseH * 0.6,  yBelt: noseH,         yCenter: noseH + 0.03 },
    // Front bumper corner curvature
    { z: -hl * 0.92, halfW: hw * 0.9,  midW: hw * 0.95, shoulderW: hw * 0.82, yBottom: 0.04, yMid: noseH * 0.78, yBelt: noseH + 0.09,  yCenter: noseH + 0.13 },
    // Front wheel arch flare peak
    { z: -hl * 0.62, halfW: hw * 0.96, midW: hw * 1.05, shoulderW: hw * 0.9,  yBottom: 0.03, yMid: beltH * 0.58, yBelt: beltH * 0.96,  yCenter: beltH * 0.92 },
    // A-pillar cowl / hood rear
    { z: -hl * 0.32, halfW: hw * 0.94, midW: hw * 0.99, shoulderW: hw * 0.88, yBottom: 0.02, yMid: beltH * 0.56, yBelt: beltH * 0.99,  yCenter: beltH * 1.02 },
    // Sculpted door waist (slightly tucked in for athletic Coke-bottle curvature!)
    { z: hl * 0.04,  halfW: hw * 0.92, midW: hw * 0.95, shoulderW: hw * 0.86, yBottom: 0.02, yMid: beltH * 0.56, yBelt: beltH * 1.02,  yCenter: beltH * 1.05 },
    // Muscular rear quarter haunch over rear axle
    { z: hl * 0.54,  halfW: hw * 0.98, midW: hw * 1.07, shoulderW: hw * 0.92, yBottom: 0.03, yMid: beltH * 0.6,  yBelt: beltH * 1.08,  yCenter: beltH * 1.09 },
    // Rear deck taper
    { z: hl * 0.86,  halfW: hw * 0.93, midW: hw * 0.99, shoulderW: hw * 0.86, yBottom: 0.05, yMid: beltH * 0.6,  yBelt: beltH * 1.03,  yCenter: beltH * 1.05 },
    // Rear taillight transom bevel
    { z: hl * 0.99,  halfW: hw * 0.82, midW: hw * 0.86, shoulderW: hw * 0.78, yBottom: 0.08, yMid: beltH * 0.56, yBelt: beltH * 0.94,  yCenter: beltH * 0.96 },
  ];
}

/**
 * Generates smooth curved teardrop fastback glasshouse cabin loft (zero boxy flat roof!)
 */
function createCabinGlassStations(spec: VehicleSpec, w: number, l: number, h: number): LoftStation[] {
  const hw = w * 0.5;
  const isMid = spec.archetype === 'supercar' || spec.archetype === 'hypercar';
  const zShift = isMid ? -0.05 : 0.14;
  const baseY = isMid ? h * 0.45 : h * 0.48;
  const topY = isMid ? h * 0.91 : h * 0.95;
  const len = isMid ? l * 0.5 : l * 0.52;

  return [
    { z: zShift - len * 0.52, halfW: hw * 0.74, midW: hw * 0.74, shoulderW: hw * 0.66, yBottom: baseY, yMid: baseY + 0.03, yBelt: baseY + 0.05, yCenter: baseY + 0.06 },
    { z: zShift - len * 0.24, halfW: hw * 0.75, midW: hw * 0.73, shoulderW: hw * 0.61, yBottom: baseY, yMid: baseY + (topY - baseY) * 0.48, yBelt: topY - 0.05, yCenter: topY },
    { z: zShift + len * 0.06, halfW: hw * 0.74, midW: hw * 0.72, shoulderW: hw * 0.59, yBottom: baseY, yMid: baseY + (topY - baseY) * 0.52, yBelt: topY - 0.03, yCenter: topY + 0.025 },
    { z: zShift + len * 0.34, halfW: hw * 0.71, midW: hw * 0.68, shoulderW: hw * 0.56, yBottom: baseY, yMid: baseY + (topY - baseY) * 0.36, yBelt: baseY + (topY - baseY) * 0.56, yCenter: baseY + (topY - baseY) * 0.64 },
    { z: zShift + len * 0.56, halfW: hw * 0.66, midW: hw * 0.64, shoulderW: hw * 0.54, yBottom: baseY, yMid: baseY + 0.05, yBelt: baseY + 0.09, yCenter: baseY + 0.11 },
  ];
}

/**
 * Detailed multi-part wheel with treaded Lathe rubber tire, deep concave alloy barrel,
 * distinct spokes per RimStyle, 5 lug nuts, centerlock cap, drilled rotor & tucked Brembo caliper!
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

  // Rounded-shoulder Lathe tire profile with performance sidewall bulge
  const hw = width * 0.5;
  const rInner = radius * 0.69;
  const pts = [
    new THREE.Vector2(rInner, -hw * 0.88),
    new THREE.Vector2(radius * 0.86, -hw * 0.99),
    new THREE.Vector2(radius * 0.975, -hw * 0.88),
    new THREE.Vector2(radius, -hw * 0.66),
    new THREE.Vector2(radius, hw * 0.66),
    new THREE.Vector2(radius * 0.975, hw * 0.88),
    new THREE.Vector2(radius * 0.86, hw * 0.99),
    new THREE.Vector2(rInner, hw * 0.88),
  ];
  const tireGeo = new THREE.LatheGeometry(pts, 32);
  tireGeo.rotateZ(Math.PI / 2);
  const tireMesh = new THREE.Mesh(tireGeo, tireMat);
  tireMesh.castShadow = true;
  wheel.add(tireMesh);

  // Outer alloy barrel lip ring
  const barrelGeo = new THREE.CylinderGeometry(rInner * 1.03, rInner * 1.03, width * 0.88, 28, 1, true);
  barrelGeo.rotateZ(Math.PI / 2);
  const barrel = new THREE.Mesh(barrelGeo, rimMat);
  wheel.add(barrel);

  // Dark inner wheel well drum behind rotor
  const backDiscGeo = new THREE.CylinderGeometry(rInner * 0.96, rInner * 0.96, 0.04, 20);
  backDiscGeo.rotateZ(Math.PI / 2);
  const backDisc = new THREE.Mesh(backDiscGeo, new THREE.MeshStandardMaterial({ color: '#090b0f', roughness: 0.92 }));
  backDisc.position.x = -side * (hw * 0.36);
  wheel.add(backDisc);

  // Concave outer face spoke assembly
  const faceX = side * (hw * 0.66);
  const spokeCount =
    rimStyle === 'split5' ? 5 :
    rimStyle === 'deepdish' ? 6 :
    rimStyle === 'mesh' ? 10 :
    rimStyle === 'turbofan' ? 12 : 7;

  const spokeGroup = new THREE.Group();
  spokeGroup.position.x = faceX;
  const spokeGeo = new THREE.BoxGeometry(
    0.026,
    rInner * (rimStyle === 'mesh' ? 0.94 : 0.9),
    rimStyle === 'mesh' ? 0.022 : rimStyle === 'split5' ? 0.056 : 0.036
  );
  for (let i = 0; i < spokeCount; i++) {
    const a = (i / spokeCount) * Math.PI * 2;
    const sp = new THREE.Mesh(spokeGeo, rimMat);
    sp.position.set(0, Math.cos(a) * rInner * 0.46, Math.sin(a) * rInner * 0.46);
    sp.rotation.x = -a;
    spokeGroup.add(sp);
  }
  // Machined center hubcap + 5 chrome lug nuts + outer lip ring
  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(rInner * 0.27, rInner * 0.29, 0.055, 16).rotateZ(Math.PI / 2),
    rimMat
  );
  spokeGroup.add(hub);
  const lugMat = new THREE.MeshStandardMaterial({ color: '#d8e0eb', roughness: 0.16, metalness: 0.96 });
  const lugGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.065, 6).rotateZ(Math.PI / 2);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const lug = new THREE.Mesh(lugGeo, lugMat);
    lug.position.set(side * 0.008, Math.cos(a) * rInner * 0.17, Math.sin(a) * rInner * 0.17);
    spokeGroup.add(lug);
  }
  const lipRing = new THREE.Mesh(
    new THREE.TorusGeometry(rInner * 0.97, 0.026, 10, 32).rotateY(Math.PI / 2),
    rimMat
  );
  spokeGroup.add(lipRing);
  wheel.add(spokeGroup);

  // Drilled ventilated brake rotor disc tucked behind the spokes
  const rotorGeo = new THREE.CylinderGeometry(rInner * 0.78, rInner * 0.78, 0.032, 28);
  rotorGeo.rotateZ(Math.PI / 2);
  const rotor = new THREE.Mesh(rotorGeo, rotorMat);
  rotor.position.x = side * (hw * 0.31);
  wheel.add(rotor);

  pivot.add(wheel);

  // Painted 6-piston Brembo caliper tucked inside barrel
  const caliperGeo = new THREE.BoxGeometry(0.072, rInner * 0.48, rInner * 0.28);
  const caliper = new THREE.Mesh(caliperGeo, caliperMat);
  caliper.position.set(side * (hw * 0.33), rInner * 0.14, -rInner * 0.54);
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

  // Deep chassis AO ground contact shadow
  group.add(createContactShadow(spec.width * 1.54, spec.length * 1.32));

  const fp = getFinishProps(cust.finish);
  const wrapTexture = createWrapCanvasTexture(cust, maxAniso);

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: wrapTexture,
    normalMap: getSharedFlakeNorm(maxAniso),
    normalScale: new THREE.Vector2(0.04, 0.04),
    roughness: fp.roughness,
    metalness: fp.metalness,
    clearcoat: fp.clearcoat,
    clearcoatRoughness: fp.clearcoatRoughness,
    iridescence: fp.iridescence,
    iridescenceIOR: 1.4,
    envMapIntensity: fp.envMapIntensity,
  });

  const carbonMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: getSharedCarbon(maxAniso),
    roughness: 0.26,
    metalness: 0.38,
    clearcoat: 0.92,
    clearcoatRoughness: 0.1,
  });

  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: '#0e1116',
    roughness: 0.72,
    metalness: 0.22,
  });

  const accentMat = new THREE.MeshPhysicalMaterial({
    color: cust.accentColor,
    roughness: 0.22,
    metalness: 0.68,
    clearcoat: 0.95,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#050a11',
    roughness: 0.04,
    metalness: 0.32,
    transparent: true,
    opacity: 0.78 + cust.windowTint * 0.2,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    envMapIntensity: 1.85,
  });

  const tireMat = new THREE.MeshStandardMaterial({
    color: '#121519',
    bumpMap: getSharedTireTread(maxAniso),
    bumpScale: 0.015,
    roughness: 0.86,
    metalness: 0.05,
  });

  const rimMat = new THREE.MeshStandardMaterial({
    color: cust.rimColor,
    roughness: 0.16,
    metalness: 0.95,
    envMapIntensity: 1.75,
  });

  const rotorMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: getSharedRotor(maxAniso),
    roughness: 0.32,
    metalness: 0.9,
  });

  const caliperMat = new THREE.MeshStandardMaterial({
    color: cust.caliperColor,
    roughness: 0.26,
    metalness: 0.64,
  });

  const exhaustMat = new THREE.MeshStandardMaterial({
    color: '#b8c4d4',
    roughness: 0.16,
    metalness: 0.96,
  });

  const burntTipMat = new THREE.MeshStandardMaterial({
    color: '#4e6da8',
    roughness: 0.14,
    metalness: 0.95,
  });

  const headlightMat = new THREE.MeshStandardMaterial({
    color: cust.headlightTint,
    emissive: cust.headlightTint,
    emissiveIntensity: 3.6,
    roughness: 0.08,
    toneMapped: false,
  });

  const taillightMat = new THREE.MeshStandardMaterial({
    color: '#ff1f3a',
    emissive: '#ff122a',
    emissiveIntensity: 2.8,
    roughness: 0.1,
    toneMapped: false,
  });

  const wheels: THREE.Object3D[] = [];
  const frontWheelPivots: THREE.Object3D[] = [];
  const exhaustFlames: THREE.Mesh[] = [];
  const headlightCones: THREE.Mesh[] = [];
  const brakeStreakMeshes: THREE.Mesh[] = [];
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

    [-0.14, 0.14].forEach((fx) => {
      const fork = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.028, 0.72, 10), exhaustMat);
      fork.position.set(fx, baseY + 0.34, -0.68);
      fork.rotation.x = -0.32;
      bodyPivot.add(fork);
    });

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

    const canister = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.045, 0.56, 12).rotateX(Math.PI / 2), exhaustMat);
    canister.position.set(0.24, baseY + 0.28, 0.62);
    canister.rotation.x = -0.18;
    bodyPivot.add(canister);
    const bf = new THREE.Mesh(flameGeo, flameMat.clone());
    bf.position.set(0.24, baseY + 0.33, 0.9);
    bf.visible = false;
    bodyPivot.add(bf);
    exhaustFlames.push(bf);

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
    // Hyper-detailed multi-station LOFTED sculpted sports car
    const kitWidthMult = cust.bodyKit === 'widebody' ? 1.1 : cust.bodyKit === 'track' ? 1.06 : cust.bodyKit === 'street' ? 1.03 : 1.0;
    const w = spec.width * kitWidthMult;
    const l = spec.length;
    const h = spec.height;
    const sillY = spec.wheelRadius * 0.52 + rideOffset;

    // 1. Sculpted organic lower body loft with Coke-bottle tumblehome & flared fender haunches!
    const bodyGeo = buildSculptedLoftGeometry(createCarBodyStations(spec, w, l, h), w * 1.1, l * 1.05);
    const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
    bodyMesh.position.y = sillY;
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    bodyPivot.add(bodyMesh);

    // 2. Matching smooth curved teardrop fastback glasshouse cabin (zero flat rectangular boxes!)
    const glassGeo = buildSculptedLoftGeometry(createCabinGlassStations(spec, w, l, h), w, l);
    const cabinGlass = new THREE.Mesh(glassGeo, glassMat);
    cabinGlass.position.y = sillY;
    cabinGlass.castShadow = true;
    bodyPivot.add(cabinGlass);

    // Painted sculpted roof crown shell nestled flush on top of the curved glasshouse
    const isMid = spec.archetype === 'supercar' || spec.archetype === 'hypercar';
    const roofStations: LoftStation[] = [
      { z: (isMid ? -0.05 : 0.14) - l * 0.11, halfW: w * 0.29, midW: w * 0.295, shoulderW: w * 0.28, yBottom: h * 0.895, yMid: h * 0.905, yBelt: h * 0.915, yCenter: h * 0.935 },
      { z: (isMid ? -0.05 : 0.14) + l * 0.02, halfW: w * 0.295, midW: w * 0.30, shoulderW: w * 0.285, yBottom: h * 0.915, yMid: h * 0.925, yBelt: h * 0.935, yCenter: h * 0.962 },
      { z: (isMid ? -0.05 : 0.14) + l * 0.15, halfW: w * 0.28, midW: w * 0.285, shoulderW: w * 0.27, yBottom: h * 0.875, yMid: h * 0.885, yBelt: h * 0.895, yCenter: h * 0.915 },
    ];
    const roofGeo = buildSculptedLoftGeometry(roofStations, w, l);
    const roofShell = new THREE.Mesh(roofGeo, spec.archetype === 'hypercar' ? carbonMat : bodyMat);
    roofShell.position.y = sillY + (isMid ? -0.028 : 0.01);
    roofShell.castShadow = true;
    bodyPivot.add(roofShell);

    // 3. Detailed interior visible through tinted glass (sport seats, headrests, dashboard, steering wheel)
    const seatGeo = new THREE.BoxGeometry(0.4, 0.4, 0.2);
    const headrestGeo = new THREE.BoxGeometry(0.22, 0.16, 0.1);
    [-0.34, 0.34].forEach((sx) => {
      const seat = new THREE.Mesh(seatGeo, darkTrimMat);
      seat.position.set(sx, sillY + h * 0.62, 0.22);
      seat.rotation.x = -0.26;
      bodyPivot.add(seat);
      const hr = new THREE.Mesh(headrestGeo, darkTrimMat);
      hr.position.set(sx, sillY + h * 0.84, 0.29);
      bodyPivot.add(hr);
    });
    const dash = new THREE.Mesh(new THREE.BoxGeometry(w * 0.56, 0.16, 0.32), darkTrimMat);
    dash.position.set(0, sillY + h * 0.56, -0.58);
    bodyPivot.add(dash);
    const steeringWheel = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.018, 6, 16), darkTrimMat);
    steeringWheel.position.set(-0.34, sillY + h * 0.62, -0.4);
    steeringWheel.rotation.x = -0.35;
    bodyPivot.add(steeringWheel);

    // 4. Sculpted flush side door handles & carbon side gills
    [-1, 1].forEach((side) => {
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.032, 0.19), darkTrimMat);
      handle.position.set(side * w * 0.48, sillY + h * 0.46, 0.24);
      bodyPivot.add(handle);
      const gill = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.18, 0.28), carbonMat);
      gill.position.set(side * w * 0.49, sillY + h * 0.32, -l * 0.17);
      gill.rotation.x = -0.22;
      bodyPivot.add(gill);
    });

    // Recessed carbon hood extractor vents sitting flush on the curved clamshell hood
    [-0.28, 0.28].forEach((vx) => {
      const vent = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.025, 0.4), carbonMat);
      vent.position.set(vx, sillY + h * 0.495, -l * 0.25);
      vent.rotation.x = 0.07;
      bodyPivot.add(vent);
    });

    // 5. Deep inboard wheel-well dark liners & sculpted widebody fender lips
    const axleZ = [-spec.wheelbase * 0.5, spec.wheelbase * 0.5];
    axleZ.forEach((wz) => {
      [-1, 1].forEach((side) => {
        const well = new THREE.Mesh(
          new THREE.CylinderGeometry(spec.wheelRadius * 1.12, spec.wheelRadius * 1.12, 0.22, 20).rotateZ(Math.PI / 2),
          new THREE.MeshStandardMaterial({ color: '#050608', roughness: 0.96 })
        );
        well.position.set(side * (w * 0.27), spec.wheelRadius * 1.02 + rideOffset * 0.5, wz);
        bodyPivot.add(well);

        const flareThickness = cust.bodyKit === 'widebody' || cust.bodyKit === 'track' ? 0.095 : 0.052;
        const flare = new THREE.Mesh(
          new THREE.TorusGeometry(spec.wheelRadius * 1.17, flareThickness, 10, 28, Math.PI).rotateY(Math.PI / 2),
          bodyMat
        );
        flare.position.set(side * (w * 0.485), spec.wheelRadius * 1.02 + rideOffset * 0.5, wz);
        bodyPivot.add(flare);
      });
    });

    // 6. Aggressive front carbon aero splitter, recessed honeycomb intake grille & aerodynamic wing mirrors
    const splitter = new THREE.Mesh(new THREE.BoxGeometry(w * 0.96, 0.044, 0.46), carbonMat);
    splitter.position.set(0, sillY + 0.025, -l * 0.49);
    splitter.castShadow = true;
    bodyPivot.add(splitter);

    const grille = new THREE.Mesh(new THREE.BoxGeometry(w * 0.52, 0.17, 0.09), darkTrimMat);
    grille.position.set(0, sillY + 0.15, -l * 0.502);
    bodyPivot.add(grille);

    const grilleBar = new THREE.Mesh(new THREE.BoxGeometry(w * 0.48, 0.018, 0.105), exhaustMat);
    grilleBar.position.set(0, sillY + 0.17, -l * 0.504);
    bodyPivot.add(grilleBar);

    [-1, 1].forEach((side) => {
      const intake = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, 0.09), darkTrimMat);
      intake.position.set(side * (w * 0.34), sillY + 0.15, -l * 0.49);
      bodyPivot.add(intake);

      // Sculpted carbon side rocker skirt blades
      const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.068, l * 0.48), carbonMat);
      skirt.position.set(side * (w * 0.492), sillY + 0.032, 0);
      bodyPivot.add(skirt);

      // Aerodynamic wing mirrors on curved angled stems
      const stem = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.032, 0.06), darkTrimMat);
      stem.position.set(side * (w * 0.43), sillY + h * 0.54, -l * 0.15);
      stem.rotation.z = side * 0.2;
      bodyPivot.add(stem);
      const mirror = new THREE.Mesh(new THREE.SphereGeometry(0.088, 12, 8), bodyMat);
      mirror.scale.set(1.05, 0.58, 1.35);
      mirror.position.set(side * (w * 0.51), sillY + h * 0.575, -l * 0.13);
      bodyPivot.add(mirror);
    });

    // 7. Sculpted carbon rear diffuser + vertical aero strakes + center F1 rain light + burnt-titanium hollow exhausts
    const diffuser = new THREE.Mesh(new THREE.BoxGeometry(w * 0.84, 0.17, 0.28), carbonMat);
    diffuser.position.set(0, sillY + 0.1, l * 0.475);
    bodyPivot.add(diffuser);
    [-0.44, -0.18, 0.18, 0.44].forEach((fx) => {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.16, 0.28), darkTrimMat);
      fin.position.set(fx * w * 0.78, sillY + 0.09, l * 0.485);
      bodyPivot.add(fin);
    });
    const f1RainLight = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.055, 0.03), taillightMat);
    f1RainLight.position.set(0, sillY + 0.1, l * 0.518);
    bodyPivot.add(f1RainLight);

    const tipGeo = new THREE.CylinderGeometry(0.058, 0.054, 0.24, 16).rotateX(Math.PI / 2);
    const tipHoleGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.25, 14).rotateX(Math.PI / 2);
    const holeMat = new THREE.MeshBasicMaterial({ color: '#040507' });
    const tipPositions = isMid ? [-0.5, -0.36, 0.36, 0.5] : [-0.48, 0.48];
    tipPositions.forEach((px) => {
      const tip = new THREE.Mesh(tipGeo, burntTipMat);
      tip.position.set(px, sillY + 0.115, l * 0.506);
      bodyPivot.add(tip);
      const hole = new THREE.Mesh(tipHoleGeo, holeMat);
      hole.position.set(px, sillY + 0.115, l * 0.509);
      bodyPivot.add(hole);
      const flame = new THREE.Mesh(flameGeo, flameMat.clone());
      flame.position.set(px, sillY + 0.115, l * 0.52);
      flame.visible = false;
      bodyPivot.add(flame);
      exhaustFlames.push(flame);
    });

    // 8. Sleek airfoil carbon GT/Swan-neck wing with sculpted chamfered tapered endplates (NO boxy slabs!)
    if (cust.spoiler === 'gt' || cust.spoiler === 'swan') {
      const wingY = sillY + (cust.spoiler === 'swan' ? h * 0.87 : h * 0.77);
      const wingShape = new THREE.Shape();
      wingShape.moveTo(-0.15, 0.0);
      wingShape.quadraticCurveTo(0.0, 0.036, 0.18, 0.048);
      wingShape.lineTo(0.18, 0.022);
      wingShape.quadraticCurveTo(0.0, 0.004, -0.15, -0.012);
      wingShape.closePath();
      const wingGeo = new THREE.ExtrudeGeometry(wingShape, { depth: w * 0.9, bevelEnabled: false, curveSegments: 10 });
      wingGeo.translate(0, 0, -(w * 0.45));
      wingGeo.rotateY(-Math.PI / 2);
      const wing = new THREE.Mesh(wingGeo, carbonMat);
      wing.position.set(0, wingY, l * 0.425);
      wing.castShadow = true;
      bodyPivot.add(wing);

      // Tapered aerodynamic endplate shape
      const epShape = new THREE.Shape();
      epShape.moveTo(-0.17, -0.055);
      epShape.lineTo(0.18, -0.02);
      epShape.lineTo(0.19, 0.085);
      epShape.lineTo(-0.12, 0.065);
      epShape.closePath();
      const epGeo = new THREE.ExtrudeGeometry(epShape, { depth: 0.018, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1 });
      epGeo.translate(0, 0, -0.009);
      epGeo.rotateY(Math.PI / 2);
      [-w * 0.455, w * 0.455].forEach((ex) => {
        const ep = new THREE.Mesh(epGeo, accentMat);
        ep.position.set(ex, wingY + 0.01, l * 0.43);
        bodyPivot.add(ep);
      });
      // Slim swept billet struts
      [-0.34, 0.34].forEach((sx) => {
        const strut = new THREE.Mesh(new THREE.BoxGeometry(0.022, cust.spoiler === 'swan' ? 0.32 : 0.24, 0.1), darkTrimMat);
        strut.position.set(sx, wingY - 0.12, l * 0.405);
        strut.rotation.x = 0.28;
        bodyPivot.add(strut);
      });
    } else if (cust.spoiler === 'lip' || cust.spoiler === 'ducktail') {
      const lip = new THREE.Mesh(new THREE.BoxGeometry(w * 0.82, 0.068, 0.14), carbonMat);
      lip.position.set(0, sillY + h * 0.54, l * 0.455);
      lip.rotation.x = cust.spoiler === 'ducktail' ? -0.52 : -0.22;
      bodyPivot.add(lip);
    }

    // 9. Multi-element projector LED headlights + clear glass lens + volumetric road beams
    [-1, 1].forEach((side) => {
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.115, 0.09), darkTrimMat);
      housing.position.set(side * w * 0.31, sillY + h * 0.28, -l * 0.485);
      bodyPivot.add(housing);
      const drl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.032, 0.095), headlightMat);
      drl.position.set(side * w * 0.31, sillY + h * 0.275, -l * 0.492);
      drl.rotation.z = side * 0.11;
      bodyPivot.add(drl);
      const lens = new THREE.Mesh(new THREE.SphereGeometry(0.038, 12, 8), headlightMat);
      lens.position.set(side * w * 0.34, sillY + h * 0.295, -l * 0.498);
      bodyPivot.add(lens);

      const beamMat = new THREE.MeshBasicMaterial({
        color: cust.headlightTint,
        map: getSharedBeam(),
        transparent: true,
        opacity: 0.44,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const cone = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 13.5), beamMat);
      cone.rotation.x = -Math.PI / 2;
      cone.position.set(side * w * 0.33, 0.055, -l * 0.5 - 6.6);
      group.add(cone);
      headlightCones.push(cone);
    });

    // 10. Recessed smoked taillight cavity + clear lens + full-width optical LED blades
    const tailHousing = new THREE.Mesh(new THREE.BoxGeometry(w * 0.8, 0.115, 0.075), darkTrimMat);
    tailHousing.position.set(0, sillY + h * 0.39, l * 0.486);
    bodyPivot.add(tailHousing);

    const tailBar = new THREE.Mesh(new THREE.BoxGeometry(w * 0.74, 0.018, 0.084), taillightMat);
    tailBar.position.set(0, sillY + h * 0.4, l * 0.492);
    bodyPivot.add(tailBar);

    [-w * 0.32, -w * 0.22, w * 0.22, w * 0.32].forEach((tx) => {
      const seg = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.062, 0.088), taillightMat);
      seg.position.set(tx, sillY + h * 0.382, l * 0.494);
      bodyPivot.add(seg);
    });

    const reflMat = new THREE.MeshBasicMaterial({ color: '#991b1b' });
    [-w * 0.33, w * 0.33].forEach((rx) => {
      const refl = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.02, 0.02), reflMat);
      refl.position.set(rx, sillY + 0.18, l * 0.496);
      bodyPivot.add(refl);
    });

    // 11. License plate in black pocket frame
    const plateFrame = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.155, 0.03), darkTrimMat);
    plateFrame.position.set(0, sillY + 0.25, l * 0.496);
    bodyPivot.add(plateFrame);
    const plate = new THREE.Mesh(
      new THREE.PlaneGeometry(0.51, 0.128),
      new THREE.MeshBasicMaterial({ map: createPlateTexture(cust.plateText) })
    );
    plate.position.set(0, sillY + 0.25, l * 0.514);
    bodyPivot.add(plate);

    // 12. Four detailed treaded-tire / deep-concave-rim / drilled-rotor / lug-nut wheels + individual tire AO pads
    const camberRad = (cust.camber * Math.PI) / 180;
    const xPos = [-w * 0.465, w * 0.465];
    const tireAoMat = new THREE.MeshBasicMaterial({
      map: getSharedContactShadowTex(),
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    });
    const tireAoGeo = new THREE.PlaneGeometry(0.68, 0.92);
    axleZ.forEach((wz, zi) => {
      xPos.forEach((wx, xi) => {
        const built = buildDetailedWheel(
          spec.wheelRadius,
          zi === 1 ? 0.35 : 0.29,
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

        const ao = new THREE.Mesh(tireAoGeo, tireAoMat);
        ao.rotation.x = -Math.PI / 2;
        ao.position.set(wx, 0.028, wz);
        group.add(ao);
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

  // Soft additive rear brake-light streak ribbons (visible under hard braking or high-speed night driving)
  const streakGeo = new THREE.PlaneGeometry(0.16, 2.2);
  streakGeo.rotateX(-Math.PI / 2);
  streakGeo.translate(0, 0, 1.1);
  const streakMat = new THREE.MeshBasicMaterial({
    color: '#ff1f3a',
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
    side: THREE.DoubleSide,
  });
  const streakOffsets = spec.isBike ? [0] : [-spec.width * 0.34, spec.width * 0.34];
  for (const sx of streakOffsets) {
    const streak = new THREE.Mesh(streakGeo, streakMat);
    streak.position.set(sx, spec.wheelRadius * 0.55 + spec.height * 0.42 + rideOffset, spec.length * 0.5);
    streak.visible = false;
    bodyPivot.add(streak);
    brakeStreakMeshes.push(streak);
  }

  // Police flashing LED lightbar + soft red/blue asphalt bounce pool
  let lightbarRed: THREE.Mesh | undefined;
  let lightbarBlue: THREE.Mesh | undefined;
  let policeGlowMesh: THREE.Mesh | undefined;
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

    policeGlowMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(spec.width * 5.2, spec.length * 3.8),
      new THREE.MeshBasicMaterial({
        color: '#ff1133',
        map: getSharedContactShadowTex(),
        transparent: true,
        opacity: 0.26,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    policeGlowMesh.rotation.x = -Math.PI / 2;
    policeGlowMesh.position.y = 0.04;
    group.add(policeGlowMesh);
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
    policeGlowMesh,
    rotorMat,
    brakeStreakMeshes,
    headlightMat,
    taillightMat,
    exhaustFlames,
    headlightCones,
    esfDome,
    wrapTexture,
    bodyMat,
    glassMat,
    baseRoughness: bodyMat.roughness,
    baseClearcoat: bodyMat.clearcoat,
    baseGlassRoughness: glassMat.roughness,
    baseBodyPosY: bodyPivot.position.y,
  };
}

/**
 * Applies real-time visual wear & tear mapped to vehicle HP ratio (0..1):
 * matte scuff roughness, clearcoat loss, frosted/cracked windshield tint, headlight flicker, and subtle skew.
 */
export function applyVehicleDamageVisuals(
  bundle: VehicleMeshBundle,
  hpRatio: number,
  simTime: number
): void {
  const ratio = Math.max(0, Math.min(1, hpRatio));
  const dmg = 1 - ratio;
  if (bundle.bodyMat) {
    const baseR = bundle.baseRoughness ?? 0.2;
    const baseCC = bundle.baseClearcoat ?? 0.9;
    bundle.bodyMat.roughness = Math.min(0.88, baseR + dmg * 0.56);
    bundle.bodyMat.clearcoat = Math.max(0.08, baseCC * (1 - dmg * 0.85));
  }
  if (bundle.glassMat) {
    const baseGR = bundle.baseGlassRoughness ?? 0.08;
    bundle.glassMat.roughness = Math.min(0.65, baseGR + (dmg > 0.35 ? (dmg - 0.35) * 0.72 : 0));
  }
  if (bundle.headlightCones.length > 0 && ratio < 0.42) {
    // Flicker one headlight erratically below 42% HP
    const flicker = Math.sin(simTime * 31) * Math.sin(simTime * 13) > -0.15;
    if (bundle.headlightCones[0]) {
      bundle.headlightCones[0].visible = bundle.headlightCones[0].visible && flicker;
    }
  }
  if (dmg > 0.28) {
    bundle.bodyPivot.rotation.z += Math.sin(simTime * 2) * 0.002 * dmg + dmg * 0.024;
  }
}

export function buildExtractionTruckMesh(): THREE.Group {
  const g = new THREE.Group();
  g.add(createContactShadow(5.4, 15.0));

  const cabMat = new THREE.MeshPhysicalMaterial({ color: '#171f2c', roughness: 0.3, metalness: 0.68, clearcoat: 0.85 });
  const trailerMat = new THREE.MeshStandardMaterial({ color: '#242c38', roughness: 0.48, metalness: 0.5 });
  const glassMat = new THREE.MeshPhysicalMaterial({ color: '#0a121c', roughness: 0.06, metalness: 0.42, clearcoat: 1 });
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

/**
 * Shared sculpted sedan/SUV geometry for traffic & parked street vehicles (ZERO stacked Lego boxes!)
 */
let cachedSedanGeo: THREE.BufferGeometry | null = null;
let cachedSedanGlassGeo: THREE.BufferGeometry | null = null;
function getSharedSedanGeos(): { body: THREE.BufferGeometry; glass: THREE.BufferGeometry } {
  if (cachedSedanGeo && cachedSedanGlassGeo) {
    return { body: cachedSedanGeo, glass: cachedSedanGlassGeo };
  }
  const w = 1.9;
  const l = 4.4;
  const h = 1.38;
  const hw = w * 0.5;
  const hl = l * 0.5;
  const bodyStations: LoftStation[] = [
    { z: -hl,       halfW: hw * 0.72, midW: hw * 0.78, shoulderW: hw * 0.68, yBottom: 0.24, yMid: 0.46, yBelt: 0.62, yCenter: 0.66 },
    { z: -hl * 0.85,halfW: hw * 0.92, midW: hw * 0.96, shoulderW: hw * 0.86, yBottom: 0.22, yMid: 0.55, yBelt: 0.78, yCenter: 0.82 },
    { z: -hl * 0.45,halfW: hw * 0.98, midW: hw * 1.02, shoulderW: hw * 0.9,  yBottom: 0.22, yMid: 0.62, yBelt: 0.86, yCenter: 0.89 },
    { z: hl * 0.45, halfW: hw * 0.98, midW: hw * 1.02, shoulderW: hw * 0.9,  yBottom: 0.22, yMid: 0.62, yBelt: 0.88, yCenter: 0.90 },
    { z: hl * 0.88, halfW: hw * 0.92, midW: hw * 0.96, shoulderW: hw * 0.84, yBottom: 0.25, yMid: 0.58, yBelt: 0.84, yCenter: 0.86 },
    { z: hl,        halfW: hw * 0.78, midW: hw * 0.82, shoulderW: hw * 0.74, yBottom: 0.28, yMid: 0.54, yBelt: 0.76, yCenter: 0.78 },
  ];
  const glassStations: LoftStation[] = [
    { z: -1.08, halfW: hw * 0.78, midW: hw * 0.76, shoulderW: hw * 0.66, yBottom: 0.82, yMid: 0.88, yBelt: 0.9,  yCenter: 0.92 },
    { z: -0.45, halfW: hw * 0.76, midW: hw * 0.72, shoulderW: hw * 0.6,  yBottom: 0.82, yMid: 1.12, yBelt: 1.32, yCenter: h },
    { z: 0.55,  halfW: hw * 0.75, midW: hw * 0.71, shoulderW: hw * 0.59, yBottom: 0.82, yMid: 1.12, yBelt: 1.31, yCenter: h - 0.01 },
    { z: 1.32,  halfW: hw * 0.72, midW: hw * 0.68, shoulderW: hw * 0.58, yBottom: 0.82, yMid: 0.9,  yBelt: 0.92, yCenter: 0.94 },
  ];
  cachedSedanGeo = buildSculptedLoftGeometry(bodyStations, w, l);
  cachedSedanGlassGeo = buildSculptedLoftGeometry(glassStations, w, l);
  return { body: cachedSedanGeo, glass: cachedSedanGlassGeo };
}

export function buildTrafficMesh(color: string, includeRunningLights = true): THREE.Group {
  const g = new THREE.Group();
  g.add(createContactShadow(2.45, 4.95));

  const geos = getSharedSedanGeos();
  const bodyMat = new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.22,
    metalness: 0.62,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#070e18',
    roughness: 0.06,
    metalness: 0.4,
    clearcoat: 1.0,
    envMapIntensity: 1.6,
  });
  const wheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 16).rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.25, 10).rotateZ(Math.PI / 2);
  const wheelMat = new THREE.MeshStandardMaterial({ color: '#111419', roughness: 0.86 });
  const rimMat = new THREE.MeshStandardMaterial({ color: '#9aa4b2', roughness: 0.24, metalness: 0.88 });

  const body = new THREE.Mesh(geos.body, bodyMat);
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  const glass = new THREE.Mesh(geos.glass, glassMat);
  g.add(glass);

  // Subtle painted side mirrors
  [-0.98, 0.98].forEach((mx) => {
    const mir = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.16), bodyMat);
    mir.position.set(mx, 0.88, -0.52);
    g.add(mir);
  });

  [-1.36, 1.36].forEach((wz) => {
    [-0.9, 0.9].forEach((wx) => {
      const w = new THREE.Mesh(wheelGeo, wheelMat);
      w.position.set(wx, 0.34, wz);
      g.add(w);
      const r = new THREE.Mesh(rimGeo, rimMat);
      r.position.set(wx, 0.34, wz);
      g.add(r);
    });
  });

  if (includeRunningLights) {
    const hlMat = new THREE.MeshBasicMaterial({ color: '#fff3cc', toneMapped: false });
    const tlMat = new THREE.MeshBasicMaterial({ color: '#c81428', toneMapped: false });
    const sigLMat = new THREE.MeshBasicMaterial({ color: '#ffaa00', toneMapped: false });
    const sigRMat = new THREE.MeshBasicMaterial({ color: '#ffaa00', toneMapped: false });
    [-0.58, 0.58].forEach((hx) => {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.09, 0.06), hlMat);
      hl.position.set(hx, 0.6, -2.14);
      g.add(hl);
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.09, 0.06), tlMat);
      tl.position.set(hx, 0.66, 2.16);
      g.add(tl);
    });
    const sigL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.075, 0.07), sigLMat);
    sigL.position.set(-0.82, 0.66, 2.16);
    sigL.visible = false;
    const sigR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.075, 0.07), sigRMat);
    sigR.position.set(0.82, 0.66, 2.16);
    sigR.visible = false;
    g.add(sigL, sigR);

    // Subtle night/storm forward headlight pools toggled by distance and time-of-day
    const coneGeo = new THREE.ConeGeometry(1.65, 9.5, 10, 1, true);
    coneGeo.rotateX(Math.PI / 2);
    coneGeo.translate(0, 0, -4.75);
    const coneMat = new THREE.MeshBasicMaterial({
      color: '#fff2cf',
      transparent: true,
      opacity: 0.085,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const coneL = new THREE.Mesh(coneGeo, coneMat);
    coneL.position.set(-0.58, 0.42, -2.18);
    coneL.visible = false;
    const coneR = new THREE.Mesh(coneGeo, coneMat);
    coneR.position.set(0.58, 0.42, -2.18);
    coneR.visible = false;
    g.add(coneL, coneR);

    g.userData.taillightMat = tlMat;
    g.userData.sigL = sigL;
    g.userData.sigR = sigR;
    g.userData.headlightCones = [coneL, coneR];
  } else {
    const tlMat = new THREE.MeshBasicMaterial({ color: '#6b1018' });
    [-0.58, 0.58].forEach((hx) => {
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.08, 0.05), tlMat);
      tl.position.set(hx, 0.66, 2.16);
      g.add(tl);
    });
  }

  return g;
}
