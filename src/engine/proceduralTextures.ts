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
}

export interface ConcreteTextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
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
 * Rich wet-asphalt PBR texture trio:
 * - Dark realistic charcoal aggregate (no washed-out grey)
 * - Longitudinal worn tire tracks + subtle tar crack repairs
 * - High-contrast wet puddles in roughnessMap (mirror-like 0.04 in puddles vs matte 0.84 on dry tarmac)
 * - Crisp weathered lane markings & subtle grime along road shoulders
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

  // Base dark damp tarmac
  aCtx.fillStyle = '#181b21';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(195,195,195)'; // ~0.76 roughness base
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = 'rgb(128,128,128)';
  bCtx.fillRect(0, 0, size, size);

  // Subtle asphalt aggregate mineral grain via ImageData for speed + crispness
  const aImg = aCtx.getImageData(0, 0, size, size);
  const rImg = rCtx.getImageData(0, 0, size, size);
  const bImg = bCtx.getImageData(0, 0, size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const g1 = (rng() - 0.5) * 11;
      const g2 = rng() > 0.99 ? 14 : 0; // rare tiny quartz fleck
      const baseR = 16 + g1 + g2;
      const baseG = 18 + g1 + g2;
      const baseB = 22 + g1 + g2;
      aImg.data[i] = Math.max(8, Math.min(58, baseR));
      aImg.data[i + 1] = Math.max(9, Math.min(62, baseG));
      aImg.data[i + 2] = Math.max(11, Math.min(68, baseB));
      aImg.data[i + 3] = 255;

      const rv = Math.max(185, Math.min(242, 222 + (rng() - 0.5) * 24));
      rImg.data[i] = rImg.data[i + 1] = rImg.data[i + 2] = rv;
      rImg.data[i + 3] = 255;

      const bv = Math.max(96, Math.min(162, 128 + g1 * 1.4 + g2 * 0.8));
      bImg.data[i] = bImg.data[i + 1] = bImg.data[i + 2] = bv;
      bImg.data[i + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  // Subtle darker asphalt patch variations along road
  for (let i = 0; i < 16; i++) {
    const px = rng() * size;
    const py = rng() * size;
    const pw = 40 + rng() * 90;
    const ph = 40 + rng() * 140;
    aCtx.fillStyle = `rgba(8,10,14,${0.12 + rng() * 0.14})`;
    aCtx.fillRect(px, py, pw, ph);
    rCtx.fillStyle = `rgba(110,110,110,${0.18 + rng() * 0.18})`;
    rCtx.fillRect(px, py, pw, ph);
  }

  // Longitudinal tire-wear tracks (4 wheel tracks across 2 lanes per side)
  const laneTracks = [58, 96, 152, 190, 322, 360, 416, 454];
  for (const tx of laneTracks) {
    const gradA = aCtx.createLinearGradient(tx - 16, 0, tx + 16, 0);
    gradA.addColorStop(0, 'rgba(6,8,12,0)');
    gradA.addColorStop(0.5, 'rgba(6,8,12,0.28)');
    gradA.addColorStop(1, 'rgba(6,8,12,0)');
    aCtx.fillStyle = gradA;
    aCtx.fillRect(tx - 16, 0, 32, size);

    const gradR = rCtx.createLinearGradient(tx - 16, 0, tx + 16, 0);
    gradR.addColorStop(0, 'rgba(130,130,130,0)');
    gradR.addColorStop(0.5, 'rgba(95,95,95,0.48)');
    gradR.addColorStop(1, 'rgba(130,130,130,0)');
    rCtx.fillStyle = gradR;
    rCtx.fillRect(tx - 16, 0, 32, size);
  }

  // Subtle dark wet rain puddles (very low roughness = mirror specular reflections!)
  for (let i = 0; i < 18; i++) {
    const cx = rng() * size;
    const cy = rng() * size;
    const rx = 26 + rng() * 68;
    const ry = 42 + rng() * 110;
    const rot = (rng() - 0.5) * 0.45;

    const puddleA = aCtx.createRadialGradient(cx, cy, 4, cx, cy, Math.max(rx, ry));
    puddleA.addColorStop(0, 'rgba(5,7,11,0.42)');
    puddleA.addColorStop(0.75, 'rgba(7,10,16,0.22)');
    puddleA.addColorStop(1, 'rgba(7,10,16,0)');
    aCtx.save();
    aCtx.translate(cx, cy);
    aCtx.rotate(rot);
    aCtx.scale(rx / Math.max(rx, ry), ry / Math.max(rx, ry));
    aCtx.fillStyle = puddleA;
    aCtx.beginPath();
    aCtx.arc(0, 0, Math.max(rx, ry), 0, Math.PI * 2);
    aCtx.fill();
    aCtx.restore();

    // Realistic damp puddle gloss (dark enough for city glow, matte enough to avoid blown-out white glare)
    const puddleR = rCtx.createRadialGradient(cx, cy, 4, cx, cy, Math.max(rx, ry));
    puddleR.addColorStop(0, 'rgba(64,64,64,0.82)');
    puddleR.addColorStop(0.65, 'rgba(102,102,102,0.58)');
    puddleR.addColorStop(1, 'rgba(180,180,180,0)');
    rCtx.save();
    rCtx.translate(cx, cy);
    rCtx.rotate(rot);
    rCtx.scale(rx / Math.max(rx, ry), ry / Math.max(rx, ry));
    rCtx.fillStyle = puddleR;
    rCtx.beginPath();
    rCtx.arc(0, 0, Math.max(rx, ry), 0, Math.PI * 2);
    rCtx.fill();
    rCtx.restore();

    // Smooth flat puddle in bump map
    bCtx.save();
    bCtx.translate(cx, cy);
    bCtx.rotate(rot);
    bCtx.scale(rx / Math.max(rx, ry), ry / Math.max(rx, ry));
    bCtx.fillStyle = 'rgba(128,128,128,0.72)';
    bCtx.beginPath();
    bCtx.arc(0, 0, Math.max(rx, ry) * 0.72, 0, Math.PI * 2);
    bCtx.fill();
    bCtx.restore();
  }

  // Subtle shoulder grime & gutter darkening
  const leftG = aCtx.createLinearGradient(0, 0, 42, 0);
  leftG.addColorStop(0, 'rgba(8,9,10,0.62)');
  leftG.addColorStop(1, 'rgba(8,9,10,0)');
  aCtx.fillStyle = leftG;
  aCtx.fillRect(0, 0, 42, size);
  const rightG = aCtx.createLinearGradient(size, 0, size - 42, 0);
  rightG.addColorStop(0, 'rgba(8,9,10,0.62)');
  rightG.addColorStop(1, 'rgba(8,9,10,0)');
  aCtx.fillStyle = rightG;
  aCtx.fillRect(size - 42, 0, 42, size);

  // Subtle tar-sealed cracks
  aCtx.strokeStyle = 'rgba(4,5,8,0.65)';
  aCtx.lineWidth = 1.6;
  bCtx.strokeStyle = 'rgba(55,55,55,0.8)';
  bCtx.lineWidth = 2;
  for (let i = 0; i < 8; i++) {
    let cx = rng() * size;
    let cy = rng() * size;
    aCtx.beginPath();
    bCtx.beginPath();
    aCtx.moveTo(cx, cy);
    bCtx.moveTo(cx, cy);
    for (let s = 0; s < 7; s++) {
      cx += (rng() - 0.5) * 34;
      cy += rng() * 32;
      aCtx.lineTo(cx, cy);
      bCtx.lineTo(cx, cy);
    }
    aCtx.stroke();
    bCtx.stroke();
  }

  // Realistic slightly weathered painted road markings (double yellow + white shoulders + dashed lanes)
  aCtx.fillStyle = 'rgba(218, 174, 34, 0.82)';
  aCtx.fillRect(247, 0, 5, size);
  aCtx.fillRect(260, 0, 5, size);
  aCtx.fillStyle = 'rgba(222, 228, 236, 0.58)';
  aCtx.fillRect(22, 0, 5, size);
  aCtx.fillRect(485, 0, 5, size);
  // Dashed lane lines
  aCtx.fillStyle = 'rgba(222, 228, 236, 0.52)';
  for (let y = 16; y < size; y += 128) {
    aCtx.fillRect(128, y, 4, 58);
    aCtx.fillRect(380, y, 4, 58);
  }
  // Slightly scuff paint markings so they look painted on real tarmac
  aCtx.fillStyle = 'rgba(22,25,31,0.22)';
  for (let i = 0; i < 180; i++) {
    aCtx.fillRect(rng() * size, rng() * size, 2 + rng() * 6, 3 + rng() * 14);
  }

  // Painted markings are slightly glossier (thermoplastic road paint)
  rCtx.fillStyle = 'rgba(135,135,135,0.5)';
  rCtx.fillRect(247, 0, 5, size);
  rCtx.fillRect(260, 0, 5, size);

  // Convert bump heightfield to crisp tangent-space normalMap (Sobel filter)
  const normC = document.createElement('canvas');
  normC.width = normC.height = size;
  const nCtx = normC.getContext('2d')!;
  const hData = bCtx.getImageData(0, 0, size, size).data;
  const nImg = nCtx.createImageData(size, size);
  const strength = 0.72;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const tl = hData[(ym * size + xm) * 4] / 255;
      const t  = hData[(ym * size + x) * 4] / 255;
      const tr = hData[(ym * size + xp) * 4] / 255;
      const l  = hData[(y * size + xm) * 4] / 255;
      const r  = hData[(y * size + xp) * 4] / 255;
      const bl = hData[(yp * size + xm) * 4] / 255;
      const b  = hData[(yp * size + x) * 4] / 255;
      const br = hData[(yp * size + xp) * 4] / 255;
      const dX = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dY = (bl + 2 * b + br) - (tl + 2 * t + tr);
      const nx = -dX * strength;
      const ny = -dY * strength;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      const oi = (y * size + x) * 4;
      nImg.data[oi] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      nImg.data[oi + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      nImg.data[oi + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      nImg.data[oi + 3] = 255;
    }
  }
  nCtx.putImageData(nImg, 0, 0);

  return {
    map: finalizeTexture(albedoC, true, maxAnisotropy),
    roughnessMap: finalizeTexture(roughC, false, maxAnisotropy),
    bumpMap: finalizeTexture(bumpC, false, maxAnisotropy),
    normalMap: finalizeTexture(normC, false, maxAnisotropy),
  };
}

/**
 * Painted asphalt directional lane arrow + stop bar decal texture
 */
export function createRoadArrowTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 256);
  ctx.fillStyle = 'rgba(220, 226, 235, 0.56)';
  // Straight lane arrow pointing forward (-Z when flat)
  ctx.beginPath();
  ctx.moveTo(64, 22);
  ctx.lineTo(106, 98);
  ctx.lineTo(79, 98);
  ctx.lineTo(79, 228);
  ctx.lineTo(49, 228);
  ctx.lineTo(49, 98);
  ctx.lineTo(22, 98);
  ctx.closePath();
  ctx.fill();
  return finalizeTexture(c, true, maxAnisotropy, THREE.ClampToEdgeWrapping);
}

