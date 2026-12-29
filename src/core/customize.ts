import {
  BurstChimePack,
  ExhaustTune,
  PaintFinish,
  TireCompound,
  UpgradeLevels,
  VehicleCustomization,
  VehicleSpec,
  VehicleTier,
  VfxTagPreset,
  WrapLayer,
} from './types';

export const VEHICLE_CATALOG: VehicleSpec[] = [
  {
    id: 'solara_sc',
    name: 'Solara SC-200',
    brand: 'Kuroda',
    archetype: 'coupe',
    basePrice: 0,
    isBike: false,
    isHotRide: false,
    isCopSpec: false,
    drivetrain: 'RWD',
    topSpeedMps: 68,
    accel: 17.5,
    brake: 28,
    handling: 0.72,
    grip: 0.74,
    driftFactor: 0.62,
    mass: 1280,
    length: 4.35,
    width: 1.92,
    height: 1.28,
    wheelbase: 2.65,
    wheelRadius: 0.34,
    maxHp: 100,
    defaultColor: '#b91c2c',
    defaultAccent: '#1e242e',
    description: 'Balanced starter street coupe built to slide tight coastal avenues.',
  },
  {
    id: 'volta_hatch',
    name: 'Volta RS-3',
    brand: 'Bravado',
    archetype: 'hatch',
    basePrice: 18000,
    isBike: false,
    isHotRide: false,
    isCopSpec: false,
    drivetrain: 'FWD',
    topSpeedMps: 66,
    accel: 18.8,
    brake: 30,
    handling: 0.84,
    grip: 0.86,
    driftFactor: 0.45,
    mass: 1120,
    length: 4.05,
    width: 1.88,
    height: 1.38,
    wheelbase: 2.52,
    wheelRadius: 0.33,
    maxHp: 95,
    defaultColor: '#00d9f5',
    defaultAccent: '#ffffff',
    description: 'Nimble hot hatch with razor-sharp city turn-in and strong corner exit.',
  },
  {
    id: 'tundra_wr',
    name: 'Kestrel WR-4',
    brand: 'Arden',
    archetype: 'rally',
    basePrice: 36000,
    isBike: false,
    isHotRide: false,
    isCopSpec: false,
    drivetrain: 'AWD',
    topSpeedMps: 74,
    accel: 22.0,
    brake: 31,
    handling: 0.82,
    grip: 0.9,
    driftFactor: 0.56,
    mass: 1380,
    length: 4.45,
    width: 1.96,
    height: 1.4,
    wheelbase: 2.68,
    wheelRadius: 0.36,
    maxHp: 115,
    defaultColor: '#2563eb',
    defaultAccent: '#facc15',
    description: 'All-wheel-drive rally sedan that launches brutally off every line.',
  },
  {
    id: 'ironclad_v8',
    name: 'Ironclad GT-8',
    brand: 'Caldera',
    archetype: 'muscle',
    basePrice: 48000,
    isBike: false,
    isHotRide: false,
    isCopSpec: false,
    drivetrain: 'RWD',
    topSpeedMps: 79,
    accel: 23.5,
    brake: 26,
    handling: 0.62,
    grip: 0.64,
    driftFactor: 0.82,
    mass: 1620,
    length: 4.75,
    width: 2.04,
    height: 1.32,
    wheelbase: 2.82,
    wheelRadius: 0.38,
    maxHp: 135,
    defaultColor: '#dc2626',
    defaultAccent: '#f4f4f5',
    description: 'Heavy V8 muscle monster built for quarter-mile launches and brute rams.',
  },
  {
    id: 'ronin_drift',
    name: 'Ronin ZR-7',
    brand: 'Tatsumi',
    archetype: 'jdm',
    basePrice: 54000,
    isBike: false,
    isHotRide: false,
    isCopSpec: false,
    drivetrain: 'RWD',
    topSpeedMps: 78,
    accel: 21.8,
    brake: 29,
    handling: 0.86,
    grip: 0.72,
    driftFactor: 0.96,
    mass: 1240,
    length: 4.42,
    width: 1.98,
    height: 1.24,
    wheelbase: 2.66,
    wheelRadius: 0.34,
    maxHp: 100,
    defaultColor: '#ff2e93',
    defaultAccent: '#00f0ff',
    description: 'Drift Pro specialist tuned for sweeping angles and huge Burst chains.',
  },
  {
    id: 'vanguard_p7',
    name: 'Vanguard P7 Interceptor',
    brand: 'BPD',
    archetype: 'interceptor',
    basePrice: 68000,
    isBike: false,
    isHotRide: false,
    isCopSpec: true,
    drivetrain: 'AWD',
    topSpeedMps: 84,
    accel: 24.5,
    brake: 33,
    handling: 0.78,
    grip: 0.85,
    driftFactor: 0.58,
    mass: 1850,
    length: 4.82,
    width: 2.06,
    height: 1.46,
    wheelbase: 2.9,
    wheelRadius: 0.39,
    maxHp: 165,
    defaultColor: '#111827',
    defaultAccent: '#f8fafc',
    description: 'Armored Bayshore interceptor equipped with reinforced pursuit bumpers.',
  },
  {
    id: 'corteza_v10',
    name: 'Corteza V10',
    brand: 'Velluto',
    archetype: 'supercar',
    basePrice: 125000,
    isBike: false,
    isHotRide: true,
    isCopSpec: false,
    drivetrain: 'AWD',
    topSpeedMps: 94,
    accel: 28.5,
    brake: 38,
    handling: 0.91,
    grip: 0.92,
    driftFactor: 0.64,
    mass: 1360,
    length: 4.58,
    width: 2.08,
    height: 1.16,
    wheelbase: 2.7,
    wheelRadius: 0.36,
    maxHp: 110,
    defaultColor: '#ff5f00',
    defaultAccent: '#14171d',
    description: 'Mid-engine V10 razorblade engineered for highway rings and night chases.',
  },
  {
    id: 'valkyrie_h1',
    name: 'Stratos H1',
    brand: 'Nordkapp',
    archetype: 'hypercar',
    basePrice: 240000,
    isBike: false,
    isHotRide: true,
    isCopSpec: false,
    drivetrain: 'AWD',
    topSpeedMps: 108,
    accel: 33.5,
    brake: 42,
    handling: 0.96,
    grip: 0.96,
    driftFactor: 0.58,
    mass: 1290,
    length: 4.68,
    width: 2.12,
    height: 1.12,
    wheelbase: 2.76,
    wheelRadius: 0.37,
    maxHp: 115,
    defaultColor: '#e2e8f0',
    defaultAccent: '#00f0ff',
    description: 'Twin-turbo hypercar prototype that shatters 240 MPH with ease.',
  },
  {
    id: 'phantom_x05',
    name: 'Phantom X-05',
    brand: 'Rheinwerk',
    archetype: 'hero',
    basePrice: 195000,
    isBike: false,
    isHotRide: true,
    isCopSpec: false,
    drivetrain: 'RWD',
    topSpeedMps: 102,
    accel: 31.0,
    brake: 40,
    handling: 0.95,
    grip: 0.9,
    driftFactor: 0.85,
    mass: 1320,
    length: 4.62,
    width: 2.1,
    height: 1.22,
    wheelbase: 2.72,
    wheelRadius: 0.36,
    maxHp: 135,
    defaultColor: '#e5e7eb',
    defaultAccent: '#0066ff',
    description: 'Tribute hero widebody coupe with twin racing stripes and side exhausts.',
  },
  {
    id: 'apex_r1000',
    name: 'Apex-R1000',
    brand: 'Kuroda Moto',
    archetype: 'bike',
    basePrice: 95000,
    isBike: true,
    isHotRide: true,
    isCopSpec: false,
    drivetrain: 'RWD',
    topSpeedMps: 98,
    accel: 35.0,
    brake: 36,
    handling: 0.98,
    grip: 0.88,
    driftFactor: 0.5,
    mass: 310,
    length: 2.15,
    width: 0.86,
    height: 1.18,
    wheelbase: 1.44,
    wheelRadius: 0.31,
    maxHp: 85,
    defaultColor: '#10b981',
    defaultAccent: '#f5d000',
    description: 'Leaning superbike with Lockdown EMP resistance and free Lockup vault entry.',
  },
];

