import * as THREE from 'three';
import {
  ActiveEventHud,
  CameraMode,
  ComboPopup,
  CopUnit,
  GameModeId,
  GamePhase,
  HotPursuitRole,
  HudSnapshot,
  InputState,
  ModeResultSummary,
  RacerAiState,
  RoadblockDef,
  SaveDataV1,
  SpikeStripHazard,
  TimeOfDay,
  TrafficCar,
  VehicleCustomization,
  VehicleState,
  WeatherPreset,
} from '../core/types';
import {
  computeEffectiveStats,
  createDefaultCustomization,
  getVehicleSpec,
} from '../core/customize';
import { GamepadBindings } from '../core/gamepad';
import {
  FIXED_DT,
  MAX_FRAME_DT,
  computeSlipstreamBoost,
  createVehicleState,
  resetVehicleToSafe,
  resolveVehicleToVehicleCollision,
  stepVehiclePhysics,
} from '../core/physics';
import {
  addHeat,
  createInitialPursuitState,
  getDesiredCopMix,
  spawnCopUnit,
  spawnTrafficCars,
  stepPursuitSystem,
  stepRacerAi,
  stepTrafficCars,
} from '../core/ai';
import {
  activateEsfShield,
  createPursuitTechSlots,
  deploySpikeStrip,
  stepEmpLock,
  stepPursuitTechCooldowns,
  stepSpikeStrips,
} from '../core/pursuitTech';
import { addBurstCharge } from '../core/nitrous';
import {
  addCopRankXp,
  addExtractedHotRide,
  addSpeedPassXp,
  advanceCalendarDay,
  bankSessionCash,
  escrowSideBet,
  forfeitSessionCash,
  heatMultiplier,
  incrementContract,
  recordActivityStars,
  recordRivalOutcome,
  rotateContractsIfNeeded,
  settleSideBet,
} from '../core/economy';
import {
  BayshoreWorld,
  computeActivityStars,
  createBayshoreWorld,
  getDistrictAt,
  queryGroundHeight,
} from '../core/world';
import { WeatherState, createWeatherState, setWeatherPreset, stepWeather } from '../core/weather';
import {
  REPLAY_MAX_ACTORS,
  ReplayBuffer,
  clearReplayBuffer,
  createReplayBuffer,
  getReplayDuration,
  sampleReplayAt,
  stepReplayRecorder,
} from '../core/replay';
import { PhotoModeController } from './photoMode';
import { StreetRaceState, createStreetRace, getStreetRaceHud, stepStreetRace } from '../core/modes/streetRace';
import { TakeoverState, awardTakeoverPoints, createTakeover, getTakeoverHud, stepTakeover } from '../core/modes/takeover';
import { DragRaceState, createDragRace, getDragRaceHud, stepDragRace } from '../core/modes/dragRace';
import { DriftProState, createDriftPro, getDriftProHud, stepDriftPro } from '../core/modes/driftPro';
import { LinkupState, createLinkup, getLinkupHud, recordLinkupJump, recordLinkupSmash, stepLinkup } from '../core/modes/linkup';
import { HotPursuitState, createHotPursuit, getHotPursuitHud, stepHotPursuit } from '../core/modes/hotPursuit';
import { LockdownState, createLockdown, getLockdownHud, stepLockdown } from '../core/modes/lockdown';
import { StreetlineRenderer } from './renderer';
import { CityMeshBundle, buildBayshoreCity } from './cityMesh';
import {
  VehicleMeshBundle,
  applyVehicleDamageVisuals,
  buildExtractionTruckMesh,
  buildTrafficMesh,
  buildVehicleMesh,
  getSharedVehicleTextures,
} from './carMesh';
import { StreetArtVfxSystem } from './vfx';
import { ProceduralAudioEngine, RADIO_STATION_LABELS } from './audio';
import { disposeObject3D } from './dispose';
import { InputController } from './inputController';
import { GhostManager } from './ghostManager';
import { HudSnapshotBuilder } from './hudSnapshot';
import { HazardPoolManager } from './hazardPool';
import { WorldAmbientSystem } from './worldAmbient';
import { PursuitCoordinator } from './pursuitCoordinator';

export interface EngineCallbacks {
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onResult: (summary: ModeResultSummary) => void;
  onSaveChanged: (save: SaveDataV1) => void;
  onOpenGarage: () => void;
  onOpenMap: () => void;
  onTogglePause: () => void;
}

export class StreetlineGameEngine {
  private readonly renderer: StreetlineRenderer;
  private readonly city: CityMeshBundle;
  private readonly vfx: StreetArtVfxSystem;
  public readonly audio: ProceduralAudioEngine;
  public readonly world: BayshoreWorld;
  private readonly callbacks: EngineCallbacks;

  private save: SaveDataV1;
  private phase: GamePhase = 'title';
  private mode: GameModeId = 'freeRoam';
  private player: VehicleState;
  private playerMesh: VehicleMeshBundle;
  private traffic: TrafficCar[] = [];
  private trafficMeshes: THREE.Group[] = [];
  private cops: CopUnit[] = [];
  private copMeshes = new Map<string, VehicleMeshBundle>();
  private racerMeshes = new Map<string, VehicleMeshBundle>();
  private dragRivalMesh: VehicleMeshBundle | null = null;
  private extractionTruckMesh: THREE.Group;
  private spikeHazards: SpikeStripHazard[] = [];
  private roadblocks: RoadblockDef[] = [];
  private pursuit = createInitialPursuitState();
  private techSlots = createPursuitTechSlots();

  // Active mode state objects
  private streetRace: StreetRaceState | null = null;
  private takeover: TakeoverState | null = null;
  private dragRace: DragRaceState | null = null;
  private driftPro: DriftProState | null = null;
  private linkup: LinkupState | null = null;
  private hotPursuit: HotPursuitState | null = null;
  private lockdown: LockdownState | null = null;

  // Modular subsystems
  private readonly input: InputController;
  private readonly ghosts: GhostManager;
  private readonly hudBuilder = new HudSnapshotBuilder();
  private readonly hazardPool: HazardPoolManager;
  private readonly ambient: WorldAmbientSystem;
  private readonly pursuitCoord = new PursuitCoordinator();
  private readonly frontWheelSets = new WeakMap<VehicleMeshBundle, Set<THREE.Object3D>>();
  private activeSideBetEscrow = 0;
  private activeSideBetRival: string | null = null;
  private activeIsQualifier = false;
  private activeIsGrand = false;

  // Loop & timing
  private rafId = 0;
  private timerId = 0;
  private disposed = false;
  private lastTime = 0;
  private accumulator = 0;
  private hitstopTimer = 0;
  private hudEmitTimer = 0;
  private simTime = 0;
  private seq = 1;
  private popupSeq = 1;
  private popups: ComboPopup[] = [];
  private resizeObserver: ResizeObserver;
  private lastSpeedTrapHit: Record<string, number> = {};
  private lastResult: ModeResultSummary | null = null;
  private lastSkidIntensity = 0;
  private lastTelegraphChirpTime = -10;
  private activeTelegraphs: Array<{ x: number; z: number; color: string }> = [];
  private chopperSweepPos = { x: 0, z: 0 };
  private readonly weather: WeatherState;
  private readonly photoMode = new PhotoModeController();
  private readonly replayBuf: ReplayBuffer = createReplayBuffer();
  private readonly replaySample = createReplayBuffer().frames[0];
  private replayActive = false;
  private replayPaused = false;
  private replaySpeed = 1.0;
  private replayProgress = 0;
  private radioToast: string | null = null;
  private radioToastTimer = 0;
  private slipstreamActive = false;
  private wrongWay = false;
  private lastGhostCode: string | null = null;
  private savedPlayerBeforeReplay: { x: number; y: number; z: number; heading: number; pitch: number; roll: number } | null = null;

  constructor(container: HTMLElement, initialSave: SaveDataV1, callbacks: EngineCallbacks) {
    this.save = initialSave;
    this.callbacks = callbacks;
    this.world = createBayshoreWorld();

    this.renderer = new StreetlineRenderer(container, initialSave.settings.graphics, () => {
      this.emitHud();
    });
    this.renderer.setTimeOfDay(initialSave.settings.timeOfDay);
    this.weather = createWeatherState(initialSave.settings.weather ?? 'clear');

    this.city = buildBayshoreCity(this.world, this.renderer.maxAnisotropy);
    this.city.setTimeOfDay(initialSave.settings.timeOfDay);
    this.city.setWeatherWetness(this.weather.wetness);
    this.renderer.scene.add(this.city.group);

    this.hazardPool = new HazardPoolManager(
      this.city.spikePool,
      this.city.telegraphPool,
      this.city.roadblockPool
    );
    this.ambient = new WorldAmbientSystem(this.world, this.city.chopperSpotlight);
    this.renderer.scene.add(this.ambient.group);

    this.vfx = new StreetArtVfxSystem();
    this.renderer.scene.add(this.vfx.group);

    this.audio = new ProceduralAudioEngine();
    this.audio.setVolumes(
      initialSave.settings.masterVolume,
      initialSave.settings.sfxVolume,
      initialSave.settings.musicVolume,
      initialSave.settings.muted
    );
    this.audio.setRadioStation(initialSave.settings.radioStation ?? 'synth');
    this.audio.setCabinMuffled(initialSave.settings.cameraMode === 'hood');

    // Spawn player cleanly in the right boulevard lane facing north toward skyline vista
    const spec = getVehicleSpec(initialSave.selectedVehicleId);
    const cust = initialSave.customizations[spec.id] ?? createDefaultCustomization(spec);
    this.audio.setVehicleArchetype(spec.archetype);
    this.renderer.setBloomEnabled(initialSave.settings.bloomEnabled ?? true);
    this.renderer.setShadowQuality(initialSave.settings.shadowQuality ?? '2048');
    this.renderer.setShakeIntensity(initialSave.settings.shakeIntensity ?? 1.0);
    this.renderer.setFovPunchEnabled(initialSave.settings.fovPunch ?? true);
    this.player = createVehicleState('player', spec, 4.4, 42, 0, 0);
    this.playerMesh = buildVehicleMesh(spec, cust, { maxAnisotropy: this.renderer.maxAnisotropy });
    this.renderer.scene.add(this.playerMesh.group);

    // Ambient traffic
    this.traffic = spawnTrafficCars(this.world, 22);
    for (const car of this.traffic) {
      const m = buildTrafficMesh(car.color);
      this.renderer.scene.add(m);
      this.trafficMeshes.push(m);
    }

    // Extraction truck mesh (visible in Lockdown)
    this.extractionTruckMesh = buildExtractionTruckMesh();
    this.extractionTruckMesh.visible = false;
    this.renderer.scene.add(this.extractionTruckMesh);

    // Ghost manager & input controller
    this.ghosts = new GhostManager(this.renderer.scene);
    this.input = new InputController({
      getPhase: () => this.phase,
      getShiftKeys: () => ({
        up: this.save.settings.shiftUpKey || 'KeyQ',
        down: this.save.settings.shiftDownKey || 'KeyZ',
        isDrag: Boolean(this.dragRace),
      }),
      onUnlockAudio: () => this.audio.unlock(true),
      onCycleCamera: () => this.cycleCamera(),
      onToggleMinimalHud: () => this.toggleMinimalHud(),
      onCycleRadio: () => this.cycleRadioStation(),
      onOpenMap: () => this.callbacks.onOpenMap(),
      onTogglePause: () => this.callbacks.onTogglePause(),
    });

    // Initial patrol cruiser
    this.syncCopCount();

    this.resizeObserver = new ResizeObserver(() => {
      this.renderer.resize(container.clientWidth, container.clientHeight);
    });
    this.resizeObserver.observe(container);
    this.renderer.resize(container.clientWidth, container.clientHeight);

    if (!this.renderer.isSoftwareGl) {
      this.renderer.renderer.compile(this.renderer.scene, this.renderer.camera);
    }

    this.lastTime = performance.now();
    this.emitHud();
    this.scheduleNextFrame();
  }

