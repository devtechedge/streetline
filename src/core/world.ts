import {
  BuildingBox,
  CoverZone,
  DistrictDef,
  DistrictId,
  LockupVaultDef,
  RampDef,
  RoadSegment,
  SurfaceKind,
  TrackCourse,
  Vec2,
  WorldActivity,
} from './types';

export const WORLD_HALF_SIZE = 1200; // 2400m x 2400m seamless city

export interface SurfaceProfile {
  kind: SurfaceKind;
  gripMult: number;
  rollingResistance: number;
  lateralDamping: number;
  driftBonus: number;
  label: string;
}

export const SPATIAL_CELL_SIZE = 80;
export const TRAFFIC_SIGNAL_CYCLE_SEC = 18;
export type TrafficSignalPhase = 'green' | 'amber' | 'red';

export interface SpatialHashIndex {
  cellSize: number;
  buildings: Map<number, BuildingBox[]>;
  ramps: Map<number, RampDef[]>;
  elevatedRoads: Map<number, RoadSegment[]>;
}

function packCellKey(cx: number, cz: number): number {
  return (cx + 256) * 512 + (cz + 256);
}

function insertAabb<T>(
  map: Map<number, T[]>,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  item: T
): void {
  const x0 = Math.floor(minX / SPATIAL_CELL_SIZE);
  const x1 = Math.floor(maxX / SPATIAL_CELL_SIZE);
  const z0 = Math.floor(minZ / SPATIAL_CELL_SIZE);
  const z1 = Math.floor(maxZ / SPATIAL_CELL_SIZE);
  for (let cx = x0; cx <= x1; cx++) {
    for (let cz = z0; cz <= z1; cz++) {
      const key = packCellKey(cx, cz);
      let bucket = map.get(key);
      if (!bucket) {
        bucket = [];
        map.set(key, bucket);
      }
      bucket.push(item);
    }
  }
}

export function buildSpatialHashIndex(
  buildings: BuildingBox[],
  ramps: RampDef[],
  roads: RoadSegment[]
): SpatialHashIndex {
  const bMap = new Map<number, BuildingBox[]>();
  for (const b of buildings) {
    insertAabb(bMap, b.x - b.w * 0.5, b.x + b.w * 0.5, b.z - b.d * 0.5, b.z + b.d * 0.5, b);
  }
  const rMap = new Map<number, RampDef[]>();
  for (const r of ramps) {
    const ext = Math.max(r.width, r.length) * 0.6 + 2;
    insertAabb(rMap, r.x - ext, r.x + ext, r.z - ext, r.z + ext, r);
  }
  const erMap = new Map<number, RoadSegment[]>();
  for (const seg of roads) {
    if (seg.y1 === 0 && seg.y2 === 0) continue;
    const pad = seg.width * 0.6;
    insertAabb(
      erMap,
      Math.min(seg.x1, seg.x2) - pad,
      Math.max(seg.x1, seg.x2) + pad,
      Math.min(seg.z1, seg.z2) - pad,
      Math.max(seg.z1, seg.z2) + pad,
      seg
    );
  }
  return {
    cellSize: SPATIAL_CELL_SIZE,
    buildings: bMap,
    ramps: rMap,
    elevatedRoads: erMap,
  };
}

/**
 * Deterministic 60Hz-friendly traffic signal state for an intersection axis.
 * Guarantees NS and EW never show green simultaneously (includes all-red buffer).
 */
export function getTrafficSignalState(
  simTime: number,
  intersectionX: number,
  intersectionZ: number,
  axis: 'ns' | 'ew'
): TrafficSignalPhase {
  const ix = Math.round(intersectionX / 140);
  const iz = Math.round(intersectionZ / 140);
  const phaseOffset = (((ix * 3 + iz * 5) % 4) + 4) % 4;
  const t = (((simTime + phaseOffset * 2.5) % TRAFFIC_SIGNAL_CYCLE_SEC) + TRAFFIC_SIGNAL_CYCLE_SEC) % TRAFFIC_SIGNAL_CYCLE_SEC;
  // 0..6.5 NS green, 6.5..8.2 NS amber, 8.2..9.0 all red,
  // 9.0..15.5 EW green, 15.5..17.2 EW amber, 17.2..18.0 all red.
  if (axis === 'ns') {
    if (t < 6.5) return 'green';
    if (t < 8.2) return 'amber';
    return 'red';
  }
  if (t >= 9.0 && t < 15.5) return 'green';
  if (t >= 15.5 && t < 17.2) return 'amber';
  return 'red';
}

export interface BayshoreWorld {
  districts: DistrictDef[];
  roads: RoadSegment[];
  buildings: BuildingBox[];
  ramps: RampDef[];
  activities: WorldActivity[];
  lockups: LockupVaultDef[];
  coverZones: CoverZone[];
  courses: Record<string, TrackCourse>;
  extractionRoute: Vec2[];
  spatialIndex?: SpatialHashIndex;
}

export const DISTRICTS: DistrictDef[] = [
  { id: 'downtown', name: 'Downtown Neon Loop', centerX: 0, centerZ: 0, color: '#f5d000' },
  { id: 'highway', name: 'Elevated Highway Ring', centerX: 0, centerZ: -820, color: '#00f0ff' },
  { id: 'docks', name: 'Harbor Docks', centerX: 620, centerZ: 600, color: '#ff5f00' },
  { id: 'canals', name: 'Canal Bridges', centerX: 650, centerZ: -120, color: '#10b981' },
  { id: 'hills', name: 'Hillside Switchbacks', centerX: -660, centerZ: -520, color: '#ff2e93' },
];

