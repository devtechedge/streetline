import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createBladeSignTexture, createRooftopSignTexture } from './proceduralTextures';

export interface BuildingMaterialsKit {
  facadeMats: THREE.MeshStandardMaterial[];
  lobbyMat: THREE.MeshStandardMaterial;
  concreteMat: THREE.MeshStandardMaterial;
  darkConcreteMat: THREE.MeshStandardMaterial;
  steelMat: THREE.MeshStandardMaterial;
  darkMetalMat: THREE.MeshStandardMaterial;
  glassRailMat: THREE.MeshPhysicalMaterial;
  beaconRedMat: THREE.MeshBasicMaterial;
  crownGlowMats: THREE.MeshBasicMaterial[];
  awningPoolMat: THREE.MeshBasicMaterial;
  bladeSignMats: THREE.MeshBasicMaterial[];
  signBrandLabels: Array<{ name: string; col: string }>;
  maxAnisotropy: number;
}

export interface BuildingParams {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  archetype: number; // 0: chamfered sloped glass, 1: Art Deco stepped, 2: cantilevered exoskeleton, 3: balcony residential, 4: curved atrium
  styleIdx: number;
  idx: number;
  faceRoadDirX?: number; // unit X toward nearest boulevard (for blade signs & awnings)
  faceRoadDirZ?: number; // unit Z toward nearest boulevard
  rooftopSign?: boolean;
}

/**
 * Helper: chamfered octagonal rectangle Shape in XY centered at (0,0)
 */
function makeChamferedRectShape(w: number, d: number, chamfer: number): THREE.Shape {
  const hw = w * 0.5;
  const hd = d * 0.5;
  const c = Math.min(chamfer, hw * 0.45, hd * 0.45);
  const s = new THREE.Shape();
  s.moveTo(-hw + c, -hd);
  s.lineTo(hw - c, -hd);
  s.lineTo(hw, -hd + c);
  s.lineTo(hw, hd - c);
  s.lineTo(hw - c, hd);
  s.lineTo(-hw + c, hd);
  s.lineTo(-hw, hd - c);
  s.lineTo(-hw, -hd + c);
  s.closePath();
  return s;
}

/**
 * Helper: rounded-corner architectural Shape in XY centered at (0,0)
 */
function makeRoundedRectShape(w: number, d: number, radius: number): THREE.Shape {
  const hw = w * 0.5;
  const hd = d * 0.5;
  const r = Math.min(radius, hw * 0.42, hd * 0.42);
  const s = new THREE.Shape();
  s.moveTo(-hw + r, -hd);
  s.lineTo(hw - r, -hd);
  s.quadraticCurveTo(hw, -hd, hw, -hd + r);
  s.lineTo(hw, hd - r);
  s.quadraticCurveTo(hw, hd, hw - r, hd);
  s.lineTo(-hw + r, hd);
  s.quadraticCurveTo(-hw, hd, -hw, hd - r);
  s.lineTo(-hw, -hd + r);
  s.quadraticCurveTo(-hw, -hd, -hw + r, -hd);
  return s;
}

/**
 * Extrude a footprint vertically along +Y with clean world-space UVs so facade windows never stretch or distort!
 */
function extrudeVerticalTower(shape: THREE.Shape, height: number, uvScaleU = 22, uvScaleV = 42): THREE.ExtrudeGeometry {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: false,
    curveSegments: 6,
  });
  // Rotate so extrusion axis +Z maps to +Y
  geo.rotateX(-Math.PI / 2);

  // Recompute clean cylindrical/box world-scale side UVs
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const norm = geo.attributes.normal as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const ny = Math.abs(norm.getY(i));
    if (ny > 0.7) {
      // Roof cap
      uv.setXY(i, pos.getX(i) / uvScaleU, pos.getZ(i) / uvScaleU);
    } else {
      const nx = Math.abs(norm.getX(i));
      const u = nx > 0.5 ? pos.getZ(i) : pos.getX(i);
      uv.setXY(i, u / uvScaleU, pos.getY(i) / uvScaleV);
    }
  }
  uv.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Shared sloped wedge crown prism (replaces flat boring rooftops on glass towers!)
 */