  public setTouchInput(patch: Partial<InputState>): void {
    this.input.setTouchInput(patch);
  }

  public setGamepadBindings(bindings: GamepadBindings): void {
    this.input.setGamepadBindings(bindings);
  }

  public getCanvas(): HTMLCanvasElement {
    return this.renderer.renderer.domElement;
  }

  public capturePhotoDataUrl(): string | null {
    try {
      this.renderer.render();
      return this.renderer.renderer.domElement.toDataURL('image/png');
    } catch {
      return null;
    }
  }

  public setPhase(phase: GamePhase): void {
    this.phase = phase;
    document.body.dataset.state =
      phase === 'playing' ? 'playing' : phase === 'paused' ? 'paused' : phase === 'result' ? 'gameover' : phase;
    if (phase !== 'playing') {
      this.input.clear();
    }
    if (phase === 'garage') {
      this.renderer.setTimeOfDay('sunset');
      this.city.setTimeOfDay('sunset');
    } else if (this.lockdown && phase === 'playing') {
      this.renderer.setTimeOfDay('blackout');
      this.city.setTimeOfDay('blackout');
    } else {
      this.renderer.setTimeOfDay(this.save.settings.timeOfDay);
      this.city.setTimeOfDay(this.save.settings.timeOfDay);
    }
    this.renderer.snapCameraToNext();
    this.syncSceneTransforms(0.016);
    this.emitHud();
  }

  public updateSave(nextSave: SaveDataV1, rebuildPlayerMesh = false): void {
    const vehicleChanged = nextSave.selectedVehicleId !== this.save.selectedVehicleId;
    const todChanged = nextSave.settings.timeOfDay !== this.save.settings.timeOfDay;
    const weatherChanged = (nextSave.settings.weather ?? 'clear') !== (this.save.settings.weather ?? 'clear');
    this.save = nextSave;
    this.audio.setVolumes(
      nextSave.settings.masterVolume,
      nextSave.settings.sfxVolume,
      nextSave.settings.musicVolume,
      nextSave.settings.muted
    );
    this.audio.setRadioStation(nextSave.settings.radioStation ?? 'synth');
    this.audio.setCabinMuffled(nextSave.settings.cameraMode === 'hood');
    this.renderer.applyQuality(nextSave.settings.graphics);
    this.renderer.setBloomEnabled(nextSave.settings.bloomEnabled ?? true);
    this.renderer.setShadowQuality(nextSave.settings.shadowQuality ?? '2048');
    this.renderer.setShakeIntensity(nextSave.settings.shakeIntensity ?? 1.0);
    this.renderer.setFovPunchEnabled(nextSave.settings.fovPunch ?? true);
    if (todChanged && !(this.lockdown && this.phase === 'playing')) {
      this.renderer.setTimeOfDay(nextSave.settings.timeOfDay);
      this.city.setTimeOfDay(nextSave.settings.timeOfDay);
    }
    if (weatherChanged) {
      setWeatherPreset(this.weather, nextSave.settings.weather ?? 'clear', this.photoMode.active);
      this.city.setWeatherWetness(this.weather.wetness);
    }
    if (vehicleChanged || rebuildPlayerMesh) {
      this.rebuildPlayerVehicleMesh();
    }
    this.emitHud();
  }

  private rebuildPlayerVehicleMesh(): void {
    const spec = getVehicleSpec(this.save.selectedVehicleId);
    const cust = this.save.customizations[spec.id] ?? createDefaultCustomization(spec);
    this.audio.setVehicleArchetype(spec.archetype);
    const pos = { x: this.player.x, y: this.player.y, z: this.player.z, h: this.player.heading };
    this.renderer.scene.remove(this.playerMesh.group);
    this.playerMesh.wrapTexture?.dispose();
    disposeObject3D(this.playerMesh.group, { skipTextures: getSharedVehicleTextures() });
    this.player.specId = spec.id;
    this.player.maxHp = computeEffectiveStats(spec, cust).maxHp;
    this.player.hp = this.player.maxHp;
    this.playerMesh = buildVehicleMesh(spec, cust, { maxAnisotropy: this.renderer.maxAnisotropy });
    this.playerMesh.group.position.set(pos.x, pos.y, pos.z);
    this.playerMesh.group.rotation.y = pos.h;
    this.renderer.scene.add(this.playerMesh.group);
  }

  public rotateGarageCamera(deltaYaw: number): void {
    this.renderer.rotateGarageOrbit(deltaYaw);
  }

  public cycleCamera(): void {
    const order: CameraMode[] = ['chaseNear', 'chaseFar', 'hood', 'bumper', 'cinematicDrift'];
    const idx = order.indexOf(this.save.settings.cameraMode);
    this.save.settings.cameraMode = order[(idx + 1) % order.length];
    this.audio.setCabinMuffled(this.save.settings.cameraMode === 'hood');
    this.callbacks.onSaveChanged({ ...this.save });
    this.emitHud();
  }

  public cycleRadioStation(): void {
    const next = this.audio.cycleRadioStation();
    this.save.settings.radioStation = next;
    this.radioToast = `RADIO · ${RADIO_STATION_LABELS[next]}`;
    this.radioToastTimer = 2.4;
    this.callbacks.onSaveChanged({ ...this.save });
    this.emitHud();
  }

  public setWeather(preset: WeatherPreset): void {
    this.save.settings.weather = preset;
    setWeatherPreset(this.weather, preset, this.photoMode.active);
    this.city.setWeatherWetness(this.weather.wetness);
    this.callbacks.onSaveChanged({ ...this.save });
    this.emitHud();
  }

  public enterPhotoMode(): void {
    this.photoMode.enter(this.player.heading);
    this.emitHud();
  }

  public exitPhotoMode(): void {
    this.photoMode.exit();
    this.renderer.setPhotoExposureBias(0);
    this.renderer.snapCameraToNext();
    this.emitHud();
  }

  public orbitPhotoMode(deltaYaw: number, deltaPitch: number): void {
    this.photoMode.orbit(deltaYaw, deltaPitch);
  }

  public zoomPhotoMode(delta: number): void {
    this.photoMode.zoom(delta);
  }

  public patchPhotoMode(patch: {
    fov?: number;
    tiltDeg?: number;
    exposureBias?: number;
    vignette?: boolean;
    letterbox?: boolean;
  }): void {
    this.photoMode.updatePose(patch);
    if (patch.exposureBias !== undefined) {
      this.renderer.setPhotoExposureBias(patch.exposureBias);
    }
    this.emitHud();
  }

  public getPhotoModeState() {
    return this.photoMode.getState();
  }

  public enterReplay(): void {
    if (this.replayBuf.count < 10) return;
    this.replayActive = true;
    this.replayPaused = false;
    this.replaySpeed = 1.0;
    this.replayProgress = 0;
    this.savedPlayerBeforeReplay = {
      x: this.player.x,
      y: this.player.y,
      z: this.player.z,
      heading: this.player.heading,
      pitch: this.player.pitch,
      roll: this.player.roll,
    };
    this.emitHud();
  }

  public exitReplay(): void {
    this.replayActive = false;
    if (this.savedPlayerBeforeReplay) {
      Object.assign(this.player, this.savedPlayerBeforeReplay);
      this.savedPlayerBeforeReplay = null;
    }
    this.renderer.snapCameraToNext();
    this.emitHud();
  }

  public setReplayPaused(paused: boolean): void {
    this.replayPaused = paused;
    this.emitHud();
  }

  public setReplaySpeed(speed: number): void {
    this.replaySpeed = Math.max(0.25, Math.min(2, speed));
    this.emitHud();
  }

  public scrubReplay(norm: number): void {
    this.replayProgress = Math.max(0, Math.min(1, norm));
    this.emitHud();
  }

  public importGhostCode(code: string): boolean {
    const trimmed = code.trim();
    if (!trimmed.startsWith('G1:')) return false;
    const key = this.streetRace?.course.id ?? this.dragRace?.course.id ?? this.driftPro?.course.id ?? 'street_circuit';
    this.save.bestGhosts = { ...(this.save.bestGhosts ?? {}), [key]: trimmed };
    this.lastGhostCode = trimmed;
    this.initGhostForEvent(key);
    this.callbacks.onSaveChanged({ ...this.save });
    this.pushPopup('GHOST IMPORTED', key.replace(/_/g, ' ').toUpperCase(), '#00f0ff');
    this.emitHud();
    return true;
  }

  public toggleCloakedTags(): void {
    this.save.settings.cloakedTags = !this.save.settings.cloakedTags;
    this.callbacks.onSaveChanged({ ...this.save });
    this.emitHud();
  }

  public toggleSpeedUnit(): void {
    this.save.settings.speedUnit = this.save.settings.speedUnit === 'mph' ? 'kmh' : 'mph';
    this.callbacks.onSaveChanged({ ...this.save });
    this.emitHud();
  }

  public toggleMinimalHud(): void {
    this.save.settings.minimalHud = !(this.save.settings.minimalHud ?? false);
    this.callbacks.onSaveChanged({ ...this.save });
    this.emitHud();
  }

  public toggleMute(): void {
    this.save.settings.muted = !this.save.settings.muted;
    this.audio.setVolumes(
      this.save.settings.masterVolume,
      this.save.settings.sfxVolume,
      this.save.settings.musicVolume,
      this.save.settings.muted
    );
    this.callbacks.onSaveChanged({ ...this.save });
    this.emitHud();
  }