export function getDistrictAt(x: number, z: number): DistrictDef {
  const distFromCenter = Math.hypot(x, z);
  if (distFromCenter > 730) return DISTRICTS[1]; // Elevated Highway Ring
  if (x > 300 && z > 250) return DISTRICTS[2]; // Harbor Docks
  if (x > 300 && z <= 250) return DISTRICTS[3]; // Canal Bridges
  if (x < -300 && z < -120) return DISTRICTS[4]; // Hillside Switchbacks
  return DISTRICTS[0]; // Downtown Neon Loop
}

/**
 * Deterministic procedural road surface grip, resistance, and foley profile
 * differentiated across Bayshore's 5 districts.
 */
export function getSurfaceProfileAt(x: number, z: number): SurfaceProfile {
  const district = getDistrictAt(x, z).id;
  const patchWave = Math.sin(x * 0.021) * Math.cos(z * 0.019);

  switch (district) {
    case 'highway':
      return {
        kind: 'tarmac',
        gripMult: 1.08,
        rollingResistance: 0.2,
        lateralDamping: 1.06,
        driftBonus: 0.94,
        label: 'High-Grip Tarmac',
      };
    case 'hills':
      return {
        kind: 'dust',
        gripMult: 0.85,
        rollingResistance: 0.27,
        lateralDamping: 0.84,
        driftBonus: 1.2,
        label: 'Dusty Switchback',
      };
    case 'canals':
      if (patchWave > 0.22) {
        return {
          kind: 'wet',
          gripMult: 0.81,
          rollingResistance: 0.23,
          lateralDamping: 0.82,
          driftBonus: 1.18,
          label: 'Damp Canal Slick',
        };
      }
      return {
        kind: 'cobble',
        gripMult: 0.89,
        rollingResistance: 0.24,
        lateralDamping: 0.9,
        driftBonus: 1.12,
        label: 'Canal Cobbles',
      };
    case 'docks':
      return {
        kind: patchWave > 0.35 ? 'wet' : 'concrete',
        gripMult: patchWave > 0.35 ? 0.87 : 0.96,
        rollingResistance: 0.25,
        lateralDamping: 0.95,
        driftBonus: 1.06,
        label: patchWave > 0.35 ? 'Harbor Spray' : 'Harbor Concrete',
      };
    case 'downtown':
    default: {
      // Crosswalk / painted damp patch variance on downtown avenues
      const nearCrosswalk =
        Math.abs((Math.abs(x) % 140) - 70) > 58 || Math.abs((Math.abs(z) % 140) - 70) > 58;
      if (patchWave > 0.32 || nearCrosswalk) {
        return {
          kind: 'wet',
          gripMult: nearCrosswalk ? 0.92 : 0.88,
          rollingResistance: 0.22,
          lateralDamping: 0.94,
          driftBonus: 1.08,
          label: nearCrosswalk ? 'Painted Crosswalk' : 'Wet Asphalt',
        };
      }
      return {
        kind: 'tarmac',
        gripMult: 1.02,
        rollingResistance: 0.22,
        lateralDamping: 1.02,
        driftBonus: 1.0,
        label: 'Urban Asphalt',
      };
    }
  }
}

function addLoopRoads(
  roads: RoadSegment[],
  pts: Array<{ x: number; z: number; y: number }>,
  width: number,
  prefix: string,
  district: DistrictId,
  isHighway = false,
  isBridge = false
): void {
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    roads.push({
      id: `${prefix}_${i}`,
      x1: a.x,
      z1: a.z,
      x2: b.x,
      z2: b.z,
      width,
      y1: a.y,
      y2: b.y,
      isHighway,
      isBridge,
      district,
    });
  }
}