function buildSlopedCrown(w: number, d: number, crownH: number, slopeDir: number): THREE.BufferGeometry {
  const hw = w * 0.5;
  const hd = d * 0.5;
  const yLow = crownH * 0.14;
  // Back edge tall, front edge low (or rotated)
  const frontY = slopeDir % 2 === 0 ? yLow : crownH;
  const backY = slopeDir % 2 === 0 ? crownH : yLow;

  const verts = new Float32Array([
    // Front face (+Z)
    -hw, 0, hd,   hw, 0, hd,   hw, frontY, hd,
    -hw, 0, hd,   hw, frontY, hd,   -hw, frontY, hd,
    // Back face (-Z)
    hw, 0, -hd,  -hw, 0, -hd,  -hw, backY, -hd,
    hw, 0, -hd,  -hw, backY, -hd,  hw, backY, -hd,
    // Left face (-X)
    -hw, 0, -hd,  -hw, 0, hd,  -hw, frontY, hd,
    -hw, 0, -hd,  -hw, frontY, hd,  -hw, backY, -hd,
    // Right face (+X)
    hw, 0, hd,    hw, 0, -hd,   hw, backY, -hd,
    hw, 0, hd,    hw, backY, -hd,  hw, frontY, hd,
    // Sloped roof top
    -hw, frontY, hd,  hw, frontY, hd,  hw, backY, -hd,
    -hw, frontY, hd,  hw, backY, -hd,  -hw, backY, -hd,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Shared rooftop mechanical details (cooling towers, water tanks, antennae, window-washing davits)
 */
function addRooftopEquipment(
  g: THREE.Group,
  topY: number,
  w: number,
  d: number,
  seed: number,
  kit: BuildingMaterialsKit
): void {
  // Primary mechanical penthouse with louver framing
  const mw = w * 0.44;
  const md = d * 0.38;
  const mh = 3.2 + (seed % 3) * 1.1;
  const mech = new THREE.Mesh(new THREE.BoxGeometry(mw, mh, md), kit.darkConcreteMat);
  mech.position.set((seed % 2 === 0 ? -1 : 1) * w * 0.1, topY + mh * 0.5, 0);
  g.add(mech);

  // Dark cap trim overhang
  const mechCap = new THREE.Mesh(new THREE.BoxGeometry(mw + 0.55, 0.36, md + 0.55), kit.darkMetalMat);
  mechCap.position.set(mech.position.x, topY + mh + 0.18, 0);
  g.add(mechCap);

  // Twin industrial cooling towers with circular fan shrouds
  if (w > 18 && d > 18) {
    const cx = -mech.position.x * 0.8 + (seed % 2 === 0 ? w * 0.16 : -w * 0.16);
    [-2.4, 2.4].forEach((cz) => {
      const box = new THREE.Mesh(new THREE.BoxGeometry(3.8, 2.4, 3.8), kit.concreteMat);
      box.position.set(cx, topY + 1.2, cz);
      g.add(box);
      const shroud = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.5, 0.9, 12), kit.darkMetalMat);
      shroud.position.set(cx, topY + 2.8, cz);
      g.add(shroud);
    });
  }

  // Cellular / radio mast antenna
  if (seed % 3 !== 0) {
    const ax = w * 0.22 * (seed % 2 === 0 ? 1 : -1);
    const az = d * 0.18;
    const mastH = 6.5 + (seed % 4) * 3.2;
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.2, mastH, 6), kit.steelMat);
    mast.position.set(ax, topY + mastH * 0.5, az);
    g.add(mast);
    // Cross dish ring
    const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.2, 8), kit.concreteMat);
    dish.rotation.x = Math.PI / 2;
    dish.position.set(ax + 0.45, topY + mastH * 0.55, az);
    g.add(dish);
  }
}

/**
 * Shared street-level colonnade podium with projecting stone pilasters, recessed storefront glass,
 * sloped steel awnings, warm sidewalk downlight glow, and perpendicular glowing vertical blade signs!
 */
