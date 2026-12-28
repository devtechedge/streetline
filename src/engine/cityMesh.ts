import * as THREE from 'three';
import { BayshoreWorld } from '../core/world';
import { TimeOfDay } from '../core/types';
import {
  BuildingTextureSet,
  createAsphaltPBRTextures,
  createBillboardTexture,
  createBuildingFacadeTextures,
  createCrosswalkTexture,
  createHighwaySignTexture,
  createLightPoolTexture,
  createPalmFrondTexture,
  createSidewalkPBRTextures,
  createStorefrontLobbyTexture,
} from './proceduralTextures';

export interface CityMeshBundle {
  group: THREE.Group;
  asphaltMat: THREE.MeshStandardMaterial;
  buildingMats: THREE.MeshStandardMaterial[];
  lampPoolsMat: THREE.MeshBasicMaterial;
  lampBulbMat: THREE.MeshBasicMaterial;
  waterMat: THREE.ShaderMaterial;
  smashMeshes: Map<string, THREE.Object3D>;
  checkpointArch: THREE.Group;
  lockupMeshes: Map<string, THREE.Group>;
  lockdownDome: THREE.Mesh;
  spikePool: THREE.Group;
  roadblockPool: THREE.Group;
  setTimeOfDay: (tod: TimeOfDay) => void;
  updateWater: (time: number) => void;
}