export function createBayshoreWorld(): BayshoreWorld {
  const roads: RoadSegment[] = [];
  const buildings: BuildingBox[] = [];
  const coverZones: CoverZone[] = [];

  // 1. Downtown Neon Loop — interconnected wide avenue grid (every avenue >= 26m wide)
  const gridCoords = [-420, -140, 140, 420];
  let rid = 0;
  for (const gz of gridCoords) {
    roads.push({
      id: `dt_h_${rid++}`,
      x1: -620,
      z1: gz,
      x2: 620,
      z2: gz,
      width: 28,
      y1: 0,
      y2: 0,
      isHighway: false,
      isBridge: gz === -140 || gz === 140,
      district: 'downtown',
    });
  }
  for (const gx of gridCoords) {
    roads.push({
      id: `dt_v_${rid++}`,
      x1: gx,
      z1: -620,
      x2: gx,
      z2: 620,
      width: 28,
      y1: 0,
      y2: 0,
      isHighway: false,
      isBridge: false,
      district: gx === 420 ? 'canals' : 'downtown',
    });
  }

  // Central boulevard connecting north-south straight through x=0 (drag/spawn vista!)
  roads.push({
    id: 'dt_center_ns',
    x1: 0,
    z1: -860,
    x2: 0,
    z2: 860,
    width: 34,
    y1: 0,
    y2: 0,
    isHighway: false,
    isBridge: false,
    district: 'downtown',
  });
  roads.push({
    id: 'dt_center_ew',
    x1: -860,
    z1: 0,
    x2: 860,
    z2: 0,
    width: 30,
    y1: 0,
    y2: 0,
    isHighway: false,
    isBridge: true,
    district: 'canals',
  });

  // 2. Elevated Highway Ring — sweeping 20-segment continuous outer loop (radius ~860m)
  const hwyPts: Array<{ x: number; z: number; y: number }> = [];
  const segs = 20;
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const rx = 860;
    const rz = 860;
    // Smooth gentle elevation crest on the north and south arcs
    const y = Math.abs(Math.sin(a)) > 0.72 ? 5.5 : 0.2;
    hwyPts.push({ x: Math.cos(a) * rx, z: Math.sin(a) * rz, y });
  }
  addLoopRoads(roads, hwyPts, 34, 'hwy', 'highway', true, false);

  // Add overhead cover zones under north/south highway crests (blocks chopper spotlight!)
  coverZones.push(
    { id: 'cover_n', x: 0, z: -860, w: 320, d: 64, clearanceY: 6 },
    { id: 'cover_s', x: 0, z: 860, w: 320, d: 64, clearanceY: 6 },
    { id: 'cover_canal_e', x: 420, z: 0, w: 120, d: 44, clearanceY: 5 },
    { id: 'tunnel_downtown_main', x: 0, z: -210, w: 34, d: 180, clearanceY: 8.5 }
  );

  // 3. Harbor Docks loop (southeast plaza + container lanes)
  const dockLoop = [
    { x: 420, z: 420, y: 0 },
    { x: 760, z: 420, y: 0 },
    { x: 780, z: 720, y: 0 },
    { x: 420, z: 740, y: 0 },
  ];
  addLoopRoads(roads, dockLoop, 30, 'dock', 'docks', false, false);
  // Diagonal fast connector
  roads.push({
    id: 'dock_diag',
    x1: 420,
    z1: 420,
    x2: 780,
    z2: 720,
    width: 24,
    y1: 0,
    y2: 0,
    isHighway: false,
    isBridge: false,
    district: 'docks',
  });

  // 4. Canal Bridges twin connectors (east-northeast)
  roads.push(
    { id: 'canal_n', x1: 420, z1: -420, x2: 760, z2: -420, width: 26, y1: 0, y2: 1.5, isHighway: false, isBridge: true, district: 'canals' },
    { id: 'canal_s', x1: 420, z1: -140, x2: 760, z2: -140, width: 26, y1: 0, y2: 1.5, isHighway: false, isBridge: true, district: 'canals' },
    { id: 'canal_e', x1: 760, z1: -420, x2: 760, z2: 420, width: 26, y1: 0.5, y2: 0, isHighway: false, isBridge: false, district: 'canals' }
  );

  // 5. Hillside Switchbacks (northwest touge hairpins)
  const hillPts = [
    { x: -420, z: -420, y: 0 },
    { x: -640, z: -420, y: 3.5 },
    { x: -720, z: -560, y: 6.5 },
    { x: -560, z: -660, y: 8.0 },
    { x: -760, z: -720, y: 5.0 },
    { x: -620, z: -260, y: 2.0 },
    { x: -420, z: -140, y: 0 },
  ];
  addLoopRoads(roads, hillPts, 24, 'hill', 'hills', false, false);

  // Procedural deterministic building blocks nestled strictly INSIDE city blocks (never on roads!)
  // Clear of central drag boulevard (x=0, z=±860) and all grid roads (-420,-140,140,420)
  const blockCenters = [
    [-280, -280], [-280, -70], [-280, 70], [-280, 280],
    [-70, -280], [70, -280], [70, 280], [-70, 280],
    [280, -280], [280, -70], [280, 70], [280, 280],
    [590, -280], [590, 280],
  ];
  const palette = ['#19212e', '#1f2937', '#171c26', '#252b38', '#15202b'];
  const accents = ['#f5d000', '#00f0ff', '#ff2e93', '#ff5f00', '#10b981'];

  // Deterministic pseudo-random helper
  const hash = (n: number) => {
    const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
    return s - Math.floor(s);
  };

  let bid = 0;
  for (let i = 0; i < blockCenters.length; i++) {
    const [bx, bz] = blockCenters[i];
    // Place 2 sleek towers per block with clear margin from roads (half-width <= 42m)
    const subOffsets = [
      { ox: -22, oz: -22 },
      { ox: 22, oz: 22 },
    ];
    for (let j = 0; j < subOffsets.length; j++) {
      const seed = i * 17 + j * 31;
      const r1 = hash(seed);
      const r2 = hash(seed + 3);
      const r3 = hash(seed + 7);
      const w = 36 + r1 * 28;
      const d = 36 + r2 * 28;
      const h = 34 + r3 * 92;
      const x = bx + subOffsets[j].ox * (Math.abs(bx) > 100 ? 1.25 : 0.65);
      const z = bz + subOffsets[j].oz * (Math.abs(bz) > 100 ? 1.25 : 0.65);

      // Keep central drag avenue x in [-32, 32] completely open!
      if (Math.abs(x) < w * 0.5 + 30) continue;
      // Keep central cross avenue z in [-28, 28] completely open!
      if (Math.abs(z) < d * 0.5 + 28) continue;

      buildings.push({
        id: `bldg_${bid++}`,
        x,
        z,
        w,
        d,
        h,
        district: getDistrictAt(x, z).id,
        color: palette[(i + j) % palette.length],
        accentColor: accents[(i * 2 + j) % accents.length],
      });
    }
  }

  // Harbor Docks shipping container stacks (leaving wide stunt arena clear in center)
  const containerCoords = [
    { x: 520, z: 540, w: 18, d: 44, h: 12, color: '#b91c1c' },
    { x: 690, z: 500, w: 42, d: 16, h: 10, color: '#1d4ed8' },
    { x: 680, z: 640, w: 20, d: 38, h: 14, color: '#d97706' },
    { x: 540, z: 660, w: 34, d: 14, h: 9, color: '#0f766e' },
  ];
  containerCoords.forEach((c, idx) => {
    buildings.push({
      id: `cont_${idx}`,
      x: c.x,
      z: c.z,
      w: c.w,
      d: c.d,
      h: c.h,
      district: 'docks',
      color: c.color,
      accentColor: '#f5d000',
      isContainer: true,
    });
  });

  // 10 Big-Air Jump Ramps across all 5 districts
  const ramps: RampDef[] = [
    { id: 'ramp_dt_n', x: 0, z: -260, heading: 0, width: 12, length: 18, height: 3.6, district: 'downtown' },
    { id: 'ramp_dt_s', x: 0, z: 300, heading: Math.PI, width: 12, length: 18, height: 3.6, district: 'downtown' },
    { id: 'ramp_dt_spiral', x: -240, z: 120, heading: Math.PI * 0.5, width: 12, length: 18, height: 4.1, district: 'downtown' },
    { id: 'ramp_dock_1', x: 600, z: 580, heading: Math.PI * 0.5, width: 14, length: 20, height: 4.5, district: 'docks' },
    { id: 'ramp_dock_2', x: 600, z: 460, heading: -Math.PI * 0.5, width: 14, length: 18, height: 4.2, district: 'docks' },
    { id: 'ramp_dock_double', x: 740, z: 520, heading: 0, width: 14, length: 20, height: 4.8, district: 'docks' },
    { id: 'ramp_canal', x: 610, z: -140, heading: -Math.PI * 0.5, width: 12, length: 16, height: 3.4, district: 'canals' },
    { id: 'ramp_canal_draw', x: 460, z: -280, heading: 0, width: 12, length: 18, height: 3.9, district: 'canals' },
    { id: 'ramp_hwy', x: 860, z: 140, heading: 0, width: 14, length: 20, height: 4.0, district: 'highway' },
    { id: 'ramp_hills_crest', x: -620, z: -340, heading: Math.PI * 0.25, width: 12, length: 18, height: 4.1, district: 'hills' },
  ];

  // World activities: 4 Gas Stations, 2 Safehouses, 10 Speed Traps, 8 Drift Zones, 26 Smashable Billboards/Crates
  const activities: WorldActivity[] = [
    // 4 Gas Stations
    { id: 'gas_dt', kind: 'gasStation', x: 140, z: 220, radius: 18, heading: 0, district: 'downtown', label: 'Midtown Fuel & Repair' },
    { id: 'gas_hwy', kind: 'gasStation', x: -860, z: 180, radius: 18, heading: 0, district: 'highway', label: 'West Ring Service' },
    { id: 'gas_dock', kind: 'gasStation', x: 420, z: 580, radius: 18, heading: 0, district: 'docks', label: 'Pier 9 Repair Bay' },
    { id: 'gas_canal', kind: 'gasStation', x: 560, z: -420, radius: 18, heading: Math.PI * 0.5, district: 'canals', label: 'Canal Gas Plaza' },
    // 2 Safehouses
    { id: 'safe_dt', kind: 'safehouse', x: -140, z: 280, radius: 22, heading: 0, district: 'downtown', label: 'Downtown Loft Garage' },
    { id: 'safe_hills', kind: 'safehouse', x: -560, z: -420, radius: 22, heading: 0, district: 'hills', label: 'Touge Ridge Hideout' },
    // 10 Speed Traps
    { id: 'trap_1', kind: 'speedTrap', x: 0, z: -500, radius: 20, heading: 0, district: 'downtown', label: 'North Blvd Trap', targetSpeedMps: 56 },
    { id: 'trap_2', kind: 'speedTrap', x: 860, z: 0, radius: 22, heading: 0, district: 'highway', label: 'East Ring Trap', targetSpeedMps: 72 },
    { id: 'trap_3', kind: 'speedTrap', x: 0, z: 860, radius: 22, heading: Math.PI * 0.5, district: 'highway', label: 'South Viaduct Trap', targetSpeedMps: 70 },
    { id: 'trap_4', kind: 'speedTrap', x: 590, z: 420, radius: 20, heading: Math.PI * 0.5, district: 'docks', label: 'Dockside Sprint Trap', targetSpeedMps: 60 },
    { id: 'trap_5', kind: 'speedTrap', x: 590, z: 0, radius: 20, heading: Math.PI * 0.5, district: 'canals', label: 'Bridge Span Trap', targetSpeedMps: 64 },
    { id: 'trap_6', kind: 'speedTrap', x: -860, z: -120, radius: 22, heading: 0, district: 'highway', label: 'West Beltway Trap', targetSpeedMps: 74 },
    { id: 'trap_7', kind: 'speedTrap', x: 0, z: 160, radius: 20, heading: 0, district: 'downtown', label: 'Bayshore Straight Trap', targetSpeedMps: 54 },
    { id: 'trap_8', kind: 'speedTrap', x: -460, z: -640, radius: 20, heading: Math.PI * 0.5, district: 'hills', label: 'Ridge Line Trap', targetSpeedMps: 58 },
    { id: 'trap_9', kind: 'speedTrap', x: 320, z: -520, radius: 20, heading: Math.PI * 0.5, district: 'canals', label: 'Marina Causeway Trap', targetSpeedMps: 62 },
    { id: 'trap_10', kind: 'speedTrap', x: 760, z: 620, radius: 20, heading: 0, district: 'docks', label: 'Terminal Express Trap', targetSpeedMps: 65 },
    // 8 Drift Zones
    { id: 'drift_1', kind: 'driftZone', x: -140, z: -140, radius: 36, heading: 0, district: 'downtown', label: 'Neon Hairpin Zone', targetDriftScore: 2500 },
    { id: 'drift_2', kind: 'driftZone', x: -640, z: -520, radius: 42, heading: 0, district: 'hills', label: 'Switchback Touge Zone', targetDriftScore: 4000 },
    { id: 'drift_3', kind: 'driftZone', x: 600, z: 580, radius: 44, heading: 0, district: 'docks', label: 'Container Yard Slide', targetDriftScore: 3500 },
    { id: 'drift_4', kind: 'driftZone', x: 420, z: -280, radius: 38, heading: 0, district: 'canals', label: 'Canal Bend Drift', targetDriftScore: 3000 },
    { id: 'drift_5', kind: 'driftZone', x: 240, z: 240, radius: 38, heading: 0, district: 'downtown', label: 'Plaza Sweep Zone', targetDriftScore: 2800 },
    { id: 'drift_6', kind: 'driftZone', x: -520, z: -240, radius: 40, heading: 0, district: 'hills', label: 'Canyon Crest Slide', targetDriftScore: 3600 },
    { id: 'drift_7', kind: 'driftZone', x: -720, z: 320, radius: 42, heading: 0, district: 'highway', label: 'West Cloverleaf Drift', targetDriftScore: 3400 },
    { id: 'drift_8', kind: 'driftZone', x: 520, z: -560, radius: 38, heading: 0, district: 'canals', label: 'Lock Basin Bend', targetDriftScore: 3200 },
  ];

  // 26 Smashable Billboards / Street Barriers / Crates / Bollards
  const smashCoords: Array<{ x: number; z: number; kind: 'billboard' | 'crate'; district: DistrictId; label: string }> = [
    { x: 0, z: -180, kind: 'billboard', district: 'downtown', label: 'Overdrive Sign' },
    { x: 140, z: -60, kind: 'crate', district: 'downtown', label: 'Road Barrier' },
    { x: -140, z: 40, kind: 'crate', district: 'downtown', label: 'Street Barrels' },
    { x: 260, z: 140, kind: 'billboard', district: 'downtown', label: 'Neon Arch Sign' },
    { x: -260, z: -140, kind: 'crate', district: 'downtown', label: 'Utility Crates' },
    { x: 0, z: 220, kind: 'billboard', district: 'downtown', label: 'Grand Ad Board' },
    { x: 560, z: 490, kind: 'crate', district: 'docks', label: 'Cargo Pallets' },
    { x: 640, z: 550, kind: 'billboard', district: 'docks', label: 'Pier Gate Sign' },
    { x: 710, z: 600, kind: 'crate', district: 'docks', label: 'Fuel Drums' },
    { x: 480, z: 660, kind: 'crate', district: 'docks', label: 'Dock Barrier' },
    { x: 560, z: -140, kind: 'billboard', district: 'canals', label: 'Canal Banner' },
    { x: 760, z: -260, kind: 'crate', district: 'canals', label: 'Bridge Cones' },
    { x: -580, z: -460, kind: 'billboard', district: 'hills', label: 'Summit Sign' },
    { x: -690, z: -620, kind: 'crate', district: 'hills', label: 'Guard Drums' },
    { x: 180, z: -380, kind: 'billboard', district: 'downtown', label: 'Skyline Promo' },
    { x: -320, z: 260, kind: 'crate', district: 'downtown', label: 'Traffic Cones' },
    { x: 380, z: 60, kind: 'crate', district: 'downtown', label: 'Worksite Crates' },
    { x: 840, z: 220, kind: 'billboard', district: 'highway', label: 'Ringway Sign' },
    { x: -840, z: -240, kind: 'billboard', district: 'highway', label: 'Beltway Board' },
    { x: 0, z: -840, kind: 'crate', district: 'highway', label: 'Highway Barrels' },
    { x: 420, z: -580, kind: 'crate', district: 'canals', label: 'Canal Cones' },
    { x: 680, z: -340, kind: 'billboard', district: 'canals', label: 'Harbor Ad Tower' },
    { x: 520, z: 360, kind: 'crate', district: 'docks', label: 'Pier Bollards' },
    { x: 800, z: 480, kind: 'billboard', district: 'docks', label: 'Freight Sign' },
    { x: -480, z: -560, kind: 'crate', district: 'hills', label: 'Hairpin Cones' },
    { x: -740, z: -320, kind: 'billboard', district: 'hills', label: 'Vista Billboard' },
  ];
  smashCoords.forEach((s, i) => {
    activities.push({
      id: `smash_${i}`,
      kind: s.kind,
      x: s.x,
      z: s.z,
      radius: s.kind === 'billboard' ? 6.5 : 5.0,
      heading: i * 0.7,
      district: s.district,
      label: s.label,
      smashed: false,
    });
  });

  // 5 Lockdown Extraction Lockup Vaults (3 free bike-accessible, 2 locked cash-fee vaults)
  const lockups: LockupVaultDef[] = [
    {
      id: 'lockup_dt',
      name: 'Central Plaza Vault',
      x: -220,
      z: -220,
      radius: 16,
      district: 'downtown',
      hotRideId: 'phantom_x05',
      entryFee: 25000,
      bikeFreeEntry: true,
    },
    {
      id: 'lockup_docks',
      name: 'Pier 12 Container Vault',
      x: 640,
      z: 680,
      radius: 16,
      district: 'docks',
      hotRideId: 'corteza_v10',
      entryFee: 18000,
      bikeFreeEntry: true,
    },
    {
      id: 'lockup_hills',
      name: 'Ridge Summit Vault',
      x: -660,
      z: -620,
      radius: 16,
      district: 'hills',
      hotRideId: 'apex_r1000',
      entryFee: 15000,
      bikeFreeEntry: false,
    },
    {
      id: 'lockup_canals',
      name: 'Canal Gate Vault',
      x: 700,
      z: -280,
      radius: 16,
      district: 'canals',
      hotRideId: 'valkyrie_h1',
      entryFee: 30000,
      bikeFreeEntry: true,
    },
    {
      id: 'lockup_hwy',
      name: 'West Overpass Vault',
      x: -760,
      z: 360,
      radius: 16,
      district: 'highway',
      hotRideId: 'ironclad_v8',
      entryFee: 12000,
      bikeFreeEntry: false,
    },
  ];

  // Helper to sample exact points along the elevated highway ring (radius 860)
  const hwyPoint = (index: number): Vec2 => {
    const wrapped = ((index % segs) + segs) % segs;
    const a = (wrapped / segs) * Math.PI * 2;
    return { x: Math.round(Math.cos(a) * 860), z: Math.round(Math.sin(a) * 860) };
  };

  // Track Courses for all 7 playable modes
  const courses: Record<string, TrackCourse> = {
    street_circuit: {
      id: 'street_circuit',
      name: 'Neon Loop Circuit',
      mode: 'streetRace',
      district: 'downtown',
      laps: 2,
      isSprint: false,
      // Strictly axis-aligned along wide Downtown avenues (ZERO diagonals through towers!)
      waypoints: [
        { x: 0, z: 140 },
        { x: 0, z: -140 },
        { x: 0, z: -420 },
        { x: 420, z: -420 },
        { x: 420, z: 0 },
        { x: 420, z: 420 },
        { x: 0, z: 420 },
      ],
      buyIn: 0,
      rewardCash: 16000,
      rewardXp: 420,
      heatBonus: 1,
    },
    street_sprint: {
      id: 'street_sprint',
      name: 'Bayshore Ring Sprint',
      mode: 'streetRace',
      district: 'highway',
      laps: 1,
      isSprint: true,
      // Follows exact outer Elevated Highway Ring segments clockwise from North (index 15 -> 5)
      waypoints: [
        hwyPoint(15), // North crest (0, -860)
        hwyPoint(16),
        hwyPoint(17),
        hwyPoint(18),
        hwyPoint(19),
        hwyPoint(0),  // East (860, 0)
        hwyPoint(1),
        hwyPoint(2),
        hwyPoint(3),
        hwyPoint(4),
        hwyPoint(5),  // South crest (0, 860)
      ],
      buyIn: 0,
      rewardCash: 22000,
      rewardXp: 540,
      heatBonus: 1.5,
    },
    takeover_docks: {
      id: 'takeover_docks',
      name: 'Harbor Takeover Showdown',
      mode: 'takeover',
      district: 'docks',
      laps: 1,
      isSprint: false,
      waypoints: [
        { x: 420, z: 420 },
        { x: 760, z: 420 },
        { x: 780, z: 720 },
        { x: 420, z: 740 },
      ],
      buyIn: 0,
      rewardCash: 14000,
      rewardXp: 380,
      targetScore: 12000,
      heatBonus: 1,
    },
    drag_quarter: {
      id: 'drag_quarter',
      name: 'Quarter-Mile Drag Showdown',
      mode: 'dragRace',
      district: 'downtown',
      laps: 1,
      isSprint: true,
      waypoints: [
        { x: 0, z: 220 },
        { x: 0, z: -182 }, // 402m quarter mile
      ],
      buyIn: 0,
      rewardCash: 15000,
      rewardXp: 350,
      heatBonus: 0.8,
    },
    drag_half: {
      id: 'drag_half',
      name: 'Half-Mile Overdrive Drag',
      mode: 'dragRace',
      district: 'downtown',
      laps: 1,
      isSprint: true,
      waypoints: [
        { x: 0, z: 420 },
        { x: 0, z: -385 }, // 805m half mile
      ],
      buyIn: 0,
      rewardCash: 24000,
      rewardXp: 500,
      heatBonus: 1.2,
    },
    drift_hills: {
      id: 'drift_hills',
      name: 'Touge Drift Pro Cup',
      mode: 'driftPro',
      district: 'hills',
      laps: 1,
      isSprint: true,
      // Strictly follows the actual hillside switchback loop road!
      waypoints: [
        { x: -420, z: -420 },
        { x: -640, z: -420 },
        { x: -720, z: -560 },
        { x: -560, z: -660 },
        { x: -760, z: -720 },
        { x: -620, z: -260 },
        { x: -420, z: -140 },
      ],
      buyIn: 0,
      rewardCash: 18500,
      rewardXp: 460,
      targetScore: 18000,
      heatBonus: 0.9,
    },
    linkup_chaos: {
      id: 'linkup_chaos',
      name: 'Bayshore Linkup Riot',
      mode: 'linkup',
      district: 'docks',
      laps: 1,
      isSprint: false,
      waypoints: [
        { x: 600, z: 580 },
        { x: 420, z: 420 },
        { x: 760, z: 720 },
      ],
      buyIn: 0,
      rewardCash: 28000,
      rewardXp: 680,
      heatBonus: 2.5,
    },
    hot_pursuit: {
      id: 'hot_pursuit',
      name: 'Coastal Interceptor Run',
      mode: 'hotPursuit',
      district: 'highway',
      laps: 1,
      isSprint: true,
      // Exact Elevated Highway Ring waypoints from North through East & South to West
      waypoints: [
        hwyPoint(15),
        hwyPoint(16),
        hwyPoint(17),
        hwyPoint(18),
        hwyPoint(19),
        hwyPoint(0),
        hwyPoint(1),
        hwyPoint(2),
        hwyPoint(3),
        hwyPoint(4),
        hwyPoint(5),
        hwyPoint(6),
        hwyPoint(7),
      ],
      buyIn: 0,
      rewardCash: 25000,
      rewardXp: 600,
      heatBonus: 2.0,
    },
  };

  // Live Extraction Truck continuous route around Bayshore
  const extractionRoute: Vec2[] = [
    { x: -420, z: -420 },
    { x: 0, z: -420 },
    { x: 420, z: -420 },
    { x: 420, z: 0 },
    { x: 420, z: 420 },
    { x: 0, z: 420 },
    { x: -420, z: 420 },
    { x: -420, z: 0 },
  ];

  const spatialIndex = buildSpatialHashIndex(buildings, ramps, roads);

  return {
    districts: DISTRICTS,
    roads,
    buildings,
    ramps,
    activities,
    lockups,
    coverZones,
    courses,
    extractionRoute,
    spatialIndex,
  };
}