/**
 * Concrete sidewalk / curb PBR texture trio
 */
export function createSidewalkPBRTextures(maxAnisotropy: number): ConcreteTextureSet {
  const size = 256;
  const rng = mulberry32(44921);
  const aC = document.createElement('canvas');
  const rC = document.createElement('canvas');
  const bC = document.createElement('canvas');
  aC.width = rC.width = bC.width = size;
  aC.height = rC.height = bC.height = size;
  const aCtx = aC.getContext('2d')!;
  const rCtx = rC.getContext('2d')!;
  const bCtx = bC.getContext('2d')!;

  aCtx.fillStyle = '#393e46';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(212,212,212)';
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = 'rgb(138,138,138)';
  bCtx.fillRect(0, 0, size, size);

  // Subtle concrete mottling
  for (let i = 0; i < 1600; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const v = 46 + Math.floor(rng() * 28);
    aCtx.fillStyle = `rgba(${v},${v + 2},${v + 5},0.35)`;
    aCtx.fillRect(x, y, 2 + rng() * 3, 2 + rng() * 3);
    const rv = 175 + Math.floor(rng() * 65);
    rCtx.fillStyle = `rgba(${rv},${rv},${rv},0.25)`;
    rCtx.fillRect(x, y, 3, 3);
  }

  // Expansion slab joints
  aCtx.strokeStyle = 'rgba(18,20,24,0.75)';
  aCtx.lineWidth = 2;
  bCtx.strokeStyle = 'rgb(60,60,60)';
  bCtx.lineWidth = 3;
  for (let g = 0; g <= size; g += 64) {
    aCtx.beginPath(); aCtx.moveTo(g, 0); aCtx.lineTo(g, size); aCtx.stroke();
    aCtx.beginPath(); aCtx.moveTo(0, g); aCtx.lineTo(size, g); aCtx.stroke();
    bCtx.beginPath(); bCtx.moveTo(g, 0); bCtx.lineTo(g, size); bCtx.stroke();
    bCtx.beginPath(); bCtx.moveTo(0, g); bCtx.lineTo(size, g); bCtx.stroke();
  }

  // Slight dampness patches
  for (let i = 0; i < 6; i++) {
    const cx = rng() * size;
    const cy = rng() * size;
    const rad = 24 + rng() * 44;
    const g = rCtx.createRadialGradient(cx, cy, 4, cx, cy, rad);
    g.addColorStop(0, 'rgba(65,65,65,0.6)');
    g.addColorStop(1, 'rgba(190,190,190,0)');
    rCtx.fillStyle = g;
    rCtx.beginPath(); rCtx.arc(cx, cy, rad, 0, Math.PI * 2); rCtx.fill();
  }

  return {
    map: finalizeTexture(aC, true, maxAnisotropy),
    roughnessMap: finalizeTexture(rC, false, maxAnisotropy),
    bumpMap: finalizeTexture(bC, false, maxAnisotropy),
  };
}

