import { z } from 'zod';
import { createDefaultSave, migrateSave, SAVE_VERSION } from './core/economy';
import { SaveDataV1 } from './core/types';

const STORAGE_KEY = 'streetline_overdrive_save_v1';

const wrapLayerSchema = z.object({
  id: z.string(),
  shape: z.enum(['stripe', 'chevron', 'bolt', 'block', 'circle', 'slash', 'checkers', 'number', 'star', 'wing']),
  x: z.number(),
  y: z.number(),
  scale: z.number(),
  rotation: z.number(),
  color: z.string(),
  opacity: z.number(),
  finish: z.enum(['gloss', 'matte', 'chrome']).optional(),
  mirror: z.boolean().optional(),
  label: z.string().optional(),
});

const tuningSchema = z.object({
  gearRatios: z.tuple([z.number(), z.number(), z.number(), z.number(), z.number(), z.number()]),
  finalDrive: z.number(),
  springStiffness: z.number(),
  damperRebound: z.number(),
  brakeBiasFront: z.number(),
  lsdLock: z.number(),
  wingAngle: z.number(),
  assistPreset: z.enum(['full', 'sport', 'off']),
});

const customizationSchema = z.object({
  primaryColor: z.string(),
  secondaryColor: z.string(),
  accentColor: z.string(),
  finish: z.enum(['gloss', 'matte', 'pearl', 'colorShift', 'chrome']),
  bodyKit: z.enum(['stock', 'street', 'widebody', 'track']),
  spoiler: z.enum(['none', 'lip', 'gt', 'swan', 'ducktail']),
  rimStyle: z.enum(['split5', 'mesh', 'turbofan', 'deepdish', 'aero']),
  rimColor: z.string(),
  caliperColor: z.string(),
  windowTint: z.number(),
  headlightTint: z.string(),
  underglowColor: z.string(),
  underglowEnabled: z.boolean(),
  rideHeight: z.number(),
  camber: z.number(),
  plateText: z.string(),
  driftBias: z.number(),
  tagPreset: z.enum(['kinetic', 'lightning', 'halftone', 'neonGraffiti', 'cloaked']),
  chimePack: z.enum(['arcade', 'phonk', 'synth', 'turbine']),
  exhaust: z.object({
    basePitch: z.number(),
    harmonicRasp: z.number(),
    overrunPop: z.number(),
    turboFlutter: z.number(),
  }),
  wraps: z.array(wrapLayerSchema),
  upgrades: z.object({
    engine: z.number(),
    turbo: z.number(),
    exhaust: z.number(),
    ecu: z.number(),
    suspension: z.number(),
    brakes: z.number(),
    drivetrain: z.number(),
    tires: z.enum(['street', 'grip', 'driftPro']),
  }),
  tuning: tuningSchema.optional(),
});

const contractSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  metric: z.enum(['drifts', 'nearMisses', 'smashables', 'pursuitsEvaded', 'racesWon', 'lockdownExtracts']),
  target: z.number(),
  progress: z.number(),
  rewardCash: z.number(),
  rewardXp: z.number(),
  claimed: z.boolean(),
});

const saveSchema = z.object({
  version: z.literal(SAVE_VERSION),
  bankedCash: z.number().nonnegative(),
  unbankedCash: z.number().nonnegative(),
  totalEarned: z.number().nonnegative(),
  weekDay: z.number().min(1).max(7),
  weekNumber: z.number().min(1).max(4),
  qualifiersWon: z.number().nonnegative(),
  grandWon: z.boolean(),
  seasonCount: z.number().min(1).optional(),
  grandStage: z.number().min(0).max(2).optional(),
  contractsDayKey: z.number().optional(),
  rivalStats: z.record(z.string(), z.object({ wins: z.number().nonnegative(), losses: z.number().nonnegative() })).optional(),
  bestActivityStars: z.record(z.string(), z.number().min(0).max(3)).optional(),
  bestActivityScores: z.record(z.string(), z.number().nonnegative()).optional(),
  extractedHotRides: z.array(z.string()).optional(),
  copRankXp: z.number().nonnegative().optional(),
  speedPassXp: z.number().nonnegative(),
  speedPassTier: z.number().min(1).max(30),
  claimedPassTiers: z.array(z.number()),
  selectedVehicleId: z.string(),
  ownedVehicleIds: z.array(z.string()).min(1),
  customizations: z.record(z.string(), customizationSchema),
  bestScores: z.record(z.string(), z.number()),
  bestGhosts: z.record(z.string(), z.string()).optional(),
  contracts: z.array(contractSchema),
  hotPursuitRole: z.enum(['racer', 'cop']),
  settings: z.object({
    graphics: z.enum(['auto', 'low', 'medium', 'high']),
    speedUnit: z.enum(['kmh', 'mph']),
    transmissionMode: z.enum(['auto', 'manual']).optional(),
    shiftUpKey: z.string().optional(),
    shiftDownKey: z.string().optional(),
    masterVolume: z.number().min(0).max(1),
    sfxVolume: z.number().min(0).max(1),
    musicVolume: z.number().min(0).max(1),
    muted: z.boolean(),
    radioStation: z.enum(['synth', 'phonk', 'breakbeat', 'off']).optional(),
    weather: z.enum(['clear', 'overcast', 'rain', 'storm', 'auto']).optional(),
    cameraMode: z.enum(['chaseNear', 'chaseFar', 'hood', 'bumper', 'cockpit', 'cinematicDrift', 'garageOrbit']),
    cloakedTags: z.boolean(),
    timeOfDay: z.enum(['day', 'sunset', 'night', 'blackout']),
    shakeIntensity: z.number().min(0).max(1).optional(),
    fovPunch: z.boolean().optional(),
    colorblindSafe: z.boolean().optional(),
    bloomEnabled: z.boolean().optional(),
    shadowQuality: z.enum(['1024', '2048']).optional(),
    minimalHud: z.boolean().optional(),
    touchSensitivity: z.number().min(0.5).max(1.5).optional(),
  }),
});

export function loadSaveData(): SaveDataV1 {
  if (typeof window === 'undefined') return createDefaultSave();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultSave();
    const json = JSON.parse(raw) as unknown;
    const parsed = saveSchema.safeParse(json);
    if (parsed.success) {
      return migrateSave(parsed.data);
    }
    return migrateSave(json);
  } catch {
    return createDefaultSave();
  }
}

export function persistSaveData(save: SaveDataV1): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(save));
  } catch {
    // Quota exceeded or private browsing — fail gracefully
  }
}

export function resetSaveData(): SaveDataV1 {
  const fresh = createDefaultSave();
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh));
    } catch {
      // Ignore storage write errors
    }
  }
  return fresh;
}