  public setTimeOfDay(tod: TimeOfDay): void {
    this.save.settings.timeOfDay = tod;
    this.renderer.setTimeOfDay(tod);
    this.city.setTimeOfDay(tod);
    this.callbacks.onSaveChanged({ ...this.save });
    this.emitHud();
  }

  public resetPlayerVehicle(): void {
    resetVehicleToSafe(this.player);
    this.emitHud();
  }

  private pushPopup(label: string, value: string | undefined, color: string): void {
    this.popups.push({
      id: this.popupSeq++,
      label,
      value,
      color,
      age: 0,
      ttl: 1.9,
    });
    if (this.popups.length > 5) this.popups.shift();
  }

  private clearModeActors(): void {
    this.streetRace = null;
    this.takeover = null;
    this.dragRace = null;
    this.driftPro = null;
    this.linkup = null;
    this.hotPursuit = null;
    this.lockdown = null;
    this.spikeHazards = [];
    this.roadblocks = [];
    this.activeTelegraphs = [];
    this.pursuitCoord.reset();
    this.activeSideBetEscrow = 0;
    this.activeSideBetRival = null;
    this.activeIsQualifier = false;
    this.activeIsGrand = false;
    this.city.checkpointArch.visible = false;
    this.city.nextCheckpointRing.visible = false;
    this.city.dragTreeGroup.visible = false;
    for (const c of this.city.routeChevronPool.children) c.visible = false;
    this.city.lockdownDome.visible = false;
    this.extractionTruckMesh.visible = false;
    this.city.lockupMeshes.forEach((m) => (m.visible = false));

    const sharedTex = getSharedVehicleTextures();
    for (const [, bundle] of this.racerMeshes) {
      this.renderer.scene.remove(bundle.group);
      bundle.wrapTexture?.dispose();
      disposeObject3D(bundle.group, { skipTextures: sharedTex });
    }
    this.racerMeshes.clear();
    if (this.dragRivalMesh) {
      this.renderer.scene.remove(this.dragRivalMesh.group);
      this.dragRivalMesh.wrapTexture?.dispose();
      disposeObject3D(this.dragRivalMesh.group, { skipTextures: sharedTex });
      this.dragRivalMesh = null;
    }
    this.ghosts.clear();

    // Restore smashed world props on new event
    for (const act of this.world.activities) {
      if (act.kind === 'billboard' || act.kind === 'crate') {
        act.smashed = false;
        const m = this.city.smashMeshes.get(act.id);
        if (m) m.visible = true;
      }
    }
  }

  private spawnRacerMeshes(racers: RacerAiState[]): void {
    for (const r of racers) {
      const spec = getVehicleSpec(r.vehicle.specId);
      const cust = createDefaultCustomization(spec);
      cust.primaryColor = r.color;
      cust.accentColor = r.accentColor;
      const bundle = buildVehicleMesh(spec, cust, { maxAnisotropy: 2 });
      this.syncBundle(bundle, r.vehicle, false);
      this.renderer.scene.add(bundle.group);
      this.racerMeshes.set(r.id, bundle);
    }
  }

  private initGhostForEvent(key: string): void {
    this.ghosts.initForEvent(key, this.save);
  }

  public startFreeRoam(): void {
    this.clearModeActors();
    this.mode = 'freeRoam';
    this.renderer.setTimeOfDay(this.save.settings.timeOfDay);
    this.city.setTimeOfDay(this.save.settings.timeOfDay);
    this.player.hp = this.player.maxHp;
    this.player.puncturedTimer = 0;
    this.player.empSlowTimer = 0;
    this.setPhase('playing');
    this.pushPopup('FREE ROAM', 'BAYSHORE', '#f5d000');
  }

  public startMode(
    mode: GameModeId,
    options: {
      courseId?: string;
      sideBetRival?: string | null;
      sideBetAmount?: number;
      hotPursuitRole?: HotPursuitRole;
      isQualifier?: boolean;
      isGrand?: boolean;
    } = {}
  ): void {
    this.clearModeActors();
    clearReplayBuffer(this.replayBuf);
    this.replayActive = false;
    this.mode = mode;
    this.techSlots = createPursuitTechSlots();
    this.player.hp = this.player.maxHp;
    this.player.puncturedTimer = 0;
    this.player.empSlowTimer = 0;
    this.player.vx = 0;
    this.player.vz = 0;
    this.player.speed = 0;
    this.activeIsQualifier = Boolean(options.isQualifier);
    this.activeIsGrand = Boolean(options.isGrand);

    if (mode === 'freeRoam') {
      this.startFreeRoam();
      return;
    }

    if (mode === 'streetRace') {
      const course = this.world.courses[options.courseId ?? 'street_circuit'];
      let betRival = options.sideBetRival ?? null;
      let betAmount = options.sideBetAmount ?? 0;
      if (betRival && betAmount > 0) {
        if (escrowSideBet(this.save, betAmount)) {
          this.activeSideBetEscrow = betAmount;
          this.activeSideBetRival = betRival;
          this.callbacks.onSaveChanged({ ...this.save });
        } else {
          this.pushPopup('INSUFFICIENT FUNDS', `BET CANCELLED`, '#ff5f00');
          betRival = null;
          betAmount = 0;
        }
      }
      this.streetRace = createStreetRace(course, betRival, betAmount, 4);
      const wp0 = course.waypoints[0];
      const wp1 = course.waypoints[1] ?? wp0;
      const h = Math.atan2(-(wp1.x - wp0.x), -(wp1.z - wp0.z));
      this.placePlayer(wp0.x, wp0.z, h);
      this.spawnRacerMeshes(this.streetRace.racers);
      this.initGhostForEvent(`streetRace:${options.courseId ?? 'street_circuit'}`);
      this.pushPopup(
        this.activeIsGrand ? 'THE GRAND' : this.activeIsQualifier ? 'QUALIFIER' : 'STREET RACE',
        course.name,
        '#f5d000'
      );
    } else if (mode === 'takeover') {
      const course = this.world.courses.takeover_docks;
      this.takeover = createTakeover(course);
      this.placePlayer(600, 580, 0);
      this.pushPopup('TAKEOVER', 'CHAIN DRIFTS & SMASH', '#ff5f00');
    } else if (mode === 'dragRace') {
      const course = this.world.courses[options.courseId ?? 'drag_quarter'];
      this.dragRace = createDragRace(course);
      const start = course.waypoints[0];
      // Player sits cleanly in RIGHT lane; physical 3D rival muscle car lines up in LEFT lane!
      this.placePlayer(start.x + 4.2, start.z, 0);
      const rivalSpec = getVehicleSpec('ironclad_v8');
      const rivalCust = createDefaultCustomization(rivalSpec);
      rivalCust.primaryColor = '#1e3a8a';
      rivalCust.accentColor = '#f5d000';
      rivalCust.spoiler = 'ducktail';
      this.dragRivalMesh = buildVehicleMesh(rivalSpec, rivalCust, { maxAnisotropy: 2 });
      this.dragRivalMesh.group.position.set(start.x - 4.2, 0, start.z);
      this.renderer.scene.add(this.dragRivalMesh.group);
      this.city.dragTreeGroup.position.set(start.x, 0, start.z - 8);
      this.city.dragTreeGroup.visible = true;
      this.initGhostForEvent(`dragRace:${options.courseId ?? 'drag_quarter'}`);
      this.pushPopup('DRAG RACE', 'HIT GREEN LAUNCH', '#00f0ff');
    } else if (mode === 'driftPro') {
      const course = this.world.courses.drift_hills;
      this.driftPro = createDriftPro(course);
      const wp0 = course.waypoints[0];
      const wp1 = course.waypoints[1] ?? wp0;
      const h = Math.atan2(-(wp1.x - wp0.x), -(wp1.z - wp0.z));
      this.placePlayer(wp0.x, wp0.z, h);
      this.spawnRacerMeshes([this.driftPro.paceRival]);
      this.initGhostForEvent('driftPro:drift_hills');
      this.pushPopup('DRIFT PRO', 'TANDEM TOUGE', '#ff2e93');
    } else if (mode === 'linkup') {
      const course = this.world.courses.linkup_chaos;
      this.linkup = createLinkup(course);
      this.placePlayer(600, 580, 0);
      addHeat(this.pursuit, 110);
      this.pursuit.fsm = 'pursuit';
      this.syncCopCount();
      this.pushPopup('LINKUP RIOT', '3 ROUNDS · HEAT RISING', '#ff5f00');
    } else if (mode === 'hotPursuit') {
      const role = options.hotPursuitRole ?? this.save.hotPursuitRole;
      this.save.hotPursuitRole = role;
      const course = this.world.courses.hot_pursuit;
      this.hotPursuit = createHotPursuit(course, role);
      const wp0 = course.waypoints[0];
      const wp1 = course.waypoints[1] ?? wp0;
      const h = Math.atan2(-(wp1.x - wp0.x), -(wp1.z - wp0.z));
      this.placePlayer(wp0.x, wp0.z, h);
      if (role === 'cop') {
        this.spawnRacerMeshes(this.hotPursuit.racers);
        this.pushPopup('HOT PURSUIT', 'COP INTERCEPTOR', '#00f0ff');
      } else {
        addHeat(this.pursuit, 210);
        this.pursuit.fsm = 'pursuit';
        this.syncCopCount();
        this.pushPopup('HOT PURSUIT', 'EVADE & FINISH', '#ff2e93');
      }
    } else if (mode === 'lockdown') {
      this.lockdown = createLockdown(this.world.lockups, this.world.extractionRoute);
      this.placePlayer(0, 140, 0);
      this.renderer.setTimeOfDay('blackout');
      this.city.setTimeOfDay('blackout');
      this.city.lockdownDome.visible = true;
      this.extractionTruckMesh.visible = true;
      this.city.lockupMeshes.forEach((m) => (m.visible = true));
      this.spawnRacerMeshes(this.lockdown.rivalCrews);
      addHeat(this.pursuit, 160);
      this.pursuit.fsm = 'pursuit';
      this.syncCopCount();
      this.pushPopup('LOCKDOWN', 'RAID LOCKUPS & EXTRACT', '#ff1f5a');
    }

    this.setPhase('playing');
  }

  public placePlayer(x: number, z: number, heading: number): void {
    this.player.x = x;
    this.player.z = z;
    this.player.y = 0;
    this.player.heading = heading;
    this.player.vx = 0;
    this.player.vy = 0;
    this.player.vz = 0;
    this.player.speed = 0;
    this.player.lastSafeX = x;
    this.player.lastSafeZ = z;
    this.player.lastSafeHeading = heading;
  }