function addStreetPodium(
  g: THREE.Group,
  p: BuildingParams,
  podiumH: number,
  kit: BuildingMaterialsKit
): void {
  // Recessed illuminated storefront glazing box (slightly smaller than outer piers!)
  const glassCore = new THREE.Mesh(new THREE.BoxGeometry(p.w * 0.98, podiumH - 1.2, p.d * 0.98), kit.lobbyMat);
  glassCore.position.y = (podiumH - 1.2) * 0.5 + 0.15;
  g.add(glassCore);

  // Heavy granite mezzanine entablature cap above storefront bays
  const cap = new THREE.Mesh(new THREE.BoxGeometry(p.w * 1.07, 1.45, p.d * 1.07), kit.darkConcreteMat);
  cap.position.y = podiumH - 0.55;
  g.add(cap);

  // Thin warm architectural cornice trim under entablature
  const trim = new THREE.Mesh(new THREE.BoxGeometry(p.w * 1.08, 0.24, p.d * 1.08), kit.steelMat);
  trim.position.y = podiumH - 1.32;
  g.add(trim);

  // Projecting 3D masonry colonnade piers strictly along road-facing facades (cuts draw calls 4x while keeping full street-canyon depth!)
  const fx = p.faceRoadDirX ?? 0;
  const fz = p.faceRoadDirZ ?? 0;
  const pierGeo = new THREE.BoxGeometry(1.15, podiumH - 0.4, 1.15);
  if (Math.abs(fx) > 0.5) {
    const px = fx > 0 ? p.w * 0.5 + 0.35 : -p.w * 0.5 - 0.35;
    const colsZ = Math.max(2, Math.min(6, Math.round(p.d / 8.2)));
    for (let j = 0; j <= colsZ; j++) {
      const pz = -p.d * 0.5 + (j / colsZ) * p.d;
      const pier = new THREE.Mesh(pierGeo, kit.concreteMat);
      pier.position.set(px, (podiumH - 0.4) * 0.5, pz);
      g.add(pier);
    }
  } else if (Math.abs(fz) > 0.5) {
    const pz = fz > 0 ? p.d * 0.5 + 0.35 : -p.d * 0.5 - 0.35;
    const colsX = Math.max(2, Math.min(6, Math.round(p.w / 8.2)));
    for (let i = 0; i <= colsX; i++) {
      const px = -p.w * 0.5 + (i / colsX) * p.w;
      const pier = new THREE.Mesh(pierGeo, kit.concreteMat);
      pier.position.set(px, (podiumH - 0.4) * 0.5, pz);
      g.add(pier);
    }
  } else if (Math.abs(p.x) < 260 && Math.abs(p.z) < 260) {
    // Corner piers only for mid-block backdrop buildings
    [-p.w * 0.5, p.w * 0.5].forEach((px) => {
      [-p.d * 0.5, p.d * 0.5].forEach((pz) => {
        const pier = new THREE.Mesh(pierGeo, kit.concreteMat);
        pier.position.set(px, (podiumH - 0.4) * 0.5, pz);
        g.add(pier);
      });
    });
  }

  // Projecting sloped retail/cafe canopy awning + warm sidewalk downlight glow strip
  const canopyY = Math.min(4.6, podiumH * 0.56);
  const canopyDepth = 2.6;

  if (Math.abs(fx) > 0.5) {
    const side = fx > 0 ? 1 : -1;
    const awn = new THREE.Mesh(new THREE.BoxGeometry(canopyDepth, 0.24, p.d * 0.96), kit.darkMetalMat);
    awn.position.set(side * (p.w * 0.5 + canopyDepth * 0.5 + 0.2), canopyY, 0);
    awn.rotation.z = -side * 0.14;
    g.add(awn);

    // Subtle warm under-canopy light pool illuminating sidewalk
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(canopyDepth * 1.4, p.d * 0.85), kit.awningPoolMat);
    glow.rotation.x = -Math.PI / 2;
    glow.position.set(side * (p.w * 0.5 + canopyDepth * 0.72), 0.19, 0);
    g.add(glow);

    // Vertical illuminated projecting blade signs perpendicular to facade (authentic downtown canyon rhythm!)
    const signCount = p.d > 34 ? 2 : 1;
    for (let s = 0; s < signCount; s++) {
      const sz = signCount === 2 ? (s === 0 ? -p.d * 0.26 : p.d * 0.26) : (p.idx % 2 === 0 ? -4 : 5);
      const sy = canopyY + 4.4 + ((p.idx + s) % 3) * 1.6;
      const sx = side * (p.w * 0.5 + 1.85);
      const mat = kit.bladeSignMats[(p.idx + s * 3) % kit.bladeSignMats.length];
      const bracket = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.18, 0.18), kit.darkMetalMat);
      bracket.position.set(side * (p.w * 0.5 + 0.9), sy + 2.4, sz);
      g.add(bracket);
      const bracket2 = bracket.clone();
      bracket2.position.y = sy - 2.4;
      g.add(bracket2);
      const sign = new THREE.Mesh(new THREE.BoxGeometry(1.65, 5.4, 0.24), mat);
      sign.position.set(sx, sy, sz);
      g.add(sign);
    }
  } else if (Math.abs(fz) > 0.5) {
    const side = fz > 0 ? 1 : -1;
    const awn = new THREE.Mesh(new THREE.BoxGeometry(p.w * 0.96, 0.24, canopyDepth), kit.darkMetalMat);
    awn.position.set(0, canopyY, side * (p.d * 0.5 + canopyDepth * 0.5 + 0.2));
    awn.rotation.x = side * 0.14;
    g.add(awn);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(p.w * 0.85, canopyDepth * 1.4), kit.awningPoolMat);
    glow.rotation.x = -Math.PI / 2;
    glow.position.set(0, 0.19, side * (p.d * 0.5 + canopyDepth * 0.72));
    g.add(glow);
  } else {
    // Wraparound sleek cornice awning for mid-block buildings
    const awn = new THREE.Mesh(new THREE.BoxGeometry(p.w * 1.1, 0.26, p.d * 1.1), kit.darkMetalMat);
    awn.position.y = canopyY;
    g.add(awn);
  }
}

/**
 * Create shared material kit once for the entire city (keeps draw calls low & visual cohesion tight!)
 */
