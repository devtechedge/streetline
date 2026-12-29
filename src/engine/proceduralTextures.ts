import * as THREE from 'three';
import { TimeOfDay } from '../core/types';

export interface AsphaltTextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
}

export interface BuildingTextureSet {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
}

export interface ConcreteTextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
}

// Deterministic pseudo-random helper so city textures stay crisp and reproducible
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  maxAnisotropy: number,
  wrap: THREE.Wrapping = THREE.RepeatWrapping
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = wrap;
  tex.wrapT = wrap;
  tex.anisotropy = maxAnisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Converts a grayscale heightfield canvas into a crisp tileable tangent-space normal map
 */
function heightCanvasToNormalCanvas(src: HTMLCanvasElement, strength: number): HTMLCanvasElement {
  const w = src.width;
  const h = src.height;
  const sCtx = src.getContext('2d', { willReadFrequently: true })!;
  const hData = sCtx.getImageData(0, 0, w, h).data;

  const normC = document.createElement('canvas');
  normC.width = w;
  normC.height = h;
  const nCtx = normC.getContext('2d')!;
  const nImg = nCtx.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    const ym = (y - 1 + h) % h;
    const yp = (y + 1) % h;
    for (let x = 0; x < w; x++) {
      const xm = (x - 1 + w) % w;
      const xp = (x + 1) % w;
      const tl = hData[(ym * w + xm) * 4] / 255;
      const t  = hData[(ym * w + x) * 4] / 255;
      const tr = hData[(ym * w + xp) * 4] / 255;
      const l  = hData[(y * w + xm) * 4] / 255;
      const r  = hData[(y * w + xp) * 4] / 255;
      const bl = hData[(yp * w + xm) * 4] / 255;
      const b  = hData[(yp * w + x) * 4] / 255;
      const br = hData[(yp * w + xp) * 4] / 255;
      const dX = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dY = (bl + 2 * b + br) - (tl + 2 * t + tr);
      const nx = -dX * strength;
      const ny = -dY * strength;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      const oi = (y * w + x) * 4;
      nImg.data[oi] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      nImg.data[oi + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      nImg.data[oi + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      nImg.data[oi + 3] = 255;
    }
  }
  nCtx.putImageData(nImg, 0, 0);
  return normC;
}

/**
 * 1024x1024 photorealistic damp evening asphalt PBR texture suite:
 * - Fine micro-aggregate mineral grain + rare quartz glint (silky tarmac, zero cobblestone look)
 * - Dual worn rubber wheel tracks aligned to lane centers
 * - Realistic sealed tar cracks, oil sheen strips, and shoulder gutter grime
 * - Sharp dark mirror-gloss rain puddles (low roughness 0.08–0.16) contrasted with dry matte tarmac (0.86)
 * - Crisp thermoplastic double-yellow & dashed lane paint with authentic tire scuff wear
 */
export function createAsphaltPBRTextures(maxAnisotropy: number): AsphaltTextureSet {
  const size = 512;
  const rng = mulberry32(101337);

  const albedoC = document.createElement('canvas');
  const roughC = document.createElement('canvas');
  const bumpC = document.createElement('canvas');
  albedoC.width = roughC.width = bumpC.width = size;
  albedoC.height = roughC.height = bumpC.height = size;

  const aCtx = albedoC.getContext('2d')!;
  const rCtx = roughC.getContext('2d')!;
  const bCtx = bumpC.getContext('2d', { willReadFrequently: true })!;

  // Base dark evening asphalt
  aCtx.fillStyle = '#14171d';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(218,218,218)';
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = 'rgb(128,128,128)';
  bCtx.fillRect(0, 0, size, size);

  // Fine mineral grain aggregate
  const aImg = aCtx.getImageData(0, 0, size, size);
  const rImg = rCtx.getImageData(0, 0, size, size);
  const bImg = bCtx.getImageData(0, 0, size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const g1 = (rng() - 0.5) * 9.5;
      const quartz = rng() > 0.994 ? 18 : 0;
      const darkBit = rng() > 0.985 ? -6 : 0;
      const baseR = 16 + g1 + quartz + darkBit;
      const baseG = 18 + g1 + quartz + darkBit;
      const baseB = 22 + g1 + quartz + darkBit;
      aImg.data[i] = Math.max(6, Math.min(54, baseR));
      aImg.data[i + 1] = Math.max(7, Math.min(58, baseG));
      aImg.data[i + 2] = Math.max(9, Math.min(64, baseB));
      aImg.data[i + 3] = 255;

      const rv = Math.max(194, Math.min(244, 224 + (rng() - 0.5) * 20));
      rImg.data[i] = rImg.data[i + 1] = rImg.data[i + 2] = rv;
      rImg.data[i + 3] = 255;

      const bv = Math.max(106, Math.min(152, 128 + g1 * 1.15 + (quartz > 0 ? 10 : 0)));
      bImg.data[i] = bImg.data[i + 1] = bImg.data[i + 2] = bv;
      bImg.data[i + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  // Seamless organic macro paving tonal variation (soft feathered gradients, no rectangular seams)
  for (let i = 0; i < 18; i++) {
    const cx = rng() * size;
    const cy = rng() * size;
    const rx = 55 + rng() * 115;
    const ry = 85 + rng() * 180;
    const maxR = Math.max(rx, ry);
    const alphaA = 0.08 + rng() * 0.1;
    const alphaR = 0.14 + rng() * 0.16;

    const drawSoftPatch = (
      ctx: CanvasRenderingContext2D,
      ox: number,
      oy: number,
      stops: Array<[number, string]>
    ) => {
      ctx.save();
      ctx.translate(ox, oy);
      ctx.scale(rx / maxR, ry / maxR);
      const g = ctx.createRadialGradient(0, 0, 4, 0, 0, maxR);
      for (const [t, c] of stops) g.addColorStop(t, c);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, maxR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    for (const wx of [-size, 0, size]) {
      for (const wy of [-size, 0, size]) {
        const ox = cx + wx;
        const oy = cy + wy;
        if (ox + rx < 0 || ox - rx > size || oy + ry < 0 || oy - ry > size) continue;
        drawSoftPatch(aCtx, ox, oy, [
          [0, `rgba(7,9,13,${alphaA})`],
          [0.65, `rgba(7,9,13,${alphaA * 0.45})`],
          [1, 'rgba(7,9,13,0)'],
        ]);
        drawSoftPatch(rCtx, ox, oy, [
          [0, `rgba(128,128,128,${alphaR})`],
          [0.65, `rgba(128,128,128,${alphaR * 0.4})`],
          [1, 'rgba(128,128,128,0)'],
        ]);
      }
    }
  }

  // Polished longitudinal tire-wear grooves (8 wheel tracks across 4 lanes)
  const laneTracks = [56, 96, 152, 192, 320, 360, 416, 456];
  for (const tx of laneTracks) {
    const gradA = aCtx.createLinearGradient(tx - 14, 0, tx + 14, 0);
    gradA.addColorStop(0, 'rgba(5,6,9,0)');
    gradA.addColorStop(0.5, 'rgba(5,6,9,0.34)');
    gradA.addColorStop(1, 'rgba(5,6,9,0)');
    aCtx.fillStyle = gradA;
    aCtx.fillRect(tx - 14, 0, 28, size);

    const gradR = rCtx.createLinearGradient(tx - 16, 0, tx + 16, 0);
    gradR.addColorStop(0, 'rgba(130,130,130,0)');
    gradR.addColorStop(0.5, 'rgba(108,108,108,0.48)');
    gradR.addColorStop(1, 'rgba(130,130,130,0)');
    rCtx.fillStyle = gradR;
    rCtx.fillRect(tx - 16, 0, 32, size);
  }

  // Crisp realistic wet evening rain puddles (mirror-smooth sky/city reflections!)
  for (let i = 0; i < 20; i++) {
    const cx = rng() * size;
    const cy = rng() * size;
    const rx = 50 + rng() * 125;
    const ry = 85 + rng() * 210;
    const rot = (rng() - 0.5) * 0.35;
    const maxR = Math.max(rx, ry);

    const drawElliptical = (ctx: CanvasRenderingContext2D, fill: CanvasGradient | string, scale = 1) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rot);
      ctx.scale((rx / maxR) * scale, (ry / maxR) * scale);
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.arc(0, 0, maxR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    const pA = aCtx.createRadialGradient(cx, cy, 8, cx, cy, maxR);
    pA.addColorStop(0, 'rgba(3,5,9,0.54)');
    pA.addColorStop(0.68, 'rgba(5,8,13,0.34)');
    pA.addColorStop(1, 'rgba(5,8,13,0)');
    drawElliptical(aCtx, pA);

    // Balanced damp puddle roughness (silky soft city glow without blinding circular white glare!)
    const pR = rCtx.createRadialGradient(cx, cy, 8, cx, cy, maxR);
    pR.addColorStop(0, 'rgba(92,92,92,0.78)');
    pR.addColorStop(0.62, 'rgba(122,122,122,0.58)');
    pR.addColorStop(1, 'rgba(195,195,195,0)');
    drawElliptical(rCtx, pR);

    // Perfectly flat water surface in bump map
    drawElliptical(bCtx, 'rgba(128,128,128,0.82)', 0.72);
  }

  // Dark shoulder gutters & curb oil grime
  const leftG = aCtx.createLinearGradient(0, 0, 84, 0);
  leftG.addColorStop(0, 'rgba(6,7,9,0.72)');
  leftG.addColorStop(1, 'rgba(6,7,9,0)');
  aCtx.fillStyle = leftG;
  aCtx.fillRect(0, 0, 84, size);
  const rightG = aCtx.createLinearGradient(size, 0, size - 84, 0);
  rightG.addColorStop(0, 'rgba(6,7,9,0.72)');
  rightG.addColorStop(1, 'rgba(6,7,9,0)');
  aCtx.fillStyle = rightG;
  aCtx.fillRect(size - 84, 0, 84, size);

  // Authentic tar-sealed meandering crack repairs
  aCtx.strokeStyle = 'rgba(3,4,6,0.75)';
  aCtx.lineWidth = 2.6;
  rCtx.strokeStyle = 'rgba(72,72,72,0.72)';
  rCtx.lineWidth = 3.2;
  bCtx.strokeStyle = 'rgba(78,78,78,0.6)';
  bCtx.lineWidth = 2.8;
  for (let i = 0; i < 12; i++) {
    let cx = rng() * size;
    let cy = rng() * size;
    aCtx.beginPath(); rCtx.beginPath(); bCtx.beginPath();
    aCtx.moveTo(cx, cy); rCtx.moveTo(cx, cy); bCtx.moveTo(cx, cy);
    for (let s = 0; s < 9; s++) {
      cx += (rng() - 0.5) * 62;
      cy += rng() * 58;
      aCtx.lineTo(cx, cy); rCtx.lineTo(cx, cy); bCtx.lineTo(cx, cy);
    }
    aCtx.stroke(); rCtx.stroke(); bCtx.stroke();
  }

  // Crisp thermoplastic road markings (scaled for 512px UV space)
  aCtx.fillStyle = 'rgba(226, 178, 30, 0.88)';
  aCtx.fillRect(247, 0, 5, size);
  aCtx.fillRect(260, 0, 5, size);
  aCtx.fillStyle = 'rgba(228, 234, 242, 0.68)';
  aCtx.fillRect(21, 0, 5, size);
  aCtx.fillRect(486, 0, 5, size);
  aCtx.fillStyle = 'rgba(226, 232, 240, 0.62)';
  for (let y = 12; y < size; y += 128) {
    aCtx.fillRect(126, y, 4, 57);
    aCtx.fillRect(382, y, 4, 57);
  }

  // Subtle tire-scuff wear breaking up the painted lines organically
  aCtx.fillStyle = 'rgba(18,21,26,0.22)';
  for (let i = 0; i < 220; i++) {
    aCtx.fillRect(rng() * size, rng() * size, 2 + rng() * 6, 3 + rng() * 14);
  }

  // Glossy thermoplastic paint finish in roughness map
  rCtx.fillStyle = 'rgba(132,132,132,0.52)';
  rCtx.fillRect(247, 0, 5, size);
  rCtx.fillRect(260, 0, 5, size);
  rCtx.fillRect(21, 0, 5, size);
  rCtx.fillRect(486, 0, 5, size);

  const normC = heightCanvasToNormalCanvas(bumpC, 0.65);

  return {
    map: finalizeTexture(albedoC, true, maxAnisotropy),
    roughnessMap: finalizeTexture(roughC, false, maxAnisotropy),
    bumpMap: finalizeTexture(bumpC, false, maxAnisotropy),
    normalMap: finalizeTexture(normC, false, maxAnisotropy),
  };
}

/**
 * Painted asphalt directional lane arrow decal texture
 */
export function createRoadArrowTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 512);
  ctx.fillStyle = 'rgba(222, 228, 238, 0.62)';
  ctx.beginPath();
  ctx.moveTo(128, 44);
  ctx.lineTo(212, 196);
  ctx.lineTo(158, 196);
  ctx.lineTo(158, 456);
  ctx.lineTo(98, 456);
  ctx.lineTo(98, 196);
  ctx.lineTo(44, 196);
  ctx.closePath();
  ctx.fill();
  // Subtle paint wear
  const rng = mulberry32(441);
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 65; i++) {
    ctx.fillStyle = `rgba(0,0,0,${0.12 + rng() * 0.25})`;
    ctx.fillRect(rng() * 256, rng() * 512, 4 + rng() * 14, 12 + rng() * 34);
  }
  return finalizeTexture(c, true, maxAnisotropy, THREE.ClampToEdgeWrapping);
}

/**
 * Cast-iron manhole / storm drain grate texture for realistic gutter detail
 */
export function createManholeTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, s, s);
  ctx.fillStyle = '#1d2026';
  ctx.beginPath(); ctx.arc(64, 64, 58, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#333944';
  ctx.lineWidth = 6;
  ctx.beginPath(); ctx.arc(64, 64, 52, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = '#101216';
  ctx.lineWidth = 3;
  for (let r = 18; r <= 44; r += 12) {
    ctx.beginPath(); ctx.arc(64, 64, r, 0, Math.PI * 2); ctx.stroke();
  }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(64 + Math.cos(a) * 16, 64 + Math.sin(a) * 16);
    ctx.lineTo(64 + Math.cos(a) * 48, 64 + Math.sin(a) * 48);
    ctx.stroke();
  }
  return finalizeTexture(c, true, maxAnisotropy, THREE.ClampToEdgeWrapping);
}

