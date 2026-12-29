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
  MinimapBlip,
  ModeResultSummary,
  RacerAiState,
  RoadblockDef,
  SaveDataV1,
  SpikeStripHazard,
  TimeOfDay,
  TrafficCar,
  VehicleCustomization,
  VehicleState,
} from '../core/types';
import {
  computeEffectiveStats,
  createDefaultCustomization,
  getVehicleSpec,
} from '../core/customize';
import { GamepadBindings, loadGamepadBindings } from '../core/gamepad';
import {
  FIXED_DT,
  MAX_FRAME_DT,
  createVehicleState,
  resetVehicleToSafe,
  resolveVehicleToVehicleCollision,
  stepVehiclePhysics,
} from '../core/physics';
import {
  addHeat,
  createEmptyInput,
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
  addSpeedPassXp,
  advanceCalendarDay,
  bankSessionCash,
  forfeitSessionCash,
  heatMultiplier,
  incrementContract,
} from '../core/economy';
import { BayshoreWorld, createBayshoreWorld, getDistrictAt } from '../core/world';
import { StreetRaceState, createStreetRace, getStreetRaceHud, stepStreetRace } from '../core/modes/streetRace';
import { TakeoverState, awardTakeoverPoints, createTakeover, getTakeoverHud, stepTakeover } from '../core/modes/takeover';
import { DragRaceState, createDragRace, getDragRaceHud, stepDragRace } from '../core/modes/dragRace';
import { DriftProState, createDriftPro, getDriftProHud, stepDriftPro } from '../core/modes/driftPro';
import { LinkupState, createLinkup, getLinkupHud, recordLinkupJump, recordLinkupSmash, stepLinkup } from '../core/modes/linkup';
import { HotPursuitState, createHotPursuit, getHotPursuitHud, stepHotPursuit } from '../core/modes/hotPursuit';
import { LockdownState, createLockdown, getLockdownHud, stepLockdown } from '../core/modes/lockdown';
import {
  GhostRecorder,
  GhostTrack,
  createGhostRecorder,
  decodeGhost,
  encodeGhost,
  finalizeGhost,
  sampleGhostAt,
  stepGhostRecorder,
} from '../core/ghost';
import { StreetlineRenderer } from './renderer';
import { CityMeshBundle, buildBayshoreCity } from './cityMesh';
import { VehicleMeshBundle, buildExtractionTruckMesh, buildTrafficMesh, buildVehicleMesh } from './carMesh';
import { StreetArtVfxSystem } from './vfx';
import { ProceduralAudioEngine } from './audio';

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

  // Input state
  private keys = new Set<string>();
  private edgeBurst = false;
  private edgeShiftUp = false;
  private edgeShiftDown = false;
  private edgeReset = false;
  private edgeSpike = false;
  private edgeEmp = false;
  private edgeEsf = false;
  private touchInput: Partial<InputState> = {};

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
  private gamepadBindings: GamepadBindings = loadGamepadBindings();
  private gamepadBurstWasPressed = false;
  private gamepadShiftUpWasPressed = false;
  private gamepadShiftDownWasPressed = false;
  private lastSkidIntensity = 0;
  private lastTelegraphChirpTime = -10;
  private activeTelegraphs: Array<{ x: number; z: number; color: string }> = [];
  private chopperSweepPos = { x: 0, z: 0 };
  private ghostKey: string | null = null;
  private ghostRecorder: GhostRecorder | null = null;
  private playbackGhost: GhostTrack | null = null;
  private ghostMesh: THREE.Group | null = null;

  constructor(container: HTMLElement, initialSave: SaveDataV1, callbacks: EngineCallbacks) {
    this.save = initialSave;
    this.callbacks = callbacks;
    this.world = createBayshoreWorld();

    this.renderer = new StreetlineRenderer(container, initialSave.settings.graphics, () => {
      this.emitHud();
    });
    this.renderer.setTimeOfDay(initialSave.settings.timeOfDay);

    this.city = buildBayshoreCity(this.world, this.renderer.maxAnisotropy);
    this.city.setTimeOfDay(initialSave.settings.timeOfDay);
    this.renderer.scene.add(this.city.group);

    this.vfx = new StreetArtVfxSystem();
    this.renderer.scene.add(this.vfx.group);

    this.audio = new ProceduralAudioEngine();
    this.audio.setVolumes(
      initialSave.settings.masterVolume,
      initialSave.settings.sfxVolume,
      initialSave.settings.musicVolume,
      initialSave.settings.muted
    );

    // Spawn player cleanly in the right boulevard lane facing north toward skyline vista
    const spec = getVehicleSpec(initialSave.selectedVehicleId);
    const cust = initialSave.customizations[spec.id] ?? createDefaultCustomization(spec);
    this.audio.setVehicleArchetype(spec.archetype);
    this.renderer.setBloomEnabled(initialSave.settings.bloomEnabled ?? true);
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

    // Initial patrol cruiser
    this.syncCopCount();

    // Window listeners
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.clearInputs);
    document.addEventListener('visibilitychange', this.clearInputs);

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

  private clearInputs = (): void => {
    this.keys.clear();
    this.touchInput = {};
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) {
      return;
    }
    this.audio.unlock();
    const k = e.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(k)) {
      e.preventDefault();
    }
    if (!this.keys.has(k)) {
      const shiftUpKey = this.save.settings.shiftUpKey || 'KeyQ';
      const shiftDownKey = this.save.settings.shiftDownKey || 'KeyZ';
      if (k === 'KeyE') this.edgeBurst = true;
      if (k === shiftUpKey || (this.dragRace && k === 'KeyF')) this.edgeShiftUp = true;
      if (k === shiftDownKey) this.edgeShiftDown = true;
      if (k === 'KeyR' && this.phase === 'playing') this.edgeReset = true;
      if (k === 'Digit1') this.edgeSpike = true;
      if (k === 'Digit2') this.edgeEmp = true;
      if (k === 'Digit3') this.edgeEsf = true;
      if (k === 'KeyC' && this.phase === 'playing') this.cycleCamera();
      if (k === 'KeyH' && this.phase === 'playing') this.toggleMinimalHud();
      if (k === 'KeyM' && (this.phase === 'playing' || this.phase === 'map')) {
        this.callbacks.onOpenMap();
      }
      if ((k === 'Escape' || k === 'KeyP') && (this.phase === 'playing' || this.phase === 'paused')) {
        this.callbacks.onTogglePause();
      }
    }
    this.keys.add(k);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  public setTouchInput(patch: Partial<InputState>): void {
    this.audio.unlock();
    this.touchInput = { ...this.touchInput, ...patch };
    if (patch.burstJustPressed) this.edgeBurst = true;
    if (patch.shiftUpJustPressed) this.edgeShiftUp = true;
    if (patch.shiftDownJustPressed) this.edgeShiftDown = true;
    if (patch.resetJustPressed) this.edgeReset = true;
    if (patch.techJustPressed?.spikeStrip) this.edgeSpike = true;
    if (patch.techJustPressed?.emp) this.edgeEmp = true;
    if (patch.techJustPressed?.esf) this.edgeEsf = true;
  }

  public setGamepadBindings(bindings: GamepadBindings): void {
    this.gamepadBindings = bindings;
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
      this.clearInputs();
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
    this.save = nextSave;
    this.audio.setVolumes(
      nextSave.settings.masterVolume,
      nextSave.settings.sfxVolume,
      nextSave.settings.musicVolume,
      nextSave.settings.muted
    );
    this.renderer.applyQuality(nextSave.settings.graphics);
    this.renderer.setBloomEnabled(nextSave.settings.bloomEnabled ?? true);
    this.renderer.setShakeIntensity(nextSave.settings.shakeIntensity ?? 1.0);
    this.renderer.setFovPunchEnabled(nextSave.settings.fovPunch ?? true);
    if (todChanged && !(this.lockdown && this.phase === 'playing')) {
      this.renderer.setTimeOfDay(nextSave.settings.timeOfDay);
      this.city.setTimeOfDay(nextSave.settings.timeOfDay);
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
    const order: CameraMode[] = ['chaseNear', 'chaseFar', 'hood', 'cinematicDrift'];
    const idx = order.indexOf(this.save.settings.cameraMode);
    this.save.settings.cameraMode = order[(idx + 1) % order.length];
    this.callbacks.onSaveChanged({ ...this.save });
    this.emitHud();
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
    this.city.checkpointArch.visible = false;
    this.city.nextCheckpointRing.visible = false;
    this.city.dragTreeGroup.visible = false;
    for (const c of this.city.routeChevronPool.children) c.visible = false;
    this.city.lockdownDome.visible = false;
    this.extractionTruckMesh.visible = false;
    this.city.lockupMeshes.forEach((m) => (m.visible = false));

    for (const [, bundle] of this.racerMeshes) {
      this.renderer.scene.remove(bundle.group);
    }
    this.racerMeshes.clear();
    if (this.dragRivalMesh) {
      this.renderer.scene.remove(this.dragRivalMesh.group);
      this.dragRivalMesh = null;
    }
    this.ghostKey = null;
    this.ghostRecorder = null;
    this.playbackGhost = null;
    if (this.ghostMesh) {
      this.renderer.scene.remove(this.ghostMesh);
      this.ghostMesh = null;
    }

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
    this.ghostKey = key;
    this.ghostRecorder = createGhostRecorder(this.save.selectedVehicleId);
    const raw = this.save.bestGhosts?.[key];
    const decoded = raw ? decodeGhost(raw) : null;
    this.playbackGhost = decoded;
    if (!decoded) return;

    const spec = getVehicleSpec(decoded.vehicleId);
    const g = new THREE.Group();
    const bodyGeo = new THREE.BoxGeometry(spec.width * 0.96, spec.height * 0.72, spec.length * 0.96);
    const bodyMat = new THREE.MeshBasicMaterial({
      color: '#00f0ff',
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.position.y = spec.height * 0.45;
    g.add(body);
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(bodyGeo),
      new THREE.LineBasicMaterial({ color: '#00f0ff', transparent: true, opacity: 0.65 })
    );
    edges.position.copy(body.position);
    g.add(edges);
    g.visible = false;
    this.renderer.scene.add(g);
    this.ghostMesh = g;
  }

  public startFreeRoam(): void {
    this.audio.unlock();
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
    } = {}
  ): void {
    this.audio.unlock();
    this.clearModeActors();
    this.mode = mode;
    this.techSlots = createPursuitTechSlots();
    this.player.hp = this.player.maxHp;
    this.player.puncturedTimer = 0;
    this.player.empSlowTimer = 0;
    this.player.vx = 0;
    this.player.vz = 0;
    this.player.speed = 0;

    if (mode === 'freeRoam') {
      this.startFreeRoam();
      return;
    }

    if (mode === 'streetRace') {
      const course = this.world.courses[options.courseId ?? 'street_circuit'];
      this.streetRace = createStreetRace(
        course,
        options.sideBetRival ?? null,
        options.sideBetAmount ?? 0,
        4
      );
      const wp0 = course.waypoints[0];
      const wp1 = course.waypoints[1] ?? wp0;
      const h = Math.atan2(-(wp1.x - wp0.x), -(wp1.z - wp0.z));
      this.placePlayer(wp0.x, wp0.z, h);
      this.spawnRacerMeshes(this.streetRace.racers);
      this.initGhostForEvent(`streetRace:${options.courseId ?? 'street_circuit'}`);
      this.pushPopup('STREET RACE', course.name, '#f5d000');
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
    const inp = createEmptyInput();
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) inp.throttle = 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) inp.brake = 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) inp.steer -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) inp.steer += 1;
    if (this.keys.has('Space')) inp.handbrake = true;
    if (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) inp.nitrous = true;

    // Standard Gamepad API polling (respects user-remapped bindings)
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads?.[0];
    if (pad) {
      const b = this.gamepadBindings;
      const rt = pad.buttons[b.throttle]?.value ?? 0;
      const lt = pad.buttons[b.brake]?.value ?? 0;
      const lx = Math.abs(pad.axes[0] ?? 0) > 0.14 ? (pad.axes[0] ?? 0) : 0;
      if (rt > 0.05) inp.throttle = Math.max(inp.throttle, rt);
      if (lt > 0.05) inp.brake = Math.max(inp.brake, lt);
      if (Math.abs(lx) > 0.14) inp.steer = lx;
      if (pad.buttons[b.handbrake]?.pressed) inp.handbrake = true;
      if (pad.buttons[b.nitrous]?.pressed) inp.nitrous = true;
      const burstDown = Boolean(pad.buttons[b.burst]?.pressed);
      if (burstDown && !this.gamepadBurstWasPressed) this.edgeBurst = true;
      this.gamepadBurstWasPressed = burstDown;
      const shiftUpDown = Boolean(pad.buttons[b.shiftUp]?.pressed);
      if (shiftUpDown && !this.gamepadShiftUpWasPressed) this.edgeShiftUp = true;
      this.gamepadShiftUpWasPressed = shiftUpDown;
      const shiftDownDown = Boolean(pad.buttons[b.shiftDown]?.pressed);
      if (shiftDownDown && !this.gamepadShiftDownWasPressed) this.edgeShiftDown = true;
      this.gamepadShiftDownWasPressed = shiftDownDown;
    }

    // Touch controls overlay merge
    if (this.touchInput.throttle) inp.throttle = Math.max(inp.throttle, this.touchInput.throttle);
    if (this.touchInput.brake) inp.brake = Math.max(inp.brake, this.touchInput.brake);
    if (this.touchInput.steer) inp.steer = this.touchInput.steer;
    if (this.touchInput.handbrake) inp.handbrake = true;
    if (this.touchInput.nitrous) inp.nitrous = true;

    // Consume one-shot edge triggers
    inp.burstJustPressed = this.edgeBurst;
    inp.shiftUpJustPressed = this.edgeShiftUp;
    inp.shiftDownJustPressed = this.edgeShiftDown;
    inp.resetJustPressed = this.edgeReset;
    inp.techJustPressed = {
      spikeStrip: this.edgeSpike,
      emp: this.edgeEmp,
      esf: this.edgeEsf,
    };

    this.edgeBurst = false;
    this.edgeShiftUp = false;
    this.edgeShiftDown = false;
    this.edgeReset = false;
    this.edgeSpike = false;
    this.edgeEmp = false;
    this.edgeEsf = false;

    return inp;
  }

  private finishMode(summary: ModeResultSummary): void {
    const mult = heatMultiplier(this.pursuit.heat);
    const totalCash = Math.round(summary.cashEarned * (summary.mode === 'lockdown' ? 1 : mult));
    summary.cashEarned = totalCash;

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
      advanceCalendarDay(this.save, this.save.weekDay === 7);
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

    // Persist compact PB ghost for supported replay modes
    if (this.ghostKey && this.ghostRecorder) {
      const recorded = finalizeGhost(this.ghostRecorder);
      if (recorded) {
        const prev = this.playbackGhost;
        const isScoreMode = summary.mode === 'driftPro';
        const prevBestScore = this.save.bestScores[summary.mode] ?? 0;
        const better =
          !prev ||
          (isScoreMode
            ? (summary.score ?? 0) >= prevBestScore
            : summary.won && summary.timeSec < prev.timeSec);
        if (better) {
          this.save.bestGhosts = { ...(this.save.bestGhosts ?? {}), [this.ghostKey]: encodeGhost(recorded) };
        }
      }
    }

    addSpeedPassXp(this.save, summary.xpEarned);
    addHeat(this.pursuit, summary.heatDelta);
    this.syncCopCount();
    this.audio.playBeep(summary.won ? 880 : 220, 0.25);

    this.lastResult = summary;
    this.callbacks.onSaveChanged({ ...this.save });
    this.setPhase('result');
    this.callbacks.onResult(summary);
  }

  private stepSimulation(dt: number): void {
    this.simTime += dt;

    // Popups lifetime update
    for (let i = this.popups.length - 1; i >= 0; i--) {
      this.popups[i].age += dt;
      if (this.popups[i].age >= this.popups[i].ttl) this.popups.splice(i, 1);
    }

    // Ambient traffic runs on title + playing (reactive panic swerving near speeding player / active pursuit)
    stepTrafficCars(
      this.traffic,
      this.world,
      dt,
      this.phase === 'playing' ? this.player : undefined,
      this.pursuit.fsm === 'pursuit'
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

    // Step player vehicle physics (progressive slip curve + district surface + manual transmission)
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
      cust.upgrades.tires
    );
    this.lastSkidIntensity = physEv.skidIntensity ?? 0;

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
    }

    // Active Game Mode Step
    if (this.streetRace) {
      if (this.streetRace.countdownTimer <= 0) {
        for (const r of this.streetRace.racers) {
          stepRacerAi(r, this.streetRace.course.waypoints, !this.streetRace.course.isSprint, this.player, this.world, dt);
          resolveVehicleToVehicleCollision(this.player, r.vehicle, 1.4, 1.4, spec, getVehicleSpec(r.vehicle.specId));
        }
      }
      const srEv = stepStreetRace(this.streetRace, this.player, dt);
      if (this.streetRace.countdownTimer <= 0 && this.ghostRecorder) {
        stepGhostRecorder(this.ghostRecorder, this.player.x, this.player.y, this.player.z, this.player.heading, dt);
      }
      if (this.ghostMesh && this.playbackGhost && this.streetRace.countdownTimer <= 0) {
        const gf = sampleGhostAt(this.playbackGhost, this.streetRace.elapsed);
        if (gf) {
          this.ghostMesh.visible = true;
          this.ghostMesh.position.set(gf.x, gf.y, gf.z);
          this.ghostMesh.rotation.y = gf.heading;
        }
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
      if (this.dragRace.phase === 'racing' && this.ghostRecorder) {
        stepGhostRecorder(this.ghostRecorder, this.player.x, this.player.y, this.player.z, this.player.heading, dt);
      }
      if (this.ghostMesh && this.playbackGhost && this.dragRace.phase === 'racing') {
        const gf = sampleGhostAt(this.playbackGhost, this.dragRace.raceTime);
        if (gf) {
          this.ghostMesh.visible = true;
          this.ghostMesh.position.set(gf.x, gf.y, gf.z);
          this.ghostMesh.rotation.y = gf.heading;
        }
      }
      if (stepDragRace(this.dragRace, this.player, input, dt) && this.dragRace.result) {
        this.finishMode(this.dragRace.result);
        return;
      }
    } else if (this.driftPro) {
      stepRacerAi(this.driftPro.paceRival, this.driftPro.course.waypoints, false, this.player, this.world, dt);
      if (this.ghostRecorder) {
        stepGhostRecorder(this.ghostRecorder, this.player.x, this.player.y, this.player.z, this.player.heading, dt);
      }
      if (this.ghostMesh && this.playbackGhost) {
        const gf = sampleGhostAt(this.playbackGhost, this.driftPro.elapsed);
        if (gf) {
          this.ghostMesh.visible = true;
          this.ghostMesh.position.set(gf.x, gf.y, gf.z);
          this.ghostMesh.rotation.y = gf.heading;
        }
      }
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

    // Audio continuous update with surface foley, canyon echo & spatial Doppler sirens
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
      nearestCopRelVel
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
          const mph = Math.round(Math.abs(this.player.speed) * 2.237);
          const cash = mph * 12;
          this.save.unbankedCash += cash;
          this.pushPopup('SPEED TRAP', `${mph} MPH · +$${cash}`, '#ff5f00');
          this.audio.playBeep(920, 0.12);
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

    // Spike strip hazard visual pool
    while (this.city.spikePool.children.length > this.spikeHazards.length) {
      this.city.spikePool.remove(this.city.spikePool.children[0]);
    }
    while (this.city.spikePool.children.length < this.spikeHazards.length) {
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(7.2, 0.25, 1.1),
        new THREE.MeshBasicMaterial({ color: '#ff1f5a' })
      );
      this.city.spikePool.add(m);
    }
    this.spikeHazards.forEach((h, i) => {
      const m = this.city.spikePool.children[i];
      m.position.set(h.x, 0.14, h.z);
      m.rotation.y = h.heading;
    });

    // Ground telegraph ring pool for cop spike strips & EMP pre-arm
    while (this.city.telegraphPool.children.length > this.activeTelegraphs.length) {
      this.city.telegraphPool.remove(this.city.telegraphPool.children[0]);
    }
    while (this.city.telegraphPool.children.length < this.activeTelegraphs.length) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(2.6, 3.6, 28),
        new THREE.MeshBasicMaterial({
          color: '#ff1f5a',
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.72,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      ring.rotation.x = -Math.PI / 2;
      this.city.telegraphPool.add(ring);
    }
    this.activeTelegraphs.forEach((tg, i) => {
      const ring = this.city.telegraphPool.children[i] as THREE.Mesh;
      const pulse = 1 + 0.45 * Math.sin(this.simTime * 14);
      ring.position.set(tg.x, 0.14, tg.z);
      ring.scale.set(pulse, pulse, 1);
      (ring.material as THREE.MeshBasicMaterial).color.set(tg.color);
    });

    // Sweeping Heat 5 chopper spotlight
    this.city.chopperSpotlight.visible = this.pursuit.spotterActive;
    if (this.pursuit.spotterActive) {
      this.city.chopperSpotlight.position.set(this.chopperSweepPos.x, 0, this.chopperSweepPos.z);
    }

    // Per-district LUT shift & VFX
    const district = getDistrictAt(this.player.x, this.player.z);
    this.renderer.setDistrict(district.id);

    const isNight =
      this.save.settings.timeOfDay === 'night' ||
      this.save.settings.timeOfDay === 'blackout' ||
      Boolean(this.lockdown);
    this.city.updateWater(this.simTime);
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
      this.player.speed
    );

    // Camera choreography with velocity-aligned drift look-ahead
    const activeSpec = getVehicleSpec(this.save.selectedVehicleId);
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
      this.player.vz
    );
  }

  private syncBundle(bundle: VehicleMeshBundle, v: VehicleState, isPlayer: boolean): void {
    bundle.group.position.set(v.x, v.y, v.z);
    bundle.group.rotation.y = v.heading;
    bundle.bodyPivot.rotation.x = v.pitch;
    bundle.bodyPivot.rotation.z = v.roll;
    for (const w of bundle.wheels) {
      w.rotation.x = -v.wheelSpin;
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
      const braking = this.keys.has('KeyS') || this.keys.has('ArrowDown');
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
      const boosting = v.nitrous.burstActiveTimer > 0 || ((this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) && v.nitrous.standard > 2);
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
    }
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
    const spec = getVehicleSpec(this.save.selectedVehicleId);
    const cust = this.getPlayerCust();
    const stats = computeEffectiveStats(spec, cust);
    const speedMps = Math.abs(this.player.speed);

    let nearGasStation: string | null = null;
    let nearSafehouse: string | null = null;
    const blips: MinimapBlip[] = [
      { x: this.player.x, z: this.player.z, heading: this.player.heading, kind: 'player' },
    ];

    for (const act of this.world.activities) {
      const d = Math.hypot(act.x - this.player.x, act.z - this.player.z);
      if (act.kind === 'gasStation') {
        blips.push({ x: act.x, z: act.z, kind: 'gas' });
        if (d < act.radius + 8) nearGasStation = act.label;
      } else if (act.kind === 'safehouse') {
        blips.push({ x: act.x, z: act.z, kind: 'safehouse' });
        if (d < act.radius + 10) nearSafehouse = act.label;
      } else if (act.kind === 'speedTrap') {
        blips.push({ x: act.x, z: act.z, kind: 'speedTrap' });
      } else if (act.kind === 'driftZone') {
        blips.push({ x: act.x, z: act.z, kind: 'driftZone' });
      } else if ((act.kind === 'billboard' || act.kind === 'crate') && !act.smashed && d < 260) {
        blips.push({ x: act.x, z: act.z, kind: act.kind });
      }
    }

    for (const cop of this.cops) {
      blips.push({
        x: cop.vehicle.x,
        z: cop.vehicle.z,
        heading: cop.vehicle.heading,
        kind: 'cop',
        alert: cop.seesPlayer,
      });
    }

    const racers =
      this.streetRace?.racers ??
      (this.driftPro ? [this.driftPro.paceRival] : null) ??
      this.hotPursuit?.racers ??
      this.lockdown?.rivalCrews ??
      [];
    for (const r of racers) {
      blips.push({ x: r.vehicle.x, z: r.vehicle.z, kind: 'rival', color: r.color });
    }

    if (this.lockdown) {
      for (const l of this.lockdown.lockups) {
        if (!l.claimed) {
          blips.push({ x: l.x, z: l.z, kind: l.bikeFreeEntry ? 'lockupFree' : 'lockup' });
        }
      }
      blips.push({ x: this.lockdown.extractionTruckPos.x, z: this.lockdown.extractionTruckPos.z, kind: 'truck' });
    }

    if (this.streetRace) {
      const wp = this.streetRace.course.waypoints[this.streetRace.playerWaypoint % this.streetRace.course.waypoints.length];
      blips.push({ x: wp.x, z: wp.z, kind: 'checkpoint' });
    }

    const snapshot: HudSnapshot = {
      phase: this.phase,
      mode: this.mode,
      timeOfDay: this.lockdown ? 'blackout' : this.save.settings.timeOfDay,
      speedKmh: Math.round(speedMps * 3.6),
      speedMph: Math.round(speedMps * 2.237),
      rpm: this.player.rpm,
      gear: this.player.gear,
      hp: Math.round(this.player.hp),
      maxHp: Math.round(this.player.maxHp),
      nitrous: Math.round(this.player.nitrous.standard),
      burstCharge: Math.round(this.player.nitrous.burstCharge),
      burstTier: this.player.nitrous.burstTier,
      burstActiveTier: this.player.nitrous.burstActiveTier,
      drifting: this.player.drifting,
      driftAngleDeg: Math.round(this.player.driftAngleDeg),
      punctured: this.player.puncturedTimer > 0,
      empGlitch: this.player.empGlitch,
      esfActive: this.player.esfActiveTimer > 0,
      heat: this.pursuit.heat,
      pursuitFsm: this.pursuit.fsm,
      cooldownProgress: this.pursuit.cooldownDuration > 0 ? Math.min(1, this.pursuit.cooldownTimer / this.pursuit.cooldownDuration) : 0,
      bustProgress: Math.min(1, this.pursuit.bustTimer / 4.0),
      chopperSpot: this.pursuit.chopperBeamOnPlayer,
      bankedCash: this.save.bankedCash,
      unbankedCash: this.save.unbankedCash,
      districtName: getDistrictAt(this.player.x, this.player.z).name,
      playerX: this.player.x,
      playerZ: this.player.z,
      playerHeading: this.player.heading,
      speedUnit: this.save.settings.speedUnit,
      cameraMode: this.save.settings.cameraMode,
      cloakedTags: this.save.settings.cloakedTags,
      transmissionMode: this.save.settings.transmissionMode ?? 'auto',
      shakeIntensity: this.save.settings.shakeIntensity ?? 1.0,
      fovPunch: this.save.settings.fovPunch ?? true,
      colorblindSafe: this.save.settings.colorblindSafe ?? false,
      minimalHud: this.save.settings.minimalHud ?? false,
      surfaceKind: this.player.surfaceKind ?? 'tarmac',
      tech: this.techSlots.map((s) => ({ ...s })),
      activeEvent: this.buildActiveEventHud(),
      popups: [...this.popups],
      nearGasStation,
      nearSafehouse,
      blips,
      muted: this.save.settings.muted,
      contextLost: this.renderer.isContextLost(),
      pi: stats.pi,
      tier: stats.tier,
      vehicleName: spec.name,
      isBike: spec.isBike,
    };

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

  public getLastResult(): ModeResultSummary | null {
    return this.lastResult;
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.clearTimeout(this.timerId);
    this.resizeObserver.disconnect();
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.clearInputs);
    document.removeEventListener('visibilitychange', this.clearInputs);
    this.audio.dispose();
    this.renderer.dispose();
  }
}