export function createBuildingMaterialsKit(
  facadeMats: THREE.MeshStandardMaterial[],
  lobbyMat: THREE.MeshStandardMaterial,
  maxAnisotropy: number
): BuildingMaterialsKit {
  const bladeSpecs: Array<[string, string, string]> = [
    ['HOTEL', '#ffdf8c', '#14121b'],
    ['RAMEN', '#ff6e54', '#160d12'],
    ['LOUNGE', '#70d8ff', '#0b1522'],
    ['CAFE', '#ffd4a0', '#181410'],
    ['ARCADE', '#ff68a8', '#180c1c'],
    ['SUSHI', '#94f2cf', '#0d1916'],
    ['BAR', '#ffaa55', '#17100a'],
    ['CLUB', '#a4b8ff', '#0f1224'],
  ];
  const bladeSignMats = bladeSpecs.map(([label, acc, bg]) => {
    const tex = createBladeSignTexture(label, acc, bg, maxAnisotropy);
    return new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
  });

  // Inject subtle view-angle interior room parallax depth shimmer across glass facade windows
  for (let i = 0; i < facadeMats.length; i++) {
    const fMat = facadeMats[i];
    fMat.customProgramCacheKey = () => 'bayshore-facade-parallax-v1';
    fMat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vFacadeWorldPos;\nvarying vec3 vFacadeWorldNorm;')
        .replace(
          '#include <worldpos_vertex>',
          '#include <worldpos_vertex>\nvFacadeWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvFacadeWorldNorm = normalize(mat3(modelMatrix) * objectNormal);'
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vFacadeWorldPos;\nvarying vec3 vFacadeWorldNorm;')
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
           vec3 vDir = normalize(cameraPosition - vFacadeWorldPos);
           float glance = abs(dot(vDir, normalize(vFacadeWorldNorm)));
           // Slight recessed room depth brightening at head-on view & warm interior parallax tint
           float roomCell = sin(vFacadeWorldPos.y * 1.45) * sin((vFacadeWorldPos.x + vFacadeWorldPos.z) * 0.9);
           float parallaxShift = 0.72 + 0.38 * glance + roomCell * 0.08 * (1.0 - glance);
           totalEmissiveRadiance *= parallaxShift;`
        );
    };
  }

  return {
    facadeMats,
    lobbyMat,
    concreteMat: new THREE.MeshStandardMaterial({ color: '#383e48', roughness: 0.88, metalness: 0.08 }),
    darkConcreteMat: new THREE.MeshStandardMaterial({ color: '#1b2029', roughness: 0.82, metalness: 0.16 }),
    steelMat: new THREE.MeshStandardMaterial({ color: '#455163', roughness: 0.34, metalness: 0.82 }),
    darkMetalMat: new THREE.MeshStandardMaterial({ color: '#131820', roughness: 0.46, metalness: 0.72 }),
    glassRailMat: new THREE.MeshPhysicalMaterial({
      color: '#9ec4e6',
      transparent: true,
      opacity: 0.34,
      roughness: 0.12,
      metalness: 0.25,
      clearcoat: 1.0,
    }),
    beaconRedMat: new THREE.MeshBasicMaterial({ color: '#ff2b45', toneMapped: false }),
    crownGlowMats: [
      new THREE.MeshBasicMaterial({ color: '#ffd98e', toneMapped: false }),
      new THREE.MeshBasicMaterial({ color: '#7dd3fc', toneMapped: false }),
      new THREE.MeshBasicMaterial({ color: '#ffb578', toneMapped: false }),
    ],
    awningPoolMat: new THREE.MeshBasicMaterial({
      color: '#ffc67a',
      transparent: true,
      opacity: 0.11,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
    bladeSignMats,
    signBrandLabels: [
      { name: 'BAYSHORE', col: '#ffd988' },
      { name: 'KURODA', col: '#e2f1ff' },
      { name: 'APEX', col: '#ff7d66' },
      { name: 'PACIFIC', col: '#9ee8ff' },
      { name: 'VELOX', col: '#ffe299' },
    ],
    maxAnisotropy,
  };
}

/**
 * Construct a genuinely sculpted, multi-part architectural skyscraper (zero plain stacked boxes!)
 */
export function buildArchitecturalBuilding(p: BuildingParams, kit: BuildingMaterialsKit): THREE.Group {
  const g = new THREE.Group();
  g.position.set(p.x, 0, p.z);

  const mainMat = kit.facadeMats[p.styleIdx % kit.facadeMats.length];
  const podiumH = Math.min(9.2, Math.max(6.4, p.h * 0.11));

  // Shared detailed ground-floor colonnade podium
  addStreetPodium(g, p, podiumH, kit);

  const bodyH = Math.max(18, p.h - podiumH);
  const arch = ((p.archetype % 5) + 5) % 5;
  let topY = p.h;

  if (arch === 0) {
    // --- ARCHETYPE 0: Chamfered Octagonal Glass Tower with Sky-Lobby Band, Diagonal Sloped Crown & LED Halo ---
    const chamfer = Math.min(p.w, p.d) * 0.22;
    const baseShape = makeChamferedRectShape(p.w, p.d, chamfer);
    const lowerH = bodyH * 0.56;
    const lowerGeo = extrudeVerticalTower(baseShape, lowerH, 24, 46);
    const lower = new THREE.Mesh(lowerGeo, mainMat);
    lower.position.y = podiumH;
    g.add(lower);

    // Recessed dark mechanical sky-lobby waist band
    const waistShape = makeChamferedRectShape(p.w * 0.94, p.d * 0.94, chamfer * 0.94);
    const waist = new THREE.Mesh(extrudeVerticalTower(waistShape, 3.2, 20, 10), kit.darkMetalMat);
    waist.position.y = podiumH + lowerH;
    g.add(waist);

    // Tapered upper chamfered volume
    const upperW = p.w * 0.9;
    const upperD = p.d * 0.9;
    const upperH = bodyH * 0.36;
    const upperShape = makeChamferedRectShape(upperW, upperD, chamfer * 0.9);
    const upper = new THREE.Mesh(extrudeVerticalTower(upperShape, upperH, 24, 46), mainMat);
    upper.position.y = podiumH + lowerH + 3.2;
    g.add(upper);

    // Projecting vertical steel architectural corner ribs along the chamfers
    const totalShaftH = lowerH + 3.2 + upperH;
    const ribGeo = new THREE.BoxGeometry(0.95, totalShaftH, 0.95);
    [
      [-p.w * 0.5 + chamfer * 0.45, -p.d * 0.5 + chamfer * 0.45],
      [p.w * 0.5 - chamfer * 0.45, -p.d * 0.5 + chamfer * 0.45],
      [p.w * 0.5 - chamfer * 0.45, p.d * 0.5 - chamfer * 0.45],
      [-p.w * 0.5 + chamfer * 0.45, p.d * 0.5 - chamfer * 0.45],
    ].forEach(([rx, rz]) => {
      const rib = new THREE.Mesh(ribGeo, kit.steelMat);
      rib.position.set(rx * 0.96, podiumH + totalShaftH * 0.5, rz * 0.96);
      g.add(rib);
    });

    // Dramatic diagonal sloped glass crown top + razor-thin illuminated halo edge
    const crownBaseY = podiumH + totalShaftH;
    const crownH = Math.min(18, bodyH * 0.16);
    const crown = new THREE.Mesh(buildSlopedCrown(upperW * 1.02, upperD * 1.02, crownH, p.idx), kit.darkConcreteMat);
    crown.position.y = crownBaseY;
    g.add(crown);

    const glowMat = kit.crownGlowMats[p.idx % kit.crownGlowMats.length];
    const halo = new THREE.Mesh(new THREE.BoxGeometry(upperW * 1.04, 0.36, 0.36), glowMat);
    halo.position.set(0, crownBaseY + crownH + 0.1, (p.idx % 2 === 0 ? -1 : 1) * upperD * 0.5);
    g.add(halo);
    topY = crownBaseY + crownH;
  } else if (arch === 1) {
    // --- ARCHETYPE 1: Tiered Art Deco Stepped Tower with Vertical Limestone Pilasters & Spire ---
    const t1H = bodyH * 0.46;
    const t1 = new THREE.Mesh(new THREE.BoxGeometry(p.w, t1H, p.d), mainMat);
    t1.position.y = podiumH + t1H * 0.5;
    g.add(t1);

    // Projecting vertical limestone fluted pilasters along outer faces (real sunset shadows!)
    const pilasterCountX = Math.max(3, Math.round(p.w / 6.5));
    const pGeo1 = new THREE.BoxGeometry(0.85, t1H, 0.9);
    for (let i = 0; i <= pilasterCountX; i++) {
      const px = -p.w * 0.5 + (i / pilasterCountX) * p.w;
      [-p.d * 0.5, p.d * 0.5].forEach((pz) => {
        const pil = new THREE.Mesh(pGeo1, kit.concreteMat);
        pil.position.set(px, podiumH + t1H * 0.5, pz);
        g.add(pil);
      });
    }

    const cornice1 = new THREE.Mesh(new THREE.BoxGeometry(p.w + 1.4, 1.3, p.d + 1.4), kit.darkConcreteMat);
    cornice1.position.y = podiumH + t1H;
    g.add(cornice1);

    const t2H = bodyH * 0.32;
    const t2 = new THREE.Mesh(new THREE.BoxGeometry(p.w * 0.78, t2H, p.d * 0.78), mainMat);
    t2.position.y = podiumH + t1H + t2H * 0.5;
    g.add(t2);

    const cornice2 = new THREE.Mesh(new THREE.BoxGeometry(p.w * 0.82, 1.15, p.d * 0.82), kit.darkConcreteMat);
    cornice2.position.y = podiumH + t1H + t2H;
    g.add(cornice2);

    const t3H = bodyH * 0.22;
    const t3 = new THREE.Mesh(new THREE.BoxGeometry(p.w * 0.54, t3H, p.d * 0.54), mainMat);
    t3.position.y = podiumH + t1H + t2H + t3H * 0.5;
    g.add(t3);

    const cap = new THREE.Mesh(new THREE.BoxGeometry(p.w * 0.58, 1.1, p.d * 0.58), kit.steelMat);
    cap.position.y = podiumH + t1H + t2H + t3H;
    g.add(cap);

    // Subtle Art Deco crown illumination band
    const glowMat = kit.crownGlowMats[0];
    const band = new THREE.Mesh(new THREE.BoxGeometry(p.w * 0.59, 0.34, p.d * 0.59), glowMat);
    band.position.y = podiumH + t1H + t2H + t3H - 0.6;
    g.add(band);

    topY = podiumH + t1H + t2H + t3H;
  } else if (arch === 2) {
    // --- ARCHETYPE 2: Contemporary Cantilevered Exoskeleton Tower (Offset Volumes + External Steel Frame) ---
    const v1H = bodyH * 0.42;
    const v1 = new THREE.Mesh(new THREE.BoxGeometry(p.w * 0.86, v1H, p.d), mainMat);
    v1.position.set(p.w * 0.06, podiumH + v1H * 0.5, 0);
    g.add(v1);

    // Offset cantilevered mid volume shifting out over lower deck!
    const v2H = bodyH * 0.34;
    const v2 = new THREE.Mesh(new THREE.BoxGeometry(p.w * 1.02, v2H, p.d * 0.86), mainMat);
    v2.position.set(-p.w * 0.05, podiumH + v1H + v2H * 0.5, 0);
    g.add(v2);

    // Exposed concrete transfer slab between offset volumes
    const slab = new THREE.Mesh(new THREE.BoxGeometry(p.w * 1.06, 1.35, p.d * 0.94), kit.darkConcreteMat);
    slab.position.set(-p.w * 0.02, podiumH + v1H, 0);
    g.add(slab);

    // Upper stepped tower volume
    const v3H = bodyH * 0.24;
    const v3 = new THREE.Mesh(new THREE.BoxGeometry(p.w * 0.72, v3H, p.d * 0.76), mainMat);
    v3.position.set(p.w * 0.08, podiumH + v1H + v2H + v3H * 0.5, 0);
    g.add(v3);

    // External slender dark structural steel corner columns (keeps glass curtain walls 100% visible!)
    const fullH = v1H + v2H;
    const cornerColGeo = new THREE.BoxGeometry(1.05, fullH, 1.05);
    const ox = p.w * 0.49;
    const oz = p.d * 0.44;
    [
      [-ox - p.w * 0.03, -oz],
      [ox - p.w * 0.03, -oz],
      [ox - p.w * 0.03, oz],
      [-ox - p.w * 0.03, oz],
    ].forEach(([cx, cz]) => {
      const col = new THREE.Mesh(cornerColGeo, kit.darkMetalMat);
      col.position.set(cx, podiumH + fullH * 0.5, cz);
      g.add(col);
    });
    for (let f = 1; f < 5; f++) {
      const fy = podiumH + (f / 5) * fullH;
      const band = new THREE.Mesh(new THREE.BoxGeometry(p.w * 1.03, 0.46, p.d * 0.9), kit.darkConcreteMat);
      band.position.set(-p.w * 0.02, fy, 0);
      g.add(band);
    }

    topY = podiumH + v1H + v2H + v3H;
  } else if (arch === 3) {
    // --- ARCHETYPE 3: High-Rise Residential Condo Tower with Projecting Wraparound Balconies & Glass Rails ---
    const core = new THREE.Mesh(new THREE.BoxGeometry(p.w * 0.92, bodyH, p.d * 0.92), mainMat);
    core.position.y = podiumH + bodyH * 0.5;
    g.add(core);

    // Real projecting balcony slabs + tinted glass guardrails wrapping every few floors!
    const floors = Math.min(10, Math.max(4, Math.floor(bodyH / 6.2)));
    const slabGeo = new THREE.BoxGeometry(p.w * 1.06, 0.52, p.d * 1.06);
    const railGeoX = new THREE.BoxGeometry(p.w * 1.05, 0.95, 0.14);
    const railGeoZ = new THREE.BoxGeometry(0.14, 0.95, p.d * 1.05);
    for (let f = 1; f <= floors; f++) {
      const fy = podiumH + (f / (floors + 0.5)) * bodyH;
      const slab = new THREE.Mesh(slabGeo, kit.concreteMat);
      slab.position.y = fy;
      g.add(slab);
      if (f % 2 === 1) {
        const rx1 = new THREE.Mesh(railGeoX, kit.glassRailMat);
        rx1.position.set(0, fy + 0.72, p.d * 0.52);
        const rx2 = rx1.clone();
        rx2.position.z = -p.d * 0.52;
        const rz1 = new THREE.Mesh(railGeoZ, kit.glassRailMat);
        rz1.position.set(p.w * 0.52, fy + 0.72, 0);
        const rz2 = rz1.clone();
        rz2.position.x = -p.w * 0.52;
        g.add(rx1, rx2, rz1, rz2);
      }
    }

    // Rooftop pergola crown frame
    const pergola = new THREE.Mesh(new THREE.BoxGeometry(p.w * 0.96, 1.4, p.d * 0.96), kit.darkMetalMat);
    pergola.position.y = podiumH + bodyH + 0.6;
    g.add(pergola);
    topY = podiumH + bodyH + 1.2;
  } else {
    // --- ARCHETYPE 4: Curved Corner Modernist Atrium Tower with Brise-Soleil Sun Fins & Angled Skylight ---
    const r = Math.min(p.w, p.d) * 0.24;
    const shape = makeRoundedRectShape(p.w, p.d, r);
    const shaft = new THREE.Mesh(extrudeVerticalTower(shape, bodyH, 24, 44), mainMat);
    shaft.position.y = podiumH;
    g.add(shaft);

    // Projecting horizontal aluminum brise-soleil shade louvers wrapping the rounded corners
    const finCount = Math.min(9, Math.max(4, Math.floor(bodyH / 8.5)));
    const finShape = makeRoundedRectShape(p.w * 1.05, p.d * 1.05, r * 1.05);
    const finGeo = extrudeVerticalTower(finShape, 0.58, 22, 8);
    for (let f = 1; f <= finCount; f++) {
      const fin = new THREE.Mesh(finGeo, kit.steelMat);
      fin.position.y = podiumH + (f / (finCount + 0.8)) * bodyH;
      g.add(fin);
    }

    // Angled glass atrium skylight roof cap
    const skyCap = new THREE.Mesh(buildSlopedCrown(p.w * 0.76, p.d * 0.76, 7.5, p.idx + 1), kit.steelMat);
    skyCap.position.y = podiumH + bodyH;
    g.add(skyCap);
    topY = podiumH + bodyH + 7.5;
  }

  // Detailed rooftop cooling towers, mechanical rooms, antennae
  addRooftopEquipment(g, topY, p.w, p.d, p.idx, kit);

  // Aviation spire & pulsing-style red warning beacon on tall hero towers
  if (p.h > 78) {
    const spireH = 14 + (p.idx % 4) * 7.5;
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.52, spireH, 6), kit.steelMat);
    spire.position.set(0, topY + 2.8 + spireH * 0.5, 0);
    g.add(spire);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.55, 8, 8), kit.beaconRedMat);
    beacon.position.set(0, topY + 2.8 + spireH, 0);
    g.add(beacon);
  }

  // Illuminated rooftop corporate skyline brand sign on select boulevard hero towers
  if (p.rooftopSign) {
    const sb = kit.signBrandLabels[p.idx % kit.signBrandLabels.length];
    const stex = createRooftopSignTexture(sb.name, sb.col, kit.maxAnisotropy);
    const smat = new THREE.MeshBasicMaterial({ map: stex, transparent: true, depthWrite: false, toneMapped: false });
    const signMesh = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(24, p.w * 0.68), 4.6), smat);
    signMesh.position.set(0, topY - 4.2, p.d * 0.48 + 0.5);
    g.add(signMesh);
  }

  // Merge static sub-meshes sharing the same material into single draw calls per building
  return mergeStaticMeshesByMaterial(g);
}

/**
 * Safely merges all static THREE.Mesh descendants sharing the same Material into one BufferGeometry per material.
 * Preserves exact transforms, UVs, normals, and visual appearance while drastically reducing WebGL draw calls.
 */
export function mergeStaticMeshesByMaterial(source: THREE.Group): THREE.Group {
  source.updateMatrixWorld(true);
  const invRoot = source.matrixWorld.clone().invert();
  const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const passthrough: THREE.Object3D[] = [];
  const tempMat = new THREE.Matrix4();

  source.traverse((obj) => {
    if (obj === source) return;
    if (obj instanceof THREE.InstancedMesh) {
      passthrough.push(obj);
      return;
    }
    if (!(obj instanceof THREE.Mesh) || Array.isArray(obj.material)) return;
    const mat = obj.material;
    const srcGeo = obj.geometry;
    if (!srcGeo?.attributes?.position) {
      passthrough.push(obj);
      return;
    }
    const geo = srcGeo.index ? srcGeo.toNonIndexed() : srcGeo.clone();
    if (!geo.attributes.normal) geo.computeVertexNormals();
    if (!geo.attributes.uv) {
      const count = geo.attributes.position.count;
      geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    // Strip extraneous attributes so mergeGeometries never fails on mismatched layouts
    for (const attrName of Object.keys(geo.attributes)) {
      if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
        geo.deleteAttribute(attrName);
      }
    }
    tempMat.multiplyMatrices(invRoot, obj.matrixWorld);
    geo.applyMatrix4(tempMat);
    const list = buckets.get(mat);
    if (list) list.push(geo);
    else buckets.set(mat, [geo]);
  });

  const mergedGroup = new THREE.Group();
  mergedGroup.position.copy(source.position);
  mergedGroup.rotation.copy(source.rotation);
  mergedGroup.scale.copy(source.scale);

  for (const [mat, geos] of buckets) {
    if (geos.length === 1) {
      mergedGroup.add(new THREE.Mesh(geos[0], mat));
    } else {
      const merged = mergeGeometries(geos, false);
      for (const g of geos) g.dispose();
      if (merged) {
        merged.computeBoundingSphere();
        mergedGroup.add(new THREE.Mesh(merged, mat));
      }
    }
  }
  for (const p of passthrough) {
    mergedGroup.add(p);
  }
  return mergedGroup;
}

/**
 * Layered natural coastal mountain ridge ringing Bayshore beyond the city horizon (eliminates empty void!)
 */
export function buildCoastalMountainRing(): THREE.Mesh {
  const segs = 128;
  const innerR = 1180;
  const outerR = 1760;
  const positions: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    // Low ocean gap along the western bay, dramatic layered rolling ridges north & east!
    const ridgeMask = Math.max(0.18, 0.55 + 0.45 * Math.sin(a - 0.8));
    const h =
      ridgeMask *
      (88 +
        Math.sin(a * 5 + 0.6) * 42 +
        Math.cos(a * 11 - 1.2) * 26 +
        Math.sin(a * 21 + 2.1) * 14);
    positions.push(cos * innerR, -2, sin * innerR);
    positions.push(cos * ((innerR + outerR) * 0.5), h, sin * ((innerR + outerR) * 0.5));
    positions.push(cos * outerR, -6, sin * outerR);
  }
  for (let i = 0; i < segs; i++) {
    const b = i * 3;
    const n = (i + 1) * 3;
    indices.push(b, b + 1, n, b + 1, n + 1, n);
    indices.push(b + 1, b + 2, n + 1, b + 2, n + 2, n + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    color: '#221c2c',
    roughness: 0.96,
    metalness: 0.04,
  });
  return new THREE.Mesh(geo, mat);
}

/**
 * Iconic distant Cable-Stayed Bayshore Suspension Bridge silhouetted across the north horizon
 */
export function buildHorizonSuspensionBridge(steelMat: THREE.MeshStandardMaterial): THREE.Group {
  const g = new THREE.Group();
  const deckY = 44;
  const span = 620;
  const cableMat = new THREE.MeshBasicMaterial({ color: '#8fa5c0', transparent: true, opacity: 0.42 });
  const deckLightMat = new THREE.MeshBasicMaterial({ color: '#ffcf7d', toneMapped: false });

  // Long graceful suspension bridge deck
  const deck = new THREE.Mesh(new THREE.BoxGeometry(span, 3.2, 18), steelMat);
  deck.position.y = deckY;
  g.add(deck);

  // Twin dramatic tapered diamond pylons with red aviation beacons & radiating cable stays
  [-155, 155].forEach((tx) => {
    const legL = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 3.6, 170, 6), steelMat);
    legL.position.set(tx, 84, -9);
    legL.rotation.x = 0.05;
    const legR = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 3.6, 170, 6), steelMat);
    legR.position.set(tx, 84, 9);
    legR.rotation.x = -0.05;
    g.add(legL, legR);

    const cross = new THREE.Mesh(new THREE.BoxGeometry(4, 5, 22), steelMat);
    cross.position.set(tx, 118, 0);
    g.add(cross);

    // Radiating fan of steel cable stays
    for (let k = -6; k <= 6; k++) {
      if (k === 0) continue;
      const dx = k * 21;
      const top = new THREE.Vector3(tx, 162, 0);
      const bot = new THREE.Vector3(tx + dx, deckY + 1, 0);
      const dir = new THREE.Vector3().subVectors(bot, top);
      const len = dir.length();
      const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, len, 4), cableMat);
      cable.position.copy(top).addScaledVector(dir, 0.5);
      cable.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      g.add(cable);
    }

    const beacon = new THREE.Mesh(
      new THREE.SphereGeometry(1.8, 8, 8),
      new THREE.MeshBasicMaterial({ color: '#ff2b45', toneMapped: false })
    );
    beacon.position.set(tx, 171, 0);
    g.add(beacon);
  });

  // Glowing golden deck streetlight pearls spanning across the bay
  const pearlGeo = new THREE.SphereGeometry(1.1, 6, 6);
  const pearls = new THREE.InstancedMesh(pearlGeo, deckLightMat, 28);
  const dm = new THREE.Object3D();
  for (let i = 0; i < 28; i++) {
    dm.position.set(-span * 0.46 + (i / 27) * span * 0.92, deckY + 4.2, 8);
    dm.updateMatrix();
    pearls.setMatrixAt(i, dm.matrix);
  }
  pearls.computeBoundingSphere();
  g.add(pearls);

  // Position majestically across the distant northern bay vista
  g.position.set(160, 0, -960);
  g.rotation.y = 0.22;
  return g;
}
