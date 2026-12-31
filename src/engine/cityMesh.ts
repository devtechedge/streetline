import * as THREE from 'three';
import { BayshoreWorld, getTrafficSignalState } from '../core/world';
import { TimeOfDay } from '../core/types';
import {
  BuildingTextureSet,
  createAsphaltPBRTextures,
  createBillboardTexture,
  createBuildingFacadeTextures,
  createCrosswalkTexture,
  createFoliageTexture,
  createHighwaySignTexture,
  createLampHaloTexture,
  createLightPoolTexture,
  createManholeTexture,
  createPalmBarkTexture,
  createPalmFrondTexture,
  createRoadArrowTexture,
  createSidewalkPBRTextures,
  createStorefrontLobbyTexture,
} from './proceduralTextures';
import {
  buildArchitecturalBuilding,
  buildCoastalMountainRing,
  buildHorizonSuspensionBridge,
  createBuildingMaterialsKit,
} from './architectureBuilder';
import { buildTrafficMesh } from './carMesh';

export interface CityMeshBundle {
  group: THREE.Group;
  asphaltMat: THREE.MeshStandardMaterial;
  buildingMats: THREE.MeshStandardMaterial[];
  lampPoolsMat: THREE.MeshBasicMaterial;
  lampBulbMat: THREE.MeshBasicMaterial;
  waterMat: THREE.ShaderMaterial;
  smashMeshes: Map<string, THREE.Object3D>;
  checkpointArch: THREE.Group;
  nextCheckpointRing: THREE.Mesh;
  routeChevronPool: THREE.Group;
  dragTreeGroup: THREE.Group;
  dragTreeLights: THREE.MeshBasicMaterial[];
  lockupMeshes: Map<string, THREE.Group>;
  lockdownDome: THREE.Mesh;
  spikePool: THREE.Group;
  roadblockPool: THREE.Group;
  telegraphPool: THREE.Group;
  chopperSpotlight: THREE.Group;
  setTimeOfDay: (tod: TimeOfDay) => void;
  setWeatherWetness: (wetness: number) => void;
  updateWeatherUniforms: (time: number, rainDensity: number, wetness: number) => void;
  updateWater: (time: number) => void;
  updateTrafficSignals: (simTime: number) => void;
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
  const lampHaloTex = createLampHaloTexture();
  const palmFrondTex = createPalmFrondTexture();
  const palmBarkTex = createPalmBarkTexture(maxAnisotropy);
  const roadArrowTex = createRoadArrowTexture(maxAnisotropy);
  const manholeTex = createManholeTexture(maxAnisotropy);
  const foliageTex = createFoliageTexture(maxAnisotropy);
  const lobbyPBR = createStorefrontLobbyTexture(maxAnisotropy);
  lobbyPBR.map.repeat.set(2, 1);
  lobbyPBR.emissiveMap.repeat.set(2, 1);
  lobbyPBR.roughnessMap.repeat.set(2, 1);
  lobbyPBR.normalMap.repeat.set(2, 1);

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