export const UPGRADE_COSTS = [0, 6000, 14000, 28000, 52000];
export const TIRE_COSTS: Record<TireCompound, number> = {
  street: 0,
  grip: 12000,
  driftPro: 15000,
};

export function getVehicleSpec(id: string): VehicleSpec {
  return VEHICLE_CATALOG.find((v) => v.id === id) ?? VEHICLE_CATALOG[0];
}

export function createDefaultCustomization(spec: VehicleSpec): VehicleCustomization {
  const heroWraps: WrapLayer[] =
    spec.id === 'phantom_x05'
      ? [
          { id: 'hero-stripe-l', shape: 'stripe', x: 0.38, y: 0.5, scale: 0.95, rotation: 0, color: '#0066ff', opacity: 0.95 },
          { id: 'hero-stripe-r', shape: 'stripe', x: 0.62, y: 0.5, scale: 0.95, rotation: 0, color: '#0066ff', opacity: 0.95 },
          { id: 'hero-slash', shape: 'slash', x: 0.5, y: 0.28, scale: 0.7, rotation: -18, color: '#111827', opacity: 0.9 },
        ]
      : spec.id === 'ronin_drift'
        ? [
            { id: 'jdm-bolt', shape: 'bolt', x: 0.5, y: 0.52, scale: 0.8, rotation: -12, color: '#00f0ff', opacity: 0.92 },
            { id: 'jdm-chev', shape: 'chevron', x: 0.5, y: 0.2, scale: 0.65, rotation: 0, color: '#f5d000', opacity: 0.9 },
          ]
        : [
            { id: 'default-stripe', shape: 'stripe', x: 0.5, y: 0.5, scale: 0.8, rotation: 0, color: spec.defaultAccent, opacity: 0.85 },
          ];

  return {
    primaryColor: spec.defaultColor,
    secondaryColor: '#12161d',
    accentColor: spec.defaultAccent,
    finish: spec.id === 'phantom_x05' || spec.id === 'solara_sc' ? 'pearl' : 'gloss',
    bodyKit: spec.archetype === 'hero' || spec.archetype === 'jdm' ? 'widebody' : spec.id === 'solara_sc' ? 'street' : 'stock',
    spoiler: spec.isBike ? 'none' : spec.archetype === 'hero' || spec.archetype === 'jdm' ? 'gt' : spec.archetype === 'supercar' || spec.archetype === 'hypercar' ? 'swan' : 'gt',
    rimStyle: 'split5',
    rimColor: spec.id === 'solara_sc' ? '#cfd5de' : '#d4d8e0',
    caliperColor: '#eab308',
    windowTint: 0.62,
    headlightTint: spec.id === 'phantom_x05' ? '#dbeafe' : '#f4f8ff',
    underglowColor: spec.defaultAccent === '#111418' ? '#f5d000' : spec.defaultAccent,
    underglowEnabled: spec.archetype === 'jdm' || spec.archetype === 'hero' || spec.archetype === 'hypercar',
    rideHeight: -0.025,
    camber: spec.archetype === 'jdm' ? 6 : 2,
    plateText: spec.id === 'phantom_x05' ? 'PHNTM05' : spec.isBike ? 'APEX1K' : 'BAYSHORE',
    driftBias: spec.archetype === 'jdm' ? 78 : spec.archetype === 'muscle' ? 65 : spec.isBike ? 22 : 42,
    tagPreset: spec.archetype === 'jdm' ? 'neonGraffiti' : spec.archetype === 'hero' ? 'lightning' : 'kinetic',
    chimePack: 'arcade',
    exhaust: {
      basePitch: spec.isBike ? 0.85 : spec.archetype === 'muscle' ? 0.18 : 0.48,
      harmonicRasp: spec.archetype === 'supercar' || spec.archetype === 'hypercar' ? 0.82 : 0.55,
      overrunPop: spec.archetype === 'jdm' || spec.archetype === 'hero' ? 0.88 : 0.45,
      turboFlutter: spec.archetype === 'rally' || spec.archetype === 'jdm' || spec.archetype === 'hypercar' ? 0.8 : 0.35,
    },
    wraps: heroWraps,
    upgrades: {
      engine: 0,
      turbo: 0,
      exhaust: 0,
      ecu: 0,
      suspension: 0,
      brakes: 0,
      drivetrain: 0,
      tires: spec.archetype === 'jdm' ? 'driftPro' : 'street',
    },
  };
}