/**
 * Concrete sidewalk / curb PBR texture suite with normal-mapped expansion joints
 */
export function createSidewalkPBRTextures(maxAnisotropy: number): ConcreteTextureSet {
  const size = 512;
  const rng = mulberry32(44921);
  const aC = document.createElement('canvas');
  const rC = document.createElement('canvas');
  const bC = document.createElement('canvas');
  aC.width = rC.width = bC.width = size;
  aC.height = rC.height = bC.height = size;
  const aCtx = aC.getContext('2d')!;
  const rCtx = rC.getContext('2d')!;
  const bCtx = bC.getContext('2d', { willReadFrequently: true })!;

  aCtx.fillStyle = '#363b44';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(216,216,216)';
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = 'rgb(142,142,142)';
  bCtx.fillRect(0, 0, size, size);

  // Subtle concrete paving tile shade variation + aggregate speckle
  for (let ty = 0; ty < 4; ty++) {
    for (let tx = 0; tx < 4; tx++) {
      const sh = Math.floor((rng() - 0.5) * 14);
      aCtx.fillStyle = `rgb(${54 + sh},${58 + sh},${66 + sh})`;
      aCtx.fillRect(tx * 128 + 2, ty * 128 + 2, 124, 124);
    }
  }
  for (let i = 0; i < 3600; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const v = 42 + Math.floor(rng() * 34);
    aCtx.fillStyle = `rgba(${v},${v + 2},${v + 5},0.28)`;
    aCtx.fillRect(x, y, 2 + rng() * 3, 2 + rng() * 3);
    const rv = 175 + Math.floor(rng() * 68);
    rCtx.fillStyle = `rgba(${rv},${rv},${rv},0.24)`;
    rCtx.fillRect(x, y, 3, 3);
  }

  // Sharp beveled expansion joints
  aCtx.strokeStyle = 'rgba(14,16,20,0.85)';
  aCtx.lineWidth = 4;
  bCtx.strokeStyle = 'rgb(44,44,44)';
  bCtx.lineWidth = 5;
  for (let g = 0; g <= size; g += 128) {
    aCtx.beginPath(); aCtx.moveTo(g, 0); aCtx.lineTo(g, size); aCtx.stroke();
    aCtx.beginPath(); aCtx.moveTo(0, g); aCtx.lineTo(size, g); aCtx.stroke();
    bCtx.beginPath(); bCtx.moveTo(g, 0); bCtx.lineTo(g, size); bCtx.stroke();
    bCtx.beginPath(); bCtx.moveTo(0, g); bCtx.lineTo(size, g); bCtx.stroke();
  }

  // Damp evening patches near curbs
  for (let i = 0; i < 10; i++) {
    const cx = rng() * size;
    const cy = rng() * size;
    const rad = 40 + rng() * 75;
    const g = rCtx.createRadialGradient(cx, cy, 8, cx, cy, rad);
    g.addColorStop(0, 'rgba(55,55,55,0.68)');
    g.addColorStop(1, 'rgba(195,195,195,0)');
    rCtx.fillStyle = g;
    rCtx.beginPath(); rCtx.arc(cx, cy, rad, 0, Math.PI * 2); rCtx.fill();
  }

  const normC = heightCanvasToNormalCanvas(bC, 1.35);

  return {
    map: finalizeTexture(aC, true, maxAnisotropy),
    roughnessMap: finalizeTexture(rC, false, maxAnisotropy),
    bumpMap: finalizeTexture(bC, false, maxAnisotropy),
    normalMap: finalizeTexture(normC, false, maxAnisotropy),
  };
}

