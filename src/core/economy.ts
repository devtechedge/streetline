import { VEHICLE_CATALOG, createDefaultCustomization, getVehicleSpec } from './customize';
import { RIVAL_PROFILES } from './rivals';
import { ContractDef, RadioStationId, RivalStatRecord, SaveDataV1, WeatherPreset } from './types';

export const SAVE_VERSION = 1;
export const COP_XP_PER_RANK = 400;

export function getCopRankFromXp(xp = 0): number {
  return Math.max(1, Math.floor(Math.max(0, xp) / COP_XP_PER_RANK) + 1);
}

export function addCopRankXp(save: SaveDataV1, amount: number): number {
  save.copRankXp = Math.max(0, (save.copRankXp ?? 0) + Math.round(Math.max(0, amount)));
  return getCopRankFromXp(save.copRankXp);
}

export function recordActivityStars(save: SaveDataV1, activityId: string, stars: number): boolean {
  const clamped = Math.max(0, Math.min(3, Math.round(stars)));
  const map = save.bestActivityStars ?? {};
  const prev = map[activityId] ?? 0;
  if (clamped > prev) {
    map[activityId] = clamped;
    save.bestActivityStars = map;
    return true;
  }
  return false;
}

export function addExtractedHotRide(save: SaveDataV1, vehicleId: string): void {
  const list = save.extractedHotRides ?? [];
  if (!list.includes(vehicleId)) {
    list.push(vehicleId);
    save.extractedHotRides = list;
  }
}
export const XP_PER_PASS_TIER = 500;
export const MAX_PASS_TIER = 30;

const RIVAL_WAGERS = [2500, 4000, 5500, 7500, 10000];

export const RIVAL_SIDE_BETS = RIVAL_PROFILES.map((profile, idx) => {
  const spec = getVehicleSpec(profile.vehicleId);
  return {
    id: `rival_${profile.id}`,
    rivalId: profile.id,
    name: profile.name,
    vehicleId: profile.vehicleId,
    car: spec.name,
    style: profile.style,
    wager: RIVAL_WAGERS[idx] ?? 5000,
  };
});

export function escrowSideBet(save: SaveDataV1, amount: number): boolean {
  const wager = Math.max(0, Math.round(amount));
  if (wager === 0) return true;
  if (save.bankedCash < wager) return false;
  save.bankedCash -= wager;
  return true;
}

export function settleSideBet(save: SaveDataV1, amount: number, won: boolean): number {
  const wager = Math.max(0, Math.round(amount));
  if (wager === 0 || !won) return 0;
  // Stake was escrowed at race start; return stake + equal profit (2x wager)
  const payout = wager * 2;
  save.bankedCash += payout;
  save.totalEarned += wager;
  return payout;
}

export function recordRivalOutcome(save: SaveDataV1, rivalName: string, playerWon: boolean): RivalStatRecord {
  const stats = save.rivalStats ?? {};
  const existing = stats[rivalName] ?? { wins: 0, losses: 0 };
  const next: RivalStatRecord = {
    wins: existing.wins + (playerWon ? 1 : 0),
    losses: existing.losses + (playerWon ? 0 : 1),
  };
  stats[rivalName] = next;
  save.rivalStats = stats;
  return next;
}

export function hasBeatenAllRivals(save: SaveDataV1): boolean {
  const stats = save.rivalStats ?? {};
  return RIVAL_PROFILES.every((p) => (stats[p.name]?.wins ?? 0) > 0);
}

export function startNewSeason(save: SaveDataV1): SaveDataV1 {
  save.weekNumber = 1;
  save.weekDay = 1;
  save.grandStage = 0;
  save.grandWon = false;
  save.seasonCount = (save.seasonCount ?? 1) + 1;
  save.contracts = createRotatedContracts(save.seasonCount * 100 + 1);
  save.contractsDayKey = save.seasonCount * 100 + 1;
  return save;
}