  public restartCurrentEvent(): void {
    if (this.mode === 'freeRoam') {
      this.startFreeRoam();
    } else {
      this.startMode(this.mode, {
        hotPursuitRole: this.hotPursuit?.role ?? this.save.hotPursuitRole,
      });
    }
  }

  private syncCopCount(): void {
    const desired = getDesiredCopMix(this.pursuit.heat);
    while (this.cops.length < desired.length) {
      const idx = this.cops.length;
      const type = desired[idx];
      const ang = this.player.heading + Math.PI + (idx - 1) * 0.55;
      const spawnDist = this.pursuit.heat === 0 ? 220 : 120;
      const cop = spawnCopUnit(
        `cop_${idx}`,
        type,
        this.player.x - Math.sin(ang) * spawnDist,
        this.player.z - Math.cos(ang) * spawnDist,
        this.player.heading
      );
      this.cops.push(cop);
      const spec = getVehicleSpec(cop.vehicle.specId);
      const cust = createDefaultCustomization(spec);
      cust.primaryColor = type === 'rhino' ? '#0f172a' : type === 'undercover' ? '#1e293b' : '#111827';
      cust.accentColor = '#f8fafc';
      cust.spoiler = type === 'undercover' ? 'gt' : 'none';
      const mesh = buildVehicleMesh(spec, cust, { isCop: true, maxAnisotropy: 2 });
      this.renderer.scene.add(mesh.group);
      this.copMeshes.set(cop.id, mesh);
    }
  }

  private readCombinedInput(): InputState {
    return this.input.readCombined();
  }

  private finishMode(summary: ModeResultSummary): void {
    const mult = heatMultiplier(this.pursuit.heat);
    const stageBonus = this.activeIsGrand ? 2.2 : this.activeIsQualifier ? 1.5 : 1.0;
    const totalCash = Math.round(summary.cashEarned * (summary.mode === 'lockdown' ? 1 : mult) * stageBonus);
    summary.cashEarned = totalCash;
    summary.isQualifier = this.activeIsQualifier;
    summary.isGrand = this.activeIsGrand;

    // Settle escrowed side-bet cleanly (deducted at race start; 2x returned on win)
    if (this.activeSideBetEscrow > 0 && this.activeSideBetRival) {
      const wonBet = summary.won;
      settleSideBet(this.save, this.activeSideBetEscrow, wonBet);
      recordRivalOutcome(this.save, this.activeSideBetRival, wonBet);
      this.activeSideBetEscrow = 0;
      this.activeSideBetRival = null;
    }

    if (summary.won) {
      if (summary.mode === 'lockdown') {
        bankSessionCash(this.save, totalCash);
        incrementContract(this.save, 'lockdownExtracts', 1);
        if (summary.extractedRideId && !this.save.ownedVehicleIds.includes(summary.extractedRideId)) {
          this.save.ownedVehicleIds.push(summary.extractedRideId);
        }
      } else {
        this.save.unbankedCash += totalCash;
        incrementContract(this.save, 'racesWon', 1);
      }
      if (summary.score !== undefined) {
        const prev = this.save.bestScores[summary.mode] ?? 0;
        if (summary.score > prev) this.save.bestScores[summary.mode] = summary.score;
        summary.bestScore = Math.max(prev, summary.score);
      }
      if (this.activeIsGrand) {
        const nextStage = (this.save.grandStage ?? 0) + 1;
        if (nextStage >= 3) {
          this.save.grandWon = true;
          this.save.grandStage = 0;
          summary.grandStage = 3;
          this.pushPopup('THE GRAND CHAMPION!', 'SEASON CROWNED', '#f5d000');
        } else {
          this.save.grandStage = nextStage;
          summary.grandStage = nextStage;
        }
      } else {
        advanceCalendarDay(this.save, this.activeIsQualifier || this.save.weekDay === 7);
      }
      rotateContractsIfNeeded(this.save);
    } else {
      if (summary.mode === 'lockdown') {
        forfeitSessionCash(this.save);
      } else {
        this.save.unbankedCash += Math.round(totalCash * 0.5);
      }
    }

    if (summary.photoFinish) {
      this.pushPopup('PHOTO FINISH!', summary.won ? 'BY A BUMPER!' : 'RAZOR CLOSE', '#f5d000');
      this.hitstopTimer = Math.max(this.hitstopTimer, 0.04);
    }

    this.ghosts.persistIfBetter(summary, this.save);

    addSpeedPassXp(this.save, summary.xpEarned);
    addHeat(this.pursuit, summary.heatDelta);
    this.syncCopCount();
    this.audio.playBeep(summary.won ? 880 : 220, 0.25);

    this.activeIsQualifier = false;
    this.activeIsGrand = false;
    this.lastResult = summary;
    this.callbacks.onSaveChanged({ ...this.save });
    if (summary.won) {
      this.audio.playFinishAirhorn();
      if (summary.mode === 'hotPursuit' && this.save.hotPursuitRole === 'cop') {
        addCopRankXp(this.save, 160);
      }
      if (summary.mode === 'lockdown' && this.lockdown?.carriedHotRide) {
        addExtractedHotRide(this.save, this.lockdown.carriedHotRide);
      }
    }
    const ghostKey = this.streetRace?.course.id ?? this.dragRace?.course.id ?? this.driftPro?.course.id;
    if (ghostKey && this.save.bestGhosts?.[ghostKey]) {
      this.lastGhostCode = this.save.bestGhosts[ghostKey];
    }
    this.setPhase('result');
    this.callbacks.onResult(summary);
  }

  private stepSimulation(dt: number): void {
    this.simTime += dt;

    // Transient radio toast countdown
    if (this.radioToastTimer > 0) {
      this.radioToastTimer = Math.max(0, this.radioToastTimer - dt);
      if (this.radioToastTimer <= 0) this.radioToast = null;
    }

    // Dynamic weather state machine + thunder audio
    const wEv = stepWeather(this.weather, dt, {
      allowLightning: !this.photoMode.active,
      reducedFlash: this.save.settings.colorblindSafe,
    });
    if (wEv.thunderTriggered && this.phase === 'playing') {
      this.audio.playThunderclap(0.85);
    }

    // Popups lifetime update
    for (let i = this.popups.length - 1; i >= 0; i--) {
      this.popups[i].age += dt;
      if (this.popups[i].age >= this.popups[i].ttl) this.popups.splice(i, 1);
    }

    // Replay playback freezes simulation cleanly
    if (this.replayActive) {
      if (!this.replayPaused) {
        const dur = Math.max(0.5, getReplayDuration(this.replayBuf));
        this.replayProgress = (this.replayProgress + (dt * this.replaySpeed) / dur) % 1;
      }
      if (sampleReplayAt(this.replayBuf, this.replayProgress, this.replaySample)) {
        const p = this.replaySample.player;
        this.player.x = p.x;
        this.player.y = p.y;
        this.player.z = p.z;
        this.player.heading = p.heading;
        this.player.pitch = p.pitch;
        this.player.roll = p.roll;
        this.player.steerAngle = p.steer;
        this.player.speed = p.speed;
        this.player.drifting = p.drifting;
      }
      return;
    }

    if (this.photoMode.active) {
      return;
    }

    // Ambient traffic runs on title + playing (reactive panic swerving + synchronized traffic signals)
    stepTrafficCars(
      this.traffic,
      this.world,
      dt,
      this.phase === 'playing' ? this.player : undefined,
      this.pursuit.fsm === 'pursuit',
      this.simTime
    );

    if (this.phase !== 'playing') {
      this.audio.updateDriving(0.14, 0, false, this.getPlayerCust().exhaust, false, false, false, this.simTime);
      return;
    }

    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      return;
    }

    const input = this.readCombinedInput();
    const spec = getVehicleSpec(this.save.selectedVehicleId);
    const cust = this.getPlayerCust();
    const stats = computeEffectiveStats(spec, cust);
    const driftPro = cust.upgrades.tires === 'driftPro';
    const txMode = this.save.settings.transmissionMode ?? 'auto';

    // Aerodynamic slipstream drafting check behind nearby racers & traffic
    const draftTargets: Array<{ x: number; z: number; heading: number; speed: number }> = [];
    for (let i = 0; i < this.traffic.length; i++) draftTargets.push(this.traffic[i]);
    if (this.streetRace) {
      for (const r of this.streetRace.racers) draftTargets.push(r.vehicle);
    }
    const slipstreamBoost = computeSlipstreamBoost(this.player, draftTargets);
    this.slipstreamActive = slipstreamBoost > 0.15;
    if (this.slipstreamActive) {
      addBurstCharge(this.player.nitrous, dt * 14 * slipstreamBoost, 'draft');
    }

    // Step player vehicle physics (progressive slip curve + district surface + dynamic weather + slipstream)
    const physEv = stepVehiclePhysics(
      this.player,
      spec,
      stats,
      input,
      this.world,
      dt,
      driftPro,
      true,
      txMode,
      cust.upgrades.tires,
      {
        gripMultiplier: this.weather.gripMultiplier,
        aquaplaneDrag: this.weather.aquaplaneDrag,
        slipstreamBoost,
      }
    );
    this.lastSkidIntensity = physEv.skidIntensity ?? 0;

    // Record 20 Hz rolling replay frame (zero allocation)
    stepReplayRecorder(this.replayBuf, dt, (slot) => {
      slot.player.active = true;
      slot.player.kind = 0;
      slot.player.x = this.player.x;
      slot.player.y = this.player.y;
      slot.player.z = this.player.z;
      slot.player.heading = this.player.heading;
      slot.player.pitch = this.player.pitch;
      slot.player.roll = this.player.roll;
      slot.player.steer = this.player.steerAngle;
      slot.player.speed = this.player.speed;
      slot.player.drifting = this.player.drifting;
      slot.player.braking = input.brake > 0.15;
      slot.player.boostTier = this.player.nitrous.burstActiveTier;
      slot.player.hpRatio = this.player.hp / Math.max(1, this.player.maxHp);
      let aiIdx = 0;
      const racers = this.streetRace?.racers ?? this.hotPursuit?.racers ?? [];
      for (const r of racers) {
        if (aiIdx >= REPLAY_MAX_ACTORS) break;
        const a = slot.actors[aiIdx++];
        a.active = true;
        a.kind = 1;
        a.x = r.vehicle.x;
        a.y = r.vehicle.y;
        a.z = r.vehicle.z;
        a.heading = r.vehicle.heading;
        a.speed = r.vehicle.speed;
      }
    });