export function buildBayshoreCity(world: BayshoreWorld, maxAnisotropy = 4): CityMeshBundle {
  const group = new THREE.Group();
  const smashMeshes = new Map<string, THREE.Object3D>();
  const lockupMeshes = new Map<string, THREE.Group>();

  // --- Shared procedural PBR texture library ---
  const asphaltPBR = createAsphaltPBRTextures(maxAnisotropy);
  const sidewalkPBR = createSidewalkPBRTextures(maxAnisotropy);
  const crosswalkTex = createCrosswalkTexture(maxAnisotropy);
  const lightPoolTex = createLightPoolTexture();
  const palmFrondTex = createPalmFrondTexture();
  const lobbyPBR = createStorefrontLobbyTexture(maxAnisotropy);
  lobbyPBR.map.repeat.set(2, 1);
  lobbyPBR.emissiveMap.repeat.set(2, 1);
  lobbyPBR.roughnessMap.repeat.set(2, 1);

  const facadeSets: BuildingTextureSet[] = [
    createBuildingFacadeTextures(0, maxAnisotropy),
    createBuildingFacadeTextures(1, maxAnisotropy),
    createBuildingFacadeTextures(2, maxAnisotropy),
    createBuildingFacadeTextures(3, maxAnisotropy),
  ];

  // Base urban ground slab (concrete/earth apron)
  const groundMat = new THREE.MeshStandardMaterial({
    color: '#1b1f26',
    roughness: 0.92,
    metalness: 0.05,
  });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(3600, 3600), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.14;
  ground.receiveShadow = true;
  group.add(ground);

  // Subtle coastal bay ocean horizon with animated specular sunset ripples
  const waterMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uDeepColor: { value: new THREE.Color('#091826') },
      uSkyReflect: { value: new THREE.Color('#b06250') },
      uSunColor: { value: new THREE.Color('#ffd199') },
      uSunDir: { value: new THREE.Vector3(0.32, 0.14, -0.94).normalize() },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uDeepColor;
      uniform vec3 uSkyReflect;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      varying vec3 vWorldPos;
      void main() {
        vec2 p = vWorldPos.xz * 0.045;
        float w1 = sin(p.x * 1.4 + uTime * 0.8) * cos(p.y * 1.8 - uTime * 0.6);
        float w2 = sin(p.x * 3.1 - uTime * 1.1 + p.y * 2.3);
        vec3 n = normalize(vec3((w1 + w2 * 0.5) * 0.06, 1.0, (w2 - w1 * 0.5) * 0.06));
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(dot(viewDir, n), 0.0), 3.0);
        vec3 reflDir = reflect(-viewDir, n);
        float sunSpec = pow(max(dot(reflDir, normalize(uSunDir)), 0.0), 48.0);
        vec3 col = mix(uDeepColor, uSkyReflect, fresnel * 0.68) + uSunColor * sunSpec * 1.4;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const waterRing = new THREE.Mesh(new THREE.RingGeometry(1140, 2700, 64), waterMat);
  waterRing.rotation.x = -Math.PI / 2;
  waterRing.position.y = -0.22;
  group.add(waterRing);

  // Master asphalt PBR material (wet reflective rain puddles + damp aggregate!)
  const asphaltMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: asphaltPBR.map,
    roughnessMap: asphaltPBR.roughnessMap,
    bumpMap: asphaltPBR.bumpMap,
    bumpScale: 0.06,
    roughness: 0.72, // modulated by roughnessMap (puddles drop near 0.06!)
    metalness: 0.14,
    envMapIntensity: 1.25,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  // Sidewalk concrete PBR material
  const sidewalkMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: sidewalkPBR.map,
    roughnessMap: sidewalkPBR.roughnessMap,
    bumpMap: sidewalkPBR.bumpMap,
    bumpScale: 0.05,
    roughness: 0.88,
    metalness: 0.04,
  });

  const curbMat = new THREE.MeshStandardMaterial({ color: '#474e59', roughness: 0.82, metalness: 0.06 });
  const steelMat = new THREE.MeshStandardMaterial({ color: '#272f3b', roughness: 0.42, metalness: 0.78 });
  const darkMetalMat = new THREE.MeshStandardMaterial({ color: '#141920', roughness: 0.55, metalness: 0.68 });

  // Build every road segment cleanly flush with world elevation + raised concrete sidewalks
  for (const seg of world.roads) {
    const dx = seg.x2 - seg.x1;
    const dz = seg.z2 - seg.z1;
    const len = Math.hypot(dx, dz);
    const midX = (seg.x1 + seg.x2) * 0.5;
    const midZ = (seg.z1 + seg.z2) * 0.5;
    const midY = (seg.y1 + seg.y2) * 0.5;
    const slope = Math.atan2(seg.y2 - seg.y1, len);
    const yaw = Math.atan2(-dx, -dz);

    const geo = new THREE.BoxGeometry(seg.width, 0.22, len + 2);
    const mat = asphaltMat.clone();
    const repY = Math.max(1, len / 34);
    const tA = asphaltPBR.map.clone(); tA.repeat.set(1, repY); tA.needsUpdate = true;
    const tR = asphaltPBR.roughnessMap.clone(); tR.repeat.set(1, repY); tR.needsUpdate = true;
    const tB = asphaltPBR.bumpMap.clone(); tB.repeat.set(1, repY); tB.needsUpdate = true;
    mat.map = tA;
    mat.roughnessMap = tR;
    mat.bumpMap = tB;

    const road = new THREE.Mesh(geo, mat);
    road.position.set(midX, midY - 0.11, midZ);
    road.rotation.y = yaw;
    road.rotation.x = slope;
    road.receiveShadow = true;
    group.add(road);

    // Raised concrete curbs & sidewalks along urban boulevards (not on elevated highway ramp decks)
    if (!seg.isHighway && !seg.isBridge) {
      const swMat = sidewalkMat.clone();
      const sT = sidewalkPBR.map.clone(); sT.repeat.set(1, Math.max(1, len / 18)); sT.needsUpdate = true;
      swMat.map = sT;
      const walkGeo = new THREE.BoxGeometry(6.4, 0.28, len - 22);
      if (len > 40) {
        [-1, 1].forEach((side) => {
          const offset = side * (seg.width * 0.5 + 3.2);
          const walk = new THREE.Mesh(walkGeo, swMat);
          walk.position.set(
            midX + Math.cos(yaw) * offset,
            midY + 0.04,
            midZ - Math.sin(yaw) * offset
          );
          walk.rotation.y = yaw;
          walk.receiveShadow = true;
          group.add(walk);
        });
      }
    }

    // Concrete Jersey barriers strictly on elevated outer highway ring
    if (seg.isHighway) {
      const railGeo = new THREE.BoxGeometry(0.65, 1.15, len + 1);
      [-1, 1].forEach((side) => {
        const rail = new THREE.Mesh(railGeo, curbMat);
        rail.position.set(
          midX + Math.cos(yaw) * side * (seg.width * 0.5 + 0.4),
          midY + 0.52,
          midZ - Math.sin(yaw) * side * (seg.width * 0.5 + 0.4)
        );
        rail.rotation.y = yaw;
        rail.rotation.x = slope;
        group.add(rail);
      });
    }
  }

  // Crisp zebra crosswalks at central Downtown intersections
  const crosswalkMat = new THREE.MeshBasicMaterial({
    map: crosswalkTex,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const cwGeo = new THREE.PlaneGeometry(32, 6.2);
  [-180, 0, 180, -380, 380].forEach((z) => {
    [-22, 22].forEach((dz) => {
      const cw = new THREE.Mesh(cwGeo, crosswalkMat);
      cw.rotation.x = -Math.PI / 2;
      cw.position.set(0, 0.02, z + dz);
      group.add(cw);
    });
  });

  // --- Multi-tier Architectural Skyscrapers with Emissive Glass Facades, Podiums & Rooftop Spires ---
  const buildingMats: THREE.MeshStandardMaterial[] = facadeSets.map(
    (set, idx) =>
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: set.map,
        emissive: 0xffffff,
        emissiveMap: set.emissiveMap,
        emissiveIntensity: idx === 0 ? 1.15 : 0.92,
        roughnessMap: set.roughnessMap,
        roughness: 0.75,
        metalness: idx === 0 ? 0.62 : 0.25,
        envMapIntensity: idx === 0 ? 1.4 : 0.9,
      })
  );

  const penthouseMat = new THREE.MeshStandardMaterial({ color: '#1b2028', roughness: 0.68, metalness: 0.35 });
  const beaconRedMat = new THREE.MeshBasicMaterial({ color: '#ff2b45', toneMapped: false });
  const lobbyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: lobbyPBR.map,
    emissive: 0xffffff,
    emissiveMap: lobbyPBR.emissiveMap,
    emissiveIntensity: 0.95,
    roughnessMap: lobbyPBR.roughnessMap,
    roughness: 0.5,
    metalness: 0.35,
  });

  for (let i = 0; i < world.buildings.length; i++) {
    const b = world.buildings[i];
    if (b.isContainer) {
      const cMat = new THREE.MeshStandardMaterial({ color: b.color, roughness: 0.64, metalness: 0.38 });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, b.d), cMat);
      mesh.position.set(b.x, b.h * 0.5, b.z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
      continue;
    }

    const styleIdx = i % facadeSets.length;
    const baseMat = buildingMats[styleIdx].clone();
    const repX = Math.max(1, Math.round(b.w / 22));
    const repY = Math.max(1, Math.round(b.h / 46));
    const set = facadeSets[styleIdx];
    const mA = set.map.clone(); mA.repeat.set(repX, repY); mA.needsUpdate = true;
    const mE = set.emissiveMap.clone(); mE.repeat.set(repX, repY); mE.needsUpdate = true;
    const mR = set.roughnessMap.clone(); mR.repeat.set(repX, repY); mR.needsUpdate = true;
    baseMat.map = mA;
    baseMat.emissiveMap = mE;
    baseMat.roughnessMap = mR;
    buildingMats.push(baseMat);

    // 1. Ground-floor illuminated podium lobby
    const podiumH = Math.min(8.5, b.h * 0.14);
    const podium = new THREE.Mesh(new THREE.BoxGeometry(b.w * 1.04, podiumH, b.d * 1.04), penthouseMat);
    podium.position.set(b.x, podiumH * 0.5, b.z);
    podium.receiveShadow = true;
    group.add(podium);

    const lobbyBand = new THREE.Mesh(new THREE.BoxGeometry(b.w * 1.05, podiumH * 0.52, b.d * 1.05), lobbyMat);
    lobbyBand.position.set(b.x, podiumH * 0.36, b.z);
    group.add(lobbyBand);

    // 2. Main tower shaft
    const shaftH = b.h * 0.8;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(b.w, shaftH, b.d), baseMat);
    mesh.position.set(b.x, shaftH * 0.5 + 0.2, b.z);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    group.add(mesh);

    // 3. Architectural upper setback tier
    const upperH = b.h * 0.22;
    const upper = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.78, upperH, b.d * 0.78), baseMat);
    upper.position.set(b.x, shaftH + upperH * 0.5, b.z);
    group.add(upper);

    // 4. Dark cornice parapet cap + rooftop mechanical penthouse
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.82, 1.4, b.d * 0.82), penthouseMat);
    cornice.position.set(b.x, shaftH + upperH + 0.5, b.z);
    group.add(cornice);

    const mech = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.44, 4.8, b.d * 0.44), penthouseMat);
    mech.position.set(b.x, shaftH + upperH + 3.4, b.z);
    group.add(mech);

    // Tall spire + red aviation warning beacon on taller towers
    if (b.h > 65) {
      const spireH = 14 + (i % 4) * 7;
      const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.55, spireH, 6), steelMat);
      spire.position.set(b.x, shaftH + upperH + 5.8 + spireH * 0.5, b.z);
      group.add(spire);
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.55, 8, 8), beaconRedMat);
      beacon.position.set(b.x, shaftH + upperH + 5.8 + spireH, b.z);
      group.add(beacon);
    }
  }

  // --- Dense Downtown Urban Infill Blocks (fills empty grey lots around avenues into a real skyline canyon!) ---
  const infillCoords: Array<{ x: number; z: number; w: number; d: number; h: number; style: number }> = [
    // Flanking central boulevard north of spawn (creates dramatic cityscape canyon framing!)
    { x: -62, z: -72, w: 38, d: 44, h: 96, style: 0 },
    { x: -102, z: -72, w: 30, d: 38, h: 64, style: 2 },
    { x: 62, z: -72, w: 38, d: 42, h: 112, style: 0 },
    { x: 102, z: -72, w: 30, d: 40, h: 72, style: 1 },
    // Flanking central boulevard south/around spawn (Title & Garage hero backdrop!)
    { x: -60, z: 72, w: 38, d: 44, h: 82, style: 1 },
    { x: -100, z: 72, w: 32, d: 38, h: 104, style: 0 },
    { x: 60, z: 72, w: 36, d: 44, h: 74, style: 2 },
    { x: 100, z: 72, w: 30, d: 38, h: 90, style: 0 },
    // Further north along boulevard
    { x: -62, z: -210, w: 36, d: 40, h: 118, style: 0 },
    { x: 62, z: -210, w: 36, d: 42, h: 88, style: 2 },
    { x: -62, z: -345, w: 38, d: 40, h: 94, style: 1 },
    { x: 62, z: -345, w: 36, d: 44, h: 126, style: 0 },
    // Further south along boulevard
    { x: -62, z: 210, w: 36, d: 42, h: 68, style: 2 },
    { x: 62, z: 210, w: 38, d: 40, h: 98, style: 0 },
    { x: -62, z: 345, w: 38, d: 44, h: 86, style: 1 },
    { x: 62, z: 345, w: 36, d: 42, h: 76, style: 3 },
    // Flanking cross avenue (East-West Downtown)
    { x: -206, z: -72, w: 42, d: 38, h: 78, style: 1 },
    { x: -206, z: 72, w: 42, d: 38, h: 92, style: 0 },
    { x: 206, z: -72, w: 40, d: 38, h: 108, style: 0 },
    { x: 206, z: 72, w: 40, d: 38, h: 74, style: 2 },
    { x: -346, z: -72, w: 42, d: 40, h: 84, style: 3 },
    { x: -346, z: 72, w: 42, d: 40, h: 68, style: 2 },
    { x: 346, z: -72, w: 42, d: 40, h: 96, style: 0 },
    { x: 346, z: 72, w: 42, d: 40, h: 82, style: 1 },
    // Outer mid-block backdrop towers
    { x: -208, z: -210, w: 42, d: 42, h: 114, style: 0 },
    { x: 208, z: -210, w: 42, d: 42, h: 98, style: 1 },
    { x: -208, z: 345, w: 42, d: 42, h: 92, style: 2 },
    { x: 208, z: 345, w: 42, d: 42, h: 104, style: 0 },
    { x: -348, z: -210, w: 40, d: 42, h: 72, style: 3 },
    { x: 348, z: 210, w: 40, d: 42, h: 84, style: 1 },
  ];
  infillCoords.forEach((b, idx) => {
    const mat = buildingMats[b.style % facadeSets.length];
    const podiumH = Math.min(8.5, b.h * 0.14);
    const pod = new THREE.Mesh(new THREE.BoxGeometry(b.w * 1.04, podiumH, b.d * 1.04), penthouseMat);
    pod.position.set(b.x, podiumH * 0.5, b.z);
    group.add(pod);
    const lobby = new THREE.Mesh(new THREE.BoxGeometry(b.w * 1.06, podiumH * 0.48, b.d * 1.06), lobbyMat);
    lobby.position.set(b.x, podiumH * 0.36, b.z);
    group.add(lobby);

    const shaftH = b.h * 0.8;
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(b.w, shaftH, b.d), mat);
    shaft.position.set(b.x, shaftH * 0.5 + 0.2, b.z);
    shaft.receiveShadow = true;
    group.add(shaft);

    const upperH = b.h * 0.22;
    const upper = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.78, upperH, b.d * 0.78), mat);
    upper.position.set(b.x, shaftH + upperH * 0.5, b.z);
    group.add(upper);

    const cap = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.82, 1.3, b.d * 0.82), penthouseMat);
    cap.position.set(b.x, shaftH + upperH + 0.5, b.z);
    group.add(cap);

    if (b.h > 85) {
      const spireH = 12 + (idx % 3) * 8;
      const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.48, spireH, 6), steelMat);
      spire.position.set(b.x, shaftH + upperH + 1.2 + spireH * 0.5, b.z);
      group.add(spire);
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.48, 8, 8), beaconRedMat);
      beacon.position.set(b.x, shaftH + upperH + 1.2 + spireH, b.z);
      group.add(beacon);
    }
  });

  // --- Distant Metropolitan Skyline Silhouette Ring around Horizon (kills empty horizon void!) ---
  const skylineCount = 68;
  const skyGeo = new THREE.BoxGeometry(1, 1, 1);
  const skyMat = new THREE.MeshStandardMaterial({
    color: '#171f2e',
    map: facadeSets[0].map,
    emissive: '#ffffff',
    emissiveMap: facadeSets[0].emissiveMap,
    emissiveIntensity: 0.72,
    roughness: 0.65,
    metalness: 0.35,
  });
  const skylineInst = new THREE.InstancedMesh(skyGeo, skyMat, skylineCount);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < skylineCount; i++) {
    const a = (i / skylineCount) * Math.PI * 2;
    const rad = 820 + (i % 5) * 65 + Math.sin(i * 3.1) * 40;
    const w = 36 + (i % 4) * 18;
    const d = 32 + (i % 3) * 16;
    const h = 85 + Math.abs(Math.sin(i * 1.73)) * 165 + (i % 7 === 0 ? 75 : 0);
    dummy.position.set(Math.cos(a) * rad, h * 0.5 - 2, Math.sin(a) * rad);
    dummy.rotation.set(0, -a, 0);
    dummy.scale.set(w, h, d);
    dummy.updateMatrix();
    skylineInst.setMatrixAt(i, dummy.matrix);
  }
  skylineInst.computeBoundingSphere();
  group.add(skylineInst);

  // --- Sleek Cobra-Head Streetlamps + Soft Warm Amber Light Pools on Wet Asphalt ---
  const lampPositions: Array<{ x: number; z: number; rotY: number }> = [];
  for (let z = -760; z <= 760; z += 76) {
    if (Math.abs(z) % 180 < 22) continue;
    lampPositions.push({ x: -18.2, z, rotY: 0 }, { x: 18.2, z, rotY: Math.PI });
  }
  for (let x = -720; x <= 720; x += 96) {
    if (Math.abs(x) < 42) continue;
    lampPositions.push({ x, z: -17.5, rotY: -Math.PI / 2 }, { x, z: 17.5, rotY: Math.PI / 2 });
  }

  const poleInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.11, 0.19, 9.2, 8), darkMetalMat, lampPositions.length);
  const armInst = new THREE.InstancedMesh(new THREE.BoxGeometry(2.8, 0.14, 0.18), darkMetalMat, lampPositions.length);
  const lampBulbMat = new THREE.MeshBasicMaterial({ color: '#ffdfa0', toneMapped: false });
  const bulbInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1.1, 0.18, 0.42), lampBulbMat, lampPositions.length);
  const lampPoolsMat = new THREE.MeshBasicMaterial({
    color: '#ffbe6b',
    map: lightPoolTex,
    transparent: true,
    opacity: 0.28,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const poolInst = new THREE.InstancedMesh(new THREE.PlaneGeometry(18, 18), lampPoolsMat, lampPositions.length);

  lampPositions.forEach((p, idx) => {
    const dirX = Math.cos(p.rotY);
    const dirZ = -Math.sin(p.rotY);
    dummy.position.set(p.x, 4.6, p.z);
    dummy.rotation.set(0, p.rotY, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poleInst.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(p.x + dirX * 1.35, 9.15, p.z + dirZ * 1.35);
    dummy.rotation.set(0, p.rotY, 0.08);
    dummy.updateMatrix();
    armInst.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(p.x + dirX * 2.55, 9.22, p.z + dirZ * 2.55);
    dummy.rotation.set(0, p.rotY, 0);
    dummy.updateMatrix();
    bulbInst.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(p.x + dirX * 4.2, 0.03, p.z + dirZ * 4.2);
    dummy.rotation.set(-Math.PI / 2, 0, 0);
    dummy.updateMatrix();
    poolInst.setMatrixAt(idx, dummy.matrix);
  });
  poleInst.computeBoundingSphere();
  armInst.computeBoundingSphere();
  bulbInst.computeBoundingSphere();
  poolInst.computeBoundingSphere();
  group.add(poleInst, armInst, bulbInst, poolInst);

  // --- Coastal Bayshore Palm Trees along Central Boulevards ---
  const palmPos: Array<{ x: number; z: number; scale: number; yaw: number }> = [];
  for (let z = -680; z <= 680; z += 48) {
    if (Math.abs(z) % 180 < 28) continue;
    palmPos.push(
      { x: -21.2, z: z + 14, scale: 0.9 + (Math.abs(z) % 3) * 0.14, yaw: z * 0.17 },
      { x: 21.2, z: z - 8, scale: 0.88 + (Math.abs(z) % 4) * 0.12, yaw: -z * 0.13 }
    );
  }
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.34, 11.2, 7);
  trunkGeo.translate(0, 5.6, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#47392e', roughness: 0.92 });
  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, palmPos.length);

  const frondGeo = new THREE.PlaneGeometry(2.6, 5.4);
  frondGeo.translate(0, 2.5, 0);
  const frondMat = new THREE.MeshStandardMaterial({
    map: palmFrondTex,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.72,
  });
  const frondsPerPalm = 6;
  const frondInst = new THREE.InstancedMesh(frondGeo, frondMat, palmPos.length * frondsPerPalm);
  let fIdx = 0;
  palmPos.forEach((p, idx) => {
    dummy.position.set(p.x, 0, p.z);
    dummy.rotation.set(0.05 * Math.sin(idx), p.yaw, 0.04 * Math.cos(idx));
    dummy.scale.set(p.scale, p.scale, p.scale);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(idx, dummy.matrix);

    const topY = 10.6 * p.scale;
    for (let f = 0; f < frondsPerPalm; f++) {
      dummy.position.set(p.x, topY, p.z);
      dummy.rotation.set(1.05 + (f % 2) * 0.24, p.yaw + (f / frondsPerPalm) * Math.PI * 2, 0);
      dummy.scale.set(p.scale, p.scale, p.scale);
      dummy.updateMatrix();
      frondInst.setMatrixAt(fIdx++, dummy.matrix);
    }
  });
  trunkInst.computeBoundingSphere();
  frondInst.computeBoundingSphere();
  group.add(trunkInst, frondInst);

  // --- Overhead Highway Truss Gantries with Illuminated Bayshore Directional Signs ---
  const gantries = [
    { x: 0, z: -120, l1: 'BAYSHORE BLVD', l2: 'DOWNTOWN · HARBOR · NORTH LOOP', acc: '#f5d000' },
    { x: 0, z: -320, l1: 'INTERSTATE B-1', l2: 'APEX RIDGE · OVERDRIVE TUNNEL', acc: '#38bdf8' },
    { x: 0, z: 220, l1: 'WATERFRONT AVE', l2: 'DOCKS · SAFEHOUSE · EXPRESSWAY', acc: '#10b981' },
  ];
  for (const gt of gantries) {
    const g = new THREE.Group();
    [-19.5, 19.5].forEach((px) => {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.95, 11.2, 0.95), steelMat);
      col.position.set(px, 5.6, 0);
      g.add(col);
    });
    const truss = new THREE.Mesh(new THREE.BoxGeometry(40, 1.35, 1.1), steelMat);
    truss.position.set(0, 10.6, 0);
    g.add(truss);
    const signTex = createHighwaySignTexture(gt.l1, gt.l2, gt.acc, maxAnisotropy);
    const signMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: signTex,
      emissive: 0xffffff,
      emissiveMap: signTex,
      emissiveIntensity: 0.42,
      roughness: 0.38,
    });
    const sign = new THREE.Mesh(new THREE.BoxGeometry(16.5, 4.4, 0.45), signMat);
    sign.position.set(0, 10.4, 0.72);
    g.add(sign);
    const signBack = sign.clone();
    signBack.position.z = -0.72;
    g.add(signBack);
    g.position.set(gt.x, 0, gt.z);
    group.add(g);
  }

  // --- 6 Big-Air Jump Ramps ---
  const rampMat = new THREE.MeshStandardMaterial({
    color: '#d9b500',
    roughness: 0.52,
    metalness: 0.35,
  });
  for (const r of world.ramps) {
    const wedge = new THREE.Shape();
    wedge.moveTo(-r.length * 0.5, 0);
    wedge.lineTo(r.length * 0.5, 0);
    wedge.lineTo(r.length * 0.5, r.height);
    wedge.closePath();
    const ext = new THREE.ExtrudeGeometry(wedge, { depth: r.width, bevelEnabled: false });
    ext.translate(0, 0, -r.width * 0.5);
    ext.rotateY(Math.PI / 2);
    const mesh = new THREE.Mesh(ext, rampMat);
    mesh.position.set(r.x, 0, r.z);
    mesh.rotation.y = r.heading;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // --- World Activities (Gas Stations, Safehouses, Speed Traps, Drift Zones, Roadside Billboards) ---
  let bbCount = 0;
  for (const act of world.activities) {
    if (act.kind === 'gasStation') {
      const g = new THREE.Group();
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(20, 0.9, 14), penthouseMat);
      canopy.position.set(0, 6.2, 0);
      g.add(canopy);
      const fascia = new THREE.Mesh(
        new THREE.BoxGeometry(20.2, 0.45, 14.2),
        new THREE.MeshStandardMaterial({ color: '#10b981', emissive: '#10b981', emissiveIntensity: 1.5, toneMapped: false })
      );
      fascia.position.set(0, 6.3, 0);
      g.add(fascia);
      const pad = new THREE.Mesh(
        new THREE.RingGeometry(4.5, 6.2, 32),
        new THREE.MeshBasicMaterial({ color: '#10b981', side: THREE.DoubleSide, transparent: true, opacity: 0.45, depthWrite: false })
      );
      pad.rotation.x = -Math.PI / 2;
      pad.position.y = 0.04;
      g.add(pad);
      [-8, 8].forEach((px) => {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 6.2, 10), steelMat);
        col.position.set(px, 3.1, 0);
        g.add(col);
      });
      // Fuel pump islands
      [-4, 4].forEach((px) => {
        const pump = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.2, 2.8), curbMat);
        pump.position.set(px, 1.1, 0);
        g.add(pump);
      });
      g.position.set(act.x, 0, act.z);
      g.rotation.y = act.heading;
      group.add(g);
    } else if (act.kind === 'safehouse') {
      const g = new THREE.Group();
      const bay = new THREE.Mesh(new THREE.BoxGeometry(16, 7.6, 16), penthouseMat);
      bay.position.set(0, 3.8, 0);
      g.add(bay);
      const neonArch = new THREE.Mesh(
        new THREE.TorusGeometry(6.6, 0.28, 10, 32, Math.PI),
        new THREE.MeshStandardMaterial({ color: '#00e5ff', emissive: '#00e5ff', emissiveIntensity: 2.2, toneMapped: false })
      );
      neonArch.position.set(0, 0.2, 8.15);
      g.add(neonArch);
      const beacon = new THREE.Mesh(
        new THREE.RingGeometry(6.8, 8.4, 32),
        new THREE.MeshBasicMaterial({ color: '#00e5ff', side: THREE.DoubleSide, transparent: true, opacity: 0.4, depthWrite: false })
      );
      beacon.rotation.x = -Math.PI / 2;
      beacon.position.y = 0.04;
      g.add(beacon);
      g.position.set(act.x, 0, act.z);
      group.add(g);
    } else if (act.kind === 'speedTrap') {
      const arch = new THREE.Mesh(
        new THREE.BoxGeometry(18, 0.48, 0.55),
        new THREE.MeshStandardMaterial({ color: '#ff6a00', emissive: '#ff5500', emissiveIntensity: 2.0, toneMapped: false })
      );
      arch.position.set(act.x, 7.4, act.z);
      arch.rotation.y = act.heading;
      group.add(arch);
      [-8.8, 8.8].forEach((ox) => {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 7.4, 8), steelMat);
        post.position.set(act.x + Math.cos(act.heading) * ox, 3.7, act.z - Math.sin(act.heading) * ox);
        group.add(post);
      });
    } else if (act.kind === 'driftZone') {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(act.radius * 0.9, act.radius, 40),
        new THREE.MeshBasicMaterial({ color: '#ff2e93', side: THREE.DoubleSide, transparent: true, opacity: 0.16, depthWrite: false })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(act.x, 0.04, act.z);
      group.add(ring);
    } else if (act.kind === 'billboard' || act.kind === 'crate') {
      const g = new THREE.Group();
      if (act.kind === 'billboard') {
        const tex = createBillboardTexture(bbCount++, maxAnisotropy);
        const frame = new THREE.Mesh(new THREE.BoxGeometry(8.8, 4.4, 0.5), steelMat);
        frame.position.y = 4.2;
        g.add(frame);
        const panelMat = new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: tex,
          emissive: 0xffffff,
          emissiveMap: tex,
          emissiveIntensity: 0.55,
          roughness: 0.35,
        });
        const face = new THREE.Mesh(new THREE.PlaneGeometry(8.4, 4.0), panelMat);
        face.position.set(0, 4.2, 0.28);
        g.add(face);
        const back = face.clone();
        back.position.z = -0.28;
        back.rotation.y = Math.PI;
        g.add(back);
        [-3.2, 3.2].forEach((lx) => {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 2.2, 8), steelMat);
          leg.position.set(lx, 1.1, 0);
          g.add(leg);
        });
      } else {
        for (let k = -1; k <= 1; k++) {
          const crate = new THREE.Mesh(
            new THREE.BoxGeometry(1.6, 1.3, 1.6),
            new THREE.MeshStandardMaterial({ color: k === 0 ? '#d9a400' : '#ea580c', roughness: 0.68 })
          );
          crate.position.set(k * 1.85, 0.65, 0);
          crate.castShadow = true;
          g.add(crate);
        }
      }
      g.position.set(act.x, 0, act.z);
      g.rotation.y = act.heading;
      group.add(g);
      smashMeshes.set(act.id, g);
    }
  }

  // --- 5 Lockdown Extraction Lockup Vaults ---
  for (const lk of world.lockups) {
    const g = new THREE.Group();
    const color = lk.bikeFreeEntry ? '#10b981' : '#ff5f00';
    const wall = new THREE.Mesh(new THREE.BoxGeometry(16, 6.2, 14), penthouseMat);
    wall.position.y = 3.1;
    g.add(wall);
    const gate = new THREE.Mesh(
      new THREE.PlaneGeometry(11.5, 4.6),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.65 })
    );
    gate.position.set(0, 2.5, 7.1);
    g.add(gate);
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.9, 4.5, 110, 12, 1, true),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false })
    );
    beam.position.y = 55;
    g.add(beam);
    g.position.set(lk.x, 0, lk.z);
    g.visible = false;
    group.add(g);
    lockupMeshes.set(lk.id, g);
  }

  // Active Event Checkpoint Arch
  const checkpointArch = new THREE.Group();
  const cpMat = new THREE.MeshStandardMaterial({ color: '#f5d000', emissive: '#f5d000', emissiveIntensity: 2.0, transparent: true, opacity: 0.85, toneMapped: false });
  const cpPillarL = new THREE.Mesh(new THREE.BoxGeometry(1.0, 14, 1.0), cpMat);
  cpPillarL.position.set(-13, 7, 0);
  const cpPillarR = new THREE.Mesh(new THREE.BoxGeometry(1.0, 14, 1.0), cpMat);
  cpPillarR.position.set(13, 7, 0);
  const cpBar = new THREE.Mesh(new THREE.BoxGeometry(27, 1.1, 1.1), cpMat);
  cpBar.position.set(0, 13.5, 0);
  const cpRing = new THREE.Mesh(
    new THREE.RingGeometry(8, 11, 32),
    new THREE.MeshBasicMaterial({ color: '#00f0ff', side: THREE.DoubleSide, transparent: true, opacity: 0.4, depthWrite: false })
  );
  cpRing.rotation.x = -Math.PI / 2;
  cpRing.position.y = 0.06;
  checkpointArch.add(cpPillarL, cpPillarR, cpBar, cpRing);
  checkpointArch.visible = false;
  group.add(checkpointArch);

  // Shrinking EMP Lockdown Dome
  const lockdownDome = new THREE.Mesh(
    new THREE.CylinderGeometry(1, 1, 240, 48, 1, true),
    new THREE.MeshBasicMaterial({ color: '#ff1f5a', transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false })
  );
  lockdownDome.position.y = 120;
  lockdownDome.visible = false;
  group.add(lockdownDome);

  const spikePool = new THREE.Group();
  const roadblockPool = new THREE.Group();
  group.add(spikePool, roadblockPool);

  const setTimeOfDay = (tod: TimeOfDay) => {
    const isDay = tod === 'day';
    const isBlackout = tod === 'blackout';
    const emInt = isDay ? 0.14 : isBlackout ? 0.45 : tod === 'night' ? 1.5 : 1.05;
    for (const m of buildingMats) {
      m.emissiveIntensity = emInt;
    }
    lobbyMat.emissiveIntensity = isDay ? 0.1 : isBlackout ? 0.3 : tod === 'night' ? 1.25 : 0.92;
    lampPoolsMat.opacity = isDay ? 0.0 : isBlackout ? 0.16 : tod === 'night' ? 0.42 : 0.28;
    lampBulbMat.color.set(isDay ? '#cfd8e3' : '#ffdfa0');
    skyMat.emissiveIntensity = isDay ? 0.08 : tod === 'night' ? 0.95 : 0.65;
    if (tod === 'day') {
      waterMat.uniforms.uDeepColor.value.set('#0c3b5e');
      waterMat.uniforms.uSkyReflect.value.set('#8ec5fc');
      waterMat.uniforms.uSunColor.value.set('#fff6e0');
      waterMat.uniforms.uSunDir.value.set(0.45, 0.52, -0.72).normalize();
    } else if (tod === 'night') {
      waterMat.uniforms.uDeepColor.value.set('#040914');
      waterMat.uniforms.uSkyReflect.value.set('#1f2d4d');
      waterMat.uniforms.uSunColor.value.set('#a8cfff');
      waterMat.uniforms.uSunDir.value.set(0.35, 0.42, -0.84).normalize();
    } else if (tod === 'blackout') {
      waterMat.uniforms.uDeepColor.value.set('#09030b');
      waterMat.uniforms.uSkyReflect.value.set('#4c142c');
      waterMat.uniforms.uSunColor.value.set('#ff5270');
      waterMat.uniforms.uSunDir.value.set(-0.32, 0.14, -0.94).normalize();
    } else {
      waterMat.uniforms.uDeepColor.value.set('#091826');
      waterMat.uniforms.uSkyReflect.value.set('#b06250');
      waterMat.uniforms.uSunColor.value.set('#ffd199');
      waterMat.uniforms.uSunDir.value.set(0.32, 0.135, -0.94).normalize();
    }
  };
  setTimeOfDay('sunset');

  const updateWater = (time: number) => {
    waterMat.uniforms.uTime.value = time;
  };

  return {
    group,
    asphaltMat,
    buildingMats,
    lampPoolsMat,
    lampBulbMat,
    waterMat,
    smashMeshes,
    checkpointArch,
    lockupMeshes,
    lockdownDome,
    spikePool,
    roadblockPool,
    setTimeOfDay,
    updateWater,
  };
}
