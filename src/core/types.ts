export type GamePhase =
  | 'title'
  | 'playing'
  | 'paused'
  | 'garage'
  | 'map'
  | 'result';

export type GameModeId =
  | 'freeRoam'
  | 'streetRace'
  | 'takeover'
  | 'dragRace'
  | 'driftPro'
  | 'linkup'
  | 'hotPursuit'
  | 'lockdown';

export type TimeOfDay = 'day' | 'sunset' | 'night' | 'blackout';

export type ActiveWeather = 'clear' | 'overcast' | 'rain' | 'storm';
export type WeatherPreset = ActiveWeather | 'auto';

export type CameraMode = 'chaseNear' | 'chaseFar' | 'hood' | 'bumper' | 'cockpit' | 'cinematicDrift' | 'garageOrbit';

export type GraphicsQuality = 'auto' | 'low' | 'medium' | 'high';

export type SpeedUnit = 'kmh' | 'mph';

export type TransmissionMode = 'auto' | 'manual';

export type SurfaceKind = 'tarmac' | 'wet' | 'dust' | 'concrete' | 'cobble';

export type VehicleTier = 'B' | 'A' | 'A+' | 'S' | 'S+';

export type DriveTrain = 'FWD' | 'RWD' | 'AWD';

export type VehicleArchetype = 'coupe' | 'hatch' | 'rally' | 'muscle' | 'jdm' | 'interceptor' | 'supercar' | 'hypercar' | 'hero' | 'bike';

export type PaintFinish = 'gloss' | 'matte' | 'pearl' | 'colorShift' | 'chrome';

export type SpoilerStyle = 'none' | 'lip' | 'gt' | 'swan' | 'ducktail';

export type BodyKitStyle = 'stock' | 'street' | 'widebody' | 'track';

export type RimStyle = 'split5' | 'mesh' | 'turbofan' | 'deepdish' | 'aero';

export type TireCompound = 'street' | 'grip' | 'driftPro';

export type VfxTagPreset = 'kinetic' | 'lightning' | 'halftone' | 'neonGraffiti' | 'cloaked';

export type BurstChimePack = 'arcade' | 'phonk' | 'synth' | 'turbine';

export type HotPursuitRole = 'racer' | 'cop';

export type HeatLevel = 0 | 1 | 2 | 3 | 4 | 5;

export type CopFsmState = 'patrol' | 'alert' | 'pursuit' | 'cooldown' | 'evaded' | 'busted';

export type CopUnitType = 'cruiser' | 'interceptor' | 'rhino' | 'undercover' | 'chopper';

export type PursuitTechId = 'spikeStrip' | 'emp' | 'esf';