const CONTRACT_POOL: Array<Omit<ContractDef, 'id' | 'progress' | 'claimed'>> = [
  { title: 'Sideways Specialist', description: 'Complete 8 drift chains across Bayshore.', metric: 'drifts', target: 8, rewardCash: 9000, rewardXp: 450 },
  { title: 'Apex Artist', description: 'Link 12 drift chains cleanly.', metric: 'drifts', target: 12, rewardCash: 13500, rewardXp: 600 },
  { title: 'Thread the Needle', description: 'Pull off 12 near-misses in traffic.', metric: 'nearMisses', target: 12, rewardCash: 8500, rewardXp: 400 },
  { title: 'Rush Hour Razor', description: 'Thread 18 near-misses at speed.', metric: 'nearMisses', target: 18, rewardCash: 14000, rewardXp: 580 },
  { title: 'Urban Demolition', description: 'Smash 6 billboards or street barriers.', metric: 'smashables', target: 6, rewardCash: 7500, rewardXp: 350 },
  { title: 'Wrecking Crew', description: 'Take down 10 billboards or crates.', metric: 'smashables', target: 10, rewardCash: 12000, rewardXp: 520 },
  { title: 'Ghost in the Grid', description: 'Evade 2 police pursuits cleanly.', metric: 'pursuitsEvaded', target: 2, rewardCash: 15000, rewardXp: 650 },
  { title: 'Heat Breaker', description: 'Lose 3 active BPD pursuits.', metric: 'pursuitsEvaded', target: 3, rewardCash: 21000, rewardXp: 820 },
  { title: 'Street Champion', description: 'Win 3 events in any racing mode.', metric: 'racesWon', target: 3, rewardCash: 18000, rewardXp: 750 },
  { title: 'Extraction Pro', description: 'Extract successfully from Lockdown.', metric: 'lockdownExtracts', target: 1, rewardCash: 25000, rewardXp: 900 },
];

export function createRotatedContracts(seed: number): ContractDef[] {
  const out: ContractDef[] = [];
  const usedMetrics = new Set<ContractDef['metric']>();
  let cursor = Math.abs(seed * 7 + 3);
  for (let attempt = 0; attempt < CONTRACT_POOL.length * 2 && out.length < 6; attempt++) {
    const template = CONTRACT_POOL[cursor % CONTRACT_POOL.length];
    cursor += 3;
    if (usedMetrics.has(template.metric)) continue;
    usedMetrics.add(template.metric);
    out.push({
      ...template,
      id: `c_${seed}_${template.metric}`,
      progress: 0,
      claimed: false,
    });
  }
  return out;
}

export function rotateContractsIfNeeded(save: SaveDataV1): boolean {
  const dayKey = (save.seasonCount ?? 1) * 100 + save.weekNumber * 10 + save.weekDay;
  if (save.contractsDayKey === dayKey && save.contracts.some((c) => !c.claimed)) return false;
  const fresh = createRotatedContracts(dayKey);
  const keptUnclaimed = save.contracts.filter((c) => !c.claimed && c.progress > 0);
  const next: ContractDef[] = [...keptUnclaimed];
  for (const cand of fresh) {
    if (next.length >= 6) break;
    if (!next.some((existing) => existing.metric === cand.metric)) next.push(cand);
  }
  save.contracts = next;
  save.contractsDayKey = dayKey;
  return true;
}

export function createDefaultContracts(): ContractDef[] {
  return [
    {
      id: 'c_drifts',
      title: 'Sideways Specialist',
      description: 'Complete 8 drift chains across Bayshore.',
      metric: 'drifts',
      target: 8,
      progress: 0,
      rewardCash: 9000,
      rewardXp: 450,
      claimed: false,
    },
    {
      id: 'c_nearmiss',
      title: 'Thread the Needle',
      description: 'Pull off 12 near-misses in traffic.',
      metric: 'nearMisses',
      target: 12,
      progress: 0,
      rewardCash: 8500,
      rewardXp: 400,
      claimed: false,
    },
    {
      id: 'c_smash',
      title: 'Urban Demolition',
      description: 'Smash 6 billboards or street barriers.',
      metric: 'smashables',
      target: 6,
      progress: 0,
      rewardCash: 7500,
      rewardXp: 350,
      claimed: false,
    },
    {
      id: 'c_evade',
      title: 'Ghost in the Grid',
      description: 'Evade 2 police pursuits cleanly.',
      metric: 'pursuitsEvaded',
      target: 2,
      progress: 0,
      rewardCash: 15000,
      rewardXp: 650,
      claimed: false,
    },
    {
      id: 'c_wins',
      title: 'Street Champion',
      description: 'Win 3 events in any racing mode.',
      metric: 'racesWon',
      target: 3,
      progress: 0,
      rewardCash: 18000,
      rewardXp: 750,
      claimed: false,
    },
    {
      id: 'c_lockdown',
      title: 'Extraction Pro',
      description: 'Extract successfully from Lockdown.',
      metric: 'lockdownExtracts',
      target: 1,
      progress: 0,
      rewardCash: 25000,
      rewardXp: 900,
      claimed: false,
    },
  ];
}