  // Shared weather uniforms injected into road asphalt shader for puddle roughness breakup & rain ripples
  const roadWeatherUniforms = {
    uWetness: { value: 0.12 },
    uRainDensity: { value: 0.0 },
    uRainTime: { value: 0.0 },
  };
  const applyRoadPuddleShader = (mat: THREE.MeshStandardMaterial) => {
    mat.customProgramCacheKey = () => 'bayshore-road-puddle-v1';
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWetness = roadWeatherUniforms.uWetness;
      shader.uniforms.uRainDensity = roadWeatherUniforms.uRainDensity;
      shader.uniforms.uRainTime = roadWeatherUniforms.uRainTime;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec3 vRoadWorldPos;`
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
           vec4 roadWp = vec4( transformed, 1.0 );
           #ifdef USE_INSTANCING
             roadWp = instanceMatrix * roadWp;
           #endif
           roadWp = modelMatrix * roadWp;
           vRoadWorldPos = roadWp.xyz;`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uWetness;
           uniform float uRainDensity;
           uniform float uRainTime;
           varying vec3 vRoadWorldPos;
           float roadHash(vec2 p) {
             p = fract(p * vec2(127.1, 311.7));
             p += dot(p, p + 34.2);
             return fract(p.x * p.y);
           }
           float roadNoise(vec2 p) {
             vec2 i = floor(p);
             vec2 f = fract(p);
             f = f * f * (3.0 - 2.0 * f);
             return mix(
               mix(roadHash(i), roadHash(i + vec2(1.0, 0.0)), f.x),
               mix(roadHash(i + vec2(0.0, 1.0)), roadHash(i + vec2(1.0, 1.0)), f.x),
               f.y
             );
           }`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
           float p1 = roadNoise(vRoadWorldPos.xz * 0.055);
           float p2 = roadNoise(vRoadWorldPos.xz * 0.14 + vec2(13.7, 7.2));
           float puddleField = p1 * 0.68 + p2 * 0.32;
           float puddleMask = smoothstep(0.56 - uWetness * 0.24, 0.72 - uWetness * 0.18, puddleField) * smoothstep(0.04, 0.35, uWetness);
           // Keep dry tarmac matte so low-angle sunset glare breaks up into realistic puddles
           roughnessFactor = mix(max(roughnessFactor, 0.78 - uWetness * 0.22), 0.14 + (1.0 - uWetness) * 0.18, puddleMask);
           if (uRainDensity > 0.04 && puddleMask > 0.2) {
             float camDist = distance(cameraPosition, vRoadWorldPos);
             float distFade = 1.0 - smoothstep(18.0, 48.0, camDist);
             if (distFade > 0.02) {
               vec2 cell = floor(vRoadWorldPos.xz * 0.65);
               vec2 fp = fract(vRoadWorldPos.xz * 0.65) - 0.5;
               float phase = fract(uRainTime * 1.1 + roadHash(cell));
               float rDist = abs(length(fp) - phase * 0.40);
               float ring = smoothstep(0.095, 0.018, rDist) * (1.0 - phase) * uRainDensity * puddleMask * distFade;
               roughnessFactor = clamp(roughnessFactor + ring * 0.26, 0.12, 1.0);
             }
           }`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           float dP1 = roadNoise(vRoadWorldPos.xz * 0.055);
           float dP2 = roadNoise(vRoadWorldPos.xz * 0.14 + vec2(13.7, 7.2));
           float dMask = smoothstep(0.56 - uWetness * 0.24, 0.72 - uWetness * 0.18, dP1 * 0.68 + dP2 * 0.32) * smoothstep(0.04, 0.35, uWetness);
           diffuseColor.rgb *= (1.0 - dMask * 0.26);`
        );
    };
  };

  // Master asphalt PBR material (1024px damp evening tarmac + subtle normalMap + wet puddle breakup)
  const asphaltMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: asphaltPBR.map,
    roughnessMap: asphaltPBR.roughnessMap,
    normalMap: asphaltPBR.normalMap,
    normalScale: new THREE.Vector2(0.14, 0.14),
    roughness: 0.94,
    metalness: 0.08,
    envMapIntensity: 0.72,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  applyRoadPuddleShader(asphaltMat);

  // Sidewalk concrete PBR material with normal-mapped expansion joints
  const sidewalkMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: sidewalkPBR.map,
    roughnessMap: sidewalkPBR.roughnessMap,
    normalMap: sidewalkPBR.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.88,
    metalness: 0.04,
  });

  const curbMat = new THREE.MeshStandardMaterial({ color: '#474e59', roughness: 0.82, metalness: 0.06 });
  const steelMat = new THREE.MeshStandardMaterial({ color: '#272f3b', roughness: 0.42, metalness: 0.78 });
  const darkMetalMat = new THREE.MeshStandardMaterial({ color: '#141920', roughness: 0.55, metalness: 0.68 });

  // Track per-segment road materials so dynamic weather smoothly drives dry ↔ soaked mirror sheen
  const roadMaterials: THREE.MeshStandardMaterial[] = [];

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
    const tN = asphaltPBR.normalMap.clone(); tN.repeat.set(1, repY); tN.needsUpdate = true;
    mat.map = tA;
    mat.roughnessMap = tR;
    mat.normalMap = tN;
    applyRoadPuddleShader(mat);
    roadMaterials.push(mat);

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

  // Crisp zebra crosswalks, stop bars & painted straight lane arrows at Downtown intersections
  const crosswalkMat = new THREE.MeshBasicMaterial({
    map: crosswalkTex,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const arrowMat = new THREE.MeshBasicMaterial({
    map: roadArrowTex,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const stopBarMat = new THREE.MeshBasicMaterial({ color: '#cbd5e1', transparent: true, opacity: 0.56, depthWrite: false });
  const cwGeo = new THREE.PlaneGeometry(32, 5.2);
  const arrowGeo = new THREE.PlaneGeometry(2.6, 5.6);
  const stopGeo = new THREE.PlaneGeometry(14.5, 0.75);
  [-420, -140, 0, 140, 420].forEach((z) => {
    [-19, 19].forEach((dz) => {
      const cw = new THREE.Mesh(cwGeo, crosswalkMat);
      cw.rotation.x = -Math.PI / 2;
      cw.position.set(0, 0.02, z + dz);
      group.add(cw);
    });
    // Painted stop bar + directional arrows in both lanes approaching intersection
    const barN = new THREE.Mesh(stopGeo, stopBarMat);
    barN.rotation.x = -Math.PI / 2;
    barN.position.set(8.2, 0.025, z + 24.5);
    group.add(barN);
    const barS = new THREE.Mesh(stopGeo, stopBarMat);
    barS.rotation.x = -Math.PI / 2;
    barS.position.set(-8.2, 0.025, z - 24.5);
    group.add(barS);

    [4.4, 11.4].forEach((lx) => {
      const arr = new THREE.Mesh(arrowGeo, arrowMat);
      arr.rotation.x = -Math.PI / 2;
      arr.position.set(lx, 0.026, z + 34);
      group.add(arr);
    });
    [-4.4, -11.4].forEach((lx) => {
      const arr = new THREE.Mesh(arrowGeo, arrowMat);
      arr.rotation.x = -Math.PI / 2;
      arr.rotation.z = Math.PI;
      arr.position.set(lx, 0.026, z - 34);
      group.add(arr);
    });
  });

  // Reflective Botts' dots / cat's-eye road studs glinting along Bayshore Blvd centerline & gutters
  const studPositions: Array<{ x: number; z: number; yellow: boolean }> = [];
  for (let z = -560; z <= 560; z += 14) {
    if (Math.abs(z) % 140 < 24) continue;
    studPositions.push({ x: 0, z, yellow: true });
    if (z % 28 === 0) {
      studPositions.push({ x: -8.1, z, yellow: false }, { x: 8.1, z, yellow: false });
    }
  }
  const studGeo = new THREE.BoxGeometry(0.18, 0.04, 0.24);
  const yellowStudMat = new THREE.MeshBasicMaterial({ color: '#ffd966', toneMapped: false });
  const whiteStudMat = new THREE.MeshBasicMaterial({ color: '#dce6f5' });
  const yStuds = studPositions.filter((s) => s.yellow);
  const wStuds = studPositions.filter((s) => !s.yellow);
  const yStudInst = new THREE.InstancedMesh(studGeo, yellowStudMat, yStuds.length);
  const wStudInst = new THREE.InstancedMesh(studGeo, whiteStudMat, wStuds.length);
  const studDummy = new THREE.Object3D();
  yStuds.forEach((s, i) => {
    studDummy.position.set(s.x, 0.02, s.z);
    studDummy.updateMatrix();
    yStudInst.setMatrixAt(i, studDummy.matrix);
  });
  wStuds.forEach((s, i) => {
    studDummy.position.set(s.x, 0.02, s.z);
    studDummy.updateMatrix();
    wStudInst.setMatrixAt(i, studDummy.matrix);
  });
  yStudInst.computeBoundingSphere();
  wStudInst.computeBoundingSphere();
  group.add(yStudInst, wStudInst);

  // Cast-iron manhole covers flush along boulevard curb lanes
  const mhMat = new THREE.MeshStandardMaterial({
    map: manholeTex,
    transparent: true,
    roughness: 0.56,
    metalness: 0.72,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const mhGeo = new THREE.PlaneGeometry(1.45, 1.45);
  for (let z = -460; z <= 460; z += 94) {
    [-12.8, 12.8].forEach((mx, mi) => {
      if ((Math.abs(z) + mi) % 2 === 1) return;
      const mh = new THREE.Mesh(mhGeo, mhMat);
      mh.rotation.x = -Math.PI / 2;
      mh.position.set(mx, 0.025, z + 11);
      group.add(mh);
    });
  }

  // --- Multi-tier Architectural Skyscrapers with Normal-Mapped Recessed Curtain Walls ---
  const buildingMats: THREE.MeshStandardMaterial[] = facadeSets.map(
    (set, idx) =>
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: set.map,
        emissive: 0xffffff,
        emissiveMap: set.emissiveMap,
        emissiveIntensity: idx === 0 ? 0.76 : 0.62,
        roughnessMap: set.roughnessMap,
        normalMap: set.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughness: 0.86,
        metalness: idx === 0 ? 0.36 : 0.16,
        envMapIntensity: idx === 0 ? 0.72 : 0.52,
      })
  );

  const penthouseMat = new THREE.MeshStandardMaterial({ color: '#181d25', roughness: 0.76, metalness: 0.25 });
  const lobbyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: lobbyPBR.map,
    emissive: 0xffffff,
    emissiveMap: lobbyPBR.emissiveMap,
    emissiveIntensity: 0.78,
    roughnessMap: lobbyPBR.roughnessMap,
    normalMap: lobbyPBR.normalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughness: 0.56,
    metalness: 0.24,
  });

  const archKit = createBuildingMaterialsKit(buildingMats.slice(0, 4), lobbyMat, maxAnisotropy);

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

    const faceX = Math.abs(b.x) < 110 ? (b.x > 0 ? -1 : 1) : 0;
    const faceZ = faceX === 0 && Math.abs(b.z) < 110 ? (b.z > 0 ? -1 : 1) : 0;
    const tower = buildArchitecturalBuilding(
      {
        x: b.x,
        z: b.z,
        w: b.w,
        d: b.d,
        h: b.h,
        archetype: i % 5,
        styleIdx: i % facadeSets.length,
        idx: i,
        faceRoadDirX: faceX,
        faceRoadDirZ: faceZ,
        rooftopSign: b.h > 88 && i % 7 === 0,
      },
      archKit
    );
    group.add(tower);
  }

  // --- Dense Sculpted Downtown Urban Infill Skyscrapers (creates a rich multi-archetype skyline canyon!) ---
  const infillCoords: Array<{ x: number; z: number; w: number; d: number; h: number; style: number; arch: number; fx?: number; fz?: number; sign?: boolean }> = [
    // Flanking central boulevard north of spawn (creates dramatic hero cityscape canyon framing!)
    { x: -62, z: -72, w: 38, d: 44, h: 102, style: 0, arch: 0, fx: 1, sign: true },
    { x: -104, z: -72, w: 30, d: 38, h: 68, style: 2, arch: 3 },
    { x: 62, z: -72, w: 38, d: 42, h: 118, style: 0, arch: 2, fx: -1, sign: true },
    { x: 104, z: -72, w: 30, d: 40, h: 74, style: 1, arch: 4 },
    // Flanking central boulevard around spawn (Title & Garage hero backdrop!)
    { x: -60, z: 72, w: 38, d: 44, h: 86, style: 1, arch: 1, fx: 1 },
    { x: -102, z: 72, w: 32, d: 38, h: 108, style: 0, arch: 0 },
    { x: 60, z: 72, w: 36, d: 44, h: 78, style: 2, arch: 3, fx: -1 },
    { x: 102, z: 72, w: 30, d: 38, h: 94, style: 0, arch: 4 },
    // Further north along boulevard
    { x: -62, z: -210, w: 36, d: 40, h: 124, style: 0, arch: 4, fx: 1, sign: true },
    { x: 62, z: -210, w: 36, d: 42, h: 92, style: 2, arch: 1, fx: -1 },
    { x: -62, z: -345, w: 38, d: 40, h: 98, style: 1, arch: 2, fx: 1 },
    { x: 62, z: -345, w: 36, d: 44, h: 132, style: 0, arch: 0, fx: -1, sign: true },
    // Further south along boulevard
    { x: -62, z: 210, w: 36, d: 42, h: 72, style: 2, arch: 3, fx: 1 },
    { x: 62, z: 210, w: 38, d: 40, h: 104, style: 0, arch: 1, fx: -1 },
    { x: -62, z: 345, w: 38, d: 44, h: 88, style: 1, arch: 4, fx: 1 },
    { x: 62, z: 345, w: 36, d: 42, h: 78, style: 3, arch: 2, fx: -1 },
    // Flanking cross avenue (East-West Downtown)
    { x: -206, z: -72, w: 42, d: 38, h: 82, style: 1, arch: 1, fz: 1 },
    { x: -206, z: 72, w: 42, d: 38, h: 96, style: 0, arch: 0, fz: -1 },
    { x: 206, z: -72, w: 40, d: 38, h: 112, style: 0, arch: 2, fz: 1 },
    { x: 206, z: 72, w: 40, d: 38, h: 76, style: 2, arch: 4, fz: -1 },
    { x: -346, z: -72, w: 42, d: 40, h: 86, style: 3, arch: 3, fz: 1 },
    { x: -346, z: 72, w: 42, d: 40, h: 70, style: 2, arch: 1, fz: -1 },
    { x: 346, z: -72, w: 42, d: 40, h: 102, style: 0, arch: 0, fz: 1 },
    { x: 346, z: 72, w: 42, d: 40, h: 84, style: 1, arch: 2, fz: -1 },
    // Outer mid-block backdrop towers
    { x: -208, z: -210, w: 42, d: 42, h: 118, style: 0, arch: 4 },
    { x: 208, z: -210, w: 42, d: 42, h: 102, style: 1, arch: 0 },
    { x: -208, z: 345, w: 42, d: 42, h: 94, style: 2, arch: 2 },
    { x: 208, z: 345, w: 42, d: 42, h: 108, style: 0, arch: 1 },
    { x: -348, z: -210, w: 40, d: 42, h: 74, style: 3, arch: 3 },
    { x: 348, z: 210, w: 40, d: 42, h: 88, style: 1, arch: 4 },
  ];
  infillCoords.forEach((b, idx) => {
    const tower = buildArchitecturalBuilding(
      {
        x: b.x,
        z: b.z,
        w: b.w,
        d: b.d,
        h: b.h,
        archetype: b.arch,
        styleIdx: b.style,
        idx: idx + 100,
        faceRoadDirX: b.fx,
        faceRoadDirZ: b.fz,
        rooftopSign: b.sign,
      },
      archKit
    );
    group.add(tower);
  });

  // --- Layered Coastal Mountain Ridge Ring & Distant Bayshore Cable-Stayed Suspension Bridge ---
  group.add(buildCoastalMountainRing());
  group.add(buildHorizonSuspensionBridge(steelMat));

  // --- Distant Metropolitan Skyline Silhouette Ring (stepped + chamfered silhouettes, never uniform boxes!) ---
  const skylineCount = 68;
  const skyGeo = new THREE.BoxGeometry(1, 1, 1);
  const skyChamferGeo = new THREE.CylinderGeometry(0.68, 0.72, 1, 6);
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
  const skyCapInst = new THREE.InstancedMesh(skyChamferGeo, skyMat, skylineCount);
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

    // Stepped upper crown cap breaking up boxy horizon outlines
    const capH = 20 + (i % 4) * 14;
    dummy.position.set(Math.cos(a) * rad, h + capH * 0.45 - 2, Math.sin(a) * rad);
    dummy.scale.set(w * 0.62, capH, d * 0.62);
    dummy.updateMatrix();
    skyCapInst.setMatrixAt(i, dummy.matrix);
  }
  skylineInst.computeBoundingSphere();
  skyCapInst.computeBoundingSphere();
  group.add(skylineInst, skyCapInst);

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

  const poleInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.1, 0.18, 9.2, 10), darkMetalMat, lampPositions.length);
  const footingInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.28, 0.34, 0.65, 8), curbMat, lampPositions.length);
  const armInst = new THREE.InstancedMesh(new THREE.BoxGeometry(2.8, 0.12, 0.16), darkMetalMat, lampPositions.length);
  const lampBulbMat = new THREE.MeshBasicMaterial({ color: '#ffe4a8', toneMapped: false });
  const bulbInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1.1, 0.16, 0.42), lampBulbMat, lampPositions.length);
  const lampPoolsMat = new THREE.MeshBasicMaterial({
    color: '#ffbe6b',
    map: lightPoolTex,
    transparent: true,
    opacity: 0.2,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const poolInst = new THREE.InstancedMesh(new THREE.PlaneGeometry(20, 20), lampPoolsMat, lampPositions.length);

  lampPositions.forEach((p, idx) => {
    const dirX = Math.cos(p.rotY);
    const dirZ = -Math.sin(p.rotY);
    dummy.position.set(p.x, 4.6, p.z);
    dummy.rotation.set(0, p.rotY, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poleInst.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(p.x, 0.34, p.z);
    dummy.updateMatrix();
    footingInst.setMatrixAt(idx, dummy.matrix);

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
  footingInst.computeBoundingSphere();
  armInst.computeBoundingSphere();
  bulbInst.computeBoundingSphere();
  poolInst.computeBoundingSphere();
  group.add(poleInst, footingInst, armInst, bulbInst, poolInst);

  // Soft warm atmospheric luminaire halo sprites around boulevard streetlamps
  const haloMat = new THREE.SpriteMaterial({
    map: lampHaloTex,
    color: '#ffcf88',
    transparent: true,
    opacity: 0.56,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  lampPositions.forEach((p) => {
    if (Math.abs(p.x) > 25 || Math.abs(p.z) > 460) return;
    const dirX = Math.cos(p.rotY);
    const dirZ = -Math.sin(p.rotY);
    const sp = new THREE.Sprite(haloMat);
    sp.position.set(p.x + dirX * 2.55, 9.15, p.z + dirZ * 2.55);
    sp.scale.set(5.4, 5.4, 1);
    group.add(sp);
  });

  // --- Graceful Coastal Bayshore Palms: Curved Tapered Ringed Trunks + 14 Sweeping Arching Feathery Fronds ---
  const palmPos: Array<{ x: number; z: number; scale: number; yaw: number; lean: number }> = [];
  for (let z = -660; z <= 660; z += 52) {
    if (Math.abs(z) % 140 < 26) continue;
    palmPos.push(
      { x: -21.2, z: z + 14, scale: 0.92 + (Math.abs(z) % 3) * 0.14, yaw: z * 0.17, lean: 1 },
      { x: 21.2, z: z - 8, scale: 0.9 + (Math.abs(z) % 4) * 0.12, yaw: -z * 0.13, lean: -1 }
    );
  }
  const palmCurve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.55, 6.4, 0.25),
    new THREE.Vector3(1.15, 11.8, 0.4)
  );
  const trunkGeo = new THREE.TubeGeometry(palmCurve, 10, 0.24, 7, false);
  // Taper trunk naturally wider at base, slender under crown
  const tPos = trunkGeo.attributes.position as THREE.BufferAttribute;
  for (let vi = 0; vi < tPos.count; vi++) {
    const vy = tPos.getY(vi);
    const frac = Math.min(1, Math.max(0, vy / 11.8));
    const center = palmCurve.getPoint(frac);
    const taper = 1.48 - frac * 0.68;
    tPos.setX(vi, center.x + (tPos.getX(vi) - center.x) * taper);
    tPos.setZ(vi, center.z + (tPos.getZ(vi) - center.z) * taper);
  }
  trunkGeo.computeVertexNormals();
  palmBarkTex.repeat.set(1, 3);
  const trunkMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: palmBarkTex,
    roughness: 0.92,
  });
  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, palmPos.length);

  // Bulbous green-brown crownshaft where fronds radiate outward
  const crownGeo = new THREE.SphereGeometry(0.42, 7, 6);
  crownGeo.scale(1, 1.45, 1);
  const crownMat = new THREE.MeshStandardMaterial({ color: '#454f2b', roughness: 0.88 });
  const crownInst = new THREE.InstancedMesh(crownGeo, crownMat, palmPos.length);

  // Long graceful sweeping palm frond: lifts gently upward then arches elegantly downward!
  const frondGeo = new THREE.PlaneGeometry(1.95, 7.2, 2, 9);
  const fPos = frondGeo.attributes.position as THREE.BufferAttribute;
  for (let vi = 0; vi < fPos.count; vi++) {
    const fx = fPos.getX(vi);
    const fy = fPos.getY(vi);
    const t = (fy + 3.6) / 7.2; // 0 stem base -> 1 frond tip
    // Outward along +Z, gentle arch UP peaking near t=0.35 then sweeping smoothly DOWN
    fPos.setZ(vi, t * 5.8);
    fPos.setY(vi, Math.sin(t * Math.PI * 0.82) * 1.45 - t * t * 2.15 - Math.abs(fx) * 0.14);
  }
  frondGeo.computeVertexNormals();
  const frondMat = new THREE.MeshStandardMaterial({
    map: palmFrondTex,
    alphaTest: 0.28,
    side: THREE.DoubleSide,
    roughness: 0.68,
    emissive: '#384b20',
    emissiveIntensity: 0.44,
  });
  const frondsPerPalm = 14;
  const frondInst = new THREE.InstancedMesh(frondGeo, frondMat, palmPos.length * frondsPerPalm);
  const crownTip = palmCurve.getPoint(1);
  let fIdx = 0;
  palmPos.forEach((p, idx) => {
    const sy = p.yaw;
    dummy.position.set(p.x, 0, p.z);
    dummy.rotation.set(0, sy, 0);
    dummy.scale.set(p.scale, p.scale, p.scale);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(idx, dummy.matrix);

    const cosY = Math.cos(sy);
    const sinY = Math.sin(sy);
    const topX = p.x + (crownTip.x * cosY + crownTip.z * sinY) * p.scale;
    const topY = crownTip.y * p.scale;
    const topZ = p.z + (-crownTip.x * sinY + crownTip.z * cosY) * p.scale;

    dummy.position.set(topX, topY - 0.15, topZ);
    dummy.rotation.set(0, sy, 0);
    dummy.updateMatrix();
    crownInst.setMatrixAt(idx, dummy.matrix);

    for (let f = 0; f < frondsPerPalm; f++) {
      const tier = f < 5 ? 0 : f < 10 ? 1 : 2;
      const pitch = tier === 0 ? -0.52 : tier === 1 ? -0.14 : 0.28;
      const az = sy + (f / frondsPerPalm) * Math.PI * 2 + tier * 0.22;
      const fScale = p.scale * (tier === 0 ? 0.84 : tier === 1 ? 1.04 : 0.94);
      dummy.position.set(topX, topY, topZ);
      dummy.rotation.set(pitch, az, Math.sin(idx + f) * 0.08);
      dummy.scale.set(fScale, fScale, fScale);
      dummy.updateMatrix();
      frondInst.setMatrixAt(fIdx++, dummy.matrix);
    }
  });
  trunkInst.computeBoundingSphere();
  crownInst.computeBoundingSphere();
  frondInst.computeBoundingSphere();
  group.add(trunkInst, crownInst, frondInst);

  // --- Grounded Urban Street Furniture: Synchronized Traffic Signal Gantries (Instanced Lenses) ---
  const signalRedColor = new THREE.Color('#ff2b45');
  const signalAmberColor = new THREE.Color('#f5b800');
  const signalGreenColor = new THREE.Color('#10b981');
  const signalOffColor = new THREE.Color('#1a1f28');
  const shelterGlassMat = new THREE.MeshPhysicalMaterial({ color: '#8ab4d6', transparent: true, opacity: 0.28, roughness: 0.1, metalness: 0.4, clearcoat: 1.0 });
  const soilMat = new THREE.MeshStandardMaterial({ color: '#1b1410', roughness: 0.96 });
  const shelterAdMat = new THREE.MeshBasicMaterial({ map: createBillboardTexture(0, maxAnisotropy), toneMapped: false });

  const signalZList = [-420, -140, 0, 140, 420];
  const signalMeta: Array<{ x: number; z: number; axis: 'ns' | 'ew'; baseX: number; baseZ: number }> = [];
  const sigBaseGeo = new THREE.CylinderGeometry(0.28, 0.34, 0.55, 8);
  const sigPostGeo = new THREE.CylinderGeometry(0.14, 0.2, 6.8, 10);
  const sigArmGeo = new THREE.BoxGeometry(9.2, 0.18, 0.18);
  const sigBoxGeo = new THREE.BoxGeometry(0.55, 1.55, 0.42);
  const sigLensGeo = new THREE.SphereGeometry(0.14, 8, 8);
  const sigLensMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const sigPoleCount = signalZList.length * 2;
  const sigLensInst = new THREE.InstancedMesh(sigLensGeo, sigLensMat, sigPoleCount * 6);
  let sigLensIdx = 0;

  signalZList.forEach((z) => {
    [-1, 1].forEach((side) => {
      const sg = new THREE.Group();
      const base = new THREE.Mesh(sigBaseGeo, curbMat);
      base.position.y = 0.28;
      sg.add(base);
      const post = new THREE.Mesh(sigPostGeo, darkMetalMat);
      post.position.y = 3.4;
      sg.add(post);
      const arm = new THREE.Mesh(sigArmGeo, darkMetalMat);
      arm.position.set(-side * 4.5, 6.55, 0);
      sg.add(arm);
      const box = new THREE.Mesh(sigBoxGeo, darkMetalMat);
      box.position.set(-side * 6.8, 6.3, 0);
      sg.add(box);
      const worldX = side * 18.6;
      const worldZ = z + side * 19.5;
      sg.position.set(worldX, 0, worldZ);
      group.add(sg);

      const lensX = worldX - side * 6.8;
      const yLevels = [6.76, 6.3, 5.84]; // red, amber, green
      for (const faceZ of [0.22, -0.22]) {
        for (let li = 0; li < 3; li++) {
          dummy.position.set(lensX, yLevels[li], worldZ + faceZ);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          sigLensInst.setMatrixAt(sigLensIdx, dummy.matrix);
          sigLensInst.setColorAt(sigLensIdx, signalOffColor);
          sigLensIdx++;
        }
      }
      signalMeta.push({ x: 0, z, axis: 'ns', baseX: lensX, baseZ: worldZ });
    });
  });
  sigLensInst.computeBoundingSphere();
  group.add(sigLensInst);

  let lastSignalBucket = -1;
  const updateTrafficSignals = (simTime: number) => {
    const bucket = Math.floor(simTime * 4);
    if (bucket === lastSignalBucket) return;
    lastSignalBucket = bucket;
    let cursor = 0;
    for (let i = 0; i < signalMeta.length; i++) {
      const m = signalMeta[i];
      const phase = getTrafficSignalState(simTime, m.x, m.z, m.axis);
      for (let f = 0; f < 2; f++) {
        sigLensInst.setColorAt(cursor++, phase === 'red' ? signalRedColor : signalOffColor);
        sigLensInst.setColorAt(cursor++, phase === 'amber' ? signalAmberColor : signalOffColor);
        sigLensInst.setColorAt(cursor++, phase === 'green' ? signalGreenColor : signalOffColor);
      }
    }
    if (sigLensInst.instanceColor) sigLensInst.instanceColor.needsUpdate = true;
  };
  updateTrafficSignals(0);

  // Beveled concrete curb planters with varied natural foliage clusters, uplight bollards, fire hydrants,
  // trash bins, ADA tactile intersection pads, sidewalk café umbrellas & illuminated bus shelters
  const planterGeo = new THREE.BoxGeometry(2.2, 0.56, 7.0);
  const planterCapGeo = new THREE.BoxGeometry(2.42, 0.1, 7.22);
  const soilGeo = new THREE.BoxGeometry(1.92, 0.08, 6.68);
  const bushGeo = new THREE.IcosahedronGeometry(0.68, 1);
  const bollardGeo = new THREE.CylinderGeometry(0.11, 0.13, 0.85, 10);
  const uplightGlowMat = new THREE.MeshBasicMaterial({ color: '#ffd98c', toneMapped: false });
  const hydrantMat = new THREE.MeshStandardMaterial({ color: '#b91c1c', roughness: 0.44, metalness: 0.42 });
  const woodBenchMat = new THREE.MeshStandardMaterial({ color: '#5c3c24', roughness: 0.85 });
  const umbrellaMat = new THREE.MeshStandardMaterial({ color: '#e2d9cb', roughness: 0.82, side: THREE.DoubleSide });
  const adaMat = new THREE.MeshStandardMaterial({ color: '#d4a308', roughness: 0.78 });
  const shrubVariants = [
    new THREE.MeshStandardMaterial({ color: '#6b8f5c', map: foliageTex, roughness: 0.88, emissive: '#172312', emissiveIntensity: 0.26 }),
    new THREE.MeshStandardMaterial({ color: '#809b60', map: foliageTex, roughness: 0.86, emissive: '#1c2612', emissiveIntensity: 0.26 }),
    new THREE.MeshStandardMaterial({ color: '#547858', map: foliageTex, roughness: 0.9, emissive: '#132016', emissiveIntensity: 0.24 }),
  ];

  // Yellow tactile ADA curb warning strips framing every downtown crosswalk apron
  [-420, -140, 0, 140, 420].forEach((z) => {
    [-19, 19].forEach((dz) => {
      [-16.4, 16.4].forEach((ax) => {
        const ada = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.06, 4.4), adaMat);
        ada.position.set(ax, 0.19, z + dz);
        group.add(ada);
      });
    });
  });

  for (let z = -340; z <= 340; z += 74) {
    if (Math.abs(z) % 140 < 28) continue;
    [-20.8, 20.8].forEach((px, si) => {
      const p = new THREE.Mesh(planterGeo, curbMat);
      p.position.set(px, 0.36, z);
      group.add(p);
      const pCap = new THREE.Mesh(planterCapGeo, steelMat);
      pCap.position.set(px, 0.64, z);
      group.add(pCap);
      const soil = new THREE.Mesh(soilGeo, soilMat);
      soil.position.set(px, 0.66, z);
      group.add(soil);

      // Irregular multi-scale layered organic bushes (zero uniform row of spheres!)
      for (let bi = 0; bi < 7; bi++) {
        const oz = -2.6 + (bi / 6) * 5.2 + Math.sin(bi * 2.1 + z) * 0.25;
        const ox = Math.cos(bi * 3.7 + z) * 0.38;
        const bScale = 0.68 + ((bi + Math.abs(z)) % 4) * 0.18;
        const b = new THREE.Mesh(bushGeo, shrubVariants[(bi + si) % shrubVariants.length]);
        b.scale.set(bScale * 1.15, bScale * (0.68 + (bi % 2) * 0.28), bScale * 1.1);
        b.rotation.set(bi * 0.7, bi * 1.3, 0);
        b.position.set(px + ox, 0.88 + bScale * 0.18, z + oz);
        group.add(b);
      }

      // Low warm architectural landscape bollard light flanking planter
      const bol = new THREE.Mesh(bollardGeo, darkMetalMat);
      bol.position.set(si === 0 ? -17.9 : 17.9, 0.52, z - 10);
      group.add(bol);
      const bolLens = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.12, 8), uplightGlowMat);
      bolLens.position.set(si === 0 ? -17.9 : 17.9, 0.86, z - 10);
      group.add(bolLens);

      // Occasional curbside fire hydrant or cylindrical steel trash receptacle
      if ((Math.abs(z) + si) % 3 === 0) {
        const hyd = new THREE.Group();
        const body = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 0.72, 8), hydrantMat);
        body.position.y = 0.36;
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.17, 8, 6), hydrantMat);
        cap.position.y = 0.72;
        const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.44, 6), hydrantMat);
        arm.rotation.z = Math.PI / 2;
        arm.position.y = 0.48;
        hyd.add(body, cap, arm);
        hyd.position.set(si === 0 ? -17.6 : 17.6, 0.14, z + 11);
        group.add(hyd);
      } else {
        const bin = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.25, 0.92, 10), darkMetalMat);
        bin.position.set(si === 0 ? -17.9 : 17.9, 0.58, z + 11);
        group.add(bin);
      }
    });

    if (Math.abs(z) % 148 < 40) {
      [-23.2, 23.2].forEach((bx) => {
        const sh = new THREE.Group();
        const roof = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.12, 5.6), darkMetalMat);
        roof.position.y = 2.68;
        roof.rotation.z = bx < 0 ? 0.06 : -0.06;
        sh.add(roof);
        const back = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.4, 5.2), shelterGlassMat);
        back.position.set(bx < 0 ? -1.08 : 1.08, 1.38, 0);
        sh.add(back);
        [-2.5, 2.5].forEach((pz) => {
          const st = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.65, 8), darkMetalMat);
          st.position.set(bx < 0 ? -1.08 : 1.08, 1.32, pz);
          sh.add(st);
        });
        const adBox = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.75, 1.15), darkMetalMat);
        adBox.position.set(0, 1.45, -2.55);
        sh.add(adBox);
        const adFace = new THREE.Mesh(new THREE.PlaneGeometry(1.02, 1.55), shelterAdMat);
        adFace.position.set(bx < 0 ? 0.11 : -0.11, 1.45, -2.55);
        adFace.rotation.y = bx < 0 ? Math.PI / 2 : -Math.PI / 2;
        sh.add(adFace);
        const bench = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.08, 3.6), woodBenchMat);
        bench.position.set(bx < 0 ? -0.58 : 0.58, 0.48, 0);
        sh.add(bench);
        sh.position.set(bx, 0.12, z + 18);
        group.add(sh);
      });
    } else if (Math.abs(z) < 220) {
      // Sidewalk outdoor café umbrellas & patio tables beside lit downtown storefronts
      [-23.6, 23.6].forEach((cx) => {
        const cafe = new THREE.Group();
        const tbl = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.68, 0.07, 10), woodBenchMat);
        tbl.position.y = 0.78;
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 2.45, 6), darkMetalMat);
        leg.position.y = 1.22;
        const umb = new THREE.Mesh(new THREE.ConeGeometry(1.65, 0.68, 8, 1, true), umbrellaMat);
        umb.position.y = 2.42;
        cafe.add(tbl, leg, umb);
        cafe.position.set(cx, 0.12, z - 16);
        group.add(cafe);
      });
    }
  }

  // Subtle floating golden twilight dust / coastal mist motes catching streetlamps along Bayshore Blvd
  const moteCount = 240;
  const motePos = new Float32Array(moteCount * 3);
  for (let i = 0; i < moteCount; i++) {
    motePos[i * 3] = (Math.sin(i * 12.9898) * 0.5) * 62;
    motePos[i * 3 + 1] = 1.2 + Math.abs(Math.sin(i * 78.233)) * 18;
    motePos[i * 3 + 2] = (Math.cos(i * 4.141) * 0.5) * 480;
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
  const moteMat = new THREE.PointsMaterial({
    color: '#ffdca8',
    map: lightPoolTex,
    size: 0.9,
    transparent: true,
    opacity: 0.3,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const mistPoints = new THREE.Points(moteGeo, moteMat);
  group.add(mistPoints);

  // Subtle glowing street vending kiosks along downtown sidewalks
  const kioskScreenMats: THREE.MeshStandardMaterial[] = [];
  const kioskColors = ['#38bdf8', '#f43f5e', '#10b981', '#f59e0b'];
  for (let z = -220; z <= 220; z += 92) {
    if (Math.abs(z) % 148 < 36) continue;
    const kx = z % 184 === 0 ? -24.2 : 24.2;
    const kGroup = new THREE.Group();
    const kBody = new THREE.Mesh(new THREE.BoxGeometry(1.15, 2.25, 0.92), darkMetalMat);
    kBody.position.y = 1.12;
    kGroup.add(kBody);
    const kCol = kioskColors[Math.abs(Math.floor(z / 92)) % kioskColors.length];
    const kMat = new THREE.MeshStandardMaterial({
      color: kCol,
      emissive: kCol,
      emissiveIntensity: 1.45,
      roughness: 0.2,
      toneMapped: false,
    });
    kioskScreenMats.push(kMat);
    const kScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 1.35), kMat);
    kScreen.position.set(kx < 0 ? 0.47 : -0.47, 1.32, 0);
    kScreen.rotation.y = kx < 0 ? Math.PI / 2 : -Math.PI / 2;
    kGroup.add(kScreen);
    kGroup.position.set(kx, 0.12, z + 6);
    group.add(kGroup);
  }

  // Curbside parked realistic SCULPTED sedans (zero stacked Lego boxes!)
  const parkedColors = ['#1f2937', '#334155', '#475569', '#0f172a', '#64748b', '#450a0a', '#172554'];
  let pc = 0;
  for (let z = -310; z <= 310; z += 56) {
    if (Math.abs(z) % 140 < 28 || Math.abs(z - 42) < 28) continue;
    [-14.8, 14.8].forEach((px) => {
      if ((pc++ % 3) === 1) return;
      const g = buildTrafficMesh(parkedColors[pc % parkedColors.length], false);
      g.position.set(px, 0, z);
      g.rotation.y = px > 0 ? 0 : Math.PI;
      group.add(g);
    });
  }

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

  // Active Event Checkpoint Arch + Tall Beacon Pillar (oriented perpendicular to race direction!)
  const checkpointArch = new THREE.Group();
  const cpMat = new THREE.MeshStandardMaterial({ color: '#f5d000', emissive: '#f5d000', emissiveIntensity: 2.2, transparent: true, opacity: 0.9, toneMapped: false });
  const cpPillarL = new THREE.Mesh(new THREE.BoxGeometry(0.95, 15, 0.95), cpMat);
  cpPillarL.position.set(-14, 7.5, 0);
  const cpPillarR = new THREE.Mesh(new THREE.BoxGeometry(0.95, 15, 0.95), cpMat);
  cpPillarR.position.set(14, 7.5, 0);
  const cpBar = new THREE.Mesh(new THREE.BoxGeometry(29, 1.25, 1.25), cpMat);
  cpBar.position.set(0, 14.5, 0);
  const cpRing = new THREE.Mesh(
    new THREE.RingGeometry(8.5, 12, 32),
    new THREE.MeshBasicMaterial({ color: '#00f0ff', side: THREE.DoubleSide, transparent: true, opacity: 0.55, depthWrite: false })
  );
  cpRing.rotation.x = -Math.PI / 2;
  cpRing.position.y = 0.08;
  const cpBeacon = new THREE.Mesh(
    new THREE.CylinderGeometry(0.8, 3.8, 120, 12, 1, true),
    new THREE.MeshBasicMaterial({ color: '#f5d000', transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false })
  );
  cpBeacon.position.y = 60;
  checkpointArch.add(cpPillarL, cpPillarR, cpBar, cpRing, cpBeacon);
  checkpointArch.visible = false;
  group.add(checkpointArch);

  // Secondary faded preview ring for the checkpoint AFTER next (helps read upcoming corners early!)
  const nextCheckpointRing = new THREE.Mesh(
    new THREE.RingGeometry(9, 12.5, 28),
    new THREE.MeshBasicMaterial({ color: '#00f0ff', side: THREE.DoubleSide, transparent: true, opacity: 0.25, depthWrite: false })
  );
  nextCheckpointRing.rotation.x = -Math.PI / 2;
  nextCheckpointRing.position.y = 0.07;
  nextCheckpointRing.visible = false;
  group.add(nextCheckpointRing);

  // Glowing 3D asphalt chevron route strip pool guiding players cleanly down every race course!
  const routeChevronPool = new THREE.Group();
  const chevShape = new THREE.Shape();
  chevShape.moveTo(0, 2.2);
  chevShape.lineTo(3.2, -1.6);
  chevShape.lineTo(1.7, -1.6);
  chevShape.lineTo(0, 0.55);
  chevShape.lineTo(-1.7, -1.6);
  chevShape.lineTo(-3.2, -1.6);
  chevShape.closePath();
  const chevGeo = new THREE.ShapeGeometry(chevShape);
  chevGeo.rotateX(-Math.PI / 2);
  for (let i = 0; i < 24; i++) {
    const chevMat = new THREE.MeshBasicMaterial({
      color: '#f5d000',
      transparent: true,
      opacity: 0.58,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const chev = new THREE.Mesh(chevGeo, chevMat);
    chev.visible = false;
    routeChevronPool.add(chev);
  }
  group.add(routeChevronPool);

  // Drag Race Christmas Tree Start Gantry
  const dragTreeGroup = new THREE.Group();
  const dtPost = new THREE.Mesh(new THREE.BoxGeometry(0.45, 5.2, 0.45), darkMetalMat);
  dtPost.position.y = 2.6;
  dragTreeGroup.add(dtPost);
  const dtHousing = new THREE.Mesh(new THREE.BoxGeometry(1.15, 3.4, 0.6), darkMetalMat);
  dtHousing.position.y = 3.2;
  dragTreeGroup.add(dtHousing);
  const dragTreeLights: THREE.MeshBasicMaterial[] = [];
  const lightCols = ['#ff2b45', '#f5b800', '#f5b800', '#10b981'];
  lightCols.forEach((col, li) => {
    const mat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.18, toneMapped: false });
    dragTreeLights.push(mat);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 10), mat);
    bulb.position.set(0, 4.3 - li * 0.72, 0.34);
    dragTreeGroup.add(bulb);
  });
  dragTreeGroup.visible = false;
  group.add(dragTreeGroup);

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
  const telegraphPool = new THREE.Group();
  group.add(spikePool, roadblockPool, telegraphPool);

  // Sweeping police helicopter spotlight beam & bright ground disc (Heat 5 escalation)
  const chopperSpotlight = new THREE.Group();
  const spotDisc = new THREE.Mesh(
    new THREE.CircleGeometry(11.5, 32),
    new THREE.MeshBasicMaterial({
      color: '#e6f4ff',
      map: lightPoolTex,
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  spotDisc.rotation.x = -Math.PI / 2;
  spotDisc.position.y = 0.09;
  const spotCone = new THREE.Mesh(
    new THREE.ConeGeometry(11.5, 62, 24, 1, true),
    new THREE.MeshBasicMaterial({
      color: '#d4ecff',
      transparent: true,
      opacity: 0.12,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  spotCone.position.y = 31;
  chopperSpotlight.add(spotDisc, spotCone);
  chopperSpotlight.visible = false;
  group.add(chopperSpotlight);

  const setTimeOfDay = (tod: TimeOfDay) => {
    const isDay = tod === 'day';
    const isBlackout = tod === 'blackout';
    const emInt = isDay ? 0.14 : isBlackout ? 0.45 : tod === 'night' ? 1.5 : 1.05;
    for (const m of buildingMats) {
      m.emissiveIntensity = emInt;
    }
    const kioskInt = isDay ? 0.28 : isBlackout ? 0.72 : tod === 'night' ? 1.85 : 1.35;
    for (const km of kioskScreenMats) {
      km.userData.baseEmissive = kioskInt;
      km.emissiveIntensity = kioskInt;
    }
    lobbyMat.emissiveIntensity = isDay ? 0.1 : isBlackout ? 0.3 : tod === 'night' ? 1.25 : 0.92;
    lampPoolsMat.opacity = isDay ? 0.0 : isBlackout ? 0.12 : tod === 'night' ? 0.26 : 0.17;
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
    mistPoints.position.y = Math.sin(time * 0.35) * 0.65;
    mistPoints.position.x = Math.sin(time * 0.18) * 1.4;
    // Gentle neon shimmer on street vending kiosks
    for (let i = 0; i < kioskScreenMats.length; i++) {
      const base = (kioskScreenMats[i].userData.baseEmissive as number | undefined) ?? 1.35;
      kioskScreenMats[i].emissiveIntensity = base * (0.9 + 0.14 * Math.sin(time * 2.2 + i * 1.7));
    }
  };

  let currentWetness = -1;
  const setWeatherWetness = (wetness: number) => {
    const w = Math.max(0, Math.min(1, wetness));
    roadWeatherUniforms.uWetness.value = w;
    if (Math.abs(w - currentWetness) < 0.015) return;
    currentWetness = w;
    // Base tarmac stays slightly matte so procedural puddle shader provides crisp specular contrast
    const rough = 1.02 - w * 0.24;
    const envInt = 0.34 + w * 0.48;
    const shade = 1.0 - w * 0.14;
    asphaltMat.roughness = rough;
    asphaltMat.envMapIntensity = envInt;
    asphaltMat.color.setRGB(shade, shade, shade);
    sidewalkMat.roughness = 0.96 - w * 0.24;
    sidewalkMat.envMapIntensity = 0.25 + w * 0.40;
    for (let i = 0; i < roadMaterials.length; i++) {
      const m = roadMaterials[i];
      m.roughness = rough;
      m.envMapIntensity = envInt;
      m.color.setRGB(shade, shade, shade);
    }
  };
  const updateWeatherUniforms = (simTime: number, rainDensity: number, wetness: number) => {
    roadWeatherUniforms.uRainTime.value = simTime;
    roadWeatherUniforms.uRainDensity.value = Math.max(0, Math.min(1, rainDensity));
    setWeatherWetness(wetness);
  };
  // --- Downtown Bayshore Tunnel Expressway (matches coverZone tunnel_downtown_main at x=0, z=-210, d=180) ---
  {
    const tunnelGroup = new THREE.Group();
    const wallMat = new THREE.MeshStandardMaterial({ color: '#1f242d', roughness: 0.85, metalness: 0.1 });
    const ceilingMat = new THREE.MeshStandardMaterial({ color: '#12161c', roughness: 0.92, metalness: 0.08 });
    const portalTrimMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.45, metalness: 0.55 });
    const sodiumMat = new THREE.MeshBasicMaterial({ color: '#ffcf6e', toneMapped: false });

    const roof = new THREE.Mesh(new THREE.BoxGeometry(36, 1.4, 180), ceilingMat);
    roof.position.set(0, 8.8, -210);
    roof.castShadow = true;
    roof.receiveShadow = true;
    tunnelGroup.add(roof);

    [-16.8, 16.8].forEach((wx) => {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(1.6, 8.8, 180), wallMat);
      wall.position.set(wx, 4.4, -210);
      tunnelGroup.add(wall);
    });

    // Portal frames at south (z=-120) and north (z=-300) mouths
    [-120, -300].forEach((pz) => {
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(38, 2.2, 2.2), portalTrimMat);
      lintel.position.set(0, 9.2, pz);
      tunnelGroup.add(lintel);
      const chevron = new THREE.Mesh(new THREE.BoxGeometry(24, 0.35, 0.3), sodiumMat);
      chevron.position.set(0, 8.15, pz + (pz === -120 ? 1.15 : -1.15));
      tunnelGroup.add(chevron);
    });

    // Overhead glowing sodium light strips every 18m down the tunnel deck
    const stripGeo = new THREE.BoxGeometry(0.45, 0.14, 7.5);
    for (let tz = -132; tz >= -288; tz -= 18) {
      [-7, 7].forEach((lx) => {
        const s = new THREE.Mesh(stripGeo, sodiumMat);
        s.position.set(lx, 8.0, tz);
        tunnelGroup.add(s);
      });
    }
    group.add(tunnelGroup);
  }

  setWeatherWetness(0.12);

  return {
    group,
    asphaltMat,
    buildingMats,
    lampPoolsMat,
    lampBulbMat,
    waterMat,
    smashMeshes,
    checkpointArch,
    nextCheckpointRing,
    routeChevronPool,
    dragTreeGroup,
    dragTreeLights,
    lockupMeshes,
    lockdownDome,
    spikePool,
    roadblockPool,
    telegraphPool,
    chopperSpotlight,
    setTimeOfDay,
    setWeatherWetness,
    updateWeatherUniforms,
    updateWater,
    updateTrafficSignals,
  };
}