/**
 * 4 Architectural skyscraper facade styles with:
 * - Mullions, spandrels, mechanical floors, interior room depth/blinds
 * - Separate emissiveMap so ONLY lit interior windows glow
 * - Separate roughnessMap so glass panes reflect sky/sun while concrete/steel stays matte
 */
export function createBuildingFacadeTextures(
  style: 0 | 1 | 2 | 3,
  maxAnisotropy: number
): BuildingTextureSet {
  const w = 512;
  const h = 1024;
  const rng = mulberry32(9001 + style * 7919);

  const aC = document.createElement('canvas');
  const eC = document.createElement('canvas');
  const rC = document.createElement('canvas');
  aC.width = eC.width = rC.width = w;
  aC.height = eC.height = rC.height = h;

  const aCtx = aC.getContext('2d')!;
  const eCtx = eC.getContext('2d')!;
  const rCtx = rC.getContext('2d')!;

  // Base structural facade colors
  const baseWall =
    style === 0 ? '#182230' : // Glass curtain wall skyscraper
    style === 1 ? '#262930' : // Dark steel modern residential
    style === 2 ? '#3a3735' : // Limestone/concrete midtown tower
    '#2a2220';                // Harbor industrial brick/steel

  const mullionColor =
    style === 0 ? '#0d141d' :
    style === 1 ? '#171a20' :
    style === 2 ? '#292725' :
    '#1b1615';

  aCtx.fillStyle = baseWall;
  aCtx.fillRect(0, 0, w, h);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, w, h);
  // Concrete/stone high roughness (matte — avoids giant white solar glare patches!)
  rCtx.fillStyle = style === 0 ? 'rgb(148,148,148)' : style === 2 ? 'rgb(235,235,235)' : 'rgb(212,212,212)';
  rCtx.fillRect(0, 0, w, h);

  // Subtle architectural panel/brick variation
  for (let i = 0; i < 600; i++) {
    const shade = Math.floor((rng() - 0.5) * 18);
    aCtx.fillStyle = `rgba(${128 + shade},${128 + shade},${132 + shade},0.05)`;
    aCtx.fillRect(rng() * w, rng() * h, 14 + rng() * 30, 8 + rng() * 18);
  }

  const floorH = style === 0 ? 32 : style === 1 ? 36 : style === 2 ? 40 : 48;
  const cols = style === 0 ? 12 : style === 1 ? 8 : style === 2 ? 6 : 5;
  const colW = w / cols;
  const winPadX = style === 0 ? 3 : style === 1 ? 7 : style === 2 ? 12 : 14;
  const winPadY = style === 0 ? 6 : style === 1 ? 9 : style === 2 ? 10 : 12;

  const numFloors = Math.floor(h / floorH);
  for (let f = 0; f < numFloors; f++) {
    const fy = f * floorH;
    // Periodic dark mechanical ventilation louver floor
    const isMechFloor = f > 2 && f < numFloors - 1 && f % 11 === 0;

    // Horizontal spandrel slab band
    aCtx.fillStyle = mullionColor;
    aCtx.fillRect(0, fy, w, style === 0 ? 7 : 9);

    if (isMechFloor) {
      aCtx.fillStyle = '#12151a';
      aCtx.fillRect(0, fy + 6, w, floorH - 6);
      for (let ly = fy + 9; ly < fy + floorH - 2; ly += 4) {
        aCtx.fillStyle = '#20252d';
        aCtx.fillRect(0, ly, w, 2);
      }
      rCtx.fillStyle = 'rgb(205,205,205)';
      rCtx.fillRect(0, fy, w, floorH);
      continue;
    }

    // Some office floors share lighting mood
    const floorBias = rng() > 0.45 ? 0.42 : 0.14;
    const isOfficeWarm = rng() > 0.45;

    for (let c = 0; c < cols; c++) {
      const wx = c * colW + winPadX;
      const wy = fy + winPadY;
      const ww = colW - winPadX * 2;
      const wh = floorH - winPadY - 3;

      // Reflective glass pane base (dark blue-grey interior reflection)
      const grad = aCtx.createLinearGradient(wx, wy, wx, wy + wh);
      grad.addColorStop(0, style === 0 ? '#1b2c40' : '#121a26');
      grad.addColorStop(0.5, '#0b121b');
      grad.addColorStop(1, '#101925');
      aCtx.fillStyle = grad;
      aCtx.fillRect(wx, wy, ww, wh);

      // Balanced tinted architectural glass roughness (soft sunset shimmer, no white blowouts)
      rCtx.fillStyle = 'rgb(74,74,74)';
      rCtx.fillRect(wx, wy, ww, wh);

      // Interior room illumination
      const litRoll = rng();
      if (litRoll < floorBias) {
        const temp = rng();
        let lightCol: string;
        if (isOfficeWarm && temp > 0.25) {
          lightCol = temp > 0.72 ? '#ffe0a3' : '#f7be76'; // warm tungsten office / home
        } else if (temp > 0.85) {
          lightCol = '#b8e8ff'; // crisp LED office
        } else {
          lightCol = '#e6f2ff'; // cool daylight fluorescent
        }
        const brightness = 0.42 + rng() * 0.54;
        const roomGrad = eCtx.createLinearGradient(wx, wy, wx, wy + wh);
        roomGrad.addColorStop(0, lightCol);
        roomGrad.addColorStop(0.65, lightCol);
        roomGrad.addColorStop(1, '#1e1916');

        eCtx.save();
        eCtx.globalAlpha = brightness;
        eCtx.fillStyle = roomGrad;
        eCtx.fillRect(wx, wy, ww, wh);
        // Subtle interior ceiling/desk/blind silhouette bands for 3D depth illusion
        if (rng() > 0.45) {
          eCtx.fillStyle = 'rgba(0,0,0,0.48)';
          eCtx.fillRect(wx, wy + wh * (0.15 + rng() * 0.3), ww, wh * 0.16);
        }
        if (rng() > 0.55) {
          eCtx.fillStyle = 'rgba(0,0,0,0.62)';
          eCtx.fillRect(wx, wy + wh * 0.72, ww, wh * 0.28);
        }
        eCtx.restore();

        // Also gently tint albedo window
        aCtx.save();
        aCtx.globalAlpha = 0.26 * brightness;
        aCtx.fillStyle = lightCol;
        aCtx.fillRect(wx, wy, ww, wh);
        aCtx.restore();
      } else {
        // Subtle blind / curtain variation on dark panes
        if (rng() > 0.6) {
          aCtx.fillStyle = 'rgba(42,56,74,0.35)';
          aCtx.fillRect(wx, wy, ww, wh * (0.2 + rng() * 0.4));
        }
      }

      // Fine inner vertical mullion line inside wider windows
      if (ww > 22) {
        aCtx.fillStyle = mullionColor;
        aCtx.fillRect(wx + ww * 0.5 - 1, wy, 2, wh);
        eCtx.fillStyle = '#000000';
        eCtx.fillRect(wx + ww * 0.5 - 1, wy, 2, wh);
      }
    }
  }

  return {
    map: finalizeTexture(aC, true, maxAnisotropy),
    emissiveMap: finalizeTexture(eC, true, maxAnisotropy),
    roughnessMap: finalizeTexture(rC, false, maxAnisotropy),
  };
}