export interface Vec2 {
  x: number;
  z: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface UpgradeLevels {
  engine: number;     // 0..4
  turbo: number;      // 0..4
  exhaust: number;    // 0..4
  ecu: number;        // 0..4
  suspension: number; // 0..4
  brakes: number;     // 0..4
  drivetrain: number; // 0..4
  tires: TireCompound;
}

export interface WrapLayer {
  id: string;
  shape: 'stripe' | 'chevron' | 'bolt' | 'block' | 'circle' | 'slash' | 'checkers' | 'number' | 'star' | 'wing';
  x: number;       // 0..1 normalized canvas UV
  y: number;       // 0..1
  scale: number;   // 0.1..2.0
  rotation: number; // degrees -180..180
  color: string;
  opacity: number; // 0.1..1
  finish?: 'gloss' | 'matte' | 'chrome';
  mirror?: boolean;
  label?: string;
}

export type AssistPreset = 'full' | 'sport' | 'off';

export interface VehicleTuning {
  gearRatios: [number, number, number, number, number, number]; // multipliers 0.7..1.4
  finalDrive: number;        // 0.8..1.25
  springStiffness: number;   // 0.7..1.4
  damperRebound: number;     // 0.7..1.4
  brakeBiasFront: number;    // 0.45..0.78
  lsdLock: number;           // 0..1
  wingAngle: number;         // 0..1 (low drag .. max downforce)
  assistPreset: AssistPreset;
}

export interface CornerTelemetry {
  compression: number; // 0..1
  tempC: number;       // 20..145
  wear: number;        // 0..1
  blown: boolean;
  aquaplane: number;   // 0..1
  slipRatio: number;   // -1..1
}

export type TrafficVehicleClass = 'sedan' | 'boxTruck' | 'bus' | 'van' | 'taxi' | 'ambulance';

export type PursuitManeuver =
  | 'NONE'
  | 'PURSUIT_FOLLOW'
  | 'BOX_IN'
  | 'ROLLING_ROADBLOCK'
  | 'PIT_FLANK'
  | 'INTERCEPT_AMBUSH'
  | 'HEAVY_RAM'
  | 'CHOPPER_OVERWATCH';

export interface ExhaustTune {
  basePitch: number;     // 0..1
  harmonicRasp: number;  // 0..1
  overrunPop: number;    // 0..1
  turboFlutter: number;  // 0..1
}

export interface VehicleCustomization {
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  finish: PaintFinish;
  bodyKit: BodyKitStyle;
  spoiler: SpoilerStyle;
  rimStyle: RimStyle;
  rimColor: string;
  caliperColor: string;
  windowTint: number;     // 0..0.95
  headlightTint: string;
  underglowColor: string;
  underglowEnabled: boolean;
  rideHeight: number;     // -0.08..0.06
  camber: number;         // 0..12 deg
  plateText: string;
  driftBias: number;      // 0..100 (0 = grip, 100 = drift)
  tagPreset: VfxTagPreset;
  chimePack: BurstChimePack;
  exhaust: ExhaustTune;
  wraps: WrapLayer[];
  upgrades: UpgradeLevels;
  tuning?: VehicleTuning;
}

export interface VehicleSpec {
  id: string;
  name: string;
  brand: string;
  archetype: VehicleArchetype;
  basePrice: number;
  isBike: boolean;
  isHotRide: boolean;
  isCopSpec: boolean;
  drivetrain: DriveTrain;
  topSpeedMps: number;    // ~60-112 m/s (216-403 km/h)
  accel: number;          // m/s^2
  brake: number;          // m/s^2
  handling: number;       // 0..1
  grip: number;           // 0..1
  driftFactor: number;    // 0..1
  mass: number;           // kg
  length: number;         // m
  width: number;          // m
  height: number;         // m
  wheelbase: number;      // m
  wheelRadius: number;    // m
  maxHp: number;
  defaultColor: string;
  defaultAccent: string;
  description: string;
}

export interface InputState {
  throttle: number;   // 0..1
  brake: number;      // 0..1
  steer: number;      // -1..1 (positive right)
  handbrake: boolean;
  nitrous: boolean;
  burstJustPressed: boolean;
  shiftUpJustPressed: boolean;
  shiftDownJustPressed: boolean;
  resetJustPressed: boolean;
  techJustPressed: {
    spikeStrip: boolean;
    emp: boolean;
    esf: boolean;
  };
}

export interface NitrousState {
  standard: number;         // 0..100
  burstCharge: number;      // 0..300 (100=T1, 200=T2, 300=T3)
  burstTier: 0 | 1 | 2 | 3;
  burstActiveTimer: number; // >0 while micro-boost active
  burstActiveTier: 0 | 1 | 2 | 3;
  standardActive: boolean;
  draftTimer: number;
  lastGainTag: string;
  lastGainAmount: number;
}

export interface VehicleState {
  id: string;
  specId: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  heading: number;        // radians, 0 = -Z forward
  angularVel: number;
  speed: number;          // forward speed m/s (signed)
  lateralSpeed: number;   // m/s
  slipAngle: number;      // radians
  steerAngle: number;     // radians (visual wheels)
  pitch: number;          // suspension / air pitch
  roll: number;           // suspension / bike lean roll
  airborne: boolean;
  airTime: number;
  groundY: number;
  hp: number;
  maxHp: number;
  gear: number;           // 1..6 (0 reverse)
  rpm: number;            // 0..1 normalized
  drifting: boolean;
  driftTimer: number;
  driftDistance: number;
  driftAngleDeg: number;
  nitrous: NitrousState;
  puncturedTimer: number; // >0 if hit spike strip
  empSlowTimer: number;   // >0 if hit by EMP
  empGlitch: number;      // 0..1 visual intensity
  esfActiveTimer: number; // >0 if ESF shield active
  oncoming: boolean;
  underCover: boolean;    // under overpass/bridge (blocks chopper)
  heatImmuneTimer: number;
  hitCooldown: number;
  lastImpactForce: number;
  wheelSpin: number;
  frontWheelSpin?: number;
  rearWheelSpin?: number;
  lastImpactTorque?: number;
  lastSafeX: number;
  lastSafeY: number;
  lastSafeZ: number;
  lastSafeHeading: number;
  exhaustPop: number;     // >0 triggers backfire visual
  distanceTraveled: number;
  surfaceKind?: SurfaceKind;
  loadTransferLong?: number; // -1 braking nose dive .. +1 launch squat
  loadTransferLat?: number;  // -1 left .. +1 right roll load
  brakeHeat?: number;        // 0..1 rotor glow intensity
  revLimiterCut?: number;    // >0 when bouncing rev limiter
  shiftClunkTimer?: number;  // >0 after manual/auto shift
  boostBar?: number;         // 0..2.2 bar turbo manifold pressure
  intercoolerHeat?: number;  // 0..1 heat soak
  headerGlow?: number;       // 0..1 exhaust manifold red glow
  airbrakeActive?: boolean;  // true under high-speed heavy braking
  corners?: [CornerTelemetry, CornerTelemetry, CornerTelemetry, CornerTelemetry]; // FL, FR, RL, RR
  damagePanels?: { front: number; rear: number; left: number; right: number; headlightsBroken: boolean };
}

export type DistrictId = 'downtown' | 'highway' | 'docks' | 'canals' | 'hills';

export interface DistrictDef {
  id: DistrictId;
  name: string;
  centerX: number;
  centerZ: number;
  color: string;
}

export interface RoadSegment {
  id: string;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  width: number;
  y1: number;
  y2: number;
  isHighway: boolean;
  isBridge: boolean;
  isOneWay?: boolean;
  district: DistrictId;
}

export interface BuildingBox {
  id: string;
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  district: DistrictId;
  color: string;
  accentColor: string;
  isContainer?: boolean;
}

export interface RampDef {
  id: string;
  x: number;
  z: number;
  heading: number;
  width: number;
  length: number;
  height: number;
  district: DistrictId;
}

export interface WorldActivity {
  id: string;
  kind: 'gasStation' | 'safehouse' | 'speedTrap' | 'driftZone' | 'billboard' | 'crate';
  x: number;
  z: number;
  radius: number;
  heading: number;
  district: DistrictId;
  label: string;
  smashed?: boolean;
  targetSpeedMps?: number;
  targetDriftScore?: number;
}

export interface LockupVaultDef {
  id: string;
  name: string;
  x: number;
  z: number;
  radius: number;
  district: DistrictId;
  hotRideId: string;
  entryFee: number;
  bikeFreeEntry: boolean;
}

export interface CoverZone {
  id: string;
  x: number;
  z: number;
  w: number;
  d: number;
  clearanceY: number;
}

export interface TrackCourse {
  id: string;
  name: string;
  mode: GameModeId;
  district: DistrictId;
  laps: number;
  isSprint: boolean;
  waypoints: Vec2[];
  buyIn: number;
  rewardCash: number;
  rewardXp: number;
  targetScore?: number;
  heatBonus: number;
}

export interface RacerAiState {
  id: string;
  name: string;
  vehicle: VehicleState;
  color: string;
  accentColor: string;
  targetWaypoint: number;
  lap: number;
  progress: number;
  finished: boolean;
  finishTime: number;
  aggression: number;
  isTandemPace?: boolean;
  isRivalCrew?: boolean;
  style?: 'sprinter' | 'apexDrifter' | 'blocker' | 'cleanLine' | 'closer';
  upgradeTier?: number; // 0..4 tuned performance tier for named rivals
  hasHotRideLoot?: boolean;
  hotRideId?: string;
  stuckTimer?: number;
  unstuckTimer?: number;
  unstuckSteer?: number;
}

export interface TrafficCar {
  id: string;
  x: number;
  z: number;
  y: number;
  heading: number;
  speed: number;
  targetSpeed: number;
  segmentIndex: number;
  laneOffset: number;
  direction: 1 | -1;
  color: string;
  length: number;
  width: number;
  height: number;
  nearMissCooldown: number;
  turnSignal?: -1 | 0 | 1;
  isBraking?: boolean;
  panicTimer?: number;
  baseLaneOffset?: number;
}

export interface CopUnit {
  id: string;
  type: CopUnitType;
  vehicle: VehicleState;
  fsm: CopFsmState;
  visionRange: number;
  visionHalfAngle: number;
  seesPlayer: boolean;
  ramChargeTimer: number;
  ramTelegraphTimer: number;
  spikeCooldown: number;
  empCooldown: number;
  esfCooldown: number;
  spotlightX: number;
  spotlightZ: number;
  spotlightRadius: number;
  disabledTimer: number;
}

export interface SpikeStripHazard {
  id: string;
  x: number;
  z: number;
  heading: number;
  width: number;
  ownerId: string;
  ttl: number;
  triggeredIds: string[];
}

export type RadioStationId = 'synth' | 'phonk' | 'breakbeat' | 'off';

export interface RivalStatRecord {
  wins: number;
  losses: number;
}

export interface RoadblockDef {
  id: string;
  x: number;
  z: number;
  heading: number;
  gapOffset: number;
  ttl: number;
  breached?: boolean;
}

export interface PursuitTechSlotState {
  id: PursuitTechId;
  cooldown: number;
  maxCooldown: number;
  charges: number;
  activeTimer: number;
  lockProgress: number; // 0..1 for EMP
  lockTargetId: string | null;
}

export interface PursuitSystemState {
  heat: HeatLevel;
  heatScore: number;        // 0..500
  fsm: CopFsmState;
  alertTimer: number;
  cooldownTimer: number;
  cooldownDuration: number;
  bustTimer: number;        // 0..4s pinned near cops
  spotterActive: boolean;
  chopperBeamOnPlayer: boolean;
  escapeBonus: number;
  gasStationUsedThisCooldown: string[];
  takedowns: number;
  lastPursuitEvent: string;
}

export interface ModeResultSummary {
  mode: GameModeId;
  title: string;
  won: boolean;
  reason: string;
  cashEarned: number;
  xpEarned: number;
  heatDelta: number;
  timeSec: number;
  position?: number;
  totalRacers?: number;
  score?: number;
  bestScore?: number;
  extractedRideId?: string;
  sideBetOutcome?: string;
  sideBetPayout?: number;
  photoFinish?: boolean;
  photoFinishMarginSec?: number;
  lastGhostCode?: string | null;
  copRankXpEarned?: number;
  isQualifier?: boolean;
  isGrand?: boolean;
  grandStage?: number;
}

export interface ActiveEventHud {
  mode: GameModeId;
  title: string;
  objective: string;
  timerSec: number;
  position?: number;
  totalRacers?: number;
  lap?: number;
  totalLaps?: number;
  score?: number;
  combo?: number;
  comboTimer?: number;
  round?: number;
  maxRounds?: number;
  roundTarget?: number;
  roundProgress?: number;
  dragPhase?: 'staging' | 'launch' | 'racing' | 'done';
  dragRpmZone?: [number, number];
  dragShiftFeedback?: string;
  dragHeat?: number;
  dragDistance?: number;
  dragTotalDistance?: number;
  dragElapsed?: number;
  role?: HotPursuitRole;
  racersRemaining?: number;
  lockdownZoneRadius?: number;
  lockdownZoneCenter?: Vec2;
  lockdownBlackout?: boolean;
  extractionActive?: boolean;
  extractionTimer?: number;
  extractionClaimProgress?: number;
  extractionTruckPos?: Vec2;
  carriedHotRide?: string | null;
  lockups?: Array<{
    id: string;
    name: string;
    x: number;
    z: number;
    hotRideId: string;
    entryFee: number;
    bikeFreeEntry: boolean;
    opened: boolean;
    claimed: boolean;
  }>;
  sideBetRival?: string;
  sideBetAmount?: number;
  countdownSec?: number;
  routeWaypoints?: Vec2[];
  nextWaypointIndex?: number;
  nextCheckpointDist?: number;
  routeIsLoop?: boolean;
}

export interface ComboPopup {
  id: number;
  label: string;
  value?: string;
  color: string;
  age: number;
  ttl: number;
}

export interface ContractDef {
  id: string;
  title: string;
  description: string;
  metric: 'drifts' | 'nearMisses' | 'smashables' | 'pursuitsEvaded' | 'racesWon' | 'lockdownExtracts';
  target: number;
  progress: number;
  rewardCash: number;
  rewardXp: number;
  claimed: boolean;
  claimable?: boolean;
}

export type ReplayCameraMode = 'chase' | 'heli' | 'trackside' | 'hood';

export interface PhotoModeState {
  active: boolean;
  fov: number;
  tiltDeg: number;
  exposureBias: number;
  vignette: boolean;
  letterbox: boolean;
  hideUi: boolean;
  grid?: boolean;
  headlights?: boolean;
}

export interface GameSettings {
  graphics: GraphicsQuality;
  speedUnit: SpeedUnit;
  transmissionMode: TransmissionMode;
  shiftUpKey: string;
  shiftDownKey: string;
  masterVolume: number;
  sfxVolume: number;
  musicVolume: number;
  muted: boolean;
  radioStation?: RadioStationId;
  weather?: WeatherPreset;
  cameraMode: CameraMode;
  cloakedTags: boolean;
  timeOfDay: TimeOfDay;
  shakeIntensity: number; // 0..1
  fovPunch: boolean;
  colorblindSafe: boolean;
  bloomEnabled: boolean;
  shadowQuality?: '1024' | '2048';
  minimalHud: boolean;
  touchSensitivity?: number; // 0.5..1.5
}

export interface SaveDataV1 {
  version: 1;
  bankedCash: number;
  unbankedCash: number;
  totalEarned: number;
  weekDay: number;       // 1..7 (Day 7 = Qualifier, Week 4 Day 7 = The Grand)
  weekNumber: number;    // 1..4
  qualifiersWon: number;
  grandWon: boolean;
  seasonCount?: number;
  grandStage?: number;   // 0..2 during Week 4 The Grand
  contractsDayKey?: number;
  rivalStats?: Record<string, RivalStatRecord>;
  bestActivityStars?: Record<string, number>; // activityId -> 1..3 stars
  bestActivityScores?: Record<string, number>; // activityId -> PB mph/drift pts
  extractedHotRides?: string[];
  copRankXp?: number;
  speedPassXp: number;
  speedPassTier: number; // 1..30
  claimedPassTiers: number[];
  selectedVehicleId: string;
  ownedVehicleIds: string[];
  customizations: Record<string, VehicleCustomization>;
  bestScores: Record<string, number>;
  bestGhosts?: Record<string, string>;
  contracts: ContractDef[];
  hotPursuitRole: HotPursuitRole;
  settings: GameSettings;
}

export interface MinimapBlip {
  x: number;
  z: number;
  heading?: number;
  kind: 'player' | 'rival' | 'cop' | 'traffic' | 'gas' | 'safehouse' | 'lockup' | 'lockupFree' | 'truck' | 'checkpoint' | 'event' | 'spike' | 'speedTrap' | 'driftZone' | 'billboard' | 'crate';
  alert?: boolean;
  color?: string;
}

export interface HudSnapshot {
  phase: GamePhase;
  mode: GameModeId;
  timeOfDay: TimeOfDay;
  speedKmh: number;
  speedMph: number;
  rpm: number;
  gear: number;
  hp: number;
  maxHp: number;
  nitrous: number;
  burstCharge: number;
  burstTier: 0 | 1 | 2 | 3;
  burstActiveTier: 0 | 1 | 2 | 3;
  drifting: boolean;
  driftAngleDeg: number;
  punctured: boolean;
  empGlitch: number;
  esfActive: boolean;
  heat: HeatLevel;
  pursuitFsm: CopFsmState;
  cooldownProgress: number; // 0..1
  bustProgress: number;     // 0..1
  chopperSpot: boolean;
  bankedCash: number;
  unbankedCash: number;
  districtName: string;
  playerX: number;
  playerZ: number;
  playerHeading: number;
  speedUnit: SpeedUnit;
  transmissionMode: TransmissionMode;
  cameraMode: CameraMode;
  cloakedTags: boolean;
  shakeIntensity: number;
  fovPunch: boolean;
  colorblindSafe: boolean;
  minimalHud: boolean;
  surfaceKind: SurfaceKind;
  tech: PursuitTechSlotState[];
  activeEvent: ActiveEventHud | null;
  popups: ComboPopup[];
  nearGasStation: string | null;
  nearSafehouse: string | null;
  blips: MinimapBlip[];
  muted: boolean;
  contextLost: boolean;
  pi: number;
  tier: VehicleTier;
  vehicleName: string;
  isBike: boolean;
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
  copRank?: number;
  copRankXp?: number;
  totalActivityStars?: number;
  totalActivityMaxStars?: number;
  driftZoneLabel?: string | null;
  driftZoneScore?: number;
  driftZoneTarget?: number;
  touchSensitivity?: number;
  photoModeActive?: boolean;
  replayActive?: boolean;
  replayPaused?: boolean;
  replaySpeed?: number;
  replayProgress?: number;
  replayDuration?: number;
  replayCamera?: ReplayCameraMode;
  replayLetterbox?: boolean;
  lastGhostCode?: string | null;
  boostBar?: number;
  cornerTemps?: [number, number, number, number];
  cornerBlown?: [boolean, boolean, boolean, boolean];
  pursuitManeuver?: PursuitManeuver;
  radioCallout?: string | null;
  stealthActive?: boolean;
  lightsOff?: boolean;
  audioEnergy?: number;
  inTunnel?: boolean;
  assistPreset?: AssistPreset;
}