    // Wrong-way check in active circuit/sprint races
    this.wrongWay = false;
    if (this.streetRace && this.streetRace.countdownTimer <= 0 && Math.abs(this.player.speed) > 10) {
      const wps = this.streetRace.course.waypoints;
      const targetWp = wps[this.streetRace.playerWaypoint % wps.length];
      if (targetWp) {
        const dx = targetWp.x - this.player.x;
        const dz = targetWp.z - this.player.z;
        const len = Math.hypot(dx, dz);
        if (len > 15) {
          const fx = -Math.sin(this.player.heading);
          const fz = -Math.cos(this.player.heading);
          const dot = (dx * fx + dz * fz) / len;
          this.wrongWay = dot < -0.5;
        }
      }
    }

    if (physEv.shiftedGear) {
      this.audio.playShiftClunk();
    }
    if (physEv.triggeredBurstTier !== 0 && physEv.burstLabel) {
      const bTier: 1 | 2 | 3 = physEv.triggeredBurstTier;
      this.renderer.addShake(0.32 + bTier * 0.14);
      this.audio.playBurstChime(bTier, cust.chimePack);
      this.vfx.emitBurstShockwave(this.player.x, this.player.y, this.player.z, bTier, this.save.settings.cloakedTags);
      this.pushPopup(physEv.burstLabel, `+${bTier * 15} MPH`, bTier === 3 ? '#00f0ff' : bTier === 2 ? '#ff5f00' : '#f5d000');
    }
    if (physEv.wallImpact > 16) {
      this.renderer.addShake(Math.min(0.65, physEv.wallImpact * 0.02));
      this.audio.playCrash(Math.min(1, physEv.wallImpact / 40));
      if (physEv.impactDirX !== undefined && physEv.impactDirZ !== undefined) {
        this.vfx.emitDirectionalSparks(
          this.player.x,
          this.player.y,
          this.player.z,
          physEv.impactDirX,
          physEv.impactDirZ,
          Math.max(14, physEv.wallImpact * 0.7),
          14
        );
      } else {
        this.vfx.emitImpactSparks(this.player.x, this.player.y, this.player.z, 12);
      }
      if ((physEv.hitStopSec ?? 0) > 0) this.hitstopTimer = physEv.hitStopSec ?? 0;
    }
    if (physEv.bigAirLanded > 0) {
      const qLabel = physEv.landingQuality === 'clean' ? 'CLEAN LANDING' : physEv.landingQuality === 'rough' ? 'ROUGH LANDING' : 'BIG AIR!';
      const qCol = physEv.landingQuality === 'clean' ? '#10b981' : physEv.landingQuality === 'rough' ? '#ff5f00' : '#00f0ff';
      this.pushPopup(qLabel, `${physEv.bigAirLanded.toFixed(1)}s`, qCol);
      if (this.takeover) awardTakeoverPoints(this.takeover, Math.round(physEv.bigAirLanded * 1600), 1);
      if (this.linkup) recordLinkupJump(this.linkup, physEv.bigAirLanded);
    }
    if (physEv.driftEndedDistance > 0) {
      this.pushPopup('DRIFT CHAIN', `${Math.round(physEv.driftEndedDistance)}m`, '#ff2e93');
      incrementContract(this.save, 'drifts', 1);
    }

    // Pursuit Tech actions
    stepPursuitTechCooldowns(this.techSlots, dt);
    const activeTargets: VehicleState[] = [
      ...this.cops.map((c) => c.vehicle),
      ...(this.hotPursuit?.racers.map((r) => r.vehicle) ?? []),
      ...(this.streetRace?.racers.map((r) => r.vehicle) ?? []),
    ];

    if (input.techJustPressed.spikeStrip) {
      const strip = deploySpikeStrip(this.player, this.techSlots[0], this.spikeHazards, this.seq++);
      if (strip) {
        this.pushPopup('SPIKE STRIP', 'DEPLOYED', '#f5d000');
        this.audio.playBeep(520, 0.08);
      }
    }
    if (input.techJustPressed.esf) {
      if (activateEsfShield(this.player, this.techSlots[2])) {
        this.pushPopup('ESF SHIELD', 'IMMUNE TO SPIKES', '#00f0ff');
        this.audio.playEmpPulse();
      }
    }
    const empRes = stepEmpLock(this.player, this.techSlots[1], input.techJustPressed.emp, activeTargets, dt);
    if (empRes.fired && empRes.hitTarget) {
      this.pushPopup('EMP HIT', 'TARGET SLOWED', '#00f0ff');
      this.audio.playEmpPulse();
      this.vfx.emitBurstShockwave(empRes.hitTarget.x, empRes.hitTarget.y, empRes.hitTarget.z, 3, false);
    }

    // Spike strip hits across all vehicles
    const spikeHits = stepSpikeStrips(this.spikeHazards, [this.player, ...activeTargets], dt);
    for (const sh of spikeHits) {
      if (sh.vehicle.id === 'player') {
        this.pushPopup(sh.blockedByEsf ? 'ESF BLOCKED' : 'TIRES PUNCTURED!', sh.blockedByEsf ? 'SPIKE IMMUNE' : 'REPAIR AT GAS', sh.blockedByEsf ? '#00f0ff' : '#ff1f5a');
      } else {
        this.pushPopup('SPIKE HIT!', '+TAKEDOWN DMG', '#f5d000');
      }
    }

    // World activities: near-miss, drafting, smashables, speed traps, gas stations, safehouses
    this.stepWorldInteractions(dt, stats.burstGainMult);

    // Police AI & Heat 1-5 FSM (skipped in Cop role)
    this.activeTelegraphs = [];
    if (this.hotPursuit?.role !== 'cop') {
      const pOut = stepPursuitSystem(
        this.pursuit,
        this.cops,
        this.player,
        this.world,
        this.spikeHazards,
        this.roadblocks,
        dt,
        this.seq++,
        this.mode === 'lockdown' || this.mode === 'hotPursuit',
        this.simTime
      );
      this.chopperSweepPos.x = pOut.chopperSweepX;
      this.chopperSweepPos.z = pOut.chopperSweepZ;
      if (pOut.spikeTelegraph) {
        this.activeTelegraphs.push({ x: pOut.spikeTelegraph.x, z: pOut.spikeTelegraph.z, color: '#ff1f5a' });
      }
      if (pOut.empTelegraph) {
        this.activeTelegraphs.push({ x: pOut.empTelegraph.x, z: pOut.empTelegraph.z, color: '#00f0ff' });
      }
      if (this.activeTelegraphs.length > 0 && this.simTime - this.lastTelegraphChirpTime > 0.65) {
        this.lastTelegraphChirpTime = this.simTime;
        this.audio.playTelegraphChirp();
      }
      if (pOut.evadedBonus > 0) {
        this.save.unbankedCash += pOut.evadedBonus;
        incrementContract(this.save, 'pursuitsEvaded', 1);
        this.pushPopup('ESCAPED!', `+$${pOut.evadedBonus.toLocaleString()}`, '#10b981');
        this.audio.playBeep(880, 0.22);
      }
      if (pOut.busted) {
        const lost = forfeitSessionCash(this.save);
        this.finishMode({
          mode: this.mode,
          title: 'BUSTED',
          won: false,
          reason: lost > 0 ? `Lost $${lost.toLocaleString()} unbanked session cash.` : 'Pinned by BPD task force.',
          cashEarned: 0,
          xpEarned: 120,
          heatDelta: 0,
          timeSec: this.simTime,
        });
        return;
      }
      this.syncCopCount();
      // Roadblock breach / impact physics & dispatch chatter cues
      const cueCbs = {
        onPopup: (label: string, value: string | undefined, color: string) => this.pushPopup(label, value, color),
        onShake: (amt: number) => this.renderer.addShake(amt),
      };
      this.pursuitCoord.syncAudioCues(
        this.pursuit.heat,
        this.pursuit.spotterActive,
        this.roadblocks.length,
        this.audio,
        cueCbs
      );
      const rbHitStop = this.pursuitCoord.handleRoadblockCollisions(
        this.roadblocks,
        this.player,
        this.audio,
        this.vfx,
        cueCbs
      );
      if (rbHitStop > 0) this.hitstopTimer = Math.max(this.hitstopTimer, rbHitStop);
    }

    // Active Game Mode Step
    if (this.streetRace) {
      if (this.streetRace.countdownTimer <= 0) {
        const totalLaps = this.streetRace.course.isSprint ? 1 : this.streetRace.course.laps;
        for (const r of this.streetRace.racers) {
          stepRacerAi(
            r,
            this.streetRace.course.waypoints,
            !this.streetRace.course.isSprint,
            this.player,
            this.world,
            dt,
            totalLaps
          );
          resolveVehicleToVehicleCollision(this.player, r.vehicle, 1.4, 1.4, spec, getVehicleSpec(r.vehicle.specId));
        }
      }
      const srEv = stepStreetRace(this.streetRace, this.player, dt);
      if (this.streetRace.countdownTimer <= 0) {
        this.ghosts.recordAndPlayback(
          this.streetRace.elapsed,
          this.player.x,
          this.player.y,
          this.player.z,
          this.player.heading,
          dt,
          this.renderer.camera.position
        );
      }
      if (srEv.checkpointHit) this.audio.playBeep(740, 0.08);
      if (srEv.completed && this.streetRace.result) {
        this.finishMode(this.streetRace.result);
        return;
      }
    } else if (this.takeover) {
      if (stepTakeover(this.takeover, this.player, dt) && this.takeover.result) {
        this.finishMode(this.takeover.result);
        return;
      }
    } else if (this.dragRace) {
      if (this.dragRace.phase === 'racing') {
        this.ghosts.recordAndPlayback(
          this.dragRace.raceTime,
          this.player.x,
          this.player.y,
          this.player.z,
          this.player.heading,
          dt,
          this.renderer.camera.position
        );
      }
      if (stepDragRace(this.dragRace, this.player, input, dt) && this.dragRace.result) {
        this.finishMode(this.dragRace.result);
        return;
      }
    } else if (this.driftPro) {
      stepRacerAi(this.driftPro.paceRival, this.driftPro.course.waypoints, false, this.player, this.world, dt);
      this.ghosts.recordAndPlayback(
        this.driftPro.elapsed,
        this.player.x,
        this.player.y,
        this.player.z,
        this.player.heading,
        dt,
        this.renderer.camera.position
      );
      if (stepDriftPro(this.driftPro, this.player, dt) && this.driftPro.result) {
        this.finishMode(this.driftPro.result);
        return;
      }
    } else if (this.linkup) {
      const luEv = stepLinkup(this.linkup, this.player, dt);
      if (luEv.roundCleared) {
        this.pushPopup('ROUND CLEARED!', `HEAT UP`, '#f5d000');
        addHeat(this.pursuit, 95);
        this.syncCopCount();
      }
      if (luEv.completed && this.linkup.result) {
        this.finishMode(this.linkup.result);
        return;
      }
    } else if (this.hotPursuit) {
      for (const r of this.hotPursuit.racers) {
        stepRacerAi(r, this.hotPursuit.course.waypoints, false, this.player, this.world, dt);
        const impact = resolveVehicleToVehicleCollision(this.player, r.vehicle, 1.5, 1.4, spec, getVehicleSpec(r.vehicle.specId));
        if (impact > 10 && this.hotPursuit.role === 'cop') {
          r.vehicle.hp = Math.max(0, r.vehicle.hp - impact * 0.9);
          this.pushPopup('RAM HIT!', `-${Math.round(impact * 0.9)} HP`, '#00f0ff');
          if (impact > 22) this.hitstopTimer = 0.028;
        }
      }
      const hpEv = stepHotPursuit(this.hotPursuit, this.player, dt);
      if (hpEv.checkpointHit) this.audio.playBeep(740, 0.08);
      if (hpEv.completed && this.hotPursuit.result) {
        this.finishMode(this.hotPursuit.result);
        return;
      }
    } else if (this.lockdown) {
      for (const crew of this.lockdown.rivalCrews) {
        stepRacerAi(crew, this.world.extractionRoute, true, this.player, this.world, dt);
        resolveVehicleToVehicleCollision(this.player, crew.vehicle, 1.5, 1.5, spec, getVehicleSpec(crew.vehicle.specId));
      }
      const ldEv = stepLockdown(
        this.lockdown,
        this.player,
        spec.isBike,
        this.save.bankedCash + this.save.unbankedCash,
        this.world.extractionRoute,
        dt
      );
      if (ldEv.openedLockup) {
        const ride = getVehicleSpec(ldEv.openedLockup.hotRideId);
        this.pushPopup('LOCKUP RAIDED!', ride.name, '#10b981');
        this.audio.playBurstChime(3, 'synth');
      }
      if (ldEv.empBlastWarning) {
        this.audio.playTelegraphChirp();
        this.pushPopup('EMP SURGE IN 12S!', 'BOARD OR CLEAR TRUCK', '#ff5f00');
      }
      if (ldEv.empBlastDetonated) {
        this.renderer.addShake(0.8);
        this.audio.playEmpPulse();
        this.pushPopup('EMP BLAST!', 'TRUCK DEPARTED', '#ff1f5a');
      }
      if (ldEv.deniedVaultFee) {
        this.pushPopup('LOCKED VAULT', `NEED $${ldEv.deniedVaultFee.entryFee.toLocaleString()} OR BIKE`, '#ff5f00');
      }
      if ((ldEv.extracted || ldEv.failed) && this.lockdown.result) {
        this.finishMode(this.lockdown.result);
        return;
      }
    }