export function queryGroundHeight(world: BayshoreWorld, x: number, z: number): { y: number; onRamp: RampDef | null } {
  let maxY = 0;
  let onRamp: RampDef | null = null;

  const idx = world.spatialIndex;
  const cx = Math.floor(x / (idx?.cellSize ?? SPATIAL_CELL_SIZE));
  const cz = Math.floor(z / (idx?.cellSize ?? SPATIAL_CELL_SIZE));
  const key = packCellKey(cx, cz);

  // Check ramps first (exact rotated box ramp surface)
  const rampCandidates = idx ? (idx.ramps.get(key) ?? []) : world.ramps;
  for (let i = 0; i < rampCandidates.length; i++) {
    const r = rampCandidates[i];
    const fx = -Math.sin(r.heading);
    const fz = -Math.cos(r.heading);
    const rx = Math.cos(r.heading);
    const rz = -Math.sin(r.heading);
    const dx = x - r.x;
    const dz = z - r.z;
    const along = dx * fx + dz * fz;
    const across = dx * rx + dz * rz;
    if (Math.abs(across) <= r.width * 0.5 && along >= -r.length * 0.5 && along <= r.length * 0.5) {
      const t = (along + r.length * 0.5) / r.length; // 0 bottom -> 1 lip
      const ry = t * r.height;
      if (ry >= maxY) {
        maxY = ry;
        onRamp = r;
      }
    }
  }

  // Gentle elevation check along highway/hillside road segments
  const roadCandidates = idx ? (idx.elevatedRoads.get(key) ?? []) : world.roads;
  for (let i = 0; i < roadCandidates.length; i++) {
    const seg = roadCandidates[i];
    if (seg.y1 === 0 && seg.y2 === 0) continue;
    const dx = seg.x2 - seg.x1;
    const dz = seg.z2 - seg.z1;
    const lenSq = dx * dx + dz * dz;
    if (lenSq < 1) continue;
    const t = Math.max(0, Math.min(1, ((x - seg.x1) * dx + (z - seg.z1) * dz) / lenSq));
    const px = seg.x1 + dx * t;
    const pz = seg.z1 + dz * t;
    const dist = Math.hypot(x - px, z - pz);
    if (dist <= seg.width * 0.55) {
      const sy = seg.y1 + (seg.y2 - seg.y1) * t;
      if (sy > maxY) maxY = sy;
    }
  }

  return { y: maxY, onRamp };
}