export function createDefaultSave(): SaveDataV1 {
  const starter = getVehicleSpec('solara_sc');
  const bike = getVehicleSpec('apex_r1000');
  return {
    version: SAVE_VERSION,
    bankedCash: 28000,
    unbankedCash: 0,
    totalEarned: 28000,
    weekDay: 1,
    weekNumber: 1,
    qualifiersWon: 0,
    grandWon: false,
    seasonCount: 1,
    grandStage: 0,
    contractsDayKey: 111,
    rivalStats: {},
    bestActivityStars: {},
    bestActivityScores: {},
    extractedHotRides: [],
    copRankXp: 0,
    speedPassXp: 0,
    speedPassTier: 1,
    claimedPassTiers: [],
    selectedVehicleId: starter.id,
    ownedVehicleIds: [starter.id, bike.id],
    customizations: {
      [starter.id]: createDefaultCustomization(starter),
      [bike.id]: createDefaultCustomization(bike),
    },
    bestScores: {},
    bestGhosts: {},
    contracts: createDefaultContracts(),
    hotPursuitRole: 'racer',
    settings: {
      graphics: 'auto',
      speedUnit: 'mph',
      transmissionMode: 'auto',
      shiftUpKey: 'KeyQ',
      shiftDownKey: 'KeyZ',
      masterVolume: 0.72,
      sfxVolume: 0.85,
      musicVolume: 0.42,
      muted: false,
      radioStation: 'synth',
      weather: 'clear',
      cameraMode: 'chaseNear',
      cloakedTags: false,
      timeOfDay: 'sunset',
      shakeIntensity: 1.0,
      fovPunch: true,
      colorblindSafe: false,
      bloomEnabled: true,
      shadowQuality: '2048',
      minimalHud: false,
      touchSensitivity: 1.0,
    },
  };
}

export function heatMultiplier(heat: number): number {
  return 1 + Math.max(0, Math.min(5, heat)) * 0.25;
}

export function bankSessionCash(save: SaveDataV1, bonus = 0): number {
  const amount = Math.max(0, Math.round(save.unbankedCash + bonus));
  save.bankedCash += amount;
  save.totalEarned += amount;
  save.unbankedCash = 0;
  return amount;
}

export function forfeitSessionCash(save: SaveDataV1): number {
  const lost = Math.round(save.unbankedCash);
  save.unbankedCash = 0;
  return lost;
}

export function addSpeedPassXp(save: SaveDataV1, xp: number): { newTier: number; leveledUp: boolean } {
  const prevTier = save.speedPassTier;
  save.speedPassXp += Math.max(0, Math.round(xp));
  const newTier = Math.min(MAX_PASS_TIER, 1 + Math.floor(save.speedPassXp / XP_PER_PASS_TIER));
  save.speedPassTier = newTier;
  return { newTier, leveledUp: newTier > prevTier };
}

export function getSpeedPassReward(tier: number): { cash: number; label: string } {
  const cash = 4000 + tier * 2000;
  const label =
    tier === 5
      ? 'Neon Tag Pack'
      : tier === 10
        ? 'Drift Pro Tuning Kit'
        : tier === 20
          ? 'Blackout Wrap License'
          : tier === 30
            ? 'Grandmaster Payout'
            : `Tier ${tier} Cash Bonus`;
  return { cash, label };
}

export function claimSpeedPassTier(save: SaveDataV1, tier: number): number {
  if (tier > save.speedPassTier || save.claimedPassTiers.includes(tier) || tier < 1 || tier > MAX_PASS_TIER) {
    return 0;
  }
  const reward = getSpeedPassReward(tier);
  save.claimedPassTiers.push(tier);
  save.bankedCash += reward.cash;
  save.totalEarned += reward.cash;
  return reward.cash;
}

export function advanceCalendarDay(save: SaveDataV1, wonQualifier = false): void {
  if (wonQualifier) {
    if (save.weekNumber >= 4) {
      save.grandWon = true;
    } else {
      save.qualifiersWon++;
      save.weekNumber++;
      save.weekDay = 1;
      return;
    }
  }
  if (save.weekDay < 7) save.weekDay++;
}