export interface EffectiveStats {
  topSpeedMps: number;
  accel: number;
  brake: number;
  handling: number;
  grip: number;
  driftFactor: number;
  maxHp: number;
  pi: number;
  tier: VehicleTier;
  burstGainMult: number;
}

export function calculatePerformanceIndex(spec: VehicleSpec, cust: VehicleCustomization): { pi: number; tier: VehicleTier } {
  const u = cust.upgrades;
  const totalLv = u.engine + u.turbo + u.exhaust + u.ecu + u.suspension + u.brakes + u.drivetrain;
  const baseSpeed = spec.topSpeedMps * 3.0;
  const baseAccel = spec.accel * 5.2;
  const baseHand = spec.handling * 110;
  const raw = baseSpeed + baseAccel + baseHand + totalLv * 6.4 + (u.tires === 'grip' ? 14 : u.tires === 'driftPro' ? 11 : 0) - 245;
  const pi = Math.max(100, Math.min(400, Math.round(raw)));
  let tier: VehicleTier = 'B';
  if (pi >= 330) tier = 'S+';
  else if (pi >= 270) tier = 'S';
  else if (pi >= 210) tier = 'A+';
  else if (pi >= 160) tier = 'A';
  return { pi, tier };
}

export function computeEffectiveStats(spec: VehicleSpec, cust: VehicleCustomization): EffectiveStats {
  const u = cust.upgrades;
  const topSpeedMult = 1 + u.engine * 0.04 + u.turbo * 0.032 + u.ecu * 0.02 + u.drivetrain * 0.012;
  const accelMult = 1 + u.engine * 0.055 + u.turbo * 0.065 + u.exhaust * 0.025 + u.drivetrain * 0.035;
  const brakeMult = 1 + u.brakes * 0.08 + u.suspension * 0.025;
  const handlingAdd = u.suspension * 0.03 + u.drivetrain * 0.015 + (u.tires === 'grip' ? 0.06 : u.tires === 'driftPro' ? 0.035 : 0);
  const bias = Math.max(0, Math.min(1, cust.driftBias / 100));
  const gripBase = spec.grip + u.suspension * 0.025 + (u.tires === 'grip' ? 0.14 : u.tires === 'driftPro' ? -0.05 : 0);
  const driftBase = spec.driftFactor + bias * 0.35 + (u.tires === 'driftPro' ? 0.25 : 0);
  const { pi, tier } = calculatePerformanceIndex(spec, cust);

  return {
    topSpeedMps: spec.topSpeedMps * topSpeedMult,
    accel: spec.accel * accelMult,
    brake: spec.brake * brakeMult,
    handling: Math.min(1.25, spec.handling + handlingAdd),
    grip: Math.max(0.35, Math.min(1.25, gripBase - bias * 0.22)),
    driftFactor: Math.max(0.2, Math.min(1.35, driftBase)),
    maxHp: spec.maxHp + (cust.bodyKit === 'widebody' ? 10 : cust.bodyKit === 'track' ? 15 : 0),
    pi,
    tier,
    burstGainMult: u.tires === 'driftPro' ? 1.45 : 1.0,
  };
}