/**
 * 1024x1024 photorealistic architectural skyscraper facade styles with:
 * - True tangent-space normalMap so mullions & limestone columns protrude while window panes recess!
 * - Subtle vertical sky-reflection sheen inside dark unlit panes (looks like real glass curtain walls!)
 * - Interior ceiling acoustic strips, office desks, columns, half-drawn blinds & warm/cool lighting mix
 * - Zero monotonous "bright cream checkerboard" look!
 */
export function createBuildingFacadeTextures(
  style: 0 | 1 | 2 | 3,
  maxAnisotropy: number
): BuildingTextureSet {
  const w = 512;
  const h = 512;
  const rng = mulberry32(9001 + style * 7919);

  const aC = document.createElement('canvas');
  const eC = document.createElement('canvas');
  const rC = document.createElement('canvas');
  const hC = document.createElement('canvas');
  aC.width = eC.width = rC.width = hC.width = w;
  aC.height = eC.height = rC.height = hC.height = h;

  const aCtx = aC.getContext('2d')!;
  const eCtx = eC.getContext('2d')!;
  const rCtx = rC.getContext('2d')!;
  const hCtx = hC.getContext('2d', { willReadFrequently: true })!;

  const baseWall =
    style === 0 ? '#121b28' : // sleek dark-tinted curtain-wall glass tower
    style === 1 ? '#1e2229' : // brushed charcoal anodized aluminum & glass
    style === 2 ? '#34302c' : // warm limestone / architectural precast
    '#281e1c';                // harbor weathered red-brown brick

  const mullionColor =
    style === 0 ? '#090f17' :
    style === 1 ? '#111419' :
    style === 2 ? '#23201d' :
    '#171211';

  aCtx.fillStyle = baseWall;
  aCtx.fillRect(0, 0, w, h);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, w, h);
  rCtx.fillStyle = style === 0 ? 'rgb(160,160,160)' : style === 2 ? 'rgb(232,232,232)' : 'rgb(218,218,218)';
  rCtx.fillRect(0, 0, w, h);
  // Wall / piers sit proud (high height value = 215), recessed glass sits low (65)
  hCtx.fillStyle = 'rgb(215,215,215)';
  hCtx.fillRect(0, 0, w, h);

  // Subtle stone/brick surface grain variation
  for (let i = 0; i < 1600; i++) {
    const shade = Math.floor((rng() - 0.5) * 20);
    aCtx.fillStyle = `rgba(${128 + shade},${128 + shade},${132 + shade},0.045)`;
    aCtx.fillRect(rng() * w, rng() * h, 18 + rng() * 44, 10 + rng() * 24);
  }

  const floorH = style === 0 ? 24 : style === 1 ? 28 : style === 2 ? 32 : 36;
  const cols = style === 0 ? 16 : style === 1 ? 12 : style === 2 ? 10 : 8;
  const colW = w / cols;
  const winPadX = style === 0 ? 2 : style === 1 ? 4.5 : style === 2 ? 7 : 9;
  const winPadY = style === 0 ? 4 : style === 1 ? 6 : style === 2 ? 7 : 9;
  const numFloors = Math.floor(h / floorH);

  for (let f = 0; f < numFloors; f++) {
    const fy = f * floorH;
    const isMechFloor = f > 2 && f < numFloors - 1 && f % 9 === 0;

    // Horizontal architectural spandrel slab with shadow drip edge
    aCtx.fillStyle = mullionColor;
    aCtx.fillRect(0, fy, w, style === 0 ? 4.5 : 6);
    aCtx.fillStyle = 'rgba(255,255,255,0.06)';
    aCtx.fillRect(0, fy + 1, w, 1.5);

    if (isMechFloor) {
      aCtx.fillStyle = '#0e1116';
      aCtx.fillRect(0, fy + 8, w, floorH - 8);
      for (let ly = fy + 12; ly < fy + floorH - 4; ly += 6) {
        aCtx.fillStyle = '#1f252e';
        aCtx.fillRect(0, ly, w, 2.5);
        hCtx.fillStyle = 'rgb(155,155,155)';
        hCtx.fillRect(0, ly, w, 3);
      }
      rCtx.fillStyle = 'rgb(212,212,212)';
      rCtx.fillRect(0, fy, w, floorH);
      continue;
    }

    // Realistic corporate / residential occupancy clustering
    const floorLitProb = rng() > 0.65 ? 0.36 : rng() > 0.3 ? 0.16 : 0.05;
    const isWarmFloor = rng() > 0.42;

    for (let c = 0; c < cols; c++) {
      const wx = c * colW + winPadX;
      const wy = fy + winPadY;
      const ww = colW - winPadX * 2;
      const wh = floorH - winPadY - 5;

      // Recess window cavity in height map for crisp oblique-angle 3D bevel catch!
      hCtx.fillStyle = 'rgb(62,62,62)';
      hCtx.fillRect(wx, wy, ww, wh);
      // Slight window sill lip highlight
      aCtx.fillStyle = 'rgba(255,255,255,0.08)';
      aCtx.fillRect(wx, wy + wh, ww, 2);

      // Subtle exterior sky-gradient tint on dark reflective architectural glass
      const gTint = (rng() - 0.5) * 14;
      const paneGrad = aCtx.createLinearGradient(wx, wy, wx, wy + wh);
      paneGrad.addColorStop(0, `rgb(${22 + gTint},${34 + gTint},${50 + gTint})`);
      paneGrad.addColorStop(0.55, `rgb(${11 + gTint * 0.5},${17 + gTint * 0.5},${26 + gTint * 0.5})`);
      paneGrad.addColorStop(1, `rgb(${18 + gTint},${24 + gTint},${32 + gTint})`);
      aCtx.fillStyle = paneGrad;
      aCtx.fillRect(wx, wy, ww, wh);

      // Architectural low-iron coated glass roughness (soft sunset shimmer without huge white glare)
      const rv = 52 + Math.floor(rng() * 34);
      rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rCtx.fillRect(wx, wy, ww, wh);

      // Subtle interior Venetian blinds / curtain shadows on unlit glass
      if (rng() > 0.52) {
        const drop = wh * (0.2 + rng() * 0.45);
        aCtx.fillStyle = 'rgba(42,54,70,0.28)';
        aCtx.fillRect(wx, wy, ww, drop);
      }

      // Realistic interior lit office / apartment room vignette
      if (rng() < floorLitProb) {
        const temp = rng();
        const lightCol =
          isWarmFloor && temp > 0.28
            ? temp > 0.7 ? '#ffdaa0' : '#f2ad63'
            : temp > 0.85
            ? '#a8e2ff'
            : '#d9ecff';
        const bright = 0.34 + rng() * 0.48;

        const roomGrad = eCtx.createLinearGradient(wx, wy, wx, wy + wh);
        roomGrad.addColorStop(0, lightCol);
        roomGrad.addColorStop(0.38, lightCol);
        roomGrad.addColorStop(0.75, '#463428');
        roomGrad.addColorStop(1, '#140f0c');

        eCtx.save();
        eCtx.globalAlpha = bright;
        eCtx.fillStyle = roomGrad;
        eCtx.fillRect(wx, wy, ww, wh);

        // Interior depth silhouettes: ceiling fixture grid, mid-room column/partition, desk line
        eCtx.fillStyle = 'rgba(255,250,235,0.45)';
        eCtx.fillRect(wx + ww * 0.16, wy + 2, ww * 0.24, 3);
        eCtx.fillRect(wx + ww * 0.6, wy + 2, ww * 0.24, 3);

        if (rng() > 0.38) {
          // Half-drawn blinds or shelving silhouette
          eCtx.fillStyle = 'rgba(8,8,10,0.55)';
          eCtx.fillRect(wx, wy, ww, wh * (0.14 + rng() * 0.22));
        }
        if (rng() > 0.32) {
          // Furniture / desk / monitor silhouette along lower third
          eCtx.fillStyle = 'rgba(6,6,8,0.68)';
          eCtx.fillRect(wx, wy + wh * 0.68, ww, wh * 0.32);
          eCtx.fillRect(wx + ww * (0.15 + rng() * 0.45), wy + wh * 0.44, ww * 0.22, wh * 0.26);
        }
        eCtx.restore();

        // Warm interior glow tint bleeding gently onto albedo glass
        aCtx.save();
        aCtx.globalAlpha = 0.22 * bright;
        aCtx.fillStyle = lightCol;
        aCtx.fillRect(wx, wy, ww, wh);
        aCtx.restore();
      }

      // Crisp inner vertical mullion dividing wide bays
      if (ww > 26) {
        aCtx.fillStyle = mullionColor;
        aCtx.fillRect(wx + ww * 0.5 - 1.5, wy, 3, wh);
        hCtx.fillStyle = 'rgb(200,200,200)';
        hCtx.fillRect(wx + ww * 0.5 - 1.5, wy, 3, wh);
        eCtx.fillStyle = '#000000';
        eCtx.fillRect(wx + ww * 0.5 - 1.5, wy, 3, wh);
      }
      // Subtle lower safety transom rail
      if (style <= 1) {
        aCtx.fillStyle = mullionColor;
        aCtx.fillRect(wx, wy + wh * 0.78, ww, 2);
        eCtx.fillStyle = '#000000';
        eCtx.fillRect(wx, wy + wh * 0.78, ww, 2);
      }
    }
  }

  const normC = heightCanvasToNormalCanvas(hC, 1.85);

  return {
    map: finalizeTexture(aC, true, maxAnisotropy),
    emissiveMap: finalizeTexture(eC, true, maxAnisotropy),
    roughnessMap: finalizeTexture(rC, false, maxAnisotropy),
    normalMap: finalizeTexture(normC, false, maxAnisotropy),
  };
}