/**
 * Architectural ground-floor illuminated storefront / glass lobby podium texture
 * (replaces flat beige glowing block with real pillars, plate glass, doors & warm ceiling glow!)
 */
export function createStorefrontLobbyTexture(maxAnisotropy: number): BuildingTextureSet {
  const w = 512;
  const h = 128;
  const aC = document.createElement('canvas');
  const eC = document.createElement('canvas');
  const rC = document.createElement('canvas');
  aC.width = eC.width = rC.width = w;
  aC.height = eC.height = rC.height = h;
  const aCtx = aC.getContext('2d')!;
  const eCtx = eC.getContext('2d')!;
  const rCtx = rC.getContext('2d')!;

  aCtx.fillStyle = '#181c23';
  aCtx.fillRect(0, 0, w, h);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, w, h);
  rCtx.fillStyle = 'rgb(200,200,200)';
  rCtx.fillRect(0, 0, w, h);

  // Dark upper fascia & architectural canopy
  aCtx.fillStyle = '#0e1218';
  aCtx.fillRect(0, 0, w, 26);

  const bays = 6;
  const bayW = w / bays;
  for (let i = 0; i < bays; i++) {
    const x = i * bayW + 10;
    const gw = bayW - 20;
    // Tall plate-glass storefront bay
    const lit = i % 3 !== 2;
    const grad = aCtx.createLinearGradient(x, 30, x, h - 10);
    grad.addColorStop(0, lit ? '#3d3328' : '#111824');
    grad.addColorStop(0.65, lit ? '#221c18' : '#0b1018');
    grad.addColorStop(1, '#0c0f14');
    aCtx.fillStyle = grad;
    aCtx.fillRect(x, 30, gw, h - 40);

    rCtx.fillStyle = 'rgb(20,20,20)';
    rCtx.fillRect(x, 30, gw, h - 40);

    if (lit) {
      const eg = eCtx.createLinearGradient(x, 30, x, h - 10);
      eg.addColorStop(0, i % 2 === 0 ? '#ffd79e' : '#ffe8c2');
      eg.addColorStop(0.35, i % 2 === 0 ? '#b87d45' : '#9c7852');
      eg.addColorStop(1, '#120e0b');
      eCtx.save();
      eCtx.globalAlpha = 0.72;
      eCtx.fillStyle = eg;
      eCtx.fillRect(x, 30, gw, h - 40);
      eCtx.restore();
    }

    // Center glass door frame mullions
    aCtx.fillStyle = '#12161d';
    aCtx.fillRect(x + gw * 0.5 - 2, 30, 4, h - 40);
    eCtx.fillStyle = '#000000';
    eCtx.fillRect(x + gw * 0.5 - 2, 30, 4, h - 40);
    // Horizontal transom bar
    aCtx.fillRect(x, 58, gw, 3);
    eCtx.fillRect(x, 58, gw, 3);
  }

  return {
    map: finalizeTexture(aC, true, maxAnisotropy),
    emissiveMap: finalizeTexture(eC, true, maxAnisotropy),
    roughnessMap: finalizeTexture(rC, false, maxAnisotropy),
  };
}