export interface PowerCurvePoint {
  rpmRatio: number; // 0.15..1.0
  torque: number;   // normalized display Nm-like units
  power: number;    // normalized display hp-like units
}

/**
 * Samples the torque & power curve directly from the physics RPM band math
 * and effective vehicle stats so Garage telemetry matches in-game acceleration.
 */
export function samplePowerCurve(
  spec: VehicleSpec,
  cust: VehicleCustomization,
  points = 17
): PowerCurvePoint[] {
  const stats = computeEffectiveStats(spec, cust);
  const u = cust.upgrades;
  const basePeakTorque = (spec.mass * stats.accel) / 62; // Scaled Nm proxy (~240..920)
  const turboMidBoost = 1 + u.turbo * 0.038;
  const ecuTopBoost = 1 + u.ecu * 0.032 + u.exhaust * 0.015;
  const out: PowerCurvePoint[] = [];
  const count = Math.max(4, points);

  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const rpm = 0.15 + t * 0.85;
    const rpmBand =
      rpm < 0.25
        ? 0.72 + rpm * 1.1
        : rpm < 0.85
          ? 1.0 + (0.85 - Math.abs(rpm - 0.68)) * 0.14
          : 0.86;
    const spool = rpm > 0.35 ? Math.min(1, (rpm - 0.35) / 0.35) : 0;
    const torque = Math.round(
      basePeakTorque * rpmBand * (1 + (turboMidBoost - 1) * spool) * (rpm > 0.75 ? ecuTopBoost : 1)
    );
    const power = Math.round(torque * rpm * 1.12);
    out.push({ rpmRatio: Number(rpm.toFixed(3)), torque, power });
  }
  return out;
}