/**
 * Architectural ground-floor illuminated storefront / retail / glass lobby texture with normal map
 */
export function createStorefrontLobbyTexture(maxAnisotropy: number): BuildingTextureSet {
  const w = 1024;
  const h = 256;
  const aC = document.createElement('canvas');
  const eC = document.createElement('canvas');
  const rC = document.createElement('canvas');
  const hC = document.createElement('canvas');
  aC.width = eC.width = rC.width = hC.width = w;
  aC.height = eC.height = rC.height = hC.height = h;
  const aCtx = aC.getContext('2d')!;
  const eCtx = eC.getContext('2d')!;
  const rCtx = rC.getContext('2d')!;
  const hCtx = hC.getContext('2d', { willReadFrequently: true })!;

  aCtx.fillStyle = '#181c24';
  aCtx.fillRect(0, 0, w, h);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, w, h);
  rCtx.fillStyle = 'rgb(195,195,195)';
  rCtx.fillRect(0, 0, w, h);
  hCtx.fillStyle = 'rgb(220,220,220)';
  hCtx.fillRect(0, 0, w, h);

  // Granite upper fascia
  aCtx.fillStyle = '#0d1016';
  aCtx.fillRect(0, 0, w, 46);

  const bays = 6;
  const bayW = w / bays;
  for (let i = 0; i < bays; i++) {
    const x = i * bayW + 18;
    const gw = bayW - 36;
    const lit = i % 3 !== 2;

    hCtx.fillStyle = 'rgb(52,52,52)';
    hCtx.fillRect(x, 54, gw, h - 72);

    const grad = aCtx.createLinearGradient(x, 54, x, h - 18);
    grad.addColorStop(0, lit ? '#3e3022' : '#0f1620');
    grad.addColorStop(0.6, lit ? '#1d1612' : '#090e15');
    grad.addColorStop(1, '#0b0d12');
    aCtx.fillStyle = grad;
    aCtx.fillRect(x, 54, gw, h - 72);

    rCtx.fillStyle = 'rgb(34,34,34)';
    rCtx.fillRect(x, 54, gw, h - 72);

    if (lit) {
      const eg = eCtx.createLinearGradient(x, 54, x, h - 18);
      eg.addColorStop(0, i % 2 === 0 ? '#ffd89e' : '#ffe9c6');
      eg.addColorStop(0.32, i % 2 === 0 ? '#b2753f' : '#96724c');
      eg.addColorStop(1, '#120d09');
      eCtx.save();
      eCtx.globalAlpha = 0.68;
      eCtx.fillStyle = eg;
      eCtx.fillRect(x, 54, gw, h - 72);
      // Recessed warm retail ceiling spotlight bulbs
      eCtx.fillStyle = '#fff5dc';
      for (let bx = x + 24; bx < x + gw - 16; bx += 34) {
        eCtx.beginPath(); eCtx.arc(bx, 72, 4.5, 0, Math.PI * 2); eCtx.fill();
      }
      // Interior counter / display silhouettes
      eCtx.fillStyle = 'rgba(12,9,7,0.72)';
      eCtx.fillRect(x + 12, h - 68, gw - 24, 48);
      eCtx.restore();
    }

    // Center double-door mullions & horizontal transom bar
    aCtx.fillStyle = '#11151b';
    aCtx.fillRect(x + gw * 0.5 - 3, 54, 6, h - 72);
    aCtx.fillRect(x, 114, gw, 5);
    hCtx.fillStyle = 'rgb(200,200,200)';
    hCtx.fillRect(x + gw * 0.5 - 3, 54, 6, h - 72);
    hCtx.fillRect(x, 114, gw, 5);
    eCtx.fillStyle = '#000000';
    eCtx.fillRect(x + gw * 0.5 - 3, 54, 6, h - 72);
    eCtx.fillRect(x, 114, gw, 5);
  }

  const normC = heightCanvasToNormalCanvas(hC, 1.5);

  return {
    map: finalizeTexture(aC, true, maxAnisotropy),
    emissiveMap: finalizeTexture(eC, true, maxAnisotropy),
    roughnessMap: finalizeTexture(rC, false, maxAnisotropy),
    normalMap: finalizeTexture(normC, false, maxAnisotropy),
  };
}