/**
 * Woven carbon fiber PBR texture for splitters, diffusers, GT wings & hoods
 */
export function createCarbonFiberTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#111418';
  ctx.fillRect(0, 0, size, size);
  const cell = 8;
  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      const alt = ((x + y) / cell) % 2 === 0;
      const g = ctx.createLinearGradient(x, y, x + cell, y + cell);
      if (alt) {
        g.addColorStop(0, '#1e2228');
        g.addColorStop(0.5, '#2b313a');
        g.addColorStop(1, '#12151a');
      } else {
        g.addColorStop(0, '#12151a');
        g.addColorStop(0.5, '#191d23');
        g.addColorStop(1, '#232830');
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

  ctx.fillStyle = '#20242a';
  ctx.fillRect(0, 0, size, size);

  // Outer brushed steel rotor surface
  const grad = ctx.createRadialGradient(cx, cy, 42, cx, cy, 124);
  grad.addColorStop(0, '#30343a');
  grad.addColorStop(0.36, '#7a8088');
  grad.addColorStop(0.68, '#b8bec6');
  grad.addColorStop(0.95, '#686f78');
  grad.addColorStop(1, '#1d2026');
  ctx.fillStyle = grad;
  ctx.beginPath(); ctx.arc(cx, cy, 124, 0, Math.PI * 2); ctx.fill();

  // Concentric turning score lines
  ctx.strokeStyle = 'rgba(40,44,50,0.38)';
  ctx.lineWidth = 1.5;
  for (let r = 58; r < 118; r += 6) {
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
  }

  // Drilled ventilation holes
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

  // Inner hat
  ctx.fillStyle = '#1d2128';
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

  ctx.fillStyle = '#064e3b'; // authentic highway interstate green
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#f1f5f9';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, w - 16, h - 16);

  // Shield badge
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
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '600 24px ui-sans-serif, system-ui, sans-serif';
  ctx.fillText(line2, 32, 116);

  // Down arrows
  ctx.fillStyle = '#f8fafc';
  ctx.fillText('↓   ↓', w - 110, 116);

  return finalizeTexture(c, true, maxAnisotropy, THREE.ClampToEdgeWrapping);
}