export function isPointUnderCover(world: BayshoreWorld, x: number, z: number, y: number): boolean {
  for (const c of world.coverZones) {
    if (y > c.clearanceY) continue;
    if (Math.abs(x - c.x) <= c.w * 0.5 && Math.abs(z - c.z) <= c.d * 0.5) {
      return true;
    }
  }
  return false;
}

export function isPointInTunnel(world: BayshoreWorld, x: number, z: number, y: number): boolean {
  for (const c of world.coverZones) {
    if (!c.id.startsWith('tunnel_') || y > c.clearanceY) continue;
    if (Math.abs(x - c.x) <= c.w * 0.5 && Math.abs(z - c.z) <= c.d * 0.5) {
      return true;
    }
  }
  return false;
}

export function isPointOnOncomingLane(world: BayshoreWorld, x: number, z: number, heading: number): boolean {
  const fx = -Math.sin(heading);
  const fz = -Math.cos(heading);
  for (const seg of world.roads) {
    const dx = seg.x2 - seg.x1;
    const dz = seg.z2 - seg.z1;
    const len = Math.hypot(dx, dz);
    if (len < 1) continue;
    const nx = dx / len;
    const nz = dz / len;
    const t = ((x - seg.x1) * dx + (z - seg.z1) * dz) / (len * len);
    if (t < 0 || t > 1) continue;
    const px = seg.x1 + dx * t;
    const pz = seg.z1 + dz * t;
    // Signed lateral offset from centerline (right side = positive)
    const rightX = nz;
    const rightZ = -nx;
    const lat = (x - px) * rightX + (z - pz) * rightZ;
    if (Math.abs(lat) > seg.width * 0.48 || Math.abs(lat) < 2.2) continue;
    const alongDir = fx * nx + fz * nz;
    // Driving forward along +seg should keep right (lat > 0); left side (lat < 0) is oncoming
    if ((alongDir > 0.6 && lat < -2.2) || (alongDir < -0.6 && lat > 2.2)) {
      return true;
    }
  }
  return false;
}