/**
 * Subtle micro-metallic flake normal map for automotive clearcoat sparkle under sunset & streetlamps!
 */
export function createMetallicFlakeNormalMap(maxAnisotropy: number): THREE.CanvasTexture {
  const s = 128;
  const rng = mulberry32(77315);
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(s, s);
  for (let i = 0; i < s * s; i++) {
    const nx = (rng() - 0.5) * 0.14;
    const ny = (rng() - 0.5) * 0.14;
    const nz = 1;
    const inv = 1 / Math.hypot(nx, ny, nz);
    const o = i * 4;
    img.data[o] = Math.round((nx * inv * 0.5 + 0.5) * 255);
    img.data[o + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
    img.data[o + 2] = Math.round((nz * inv * 0.5 + 0.5) * 255);
    img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = finalizeTexture(c, false, maxAnisotropy);
  tex.repeat.set(14, 14);
  return tex;
}

/**
 * Directional performance tire tread bump texture
 */
export function createTireTreadTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgb(200,200,200)';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgb(40,40,40)';
  // Circumferential rain channels
  ctx.fillRect(28, 0, 6, h);
  ctx.fillRect(61, 0, 6, h);
  ctx.fillRect(94, 0, 6, h);
  // Diagonal sipes
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgb(52,52,52)';
  for (let y = -32; y < h + 32; y += 22) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(58, y + 18); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(w, y); ctx.lineTo(70, y + 18); ctx.stroke();
  }
  const tex = finalizeTexture(c, false, maxAnisotropy);
  tex.repeat.set(1, 5);
  return tex;
}

