import {
  ActiveEventHud,
  ComboPopup,
  CopUnit,
  GameModeId,
  GamePhase,
  HudSnapshot,
  MinimapBlip,
  PursuitSystemState,
  PursuitTechSlotState,
  RacerAiState,
  SaveDataV1,
  VehicleState,
} from '../core/types';
import { computeEffectiveStats, createDefaultCustomization, getVehicleSpec } from '../core/customize';
import { BayshoreWorld, getDistrictAt } from '../core/world';
import { LockdownState } from '../core/modes/lockdown';
import { StreetRaceState } from '../core/modes/streetRace';

import { ActiveWeather, AssistPreset, PursuitManeuver, RadioStationId, ReplayCameraMode, WeatherPreset } from '../core/types';
import { getCopRankFromXp } from '../core/economy';

export interface HudBuildInput {
  phase: GamePhase;
  mode: GameModeId;
  save: SaveDataV1;
  player: VehicleState;
  pursuit: PursuitSystemState;
  cops: CopUnit[];
  world: BayshoreWorld;
  techSlots: PursuitTechSlotState[];
  activeEvent: ActiveEventHud | null;
  popups: ComboPopup[];
  eventRacers: RacerAiState[];
  streetRace: StreetRaceState | null;
  lockdown: LockdownState | null;
  contextLost: boolean;
  weatherActive?: ActiveWeather;
  weatherPreset?: WeatherPreset;
  rainDensity?: number;
  wetness?: number;
  radioStation?: RadioStationId;
  radioToast?: string | null;
  wrongWay?: boolean;
  slipstreamActive?: boolean;
  splitDeltaSec?: number | null;
  lookBack?: boolean;
  photoModeActive?: boolean;
  replayActive?: boolean;
  replayPaused?: boolean;
  replaySpeed?: number;
  replayProgress?: number;
  replayDuration?: number;
  replayCamera?: ReplayCameraMode;
  replayLetterbox?: boolean;
  driftZoneLabel?: string | null;
  driftZoneScore?: number;
  driftZoneTarget?: number;
  lastGhostCode?: string | null;
  pursuitManeuver?: PursuitManeuver;
  radioCallout?: string | null;
  stealthActive?: boolean;
  lightsOff?: boolean;
  audioEnergy?: number;
  inTunnel?: boolean;
  assistPreset?: AssistPreset;
}

export class HudSnapshotBuilder {
  private readonly blips: MinimapBlip[] = [];