export interface WallCollisionResult {
  collided: boolean;
  nx: number;
  nz: number;
  penetration: number;
}

export function resolveBuildingCollision(
  world: BayshoreWorld,
  x: number,
  z: number,
  radius: number
): WallCollisionResult {
  let maxPen = 0;
  let bestNx = 0;
  let bestNz = 0;

  // World perimeter boundary (keeps player inside bayshore coastal ring)
  const limit = WORLD_HALF_SIZE - 45;
  if (x > limit) {
    const p = x - limit;
    if (p > maxPen) { maxPen = p; bestNx = -1; bestNz = 0; }
  } else if (x < -limit) {
    const p = -limit - x;
    if (p > maxPen) { maxPen = p; bestNx = 1; bestNz = 0; }
  }
  if (z > limit) {
    const p = z - limit;
    if (p > maxPen) { maxPen = p; bestNx = 0; bestNz = -1; }
  } else if (z < -limit) {
    const p = -limit - z;
    if (p > maxPen) { maxPen = p; bestNx = 0; bestNz = 1; }
  }

  const checkBuilding = (b: BuildingBox) => {
    const minX = b.x - b.w * 0.5;
    const maxX = b.x + b.w * 0.5;
    const minZ = b.z - b.d * 0.5;
    const maxZ = b.z + b.d * 0.5;

    const closestX = Math.max(minX, Math.min(maxX, x));
    const closestZ = Math.max(minZ, Math.min(maxZ, z));
    const dx = x - closestX;
    const dz = z - closestZ;
    const distSq = dx * dx + dz * dz;

    if (distSq < radius * radius) {
      if (distSq > 0.0001) {
        const dist = Math.sqrt(distSq);
        const pen = radius - dist;
        if (pen > maxPen) {
          maxPen = pen;
          bestNx = dx / dist;
          bestNz = dz / dist;
        }
      } else {
        // Inside AABB fallback: push along nearest face
        const dL = x - minX;
        const dR = maxX - x;
        const dT = z - minZ;
        const dB = maxZ - z;
        const m = Math.min(dL, dR, dT, dB);
        const pen = radius + m;
        if (pen > maxPen) {
          maxPen = pen;
          if (m === dL) { bestNx = -1; bestNz = 0; }
          else if (m === dR) { bestNx = 1; bestNz = 0; }
          else if (m === dT) { bestNx = 0; bestNz = -1; }
          else { bestNx = 0; bestNz = 1; }
        }
      }
    }
  };

  const idx = world.spatialIndex;
  if (idx) {
    const cs = idx.cellSize;
    const x0 = Math.floor((x - radius) / cs);
    const x1 = Math.floor((x + radius) / cs);
    const z0 = Math.floor((z - radius) / cs);
    const z1 = Math.floor((z + radius) / cs);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const bucket = idx.buildings.get(packCellKey(cx, cz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          checkBuilding(bucket[i]);
        }
      }
    }
  } else {
    for (let i = 0; i < world.buildings.length; i++) {
      checkBuilding(world.buildings[i]);
    }
  }

  return {
    collided: maxPen > 0,
    nx: bestNx,
    nz: bestNz,
    penetration: maxPen,
  };
}

/**
 * Computes 0..3 star rating for Speed Trap and Drift Zone challenges.
 */
export function computeActivityStars(activity: WorldActivity, score: number): 0 | 1 | 2 | 3 {
  const target = activity.kind === 'speedTrap' ? (activity.targetSpeedMps ?? 56) : (activity.targetDriftScore ?? 2500);
  if (score >= target * 1.15) return 3;
  if (score >= target * 0.9) return 2;
  if (score >= target * 0.65) return 1;
  return 0;
}