/**
 * Subtle organic bush/hedge foliage texture
 */
export function createFoliageTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const s = 128;
  const rng = mulberry32(3192);
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#182f1f';
  ctx.fillRect(0, 0, s, s);
  for (let i = 0; i < 420; i++) {
    const x = rng() * s;
    const y = rng() * s;
    const g = 42 + Math.floor(rng() * 44);
    ctx.fillStyle = `rgb(${18 + Math.floor(rng() * 14)},${g},${20 + Math.floor(rng() * 16)})`;
    ctx.beginPath();
    ctx.ellipse(x, y, 3 + rng() * 5, 2 + rng() * 3, rng() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  return finalizeTexture(c, true, maxAnisotropy);
}

/**
 * Woven carbon fiber PBR texture for splitters, diffusers, GT wings & hoods
 */
export function createCarbonFiberTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0e1115';
  ctx.fillRect(0, 0, size, size);
  const cell = 8;
  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      const alt = ((x + y) / cell) % 2 === 0;
      const g = ctx.createLinearGradient(x, y, x + cell, y + cell);
      if (alt) {
        g.addColorStop(0, '#1c2027');
        g.addColorStop(0.5, '#2d333d');
        g.addColorStop(1, '#101318');
      } else {
        g.addColorStop(0, '#101318');
        g.addColorStop(0.5, '#171b22');
        g.addColorStop(1, '#242932');
      }
      ctx.fillStyle = g;
      ctx.fillRect(x, y, cell, cell);
    }
  }
  const tex = finalizeTexture(c, true, maxAnisotropy);
  tex.repeat.set(8, 8);
  return tex;
}

/**
 * Realistic drilled/slotted metallic brake rotor texture
 */
export function createBrakeRotorTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  ctx.fillStyle = '#1f2329';
  ctx.fillRect(0, 0, size, size);

  const grad = ctx.createRadialGradient(cx, cy, 42, cx, cy, 124);
  grad.addColorStop(0, '#2c3037');
  grad.addColorStop(0.36, '#7a818a');
  grad.addColorStop(0.68, '#bec5ce');
  grad.addColorStop(0.95, '#686f78');
  grad.addColorStop(1, '#1d2026');
  ctx.fillStyle = grad;
  ctx.beginPath(); ctx.arc(cx, cy, 124, 0, Math.PI * 2); ctx.fill();

  ctx.strokeStyle = 'rgba(35,40,46,0.4)';
  ctx.lineWidth = 1.5;
  for (let r = 58; r < 118; r += 5.5) {
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
  }

  ctx.fillStyle = '#121519';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    for (let k = 0; k < 3; k++) {
      const r = 68 + k * 19;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a + k * 0.08) * r, cy + Math.sin(a + k * 0.08) * r, 3.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.fillStyle = '#1b1f26';
  ctx.beginPath(); ctx.arc(cx, cy, 50, 0, Math.PI * 2); ctx.fill();

  return finalizeTexture(c, true, maxAnisotropy, THREE.ClampToEdgeWrapping);
}

/**
 * Crisp overhead highway directional sign texture (Bayshore)
 */
export function createHighwaySignTexture(
  line1: string,
  line2: string,
  accent: string,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const w = 512;
  const h = 160;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#054a37';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#f1f5f9';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, w - 16, h - 16);

  ctx.fillStyle = accent;
  ctx.fillRect(26, 26, 72, 46);
  ctx.fillStyle = '#0c0e12';
  ctx.font = 'bold 24px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('B-1', 62, 50);

  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'left';
  ctx.font = 'bold 34px ui-sans-serif, system-ui, sans-serif';
  ctx.fillText(line1, 118, 52);
  ctx.fillStyle = '#d1dae6';
  ctx.font = '600 24px ui-sans-serif, system-ui, sans-serif';
  ctx.fillText(line2, 32, 116);
  ctx.fillStyle = '#f8fafc';
  ctx.fillText('↓   ↓', w - 110, 116);

  return finalizeTexture(c, true, maxAnisotropy, THREE.ClampToEdgeWrapping);
}

/**
 * Illuminated rooftop corporate skyline brand sign texture
 */
export function createRooftopSignTexture(brand: string, color: string, maxAnisotropy: number): THREE.CanvasTexture {
  const w = 512;
  const h = 96;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);
  ctx.font = '800 58px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = color;
  ctx.shadowBlur = 12;
  ctx.fillStyle = color;
  ctx.fillText(brand, w / 2, h / 2 + 2);
  return finalizeTexture(c, true, maxAnisotropy, THREE.ClampToEdgeWrapping);
}

/**
 * Stylized urban billboard texture
 */