    // Vehicle collision vs cops (OBB dual-circle capsule resolution with mass-weighted bike knockback)
    let nearestCopDist = 240;
    let nearestCopRelVel = 0;
    let nearestCopPan = 0;
    const camRightX = Math.cos(this.player.heading);
    const camRightZ = -Math.sin(this.player.heading);
    for (const cop of this.cops) {
      if (cop.disabledTimer > 0) continue;
      const cdx = this.player.x - cop.vehicle.x;
      const cdz = this.player.z - cop.vehicle.z;
      const cd = Math.hypot(cdx, cdz);
      if (cd < nearestCopDist) {
        nearestCopDist = cd;
        if (cd > 0.1) {
          const rvx = cop.vehicle.vx - this.player.vx;
          const rvz = cop.vehicle.vz - this.player.vz;
          nearestCopRelVel = (rvx * cdx + rvz * cdz) / cd;
          // Stereo pan relative to player heading (-1 left, +1 right)
          nearestCopPan = Math.max(-1, Math.min(1, ((-cdx * camRightX - cdz * camRightZ) / cd) * 0.95));
        }
      }
      const hit = resolveVehicleToVehicleCollision(
        this.player,
        cop.vehicle,
        1.45,
        1.5,
        spec,
        getVehicleSpec(cop.vehicle.specId)
      );
      if (hit > 12) {
        this.renderer.addShake(Math.min(0.6, hit * 0.025));
        this.audio.playCrash(Math.min(1, hit / 35));
        this.vfx.emitDirectionalSparks(
          (this.player.x + cop.vehicle.x) * 0.5,
          this.player.y,
          (this.player.z + cop.vehicle.z) * 0.5,
          cop.vehicle.x - this.player.x,
          cop.vehicle.z - this.player.z,
          Math.max(14, hit * 0.75),
          12
        );
        if (hit > 24) this.hitstopTimer = Math.max(this.hitstopTimer, 0.032);
        if (this.player.esfActiveTimer > 0) {
          cop.vehicle.hp = Math.max(0, cop.vehicle.hp - 40);
          this.pushPopup('ESF RAM!', 'CRITICAL HIT', '#00f0ff');
        }
        if (cop.vehicle.hp <= 0) {
          this.hitstopTimer = Math.max(this.hitstopTimer, 0.038);
          this.pushPopup('TAKEDOWN!', '+COP WRECKED', '#f5d000');
        }
      }
    }