export interface ShareBuildPayload {
  vehicleId: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  finish: PaintFinish;
  bodyKit: VehicleCustomization['bodyKit'];
  spoiler: VehicleCustomization['spoiler'];
  rimStyle: VehicleCustomization['rimStyle'];
  rimColor: string;
  caliperColor: string;
  underglowColor: string;
  underglowEnabled: boolean;
  rideHeight: number;
  camber: number;
  plateText: string;
  driftBias: number;
  tagPreset: VfxTagPreset;
  chimePack: BurstChimePack;
  exhaust: ExhaustTune;
  wraps: WrapLayer[];
  upgrades: UpgradeLevels;
}

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function utf8ToBase64(input: string): string {
  const bytes: number[] = [];
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    if (c < 0x80) bytes.push(c);
    else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    else {
      bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
  }
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += B64_CHARS[b0 >> 2];
    out += B64_CHARS[((b0 & 3) << 4) | (b1 >> 4)];
    out += i + 1 < bytes.length ? B64_CHARS[((b1 & 15) << 2) | (b2 >> 6)] : '=';
    out += i + 2 < bytes.length ? B64_CHARS[b2 & 63] : '=';
  }
  return out;
}

function base64ToUtf8(b64: string): string {
  const clean = b64.replace(/[^A-Za-z0-9+/=]/g, '');
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = B64_CHARS.indexOf(clean[i]);
    const c1 = B64_CHARS.indexOf(clean[i + 1]);
    const c2 = clean[i + 2] === '=' ? -1 : B64_CHARS.indexOf(clean[i + 2]);
    const c3 = clean[i + 3] === '=' ? -1 : B64_CHARS.indexOf(clean[i + 3]);
    if (c0 < 0 || c1 < 0) break;
    bytes.push((c0 << 2) | (c1 >> 4));
    if (c2 >= 0) bytes.push(((c1 & 15) << 4) | (c2 >> 2));
    if (c3 >= 0) bytes.push(((c2 & 3) << 6) | c3);
  }
  let out = '';
  for (let i = 0; i < bytes.length; ) {
    const b0 = bytes[i++];
    if (b0 < 0x80) out += String.fromCharCode(b0);
    else if (b0 < 0xe0) out += String.fromCharCode(((b0 & 0x1f) << 6) | (bytes[i++] & 0x3f));
    else out += String.fromCharCode(((b0 & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f));
  }
  return out;
}

export function encodeBuildCode(vehicleId: string, cust: VehicleCustomization): string {
  const payload: ShareBuildPayload = {
    vehicleId,
    primaryColor: cust.primaryColor,
    secondaryColor: cust.secondaryColor,
    accentColor: cust.accentColor,
    finish: cust.finish,
    bodyKit: cust.bodyKit,
    spoiler: cust.spoiler,
    rimStyle: cust.rimStyle,
    rimColor: cust.rimColor,
    caliperColor: cust.caliperColor,
    underglowColor: cust.underglowColor,
    underglowEnabled: cust.underglowEnabled,
    rideHeight: cust.rideHeight,
    camber: cust.camber,
    plateText: cust.plateText.slice(0, 8),
    driftBias: cust.driftBias,
    tagPreset: cust.tagPreset,
    chimePack: cust.chimePack,
    exhaust: cust.exhaust,
    wraps: cust.wraps.slice(0, 10),
    upgrades: cust.upgrades,
  };
  return 'SL1:' + utf8ToBase64(JSON.stringify(payload));
}