export function createBillboardTexture(variant: number, maxAnisotropy: number): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d')!;

  const palettes = [
    { bg1: '#0f172a', bg2: '#312e81', acc: '#f5d000', tag: 'BAYSHORE', sub: 'NIGHT CIRCUIT · VOL.9' },
    { bg1: '#1c0f1e', bg2: '#701a3c', acc: '#ff4d8d', tag: 'KURODA', sub: 'TURBO SERIES SC-200' },
    { bg1: '#071b26', bg2: '#0c4a6e', acc: '#38bdf8', tag: 'OVERDRIVE', sub: 'PERFORMANCE TUNING' },
    { bg1: '#171717', bg2: '#422006', acc: '#fb923c', tag: 'APEX FUEL', sub: '102 OCTANE RACING' },
  ];
  const p = palettes[variant % palettes.length];
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, p.bg1);
  grad.addColorStop(1, p.bg2);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = p.acc;
  ctx.globalAlpha = 0.22;
  ctx.beginPath();
  ctx.moveTo(w * 0.62, 0); ctx.lineTo(w * 0.78, 0); ctx.lineTo(w * 0.45, h); ctx.lineTo(w * 0.29, h);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;

  ctx.strokeStyle = p.acc;
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, w - 20, h - 20);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'italic 900 68px ui-sans-serif, system-ui, Arial Black, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(p.tag, 36, 108);

  ctx.fillStyle = p.acc;
  ctx.font = 'bold 26px ui-sans-serif, system-ui, sans-serif';
  ctx.fillText(p.sub, 38, 174);

  return finalizeTexture(c, true, maxAnisotropy, THREE.ClampToEdgeWrapping);
}

/**
 * Soft radial volumetric smoke puff sprite for drifting & burnouts
 */
export function createSmokePuffTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, 'rgba(235,240,245,0.85)');
  g.addColorStop(0.35, 'rgba(205,212,220,0.48)');
  g.addColorStop(0.7, 'rgba(170,178,190,0.16)');
  g.addColorStop(1, 'rgba(140,148,160,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Soft additive radial light pool texture
 */
export function createLightPoolTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.28, 'rgba(255,255,255,0.38)');
  g.addColorStop(0.68, 'rgba(255,255,255,0.08)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Soft directional headlight beam cone texture painted onto asphalt
 */
export function createHeadlightBeamTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, h, 0, 0);
  grad.addColorStop(0, 'rgba(255,250,235,0.72)');
  grad.addColorStop(0.32, 'rgba(255,244,214,0.3)');
  grad.addColorStop(0.75, 'rgba(235,242,255,0.08)');
  grad.addColorStop(1, 'rgba(235,242,255,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(w * 0.34, h);
  ctx.lineTo(w * 0.66, h);
  ctx.lineTo(w * 0.98, 0);
  ctx.lineTo(w * 0.02, 0);
  ctx.closePath();
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Realistic slightly weathered crosswalk zebra stripe texture
 */
export function createCrosswalkTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 512;
  const h = 128;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
  for (let x = 20; x < w - 20; x += 48) {
    ctx.fillRect(x, 12, 26, h - 24);
  }
  const rng = mulberry32(821);
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = `rgba(0,0,0,${0.1 + rng() * 0.25})`;
    ctx.fillRect(rng() * w, rng() * h, 4 + rng() * 12, 6 + rng() * 20);
  }
  return finalizeTexture(c, true, maxAnisotropy, THREE.ClampToEdgeWrapping);
}

/**
 * Rich urban-sky PMREM environment map with horizon skyline silhouette band, bright warm sun slit,
 * cool zenith sky dome, and elongated overhead streetlamp light strips — gives curved car clearcoat
 * paint authentic automotive photography reflections!
 */
export function createSkyEnvironmentMap(
  renderer: THREE.WebGLRenderer,
  tod: TimeOfDay
): THREE.Texture {
  const envScene = new THREE.Scene();

  const colors = {
    day: {
      top: '#1854a8',
      mid: '#79b8f2',
      horizon: '#e8f2fc',
      ground: '#242932',
      sun: '#fff8e1',
      sunInt: 7.0,
      strip1: '#ffffff',
      strip2: '#b6daff',
      cityCol: '#1b2738',
      litCol: '#dce8f5',
    },
    sunset: {
      top: '#101836',
      mid: '#683b68',
      horizon: '#ff8f4e',
      ground: '#0f121a',
      sun: '#ffd48c',
      sunInt: 9.2,
      strip1: '#ffb470',
      strip2: '#89c4ff',
      cityCol: '#0d0f18',
      litCol: '#ffd08a',
    },
    night: {
      top: '#03060e',
      mid: '#0d182f',
      horizon: '#31274a',
      ground: '#07090e',
      sun: '#c8dfff',
      sunInt: 4.0,
      strip1: '#ffcf88',
      strip2: '#7dd3fc',
      cityCol: '#070a12',
      litCol: '#ffe2aa',
    },
    blackout: {
      top: '#040207',
      mid: '#190b1c',
      horizon: '#6b1838',
      ground: '#050406',
      sun: '#ff5277',
      sunInt: 4.8,
      strip1: '#ff3b6b',
      strip2: '#38bdf8',
      cityCol: '#09040a',
      litCol: '#ff5588',
    },
  }[tod];

  // Smooth sky-to-ground gradient sphere
  const domeGeo = new THREE.SphereGeometry(22, 24, 16);
  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      uTop: { value: new THREE.Color(colors.top) },
      uMid: { value: new THREE.Color(colors.mid) },
      uHorizon: { value: new THREE.Color(colors.horizon) },
      uGround: { value: new THREE.Color(colors.ground) },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uTop, uMid, uHorizon, uGround;
      varying vec3 vDir;
      void main() {
        float y = vDir.y;
        vec3 col;
        if (y >= 0.0) {
          vec3 lo = mix(uHorizon, uMid, smoothstep(0.0, 0.28, y));
          col = mix(lo, uTop, smoothstep(0.22, 0.9, y));
        } else {
          col = mix(uHorizon * 0.45, uGround, smoothstep(0.0, -0.22, y));
        }
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  envScene.add(new THREE.Mesh(domeGeo, domeMat));

  // Miniature urban skyscraper horizon blocks inside the reflection probe so side doors mirror buildings!
  const cityMat = new THREE.MeshBasicMaterial({ color: colors.cityCol });
  const litMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(colors.litCol).multiplyScalar(2.4) });
  const rng = mulberry32(4219);
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2;
    const bh = 2.4 + rng() * 4.8;
    const bw = 1.6 + rng() * 1.4;
    const bx = Math.cos(a) * 16;
    const bz = Math.sin(a) * 16;
    const blk = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, 1.2), cityMat);
    blk.position.set(bx, bh * 0.5 - 1.5, bz);
    blk.lookAt(0, 0, 0);
    envScene.add(blk);
    if (rng() > 0.35) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.65, 0.32, 0.2), litMat);
      strip.position.set(bx * 0.94, 0.6 + rng() * 2.2, bz * 0.94);
      strip.lookAt(0, 0, 0);
      envScene.add(strip);
    }
  }

  // Intense solar/lunar specular lobe
  const sunDisc = new THREE.Mesh(
    new THREE.SphereGeometry(2.6, 12, 12),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(colors.sun).multiplyScalar(colors.sunInt),
    })
  );
  sunDisc.position.set(12, tod === 'sunset' ? 3.2 : 10, -14);
  envScene.add(sunDisc);

  // Longitudinal overhead streetlamp ribbon highlights for silky car-roof/hood reflections
  const stripGeo = new THREE.BoxGeometry(18, 0.5, 1.4);
  const stripMat1 = new THREE.MeshBasicMaterial({ color: new THREE.Color(colors.strip1).multiplyScalar(3.6) });
  const stripMat2 = new THREE.MeshBasicMaterial({ color: new THREE.Color(colors.strip2).multiplyScalar(2.6) });
  const s1 = new THREE.Mesh(stripGeo, stripMat1); s1.position.set(0, 15, -6); envScene.add(s1);
  const s2 = new THREE.Mesh(stripGeo, stripMat2); s2.position.set(0, 15, 6); envScene.add(s2);
  const s3 = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.8, 22), stripMat1); s3.position.set(-14, 5.5, 0); envScene.add(s3);
  const s4 = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.8, 22), stripMat2); s4.position.set(14, 5.5, 0); envScene.add(s4);

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const rt = pmrem.fromScene(envScene, 0.02);
  pmrem.dispose();
  domeGeo.dispose();
  domeMat.dispose();
  cityMat.dispose();
  litMat.dispose();
  stripGeo.dispose();
  stripMat1.dispose();
  stripMat2.dispose();
  return rt.texture;
}