/**
 * Stylized urban billboard texture (replaces raw pink rectangle!)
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

  // Diagonal dynamic graphic stripes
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
 * Soft additive radial light pool texture (for streetlamp pools & headlight throw on tarmac)
 */
export function createLightPoolTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,255,255,0.92)');
  g.addColorStop(0.32, 'rgba(255,255,255,0.42)');
  g.addColorStop(0.7, 'rgba(255,255,255,0.1)');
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
  grad.addColorStop(0, 'rgba(255,250,235,0.68)');
  grad.addColorStop(0.35, 'rgba(255,244,214,0.28)');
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
 * Realistic crosswalk zebra stripe texture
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
  return finalizeTexture(c, true, maxAnisotropy, THREE.ClampToEdgeWrapping);
}

/**
 * Builds a rich sky-matched equirectangular-style environment map using a miniature 3D dome
 * passed through PMREMGenerator — so metallic car paint, chrome rims, glass cabins, and wet
 * asphalt puddles reflect warm golden sunsets, cool twilight skies, or moody city neon strips!
 */
export function createSkyEnvironmentMap(
  renderer: THREE.WebGLRenderer,
  tod: TimeOfDay
): THREE.Texture {
  const envScene = new THREE.Scene();

  const colors = {
    day: {
      top: '#1e58a8',
      mid: '#79b4eb',
      horizon: '#e8f1fa',
      ground: '#2b3038',
      sun: '#fff8e1',
      sunInt: 6.5,
      strip1: '#ffffff',
      strip2: '#a8d4ff',
    },
    sunset: {
      top: '#141c3b',
      mid: '#6d3b66',
      horizon: '#ff8a4c',
      ground: '#11141c',
      sun: '#ffd28e',
      sunInt: 8.5,
      strip1: '#ffaa66',
      strip2: '#89c4ff',
    },
    night: {
      top: '#04070f',
      mid: '#0e1930',
      horizon: '#33294d',
      ground: '#090b10',
      sun: '#c8dfff',
      sunInt: 3.8,
      strip1: '#ffcf88',
      strip2: '#7dd3fc',
    },
    blackout: {
      top: '#040207',
      mid: '#190b1c',
      horizon: '#6b1838',
      ground: '#060406',
      sun: '#ff5277',
      sunInt: 4.5,
      strip1: '#ff3b6b',
      strip2: '#38bdf8',
    },
  }[tod];

  // Spherical gradient dome
  const domeGeo = new THREE.SphereGeometry(20, 24, 16);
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
          col = mix(uHorizon * 0.55, uGround, smoothstep(0.0, -0.25, y));
        }
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  envScene.add(new THREE.Mesh(domeGeo, domeMat));

  // Crisp bright sun/moon lobe for punchy specular car curves
  const sunDisc = new THREE.Mesh(
    new THREE.SphereGeometry(2.6, 12, 12),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(colors.sun).multiplyScalar(colors.sunInt),
    })
  );
  sunDisc.position.set(12, tod === 'sunset' ? 3.5 : 10, -14);
  envScene.add(sunDisc);

  // Overhead studio-style elongated light strips (mimics urban streetlamp reflections rolling over curved hoods!)
  const stripGeo = new THREE.BoxGeometry(16, 0.5, 1.8);
  const stripMat1 = new THREE.MeshBasicMaterial({ color: new THREE.Color(colors.strip1).multiplyScalar(3.4) });
  const stripMat2 = new THREE.MeshBasicMaterial({ color: new THREE.Color(colors.strip2).multiplyScalar(2.4) });
  const s1 = new THREE.Mesh(stripGeo, stripMat1); s1.position.set(0, 14, -7); envScene.add(s1);
  const s2 = new THREE.Mesh(stripGeo, stripMat2); s2.position.set(0, 14, 7); envScene.add(s2);
  const s3 = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.2, 18), stripMat1); s3.position.set(-14, 6, 0); envScene.add(s3);
  const s4 = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.2, 18), stripMat2); s4.position.set(14, 5, 0); envScene.add(s4);

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const rt = pmrem.fromScene(envScene, 0.025);
  pmrem.dispose();
  domeGeo.dispose();
  domeMat.dispose();
  stripGeo.dispose();
  stripMat1.dispose();
  stripMat2.dispose();
  return rt.texture;
}

/**
 * Palm frond alpha texture for realistic coastal Bayshore trees
 */
export function createPalmFrondTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  // Central stem
  ctx.strokeStyle = '#364d2b';
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(w / 2, h); ctx.lineTo(w / 2, 12); ctx.stroke();

  // Individual feathery leaflets
  for (let y = 26; y < h - 18; y += 9) {
    const t = (y - 26) / (h - 44);
    const span = Math.sin(t * Math.PI) * 58 + 6;
    const g = 70 + Math.floor((1 - t) * 42);
    ctx.strokeStyle = `rgb(36, ${g}, 34)`;
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(w / 2, y);
    ctx.quadraticCurveTo(w / 2 - span * 0.6, y - 8, w / 2 - span, y + 6);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(w / 2, y);
    ctx.quadraticCurveTo(w / 2 + span * 0.6, y - 8, w / 2 + span, y + 6);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