export function incrementContract(
  save: SaveDataV1,
  metric: ContractDef['metric'],
  amount = 1
): void {
  for (const c of save.contracts) {
    if (c.metric === metric && !c.claimed) {
      c.progress = Math.min(c.target, c.progress + amount);
    }
  }
}

export function claimContract(save: SaveDataV1, contractId: string): number {
  const c = save.contracts.find((item) => item.id === contractId);
  if (!c || c.claimed || c.progress < c.target) return 0;
  c.claimed = true;
  save.bankedCash += c.rewardCash;
  save.totalEarned += c.rewardCash;
  addSpeedPassXp(save, c.rewardXp);
  return c.rewardCash;
}

export function ensureAllVehicleCustomizations(save: SaveDataV1): SaveDataV1 {
  for (const v of VEHICLE_CATALOG) {
    if (!save.customizations[v.id]) {
      save.customizations[v.id] = createDefaultCustomization(v);
    }
  }
  return save;
}

export function migrateSave(raw: unknown): SaveDataV1 {
  const fallback = createDefaultSave();
  if (!raw || typeof raw !== 'object') return fallback;
  const obj = raw as Partial<SaveDataV1>;
  const safeNum = (n: unknown, min: number, fb: number) =>
    typeof n === 'number' && Number.isFinite(n) ? Math.max(min, n) : fb;
  const owned = Array.isArray(obj.ownedVehicleIds)
    ? obj.ownedVehicleIds.filter((id): id is string => typeof id === 'string' && VEHICLE_CATALOG.some((v) => v.id === id))
    : fallback.ownedVehicleIds;
  if (!owned.includes('solara_sc')) owned.unshift('solara_sc');
  if (!owned.includes('apex_r1000')) owned.push('apex_r1000');

  const merged: SaveDataV1 = {
    ...fallback,
    version: SAVE_VERSION,
    bankedCash: safeNum(obj.bankedCash, 0, fallback.bankedCash),
    unbankedCash: safeNum(obj.unbankedCash, 0, 0),
    totalEarned: safeNum(obj.totalEarned, 0, fallback.totalEarned),
    weekDay: Math.min(7, Math.max(1, Math.round(safeNum(obj.weekDay, 1, 1)))),
    weekNumber: Math.min(4, Math.max(1, Math.round(safeNum(obj.weekNumber, 1, 1)))),
    qualifiersWon: Math.max(0, Math.round(safeNum(obj.qualifiersWon, 0, 0))),
    grandWon: Boolean(obj.grandWon),
    seasonCount: Math.max(1, Math.round(safeNum(obj.seasonCount, 1, 1))),
    grandStage: Math.min(2, Math.max(0, Math.round(safeNum(obj.grandStage, 0, 0)))),
    contractsDayKey: typeof obj.contractsDayKey === 'number' && Number.isFinite(obj.contractsDayKey) ? obj.contractsDayKey : 111,
    bestActivityStars: (() => {
      if (!obj.bestActivityStars || typeof obj.bestActivityStars !== 'object') return {};
      const out: Record<string, number> = {};
      for (const [k, v] of Object.entries(obj.bestActivityStars)) {
        if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.max(0, Math.min(3, Math.round(v)));
      }
      return out;
    })(),
    bestActivityScores: (() => {
      if (!obj.bestActivityScores || typeof obj.bestActivityScores !== 'object') return {};
      const out: Record<string, number> = {};
      for (const [k, v] of Object.entries(obj.bestActivityScores)) {
        if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.max(0, Math.round(v));
      }
      return out;
    })(),
    extractedHotRides: Array.isArray(obj.extractedHotRides)
      ? obj.extractedHotRides.filter((id): id is string => typeof id === 'string')
      : [],
    copRankXp: safeNum(obj.copRankXp, 0, 0),
    rivalStats: (() => {
      if (!obj.rivalStats || typeof obj.rivalStats !== 'object') return {};
      const out: Record<string, RivalStatRecord> = {};
      for (const [k, v] of Object.entries(obj.rivalStats)) {
        if (v && typeof v === 'object') {
          out[k] = {
            wins: Math.max(0, Math.round(safeNum((v as RivalStatRecord).wins, 0, 0))),
            losses: Math.max(0, Math.round(safeNum((v as RivalStatRecord).losses, 0, 0))),
          };
        }
      }
      return out;
    })(),
    speedPassXp: safeNum(obj.speedPassXp, 0, 0),
    speedPassTier: Math.min(MAX_PASS_TIER, Math.max(1, Math.round(safeNum(obj.speedPassTier, 1, 1)))),
    claimedPassTiers: Array.isArray(obj.claimedPassTiers) ? obj.claimedPassTiers.filter((x) => typeof x === 'number') : [],
    selectedVehicleId:
      typeof obj.selectedVehicleId === 'string' && owned.includes(obj.selectedVehicleId)
        ? obj.selectedVehicleId
        : owned[0],
    ownedVehicleIds: owned,
    customizations: obj.customizations && typeof obj.customizations === 'object' ? obj.customizations : fallback.customizations,
    bestScores: obj.bestScores && typeof obj.bestScores === 'object' ? obj.bestScores : {},
    bestGhosts: (() => {
      if (!obj.bestGhosts || typeof obj.bestGhosts !== 'object') return {};
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(obj.bestGhosts)) {
        if (typeof v === 'string' && v.startsWith('G1:') && v.length < 24_000) {
          out[k] = v;
        }
      }
      return out;
    })(),
    contracts: Array.isArray(obj.contracts) && obj.contracts.length > 0 ? obj.contracts : fallback.contracts,
    hotPursuitRole: obj.hotPursuitRole === 'cop' ? 'cop' : 'racer',
    settings: (() => {
      const rawSettings = obj.settings && typeof obj.settings === 'object' ? obj.settings : ({} as Partial<SaveDataV1['settings']>);
      const clamp01 = (v: unknown, fb: number) =>
        typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : fb;
      const validKey = (v: unknown, fb: string) =>
        typeof v === 'string' && /^(Key[A-Z]|Digit[0-9]|BracketLeft|BracketRight|ShiftLeft|ShiftRight|Comma|Period)$/.test(v) ? v : fb;
      const validRadio: RadioStationId[] = ['synth', 'phonk', 'breakbeat', 'off'];
      const validWeather: WeatherPreset[] = ['clear', 'overcast', 'rain', 'storm', 'auto'];
      return {
        ...fallback.settings,
        ...rawSettings,
        transmissionMode: rawSettings.transmissionMode === 'manual' ? 'manual' : 'auto',
        radioStation: validRadio.includes(rawSettings.radioStation as RadioStationId)
          ? (rawSettings.radioStation as RadioStationId)
          : fallback.settings.radioStation,
        weather: validWeather.includes(rawSettings.weather as WeatherPreset)
          ? (rawSettings.weather as WeatherPreset)
          : fallback.settings.weather,
        touchSensitivity:
          typeof rawSettings.touchSensitivity === 'number' && Number.isFinite(rawSettings.touchSensitivity)
            ? Math.max(0.5, Math.min(1.5, rawSettings.touchSensitivity))
            : fallback.settings.touchSensitivity,
        shiftUpKey: validKey(rawSettings.shiftUpKey, fallback.settings.shiftUpKey),
        shiftDownKey: validKey(rawSettings.shiftDownKey, fallback.settings.shiftDownKey),
        masterVolume: clamp01(rawSettings.masterVolume, fallback.settings.masterVolume),
        sfxVolume: clamp01(rawSettings.sfxVolume, fallback.settings.sfxVolume),
        musicVolume: clamp01(rawSettings.musicVolume, fallback.settings.musicVolume),
        shakeIntensity: clamp01(rawSettings.shakeIntensity, fallback.settings.shakeIntensity),
        fovPunch: typeof rawSettings.fovPunch === 'boolean' ? rawSettings.fovPunch : fallback.settings.fovPunch,
        colorblindSafe: typeof rawSettings.colorblindSafe === 'boolean' ? rawSettings.colorblindSafe : fallback.settings.colorblindSafe,
        bloomEnabled: typeof rawSettings.bloomEnabled === 'boolean' ? rawSettings.bloomEnabled : fallback.settings.bloomEnabled,
        minimalHud: typeof rawSettings.minimalHud === 'boolean' ? rawSettings.minimalHud : fallback.settings.minimalHud,
      };
    })(),
  };
  return ensureAllVehicleCustomizations(merged);
}