    // Audio continuous update with surface foley, canyon reverb & stereo-panned Doppler sirens
    this.audio.updateDriving(
      this.player.rpm,
      this.player.speed,
      this.player.drifting,
      cust.exhaust,
      this.player.exhaustPop > 0,
      this.pursuit.fsm === 'pursuit',
      true,
      this.simTime,
      this.player.surfaceKind ?? 'tarmac',
      this.player.underCover,
      nearestCopDist,
      nearestCopRelVel,
      nearestCopPan
    );
  }

  private stepWorldInteractions(dt: number, burstMult: number): void {
    // Near-miss & traffic collision check
    for (const car of this.traffic) {
      const dist = Math.hypot(car.x - this.player.x, car.z - this.player.z);
      if (dist < 3.0) {
        const push = (3.2 - dist) * 0.9;
        const dx = (this.player.x - car.x) / Math.max(0.1, dist);
        const dz = (this.player.z - car.z) / Math.max(0.1, dist);
        this.player.x += dx * push;
        this.player.z += dz * push;
        this.player.vx *= 0.72;
        this.player.vz *= 0.72;
        this.player.hp = Math.max(0, this.player.hp - 8);
        this.renderer.addShake(0.42);
        this.audio.playCrash(0.75);
        this.vfx.emitImpactSparks(this.player.x, this.player.y, this.player.z, 10);
      } else if (dist < 6.4 && car.nearMissCooldown <= 0 && Math.abs(this.player.speed) > 22) {
        car.nearMissCooldown = 2.5;
        addBurstCharge(this.player.nitrous, 34, 'nearMiss', burstMult);
        this.pushPopup('NEAR MISS', '+BURST', '#f5d000');
        this.audio.playPassByWhoosh(Math.min(1, Math.abs(this.player.speed) / 70));
        incrementContract(this.save, 'nearMisses', 1);
      }
    }

    // Drafting behind racers
    const checkDraftList = this.streetRace?.racers ?? this.hotPursuit?.racers ?? [];
    for (const r of checkDraftList) {
      const dx = r.vehicle.x - this.player.x;
      const dz = r.vehicle.z - this.player.z;
      const d = Math.hypot(dx, dz);
      if (d > 6 && d < 32 && Math.abs(this.player.speed) > 22) {
        const fx = -Math.sin(this.player.heading);
        const fz = -Math.cos(this.player.heading);
        const dot = (dx / d) * fx + (dz / d) * fz;
        if (dot > 0.9) this.player.nitrous.draftTimer = 0.4;
      }
    }

    // World activities
    for (const act of this.world.activities) {
      const d = Math.hypot(act.x - this.player.x, act.z - this.player.z);
      if (act.kind === 'gasStation' && d < act.radius) {
        if (this.player.hp < this.player.maxHp || this.player.puncturedTimer > 0) {
          this.player.hp = this.player.maxHp;
          this.player.puncturedTimer = 0;
          this.player.empSlowTimer = 0;
          this.pushPopup('REPAIRED', 'FULL HP & TIRES', '#10b981');
          this.audio.playBeep(660, 0.14);
        }
        if (this.pursuit.fsm === 'cooldown' && !this.pursuit.gasStationUsedThisCooldown.includes(act.id)) {
          this.pursuit.gasStationUsedThisCooldown.push(act.id);
          this.pursuit.cooldownTimer += this.pursuit.cooldownDuration * 0.4;
          this.pushPopup('COOLING DOWN', '-40% TIMER', '#00f0ff');
        }
      } else if (act.kind === 'safehouse' && d < act.radius && this.pursuit.fsm !== 'pursuit' && this.save.unbankedCash > 0) {
        const banked = bankSessionCash(this.save, 0);
        this.pushPopup('CASH BANKED!', `+$${banked.toLocaleString()}`, '#10b981');
        this.audio.playBurstChime(2, 'arcade');
        this.callbacks.onSaveChanged({ ...this.save });
      } else if ((act.kind === 'billboard' || act.kind === 'crate') && !act.smashed && d < act.radius + 1.8) {
        act.smashed = true;
        const m = this.city.smashMeshes.get(act.id);
        if (m) m.visible = false;
        addBurstCharge(this.player.nitrous, 52, 'smash', burstMult);
        this.save.unbankedCash += 500;
        addHeat(this.pursuit, 12);
        this.renderer.addShake(0.28);
        this.audio.playCrash(0.55);
        this.vfx.emitImpactSparks(act.x, 1.2, act.z, 18);
        this.vfx.emitDebris(act.x, 0.8, act.z, act.kind === 'crate' ? '#ea580c' : '#38bdf8', 14);
        this.pushPopup('SMASHED!', '+$500', '#ff2e93');
        incrementContract(this.save, 'smashables', 1);
        if (this.takeover) awardTakeoverPoints(this.takeover, 1500, 1);
        if (this.linkup) recordLinkupSmash(this.linkup);
      } else if (act.kind === 'speedTrap' && d < act.radius && Math.abs(this.player.speed) > 25) {
        const last = this.lastSpeedTrapHit[act.id] ?? 0;
        if (this.simTime - last > 8) {
          this.lastSpeedTrapHit[act.id] = this.simTime;
          const speedMps = Math.abs(this.player.speed);
          const mph = Math.round(speedMps * 2.237);
          const stars = computeActivityStars(act, speedMps);
          const isNewPb = stars > 0 && recordActivityStars(this.save, act.id, stars);
          const cash = mph * (12 + stars * 6);
          this.save.unbankedCash += cash;
          const starStr = stars > 0 ? ` ${'★'.repeat(stars)}` : '';
          this.pushPopup(
            isNewPb ? `NEW PB${starStr}` : `SPEED TRAP${starStr}`,
            `${mph} MPH · +$${cash}`,
            stars === 3 ? '#00f0ff' : '#ff5f00'
          );
          this.audio.playBeep(stars === 3 ? 1120 : 920, 0.14);
          if (isNewPb) this.callbacks.onSaveChanged({ ...this.save });
        }
      }
    }

    void dt;
  }

  private getPlayerCust(): VehicleCustomization {
    const spec = getVehicleSpec(this.save.selectedVehicleId);
    return this.save.customizations[spec.id] ?? createDefaultCustomization(spec);
  }

  private syncSceneTransforms(dt: number): void {
    // Player vehicle mesh
    this.syncBundle(this.playerMesh, this.player, true);

    // Traffic meshes + dynamic brake lights & turn signals
    const blinkOn = Math.floor(this.simTime * 3.2) % 2 === 0;
    for (let i = 0; i < this.traffic.length; i++) {
      const car = this.traffic[i];
      const mesh = this.trafficMeshes[i];
      mesh.position.set(car.x, car.y, car.z);
      mesh.rotation.y = car.heading;
      const tlMat = mesh.userData.taillightMat as THREE.MeshBasicMaterial | undefined;
      if (tlMat) tlMat.color.set(car.isBraking ? '#ff1f3a' : '#8e1422');
      const sigL = mesh.userData.sigL as THREE.Mesh | undefined;
      const sigR = mesh.userData.sigR as THREE.Mesh | undefined;
      if (sigL) sigL.visible = blinkOn && car.turnSignal === -1;
      if (sigR) sigR.visible = blinkOn && car.turnSignal === 1;
    }

    // Cop meshes + red/blue lightbars & ground bounce light pool
    const isDark = this.renderer.currentTimeOfDay !== 'day';
    for (const cop of this.cops) {
      const bundle = this.copMeshes.get(cop.id);
      if (!bundle) continue;
      this.syncBundle(bundle, cop.vehicle, false);
      const flash = Math.floor(this.simTime * 8) % 2 === 0;
      if (bundle.lightbarRed && bundle.lightbarBlue) {
        (bundle.lightbarRed.material as THREE.MeshStandardMaterial).emissiveIntensity = flash ? 4.2 : 0.4;
        (bundle.lightbarBlue.material as THREE.MeshStandardMaterial).emissiveIntensity = flash ? 0.4 : 4.2;
      }
      if (bundle.policeGlowMesh) {
        const showGlow = isDark && (this.pursuit.fsm === 'pursuit' || this.pursuit.fsm === 'cooldown');
        bundle.policeGlowMesh.visible = showGlow;
        if (showGlow) {
          const gm = bundle.policeGlowMesh.material as THREE.MeshBasicMaterial;
          gm.color.set(flash ? '#ff1133' : '#0088ff');
          gm.opacity = this.renderer.currentTimeOfDay === 'night' || this.renderer.currentTimeOfDay === 'blackout' ? 0.34 : 0.18;
        }
      }
    }

    // Event AI racer meshes
    const eventRacers =
      this.streetRace?.racers ??
      (this.driftPro ? [this.driftPro.paceRival] : null) ??
      this.hotPursuit?.racers ??
      this.lockdown?.rivalCrews ??
      [];
    for (const r of eventRacers) {
      const bundle = this.racerMeshes.get(r.id);
      if (bundle) this.syncBundle(bundle, r.vehicle, false);
    }

    // Sync physical Drag Race rival car + Christmas Tree lights
    if (this.dragRace && this.dragRivalMesh) {
      const dr = this.dragRace;
      const rz = dr.startZ - dr.rivalProgress;
      this.dragRivalMesh.group.position.set(dr.startX - 4.2, 0, rz);
      this.dragRivalMesh.group.rotation.y = 0;
      for (const w of this.dragRivalMesh.wheels) {
        w.rotation.x -= dr.rivalSpeed * 0.05;
      }
      // Animate red -> amber -> amber -> green staging bulbs
      const st = dr.stagingTimer;
      const lights = this.city.dragTreeLights;
      if (lights.length >= 4) {
        lights[0].opacity = dr.phase === 'staging' && st > 1.8 ? 1.0 : 0.16;
        lights[1].opacity = dr.phase === 'staging' && st <= 1.8 && st > 0.9 ? 1.0 : 0.16;
        lights[2].opacity = dr.phase === 'staging' && st <= 0.9 && st > 0 ? 1.0 : 0.16;
        lights[3].opacity = dr.phase !== 'staging' ? 1.0 : 0.16;
      }
    }

    // Active oriented Checkpoint Arch + Next Checkpoint Preview Ring + 3D Asphalt Route Chevrons
    let activeWps: Array<{ x: number; z: number }> | null = null;
    let activeIdx = 0;
    let isLoopRoute = false;
    if (this.streetRace) {
      activeWps = this.streetRace.course.waypoints;
      activeIdx = this.streetRace.playerWaypoint % activeWps.length;
      isLoopRoute = !this.streetRace.course.isSprint;
    } else if (this.driftPro) {
      activeWps = this.driftPro.course.waypoints;
      activeIdx = this.driftPro.currentWaypoint % activeWps.length;
    } else if (this.hotPursuit && this.hotPursuit.role === 'racer') {
      activeWps = this.hotPursuit.course.waypoints;
      activeIdx = this.hotPursuit.playerWaypoint % activeWps.length;
    } else if (this.dragRace) {
      activeWps = this.dragRace.course.waypoints;
      activeIdx = 1;
    }

    const chevChildren = this.city.routeChevronPool.children;
    for (const c of chevChildren) c.visible = false;

    if (activeWps && activeWps.length >= 2) {
      const cpTarget = activeWps[activeIdx];
      const prevIdx = (activeIdx - 1 + activeWps.length) % activeWps.length;
      const nextIdx = isLoopRoute ? (activeIdx + 1) % activeWps.length : Math.min(activeWps.length - 1, activeIdx + 1);
      const prevWp = activeWps[prevIdx];
      const nextWp = activeWps[nextIdx];

      // Orient arch perpendicular to road direction!
      const archYaw = Math.atan2(-(cpTarget.x - prevWp.x), -(cpTarget.z - prevWp.z));
      this.city.checkpointArch.visible = true;
      this.city.checkpointArch.position.set(cpTarget.x, 0, cpTarget.z);
      this.city.checkpointArch.rotation.y = archYaw;

      if (nextIdx !== activeIdx) {
        this.city.nextCheckpointRing.visible = true;
        this.city.nextCheckpointRing.position.set(nextWp.x, 0.08, nextWp.z);
      } else {
        this.city.nextCheckpointRing.visible = false;
      }

      // Lay glowing animated ground chevrons along the current leg -> upcoming leg
      const scroll = (this.simTime * 28) % 24;
      let cIdx = 0;
      const legs: Array<[number, number, number, number]> = [
        [this.player.x, this.player.z, cpTarget.x, cpTarget.z],
      ];
      if (nextIdx !== activeIdx) {
        legs.push([cpTarget.x, cpTarget.z, nextWp.x, nextWp.z]);
      }
      for (const [ax, az, bx, bz] of legs) {
        const dx = bx - ax;
        const dz = bz - az;
        const len = Math.hypot(dx, dz);
        if (len < 16) continue;
        const dirX = dx / len;
        const dirZ = dz / len;
        const yaw = Math.atan2(-dirX, -dirZ);
        for (let d = 14 + (cIdx === 0 ? scroll * 0.5 : 0); d < len - 12 && cIdx < chevChildren.length; d += 22) {
          const ch = chevChildren[cIdx++];
          ch.visible = true;
          ch.position.set(ax + dirX * d, 0.09, az + dirZ * d);
          ch.rotation.set(0, yaw, 0);
        }
      }
    } else {
      this.city.checkpointArch.visible = false;
      this.city.nextCheckpointRing.visible = false;
    }

    // Lockdown dome & Extraction Truck
    if (this.lockdown) {
      this.city.lockdownDome.visible = true;
      this.city.lockdownDome.position.set(this.lockdown.zoneCenter.x, 120, this.lockdown.zoneCenter.z);
      this.city.lockdownDome.scale.set(this.lockdown.zoneRadius, 1, this.lockdown.zoneRadius);
      this.extractionTruckMesh.visible = true;
      this.extractionTruckMesh.position.set(this.lockdown.extractionTruckPos.x, 0, this.lockdown.extractionTruckPos.z);
      this.extractionTruckMesh.rotation.y = this.lockdown.extractionTruckHeading;
    }

    // Zero-leak pooled hazard visuals: spike strips, EMP/spike telegraphs, and Heat 4-5 roadblock assemblies
    this.hazardPool.sync(this.spikeHazards, this.activeTelegraphs, this.roadblocks, this.simTime);

    // Sweeping Heat 5 chopper spotlight + living Bayshore ambient world (chopper hull, monorail, boats, billboards, repair bays)
    this.city.chopperSpotlight.visible = this.pursuit.spotterActive;
    if (this.pursuit.spotterActive) {
      this.city.chopperSpotlight.position.set(this.chopperSweepPos.x, 0, this.chopperSweepPos.z);
    }
    this.ambient.update(this.simTime, this.pursuit.spotterActive, this.pursuit.fsm === 'pursuit');

    // Per-district LUT shift & VFX
    const district = getDistrictAt(this.player.x, this.player.z);
    this.renderer.setDistrict(district.id);

    // Synchronized Bayshore traffic signals & water waves
    this.city.updateTrafficSignals(this.simTime);
    this.city.updateWater(this.simTime);

    const isNight =
      this.save.settings.timeOfDay === 'night' ||
      this.save.settings.timeOfDay === 'blackout' ||
      Boolean(this.lockdown);

    // Multi-vehicle tire skids & drift smoke for nearby rivals/cops
    if (this.phase === 'playing') {
      for (const r of eventRacers) {
        if (Math.hypot(r.vehicle.x - this.player.x, r.vehicle.z - this.player.z) < 95) {
          this.vfx.emitVehicleTireFx(
            r.id,
            r.vehicle.x,
            r.vehicle.y,
            r.vehicle.z,
            r.vehicle.heading,
            r.vehicle.drifting,
            r.vehicle.surfaceKind ?? 'tarmac',
            isNight
          );
        }
      }
      for (const cop of this.cops) {
        if (Math.hypot(cop.vehicle.x - this.player.x, cop.vehicle.z - this.player.z) < 95) {
          this.vfx.emitVehicleTireFx(
            cop.id,
            cop.vehicle.x,
            cop.vehicle.y,
            cop.vehicle.z,
            cop.vehicle.heading,
            cop.vehicle.drifting,
            cop.vehicle.surfaceKind ?? 'tarmac',
            isNight
          );
        }
      }
    }

    this.city.setWeatherWetness(this.weather.wetness);
    this.renderer.applyWeatherAtmosphere(this.weather.fogMultiplier, this.weather.lightningFlash);

    this.vfx.step(
      dt,
      this.player.x,
      this.player.y,
      this.player.z,
      this.player.heading,
      this.player.drifting,
      this.player.nitrous.burstActiveTier,
      this.getPlayerCust().tagPreset,
      this.save.settings.cloakedTags,
      isNight,
      this.renderer.camera.position,
      this.lastSkidIntensity,
      this.player.surfaceKind ?? 'tarmac',
      this.player.speed,
      (x, z) => queryGroundHeight(this.world, x, z).y,
      this.player.underCover,
      this.weather.rainDensity,
      this.weather.wetness,
      this.weather.windX,
      this.weather.windZ
    );

    // Post-FX context (radial speed blur, burst chromatic aberration, danger tension vignette)
    const lowHpTension = Math.max(0, Math.min(1, 1 - this.player.hp / Math.max(1, this.player.maxHp * 0.45)));
    const pursuitTension = this.pursuit.fsm === 'pursuit' ? Math.max(0.28, this.pursuit.bustTimer / 4.0) : 0;
    const dangerTension = this.phase === 'playing' ? Math.max(lowHpTension, pursuitTension) : 0;
    this.renderer.setPostFxContext(Math.abs(this.player.speed), this.player.nitrous.burstActiveTimer > 0, dangerTension);

    // Camera choreography: Photo Mode free orbit vs driving 5-cam + KeyB look-back
    if (this.photoMode.active) {
      this.photoMode.applyCamera(this.renderer.camera, this.player.x, this.player.y, this.player.z);
    } else {
      const activeSpec = getVehicleSpec(this.save.selectedVehicleId);
      const lookBack = this.phase === 'playing' && !this.replayActive && this.input.isLookBackHeld();
      this.renderer.updateCamera(
        this.save.settings.cameraMode,
        this.player.x,
        this.player.y,
        this.player.z,
        this.player.heading,
        this.player.speed,
        this.player.nitrous.burstActiveTimer > 0,
        this.phase === 'title',
        this.phase === 'garage',
        dt,
        { length: activeSpec.length, width: activeSpec.width, height: activeSpec.height },
        this.player.vx,
        this.player.vz,
        lookBack
      );
    }
  }

  private getFrontWheels(bundle: VehicleMeshBundle): Set<THREE.Object3D> {
    let frontSet = this.frontWheelSets.get(bundle);
    if (!frontSet) {
      frontSet = new Set<THREE.Object3D>();
      for (const fp of bundle.frontWheelPivots) {
        fp.traverse((obj) => frontSet!.add(obj));
      }
      this.frontWheelSets.set(bundle, frontSet);
    }
    return frontSet;
  }

  private syncBundle(bundle: VehicleMeshBundle, v: VehicleState, isPlayer: boolean): void {
    bundle.group.position.set(v.x, v.y, v.z);
    bundle.group.rotation.y = v.heading;
    bundle.bodyPivot.rotation.x = v.pitch;
    bundle.bodyPivot.rotation.z = v.roll;
    const frontSet = this.getFrontWheels(bundle);
    const fSpin = v.frontWheelSpin ?? v.wheelSpin;
    const rSpin = v.rearWheelSpin ?? v.wheelSpin;
    for (const w of bundle.wheels) {
      w.rotation.x = -(frontSet.has(w) ? fSpin : rSpin);
    }
    for (const fp of bundle.frontWheelPivots) {
      fp.rotation.y = -v.steerAngle;
    }
    if (bundle.esfDome) {
      bundle.esfDome.visible = v.esfActiveTimer > 0;
    }
    if (bundle.rotorMat) {
      const heat = Math.max(0, Math.min(1, v.brakeHeat ?? 0));
      bundle.rotorMat.emissive.set('#ff4510');
      bundle.rotorMat.emissiveIntensity = heat > 0.25 ? (heat - 0.25) * 3.8 : 0;
    }
    if (isPlayer) {
      const braking = this.input.isKeyDown('KeyS') || this.input.isKeyDown('ArrowDown');
      bundle.taillightMat.emissiveIntensity = braking ? 5.2 : 2.2;
      const showTrails = (braking || this.renderer.currentTimeOfDay !== 'day') && Math.abs(v.speed) > 18;
      for (const st of bundle.brakeStreakMeshes) {
        st.visible = showTrails;
        if (showTrails) {
          const mat = st.material as THREE.MeshBasicMaterial;
          mat.opacity = braking ? 0.58 : 0.22;
          st.scale.set(1, 1, Math.min(2.6, 0.7 + Math.abs(v.speed) * 0.025));
        }
      }
      const boosting =
        v.nitrous.burstActiveTimer > 0 ||
        ((this.input.isKeyDown('ShiftLeft') || this.input.isKeyDown('ShiftRight')) && v.nitrous.standard > 2);
      const isPopping = v.exhaustPop > 0.01;
      const isBurst = v.nitrous.burstActiveTimer > 0;
      const flameColor = isBurst && v.nitrous.burstActiveTier === 3 ? '#38d9ff' : isBurst ? '#ff8822' : isPopping && !boosting ? '#ff7b24' : '#58a8ff';
      for (const fl of bundle.exhaustFlames) {
        fl.visible = boosting || isPopping;
        if (boosting || isPopping) {
          const flick = 0.72 + Math.random() * 0.65;
          const sc = isBurst ? 1.35 : isPopping && !boosting ? 0.78 : 0.9;
          fl.scale.set(sc, sc, (isBurst ? 1.85 : isPopping && !boosting ? 0.72 : 1.0) * flick);
          (fl.material as THREE.MeshBasicMaterial).color.set(flameColor);
        }
      }
      const tod = this.renderer.currentTimeOfDay;
      const coneAlpha = tod === 'day' ? 0.0 : tod === 'sunset' ? 0.28 : 0.46;
      for (const cone of bundle.headlightCones) {
        cone.visible = coneAlpha > 0.01;
        (cone.material as THREE.MeshBasicMaterial).opacity = coneAlpha;
      }
      // Rising engine smoke when heavily damaged (<35% HP)
      if (v.hp / Math.max(1, v.maxHp) < 0.35 && Math.random() < 0.28) {
        this.vfx.emitImpactSparks(
          v.x - Math.sin(v.heading) * 1.4,
          v.y + 0.9,
          v.z - Math.cos(v.heading) * 1.4,
          1
        );
      }
    }
    applyVehicleDamageVisuals(bundle, v.hp / Math.max(1, v.maxHp), this.simTime);
  }

  private buildActiveEventHud(): ActiveEventHud | null {
    if (this.streetRace) return getStreetRaceHud(this.streetRace, this.player);
    if (this.takeover) return getTakeoverHud(this.takeover);
    if (this.dragRace) return getDragRaceHud(this.dragRace, this.player);
    if (this.driftPro) return getDriftProHud(this.driftPro, this.player);
    if (this.linkup) return getLinkupHud(this.linkup);
    if (this.hotPursuit) return getHotPursuitHud(this.hotPursuit, this.player);
    if (this.lockdown) return getLockdownHud(this.lockdown, this.player);
    return null;
  }

  private emitHud(): void {
    const eventRacers =
      this.streetRace?.racers ??
      (this.driftPro ? [this.driftPro.paceRival] : null) ??
      this.hotPursuit?.racers ??
      this.lockdown?.rivalCrews ??
      [];
    const snapshot = this.hudBuilder.build({
      phase: this.phase,
      mode: this.mode,
      save: this.save,
      player: this.player,
      pursuit: this.pursuit,
      cops: this.cops,
      world: this.world,
      techSlots: this.techSlots,
      activeEvent: this.buildActiveEventHud(),
      popups: this.popups,
      eventRacers,
      streetRace: this.streetRace,
      lockdown: this.lockdown,
      contextLost: this.renderer.isContextLost(),
      weatherActive: this.weather.active,
      weatherPreset: this.weather.preset,
      rainDensity: this.weather.rainDensity,
      wetness: this.weather.wetness,
      radioStation: this.audio.getRadioStation(),
      radioToast: this.radioToast,
      wrongWay: this.wrongWay,
      slipstreamActive: this.slipstreamActive,
      lookBack: this.phase === 'playing' && this.input.isLookBackHeld(),
      photoModeActive: this.photoMode.active,
      replayActive: this.replayActive,
      replayPaused: this.replayPaused,
      replaySpeed: this.replaySpeed,
      replayProgress: this.replayProgress,
      replayDuration: getReplayDuration(this.replayBuf),
      lastGhostCode: this.lastGhostCode,
    });
    this.callbacks.onHudUpdate(snapshot);
  }

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.renderer.isSoftwareGl) {
      this.renderer.afterDraw(
        () => this.tick(),
        (id) => {
          this.timerId = id;
        }
      );
    } else {
      this.rafId = requestAnimationFrame(() => this.tick());
    }
  }

  private tick(): void {
    if (this.disposed) return;
    const now = performance.now();
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(MAX_FRAME_DT, Math.max(0.001, rawDt));

    // Fixed-timestep 60Hz accumulator
    this.accumulator += dt;
    let steps = 0;
    while (this.accumulator >= FIXED_DT && steps < 4) {
      this.stepSimulation(FIXED_DT);
      this.accumulator -= FIXED_DT;
      steps++;
    }

    this.syncSceneTransforms(dt);
    this.renderer.reportFrameTime(rawDt);
    this.renderer.render();

    this.hudEmitTimer += dt;
    if (this.hudEmitTimer >= 0.09) {
      this.hudEmitTimer = 0;
      this.emitHud();
    }

    this.scheduleNextFrame();
  }

  public getRenderStats(): { calls: number; triangles: number; geometries: number; textures: number } {
    return this.renderer.getRenderStats();
  }

  public getLastResult(): ModeResultSummary | null {
    return this.lastResult;
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.clearTimeout(this.timerId);
    this.resizeObserver.disconnect();
    this.input.dispose();
    this.ghosts.dispose();
    this.hazardPool.dispose();
    this.ambient.dispose();
    const sharedTex = getSharedVehicleTextures();
    this.playerMesh.wrapTexture?.dispose();
    disposeObject3D(this.playerMesh.group, { skipTextures: sharedTex });
    for (const [, bundle] of this.copMeshes) {
      bundle.wrapTexture?.dispose();
      disposeObject3D(bundle.group, { skipTextures: sharedTex });
    }
    this.copMeshes.clear();
    for (const m of this.trafficMeshes) {
      disposeObject3D(m, { skipTextures: sharedTex });
    }
    this.trafficMeshes.length = 0;
    this.audio.dispose();
    this.renderer.dispose();
  }
}