export function decodeBuildCode(code: string): { vehicleId: string; customization: VehicleCustomization } | null {
  try {
    let trimmed = code.trim().replace(/^#build=/, '');
    if (trimmed.includes('%')) {
      try {
        trimmed = decodeURIComponent(trimmed);
      } catch {
        // Keep raw value if input contains stray percent characters
      }
    }
    const raw = trimmed.startsWith('SL1:') ? trimmed.slice(4) : trimmed;
    const parsed = JSON.parse(base64ToUtf8(raw)) as Partial<ShareBuildPayload>;
    if (!parsed || typeof parsed.vehicleId !== 'string') return null;
    const spec = getVehicleSpec(parsed.vehicleId);
    const base = createDefaultCustomization(spec);
    const clampNum = (v: unknown, min: number, max: number, fb: number) =>
      typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fb;
    const hexStr = (v: unknown, fb: string) =>
      typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : fb;
    const clampLv = (v: unknown, fb: number) => Math.round(clampNum(v, 0, 4, fb));

    const validFinish: PaintFinish[] = ['gloss', 'matte', 'pearl', 'colorShift', 'chrome'];
    const validKits: VehicleCustomization['bodyKit'][] = ['stock', 'street', 'widebody', 'track'];
    const validSpoilers: VehicleCustomization['spoiler'][] = ['none', 'lip', 'gt', 'swan', 'ducktail'];
    const validRims: VehicleCustomization['rimStyle'][] = ['split5', 'mesh', 'turbofan', 'deepdish', 'aero'];
    const validTags: VfxTagPreset[] = ['kinetic', 'lightning', 'halftone', 'neonGraffiti', 'cloaked'];
    const validChimes: BurstChimePack[] = ['arcade', 'phonk', 'synth', 'turbine'];
    const validTires: TireCompound[] = ['street', 'grip', 'driftPro'];

    const customization: VehicleCustomization = {
      ...base,
      primaryColor: hexStr(parsed.primaryColor, base.primaryColor),
      secondaryColor: hexStr(parsed.secondaryColor, base.secondaryColor),
      accentColor: hexStr(parsed.accentColor, base.accentColor),
      finish: parsed.finish && validFinish.includes(parsed.finish) ? parsed.finish : base.finish,
      bodyKit: parsed.bodyKit && validKits.includes(parsed.bodyKit) ? parsed.bodyKit : base.bodyKit,
      spoiler: parsed.spoiler && validSpoilers.includes(parsed.spoiler) ? parsed.spoiler : base.spoiler,
      rimStyle: parsed.rimStyle && validRims.includes(parsed.rimStyle) ? parsed.rimStyle : base.rimStyle,
      rimColor: hexStr(parsed.rimColor, base.rimColor),
      caliperColor: hexStr(parsed.caliperColor, base.caliperColor),
      underglowColor: hexStr(parsed.underglowColor, base.underglowColor),
      underglowEnabled: typeof parsed.underglowEnabled === 'boolean' ? parsed.underglowEnabled : base.underglowEnabled,
      rideHeight: clampNum(parsed.rideHeight, -0.08, 0.06, base.rideHeight),
      camber: clampNum(parsed.camber, 0, 12, base.camber),
      plateText: typeof parsed.plateText === 'string' ? parsed.plateText.toUpperCase().slice(0, 8) : base.plateText,
      driftBias: clampNum(parsed.driftBias, 0, 100, base.driftBias),
      tagPreset: parsed.tagPreset && validTags.includes(parsed.tagPreset) ? parsed.tagPreset : base.tagPreset,
      chimePack: parsed.chimePack && validChimes.includes(parsed.chimePack) ? parsed.chimePack : base.chimePack,
      exhaust: {
        basePitch: clampNum(parsed.exhaust?.basePitch, 0, 1, base.exhaust.basePitch),
        harmonicRasp: clampNum(parsed.exhaust?.harmonicRasp, 0, 1, base.exhaust.harmonicRasp),
        overrunPop: clampNum(parsed.exhaust?.overrunPop, 0, 1, base.exhaust.overrunPop),
        turboFlutter: clampNum(parsed.exhaust?.turboFlutter, 0, 1, base.exhaust.turboFlutter),
      },
      wraps: Array.isArray(parsed.wraps) ? parsed.wraps.slice(0, 10) : base.wraps,
      upgrades: {
        engine: clampLv(parsed.upgrades?.engine, 0),
        turbo: clampLv(parsed.upgrades?.turbo, 0),
        exhaust: clampLv(parsed.upgrades?.exhaust, 0),
        ecu: clampLv(parsed.upgrades?.ecu, 0),
        suspension: clampLv(parsed.upgrades?.suspension, 0),
        brakes: clampLv(parsed.upgrades?.brakes, 0),
        drivetrain: clampLv(parsed.upgrades?.drivetrain, 0),
        tires: parsed.upgrades?.tires && validTires.includes(parsed.upgrades.tires) ? parsed.upgrades.tires : 'street',
      },
    };
    return { vehicleId: spec.id, customization };
  } catch {
    return null;
  }
}