/**
 * Airy sunlit coastal palm frond alpha texture (fine individual leaflets, warm golden-olive tips)
 */
export function createPalmFrondTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  // Tapered olive-green central rachis (spine)
  const spineGrad = ctx.createLinearGradient(0, h, 0, 12);
  spineGrad.addColorStop(0, '#4f462e');
  spineGrad.addColorStop(0.4, '#56693a');
  spineGrad.addColorStop(1, '#7a8f49');
  ctx.strokeStyle = spineGrad;
  ctx.lineWidth = 6;
  ctx.beginPath(); ctx.moveTo(w / 2, h); ctx.lineTo(w / 2, 14); ctx.stroke();

  const rng = mulberry32(4421);
  // Dense slender feathery leaflets with varied length & sunset-kissed emerald/olive tips
  for (let y = 20; y < h - 22; y += 6.2) {
    const t = (y - 20) / (h - 42); // 0 tip -> 1 base
    const env = Math.pow(Math.sin(Math.min(1, t) * Math.PI), 0.72);
    const span = env * 116 + 10;
    const g = Math.floor(82 + (1 - t) * 48 + rng() * 16);
    const r = Math.floor(42 + (1 - t) * 42 + rng() * 12);
    const b = Math.floor(24 + rng() * 12);

    ctx.lineCap = 'round';
    for (const side of [-1, 1]) {
      const jit = (rng() - 0.5) * 14;
      const tipX = w / 2 + side * (span + jit);
      const tipY = y + 14 + t * 18 + (rng() - 0.5) * 6;
      const lg = ctx.createLinearGradient(w / 2, y, tipX, tipY);
      lg.addColorStop(0, `rgb(${Math.max(18, r - 18)}, ${Math.max(40, g - 22)}, ${b})`);
      lg.addColorStop(0.7, `rgb(${r}, ${g}, ${b})`);
      lg.addColorStop(1, `rgb(${Math.min(190, r + 32)}, ${Math.min(190, g + 26)}, ${b + 6})`);
      ctx.strokeStyle = lg;
      ctx.lineWidth = 3.2 + (1 - t) * 0.8;
      ctx.beginPath();
      ctx.moveTo(w / 2, y);
      ctx.quadraticCurveTo(w / 2 + side * span * 0.52, y - 6 + t * 4, tipX, tipY);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Ringed fibrous coastal palm bark texture
 */
export function createPalmBarkTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 128;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d')!;
  const rng = mulberry32(9901);
  ctx.fillStyle = '#4e3f32';
  ctx.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 11) {
    const shade = 52 + Math.floor(rng() * 34);
    ctx.fillStyle = `rgb(${shade + 20}, ${shade + 7}, ${shade - 4})`;
    ctx.fillRect(0, y, w, 5 + rng() * 3);
    ctx.fillStyle = `rgba(20, 14, 10, ${0.35 + rng() * 0.3})`;
    ctx.fillRect(0, y + 6, w, 2.5);
  }
  return finalizeTexture(c, true, maxAnisotropy);
}

/**
 * Vertical illuminated storefront projecting blade sign (authentic downtown street-canyon depth!)
 */
export function createBladeSignTexture(
  label: string,
  accent: string,
  bgColor: string,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const w = 128;
  const h = 384;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = accent;
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, w - 16, h - 16);

  // Subtle top neon icon bar
  ctx.fillStyle = accent;
  ctx.fillRect(28, 28, w - 56, 12);

  // Vertical stacked crisp letters
  ctx.font = '800 40px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = accent;
  ctx.shadowBlur = 10;
  ctx.fillStyle = accent;
  const chars = label.slice(0, 6).split('');
  const step = Math.min(48, (h - 96) / Math.max(1, chars.length));
  const startY = 76 + ((h - 96) - step * chars.length) * 0.5 + step * 0.5;
  chars.forEach((ch, idx) => {
    ctx.fillText(ch, w / 2, startY + idx * step);
  });

  return finalizeTexture(c, true, maxAnisotropy, THREE.ClampToEdgeWrapping);
}

/**
 * Soft atmospheric luminaire halo texture for streetlamps & beacons
 */
export function createLampHaloTexture(): THREE.CanvasTexture {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,244,212,0.95)');
  g.addColorStop(0.18, 'rgba(255,204,132,0.52)');
  g.addColorStop(0.5, 'rgba(255,168,88,0.14)');
  g.addColorStop(1, 'rgba(255,140,60,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