  public build(inp: HudBuildInput): HudSnapshot {
    const { save, player, pursuit, cops, world, lockdown, streetRace } = inp;
    const spec = getVehicleSpec(save.selectedVehicleId);
    const cust = save.customizations[spec.id] ?? createDefaultCustomization(spec);
    const stats = computeEffectiveStats(spec, cust);
    const speedMps = Math.abs(player.speed);

    let nearGasStation: string | null = null;
    let nearSafehouse: string | null = null;
    this.blips.length = 0;
    this.blips.push({ x: player.x, z: player.z, heading: player.heading, kind: 'player' });

    for (const act of world.activities) {
      const d = Math.hypot(act.x - player.x, act.z - player.z);
      if (act.kind === 'gasStation') {
        this.blips.push({ x: act.x, z: act.z, kind: 'gas' });
        if (d < act.radius + 8) nearGasStation = act.label;
      } else if (act.kind === 'safehouse') {
        this.blips.push({ x: act.x, z: act.z, kind: 'safehouse' });
        if (d < act.radius + 10) nearSafehouse = act.label;
      } else if (act.kind === 'speedTrap') {
        this.blips.push({ x: act.x, z: act.z, kind: 'speedTrap' });
      } else if (act.kind === 'driftZone') {
        this.blips.push({ x: act.x, z: act.z, kind: 'driftZone' });
      } else if ((act.kind === 'billboard' || act.kind === 'crate') && !act.smashed && d < 260) {
        this.blips.push({ x: act.x, z: act.z, kind: act.kind });
      }
    }

    for (const cop of cops) {
      this.blips.push({
        x: cop.vehicle.x,
        z: cop.vehicle.z,
        heading: cop.vehicle.heading,
        kind: 'cop',
        alert: cop.seesPlayer,
      });
    }

    for (const r of inp.eventRacers) {
      this.blips.push({ x: r.vehicle.x, z: r.vehicle.z, kind: 'rival', color: r.color });
    }

    if (lockdown) {
      for (const l of lockdown.lockups) {
        if (!l.claimed) {
          this.blips.push({ x: l.x, z: l.z, kind: l.bikeFreeEntry ? 'lockupFree' : 'lockup' });
        }
      }
      this.blips.push({ x: lockdown.extractionTruckPos.x, z: lockdown.extractionTruckPos.z, kind: 'truck' });
    }

    if (streetRace) {
      const wp = streetRace.course.waypoints[streetRace.playerWaypoint % streetRace.course.waypoints.length];
      this.blips.push({ x: wp.x, z: wp.z, kind: 'checkpoint' });
    }

    return {
      phase: inp.phase,
      mode: inp.mode,
      timeOfDay: lockdown ? 'blackout' : save.settings.timeOfDay,
      speedKmh: Math.round(speedMps * 3.6),
      speedMph: Math.round(speedMps * 2.237),
      rpm: player.rpm,
      gear: player.gear,
      hp: Math.round(player.hp),
      maxHp: Math.round(player.maxHp),
      nitrous: Math.round(player.nitrous.standard),
      burstCharge: Math.round(player.nitrous.burstCharge),
      burstTier: player.nitrous.burstTier,
      burstActiveTier: player.nitrous.burstActiveTier,
      drifting: player.drifting,
      driftAngleDeg: Math.round(player.driftAngleDeg),
      punctured: player.puncturedTimer > 0,
      empGlitch: player.empGlitch,
      esfActive: player.esfActiveTimer > 0,
      heat: pursuit.heat,
      pursuitFsm: pursuit.fsm,
      cooldownProgress: pursuit.cooldownDuration > 0 ? Math.min(1, pursuit.cooldownTimer / pursuit.cooldownDuration) : 0,
      bustProgress: Math.min(1, pursuit.bustTimer / 4.0),
      chopperSpot: pursuit.chopperBeamOnPlayer,
      bankedCash: save.bankedCash,
      unbankedCash: save.unbankedCash,
      districtName: getDistrictAt(player.x, player.z).name,
      playerX: player.x,
      playerZ: player.z,
      playerHeading: player.heading,
      speedUnit: save.settings.speedUnit,
      cameraMode: save.settings.cameraMode,
      cloakedTags: save.settings.cloakedTags,
      transmissionMode: save.settings.transmissionMode ?? 'auto',
      shakeIntensity: save.settings.shakeIntensity ?? 1.0,
      fovPunch: save.settings.fovPunch ?? true,
      colorblindSafe: save.settings.colorblindSafe ?? false,
      minimalHud: save.settings.minimalHud ?? false,
      surfaceKind: player.surfaceKind ?? 'tarmac',
      tech: inp.techSlots.map((s) => ({ ...s })),
      activeEvent: inp.activeEvent,
      popups: [...inp.popups],
      nearGasStation,
      nearSafehouse,
      blips: this.blips.slice(),
      muted: save.settings.muted,
      contextLost: inp.contextLost,
      pi: stats.pi,
      tier: stats.tier,
      vehicleName: spec.name,
      isBike: spec.isBike,
      weatherActive: inp.weatherActive,
      weatherPreset: inp.weatherPreset,
      rainDensity: inp.rainDensity,
      wetness: inp.wetness,
      radioStation: inp.radioStation,
      radioToast: inp.radioToast,
      wrongWay: inp.wrongWay,
      slipstreamActive: inp.slipstreamActive,
      splitDeltaSec: inp.splitDeltaSec,
      lookBack: inp.lookBack,
      copRank: getCopRankFromXp(save.copRankXp),
      copRankXp: save.copRankXp ?? 0,
      totalActivityStars: (() => {
        const map = save.bestActivityStars ?? {};
        let sum = 0;
        for (const v of Object.values(map)) sum += Math.min(3, Math.max(0, v));
        return sum;
      })(),
      totalActivityMaxStars: world.activities.filter((a) => a.kind === 'speedTrap' || a.kind === 'driftZone').length * 3,
      driftZoneLabel: inp.driftZoneLabel,
      driftZoneScore: inp.driftZoneScore,
      driftZoneTarget: inp.driftZoneTarget,
      touchSensitivity: save.settings.touchSensitivity ?? 1.0,
      photoModeActive: inp.photoModeActive,
      replayActive: inp.replayActive,
      replayPaused: inp.replayPaused,
      replaySpeed: inp.replaySpeed,
      replayProgress: inp.replayProgress,
      replayDuration: inp.replayDuration,
      replayCamera: inp.replayCamera,
      replayLetterbox: inp.replayLetterbox,
      lastGhostCode: inp.lastGhostCode,
      boostBar: player.boostBar ?? 0,
      cornerTemps: player.corners
        ? [
            Math.round(player.corners[0].tempC),
            Math.round(player.corners[1].tempC),
            Math.round(player.corners[2].tempC),
            Math.round(player.corners[3].tempC),
          ]
        : [60, 60, 60, 60],
      cornerBlown: player.corners
        ? [
            player.corners[0].blown,
            player.corners[1].blown,
            player.corners[2].blown,
            player.corners[3].blown,
          ]
        : [false, false, false, false],
      pursuitManeuver: inp.pursuitManeuver ?? 'NONE',
      radioCallout: inp.radioCallout ?? null,
      stealthActive: inp.stealthActive ?? false,
      lightsOff: inp.lightsOff ?? false,
      audioEnergy: inp.audioEnergy ?? 0,
      inTunnel: inp.inTunnel ?? false,
      assistPreset: inp.assistPreset ?? 'sport',
    };
  }
}
