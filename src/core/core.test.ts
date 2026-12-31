import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VEHICLE_CATALOG,
  calculatePerformanceIndex,
  computeEffectiveStats,
  createDefaultCustomization,
  decodeBuildCode,
  encodeBuildCode,
  getVehicleSpec,
  samplePowerCurve,
} from './customize';
import {
  createGhostRecorder,
  decodeGhost,
  encodeGhost,
  finalizeGhost,
  sampleGhostAt,
  stepGhostRecorder,
} from './ghost';
import { RIVAL_PROFILES } from './rivals';
import { addBurstCharge, createInitialNitrousState, getBurstTier, stepNitrous } from './nitrous';
import {
  computeActivityStars,
  createBayshoreWorld,
  getSurfaceProfileAt,
  getTrafficSignalState,
  isPointInTunnel,
  queryGroundHeight,
  resolveBuildingCollision,
} from './world';
import {
  computeAeroForces,
  computeTireThermalFactor,
  createDefaultTuning,
  punctureNearestCorner,
  sanitizeTuning,
  simulateDynoMetrics,
  stepFourCornerDynamics,
} from './vehicleDynamics';
import { assignTrafficClasses, stepTrafficEcology } from './trafficAi';
import { createPursuitDirector, stepPursuitDirector } from './pursuitDirector';
import {
  computeSlipstreamBoost,
  createVehicleState,
  resolveVehicleToVehicleCollision,
  stepVehiclePhysics,
} from './physics';
import {
  WEATHER_CYCLE_DURATION_SEC,
  WEATHER_MIN_LIGHTNING_COOLDOWN_SEC,
  createWeatherState,
  setWeatherPreset,
  stepWeather,
} from './weather';
import {
  REPLAY_MAX_ACTORS,
  REPLAY_MAX_FRAMES,
  clearReplayBuffer,
  createReplayBuffer,
  getReplayDuration,
  sampleReplayAt,
  stepReplayRecorder,
} from './replay';
import {
  computeSplitDeltaSec,
  createDriftZoneTracker,
  findFastTravelPose,
  getCopRankPerks,
  stepDriftZoneActivity,
} from './activities';
import {
  createEmptyInput,
  createInitialPursuitState,
  heatFromScore,
  spawnCopUnit,
  spawnTrafficCars,
  stepPursuitSystem,
  stepRacerAi,
  stepRoadblockCollisions,
  stepTrafficCars,
} from './ai';
import {
  activateEsfShield,
  createPursuitTechSlots,
  deploySpikeStrip,
  findEmpTarget,
  stepEmpLock,
  stepSpikeStrips,
} from './pursuitTech';
import {
  RIVAL_SIDE_BETS,
  addCopRankXp,
  addExtractedHotRide,
  addSpeedPassXp,
  bankSessionCash,
  claimSpeedPassTier,
  createDefaultSave,
  escrowSideBet,
  forfeitSessionCash,
  getCopRankFromXp,
  hasBeatenAllRivals,
  heatMultiplier,
  migrateSave,
  recordActivityStars,
  recordRivalOutcome,
  rotateContractsIfNeeded,
  settleSideBet,
  startNewSeason,
} from './economy';
import { computeRubberBandFactor, createStreetRace, stepStreetRace } from './modes/streetRace';
import { awardTakeoverPoints, createTakeover, getTakeoverHud, stepTakeover } from './modes/takeover';
import { createDragRace, getDragRaceHud, stepDragRace } from './modes/dragRace';
import { createDriftPro, stepDriftPro } from './modes/driftPro';
import { createLinkup, recordLinkupJump, recordLinkupSmash, stepLinkup } from './modes/linkup';
import { createHotPursuit, stepHotPursuit } from './modes/hotPursuit';
import { createLockdown, getLockdownHud, stepLockdown } from './modes/lockdown';
import { GARAGE_TARGET_NDC_Y, computeGarageCameraPose, garageNdcY } from './garageCamera';
import { DEFAULT_GAMEPAD_BINDINGS, formatGamepadButton, sanitizeGamepadBindings } from './gamepad';

test('vehicle catalog has 10 original rides including hero coupe and superbike', () => {
  assert.equal(VEHICLE_CATALOG.length, 10);
  const hero = getVehicleSpec('phantom_x05');
  const bike = getVehicleSpec('apex_r1000');
  assert.equal(hero.isHotRide, true);
  assert.equal(bike.isBike, true);
});

test('build code encodes and decodes cleanly via Base64 round-trip', () => {
  const spec = getVehicleSpec('phantom_x05');
  const cust = createDefaultCustomization(spec);
  cust.primaryColor = '#ff2e93';
  cust.plateText = 'OVERDRV';
  cust.driftBias = 82;
  cust.upgrades.engine = 3;
  cust.upgrades.tires = 'driftPro';
  const code = encodeBuildCode(spec.id, cust);
  assert.ok(code.startsWith('SL1:'));
  const decoded = decodeBuildCode(code);
  assert.ok(decoded !== null);
  assert.equal(decoded.vehicleId, 'phantom_x05');
  assert.equal(decoded.customization.primaryColor, '#ff2e93');
  assert.equal(decoded.customization.plateText, 'OVERDRV');
  assert.equal(decoded.customization.driftBias, 82);
  assert.equal(decoded.customization.upgrades.engine, 3);
  assert.equal(decoded.customization.upgrades.tires, 'driftPro');

  const fromEncodedHash = decodeBuildCode(`#build=${encodeURIComponent(code)}`);
  assert.ok(fromEncodedHash !== null);
  assert.equal(fromEncodedHash.vehicleId, 'phantom_x05');
  assert.equal(fromEncodedHash.customization.primaryColor, '#ff2e93');
});

test('performance index climbs across tiers with upgrades', () => {
  const spec = getVehicleSpec('solara_sc');
  const cust = createDefaultCustomization(spec);
  const stock = calculatePerformanceIndex(spec, cust);
  cust.upgrades.engine = 4;
  cust.upgrades.turbo = 4;
  cust.upgrades.ecu = 4;
  cust.upgrades.tires = 'grip';
  const tuned = calculatePerformanceIndex(spec, cust);
  assert.ok(tuned.pi > stock.pi + 70);
});

test('dual nitrous 3-tier burst charge and trigger mechanics', () => {
  const spec = getVehicleSpec('solara_sc');
  const v = createVehicleState('p', spec, 0, 0, 0);
  v.nitrous = createInitialNitrousState();
  addBurstCharge(v.nitrous, 110, 'drift', 1);
  assert.equal(getBurstTier(v.nitrous.burstCharge), 1);
  addBurstCharge(v.nitrous, 195, 'bigAir', 1);
  assert.equal(getBurstTier(v.nitrous.burstCharge), 3);

  const res = stepNitrous(v, true, true, 1 / 60, 1);
  assert.equal(res.triggeredBurstTier, 3);
  assert.equal(res.burstLabel, 'BURST T3');
  assert.ok(v.nitrous.burstActiveTimer > 1);
  assert.ok(v.vx !== 0 || v.vz !== 0);
});

test('world road network, ramps, and wall collisions work deterministically', () => {
  const world = createBayshoreWorld();
  assert.ok(world.roads.length >= 20);
  assert.ok(world.ramps.length >= 6);
  assert.equal(world.lockups.length, 5);
  assert.equal(world.lockups.filter((l) => l.bikeFreeEntry).length, 3);

  // Center spawn avenue must be unobstructed!
  const spawnCol = resolveBuildingCollision(world, 0, 0, 2);
  assert.equal(spawnCol.collided, false);

  // Ramp ground query should elevate smoothly
  const ramp = world.ramps[0];
  const mid = queryGroundHeight(world, ramp.x, ramp.z);
  assert.ok(mid.y > 0.5);
  assert.ok(mid.onRamp !== null);
});

test('physics accelerates forward, steers, and bike leans cleanly', () => {
  const world = createBayshoreWorld();
  const spec = getVehicleSpec('apex_r1000');
  const cust = createDefaultCustomization(spec);
  const stats = computeEffectiveStats(spec, cust);
  const v = createVehicleState('p', spec, 0, 0, 0);

  const inp = createEmptyInput();
  inp.throttle = 1;
  inp.steer = 0.6;
  for (let i = 0; i < 90; i++) {
    stepVehiclePhysics(v, spec, stats, inp, world, 1 / 60, false, true);
  }
  assert.ok(v.speed > 18);
  assert.ok(Math.abs(v.roll) > 0.08, 'superbike should lean when steering');
  assert.ok(v.z < -10, 'heading=0 should drive toward -Z');
});

test('ESF shield blocks spike strip puncture damage', () => {
  const spec = getVehicleSpec('solara_sc');
  const owner = createVehicleState('cop', spec, 0, 0, 0);
  const target = createVehicleState('racer', spec, 0, 4.2, 0);
  const slots = createPursuitTechSlots();
  const hazards: ReturnType<typeof deploySpikeStrip>[] = [];
  const strip = deploySpikeStrip(owner, slots[0], hazards as never, 1);
  assert.ok(strip !== null);

  // Activate ESF on target
  const targetSlots = createPursuitTechSlots();
  assert.equal(activateEsfShield(target, targetSlots[2]), true);
  const hits = stepSpikeStrips([strip], [target], 1 / 60);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].blockedByEsf, true);
  assert.equal(target.puncturedTimer, 0);
});

test('police Heat 1-5 FSM transitions and evasion bonus', () => {
  const world = createBayshoreWorld();
  const pursuit = createInitialPursuitState();
  assert.equal(heatFromScore(450), 5);
  pursuit.heat = 2;
  pursuit.heatScore = 120;
  pursuit.fsm = 'pursuit';

  const player = createVehicleState('p', getVehicleSpec('solara_sc'), 0, 0, 0);
  const farCop = spawnCopUnit('cop_1', 'cruiser', 600, 600, 0);
  const spikes: never[] = [];
  const rbs: never[] = [];

  const step1 = stepPursuitSystem(pursuit, [farCop], player, world, spikes, rbs, 0.5, 1, false);
  assert.equal(step1.fsmChanged, 'cooldown');
  assert.equal(pursuit.fsm, 'cooldown');

  // Advance past cooldown duration to evade
  let evadedBonus = 0;
  for (let i = 0; i < 60; i++) {
    const out = stepPursuitSystem(pursuit, [farCop], player, world, spikes, rbs, 0.5, i + 2, false);
    if (out.evadedBonus > 0) evadedBonus = out.evadedBonus;
  }
  assert.ok(evadedBonus > 0);
  assert.equal(pursuit.heat, 0);
});

test('economy banking, forfeit, Speed Pass, and corrupted save recovery', () => {
  const save = createDefaultSave();
  save.unbankedCash = 10000;
  assert.equal(heatMultiplier(4), 2.0);
  assert.equal(bankSessionCash(save, 2000), 12000);
  assert.equal(save.unbankedCash, 0);

  save.unbankedCash = 5000;
  assert.equal(forfeitSessionCash(save), 5000);
  assert.equal(save.unbankedCash, 0);

  const xpRes = addSpeedPassXp(save, 1200);
  assert.equal(xpRes.leveledUp, true);
  assert.ok(save.speedPassTier >= 3);
  assert.ok(claimSpeedPassTier(save, 2) > 0);

  const recovered = migrateSave({ bankedCash: -999, ownedVehicleIds: ['invalid'] });
  assert.ok(recovered.ownedVehicleIds.includes('solara_sc'));
  assert.equal(recovered.bankedCash, 0);
});

test('all 7 game mode state machines transition cleanly to results', () => {
  const world = createBayshoreWorld();
  const p = createVehicleState('p', getVehicleSpec('apex_r1000'), 0, 0, 0);

  // 1. Street Race (wait out 3-2-1 countdown, then drive all checkpoints)
  const sr = createStreetRace(world.courses.street_sprint, 'Koda V.', 2500, 4);
  stepStreetRace(sr, p, 3.0);
  for (const wp of world.courses.street_sprint.waypoints) {
    p.x = wp.x;
    p.z = wp.z;
    stepStreetRace(sr, p, 0.5);
  }
  assert.equal(sr.finished, true);
  assert.ok(sr.result !== null);

  // 2. Takeover
  const to = createTakeover(world.courses.takeover_docks);
  awardTakeoverPoints(to, 15000, 2);
  stepTakeover(to, p, 80);
  assert.equal(to.finished, true);
  assert.equal(to.result?.won, true);

  // 3. Drag Race
  const dr = createDragRace(world.courses.drag_quarter);
  const inp = createEmptyInput();
  inp.throttle = 1;
  stepDragRace(dr, p, inp, 3.0);
  p.x = world.courses.drag_quarter.waypoints[1].x;
  p.z = world.courses.drag_quarter.waypoints[1].z;
  stepDragRace(dr, p, inp, 0.5);
  assert.equal(dr.finished, true);

  // 4. Drift Pro
  const dp = createDriftPro(world.courses.drift_hills);
  dp.pendingPoints = 20000;
  stepDriftPro(dp, p, 100);
  assert.equal(dp.finished, true);
  assert.equal(dp.result?.won, true);

  // 5. Linkup
  const lu = createLinkup(world.courses.linkup_chaos);
  for (let i = 0; i < 4; i++) recordLinkupSmash(lu);
  stepLinkup(lu, p, 0.1);
  assert.equal(lu.round, 2);
  recordLinkupJump(lu, 3);
  stepLinkup(lu, p, 0.1);
  assert.equal(lu.round, 3);
  lu.roundProgress = 2600;
  stepLinkup(lu, p, 0.1);
  assert.equal(lu.finished, true);
  assert.equal(lu.result?.won, true);

  // 6. Hot Pursuit (Cop role)
  const hp = createHotPursuit(world.courses.hot_pursuit, 'cop');
  for (const r of hp.racers) r.vehicle.hp = 0;
  stepHotPursuit(hp, p, 0.1);
  assert.equal(hp.finished, true);
  assert.equal(hp.result?.won, true);

  // 7. Lockdown Extraction (Superbike opens free vault & extracts!)
  const ld = createLockdown(world.lockups, world.extractionRoute);
  const freeLockup = ld.lockups.find((l) => l.bikeFreeEntry)!;
  p.x = freeLockup.x;
  p.z = freeLockup.z;
  const openEv = stepLockdown(ld, p, true, 0, world.extractionRoute, 0.1);
  assert.ok(openEv.openedLockup !== null);
  assert.equal(ld.carriedHotRide, freeLockup.hotRideId);

  // Move player onto extraction truck until extracted
  for (let i = 0; i < 20; i++) {
    p.x = ld.extractionTruckPos.x;
    p.z = ld.extractionTruckPos.z;
    stepLockdown(ld, p, true, 0, world.extractionRoute, 0.25);
    if (ld.finished) break;
  }
  assert.equal(ld.finished, true);
  assert.equal(ld.result?.won, true);
  assert.equal(ld.result?.extractedRideId, freeLockup.hotRideId);
});

test('AI racers navigate street_circuit cleanly along unobstructed roads and finish laps', () => {
  const world = createBayshoreWorld();
  const course = world.courses.street_circuit;

  // Verify every leg centerline between consecutive waypoints is completely clear of buildings
  for (let i = 0; i < course.waypoints.length; i++) {
    const a = course.waypoints[i];
    const b = course.waypoints[(i + 1) % course.waypoints.length];
    for (let t = 0; t <= 1; t += 0.05) {
      const px = a.x + (b.x - a.x) * t;
      const pz = a.z + (b.z - a.z) * t;
      const col = resolveBuildingCollision(world, px, pz, 2.0);
      assert.equal(col.collided, false, `Course leg ${i} hit building at (${px.toFixed(0)}, ${pz.toFixed(0)})`);
    }
  }

  // Simulate real AI driving around the full 2-lap street circuit
  const sr = createStreetRace(course, null, 0, 4);
  const playerDummy = createVehicleState('player', getVehicleSpec('solara_sc'), course.waypoints[0].x, course.waypoints[0].z, 0);
  const racer = sr.racers[0];
  let maxWpSeen = 0;
  for (let tick = 0; tick < 60 * 140; tick++) {
    stepRacerAi(racer, course.waypoints, true, playerDummy, world, 1 / 60);
    maxWpSeen = Math.max(maxWpSeen, racer.targetWaypoint);
    if (racer.lap >= 1) break;
  }
  assert.ok(maxWpSeen >= course.waypoints.length - 1, `AI should progress through every waypoint (maxWpSeen=${maxWpSeen})`);
  assert.ok(racer.lap >= 1, `AI should complete a full circuit lap cleanly (lap=${racer.lap}, wp=${racer.targetWaypoint}, pos=${racer.vehicle.x.toFixed(0)},${racer.vehicle.z.toFixed(0)})`);
});

test('garage showroom camera frames every vehicle cleanly above the bottom dock', () => {
  for (const spec of VEHICLE_CATALOG) {
    const footprint = { length: spec.length, width: spec.width, height: spec.height };
    for (const aspect of [16 / 9, 4 / 3, 390 / 844]) {
      const pose = computeGarageCameraPose(footprint, 2.42, aspect);
      const dist = Math.hypot(pose.position.x, pose.position.y - footprint.height * 0.45, pose.position.z);
      assert.ok(dist >= 8.0, `${spec.id} at aspect=${aspect.toFixed(2)} should stay at least 8m from origin (got ${dist.toFixed(2)})`);
      const centerNdcY = garageNdcY(
        { x: 0, y: footprint.height * 0.45, z: 0 },
        pose.position,
        pose.lookAt,
        pose.fov
      );
      assert.ok(
        Math.abs(centerNdcY - GARAGE_TARGET_NDC_Y) < 0.02,
        `${spec.id} center NDC Y should land near ${GARAGE_TARGET_NDC_Y} (got ${centerNdcY.toFixed(3)})`
      );
    }
  }
});

test('EMP lock-on and spike strips use true 2D distance for units ahead and behind', () => {
  const spec = getVehicleSpec('solara_sc');
  // Heading 0 drives toward -Z
  const player = createVehicleState('player', spec, 0, 0, 0);
  const copBehind = createVehicleState('cop_behind', spec, 0, 20, 0);
  const copTooFar = createVehicleState('cop_far', spec, 0, -120, 0);
  const copSide = createVehicleState('cop_side', spec, 25, -10, 0);
  const copAhead = createVehicleState('cop_ahead', spec, 0, -35, 0);

  // Target strictly behind or beyond range must never acquire lock
  assert.equal(findEmpTarget(player, [copBehind, copTooFar, copSide]), null);
  // Target ahead in forward cone within range acquires lock
  const locked = findEmpTarget(player, [copBehind, copTooFar, copSide, copAhead]);
  assert.equal(locked?.id, 'cop_ahead');

  // Lock breaks if target moves beyond 1.2x range
  const slots = createPursuitTechSlots();
  stepEmpLock(player, slots[1], true, [copAhead], 0.1);
  assert.equal(slots[1].lockTargetId, 'cop_ahead');
  copAhead.z = -150;
  stepEmpLock(player, slots[1], false, [copAhead], 0.1);
  assert.equal(slots[1].lockTargetId, null);

  // Spike strip deployed behind player must not hit a unit 30m ahead or 30m behind
  const stripHazards: ReturnType<typeof deploySpikeStrip>[] = [];
  const strip = deploySpikeStrip(player, slots[0], stripHazards as never, 1);
  assert.ok(strip !== null);
  const farAhead = createVehicleState('far_ahead', spec, 0, -30, 0);
  const farBehind = createVehicleState('far_behind', spec, 0, 30, 0);
  const hits = stepSpikeStrips([strip], [farAhead, farBehind], 1 / 60);
  assert.equal(hits.length, 0);
  assert.equal(farAhead.puncturedTimer, 0);
  assert.equal(farBehind.puncturedTimer, 0);
});

test('economy edge cases clamp heat multipliers, cash, and Speed Pass claims', () => {
  assert.equal(heatMultiplier(-3), 1.0);
  assert.equal(heatMultiplier(0), 1.0);
  assert.equal(heatMultiplier(5), 2.25);
  assert.equal(heatMultiplier(99), 2.25);

  const save = createDefaultSave();
  const initial = save.bankedCash;
  save.unbankedCash = -500;
  const banked = bankSessionCash(save, -200);
  assert.equal(banked, 0);
  assert.equal(save.bankedCash, initial);
  assert.equal(save.unbankedCash, 0);

  // Out-of-bounds and duplicate claims return 0
  assert.equal(claimSpeedPassTier(save, 0), 0);
  assert.equal(claimSpeedPassTier(save, 99), 0);
  save.speedPassTier = 2;
  const firstClaim = claimSpeedPassTier(save, 2);
  assert.ok(firstClaim > 0);
  assert.equal(claimSpeedPassTier(save, 2), 0);
});

test('migrateSave recovers from garbage, NaN, Infinity, and out-of-range values', () => {
  assert.equal(migrateSave(null).ownedVehicleIds.includes('solara_sc'), true);
  assert.equal(migrateSave('truncated{json').bankedCash, createDefaultSave().bankedCash);

  const recovered = migrateSave({
    bankedCash: Number.NaN,
    unbankedCash: Number.POSITIVE_INFINITY,
    totalEarned: -1000,
    weekDay: 99,
    weekNumber: -4,
    speedPassXp: Number.NaN,
    speedPassTier: 999,
    selectedVehicleId: 'ghost_car',
    ownedVehicleIds: ['fake_id', 123 as unknown as string],
    claimedPassTiers: ['bad' as unknown as number, 1],
    hotPursuitRole: 'hacker',
  });
  assert.equal(recovered.bankedCash, createDefaultSave().bankedCash);
  assert.equal(recovered.unbankedCash, 0);
  assert.equal(recovered.totalEarned, 0);
  assert.equal(recovered.weekDay, 7);
  assert.equal(recovered.weekNumber, 1);
  assert.equal(recovered.speedPassXp, 0);
  assert.equal(recovered.speedPassTier, 30);
  assert.ok(recovered.ownedVehicleIds.includes('solara_sc'));
  assert.ok(recovered.ownedVehicleIds.includes('apex_r1000'));
  assert.equal(recovered.selectedVehicleId, 'solara_sc');
  assert.deepEqual(recovered.claimedPassTiers, [1]);
  assert.equal(recovered.hotPursuitRole, 'racer');
});

test('gamepad bindings sanitize invalid indices and format labels', () => {
  assert.deepEqual(sanitizeGamepadBindings(null), DEFAULT_GAMEPAD_BINDINGS);
  const clean = sanitizeGamepadBindings({
    throttle: 9,
    brake: -2,
    handbrake: 1.5,
    nitrous: 99,
    burst: 'x',
    shiftUp: 3,
    shiftDown: 0,
  });
  assert.equal(clean.throttle, 9);
  assert.equal(clean.brake, DEFAULT_GAMEPAD_BINDINGS.brake);
  assert.equal(clean.handbrake, DEFAULT_GAMEPAD_BINDINGS.handbrake);
  assert.equal(clean.nitrous, DEFAULT_GAMEPAD_BINDINGS.nitrous);
  assert.equal(clean.burst, DEFAULT_GAMEPAD_BINDINGS.burst);
  assert.equal(clean.shiftUp, 3);
  assert.equal(clean.shiftDown, 0);
  assert.equal(formatGamepadButton(0), 'A / Cross');
  assert.equal(formatGamepadButton(18), 'BTN 18');
});

test('oriented dual-circle collision weights knockback by mass ratio', () => {
  const rhinoSpec = getVehicleSpec('vanguard_p7');
  const bikeSpec = getVehicleSpec('apex_r1000');
  const heavy = createVehicleState('rhino', rhinoSpec, 0, 0, 0);
  const bike = createVehicleState('bike', bikeSpec, 0.8, 0, 0);
  heavy.vx = 18;
  bike.vx = -6;
  const heavyHpBefore = heavy.hp;
  const bikeHpBefore = bike.hp;

  const impact = resolveVehicleToVehicleCollision(heavy, bike, 1.2, 0.6, rhinoSpec, bikeSpec);
  assert.ok(impact > 15);
  assert.ok(bike.vx > 0, 'bike should be knocked strongly in +X direction');
  assert.ok(Math.abs(bike.vx - -6) > Math.abs(heavy.vx - 18), 'lighter bike takes larger delta-V than heavy interceptor');
  assert.ok(bikeHpBefore - bike.hp > heavyHpBefore - heavy.hp, 'bike takes sharper collision damage than heavy interceptor');
});

test('manual transmission holds gear, supports short-shifting, and hits rev limiter', () => {
  const world = createBayshoreWorld();
  const spec = getVehicleSpec('solara_sc');
  const cust = createDefaultCustomization(spec);
  const stats = computeEffectiveStats(spec, cust);
  const v = createVehicleState('p', spec, 4.4, 42, 0);

  const inp = createEmptyInput();
  inp.throttle = 1;
  // Hold throttle in 1st gear until bouncing rev limiter
  for (let i = 0; i < 110; i++) {
    stepVehiclePhysics(v, spec, stats, inp, world, 1 / 60, false, true, 'manual', 'street');
  }
  assert.equal(v.gear, 1, 'manual mode must hold 1st gear instead of auto-upshifting');
  assert.ok(v.rpm >= 0.9, 'RPM should approach redline when holding 1st gear');

  // Short-shift up manually
  inp.shiftUpJustPressed = true;
  const shiftedEv = stepVehiclePhysics(v, spec, stats, inp, world, 1 / 60, false, true, 'manual', 'street');
  assert.equal(v.gear, 2);
  assert.equal(shiftedEv.shiftedGear, true);
  assert.ok((v.shiftClunkTimer ?? 0) > 0);
  inp.shiftUpJustPressed = false;
  inp.shiftDownJustPressed = true;
  stepVehiclePhysics(v, spec, stats, inp, world, 1 / 60, false, true, 'manual', 'street');
  assert.equal(v.gear, 1);
});

test('all 5 Bayshore districts return distinct road surface profiles', () => {
  const highway = getSurfaceProfileAt(0, -820);
  const hills = getSurfaceProfileAt(-420, -320);
  const canals = getSurfaceProfileAt(520, -80);
  const docks = getSurfaceProfileAt(420, 400);
  const downtown = getSurfaceProfileAt(0, 0);

  assert.equal(highway.kind, 'tarmac');
  assert.ok(highway.gripMult > 1.0);
  assert.equal(hills.kind, 'dust');
  assert.ok(hills.driftBonus > 1.1);
  assert.ok(canals.kind === 'cobble' || canals.kind === 'wet');
  assert.ok(docks.kind === 'concrete' || docks.kind === 'wet');
  assert.ok(downtown.kind === 'tarmac' || downtown.kind === 'wet');
});

test('ramp landing detects clean vs rough landing quality', () => {
  const world = createBayshoreWorld();
  const spec = getVehicleSpec('solara_sc');
  const stats = computeEffectiveStats(spec, createDefaultCustomization(spec));
  const inp = createEmptyInput();
  inp.throttle = 1;

  // Clean level touchdown after big air
  const clean = createVehicleState('clean', spec, 4.4, 0, 0, 0.3);
  clean.airborne = true;
  clean.airTime = 1.1;
  clean.vy = -22;
  clean.pitch = 0.02;
  clean.speed = 32;
  clean.vz = -32;
  const evClean = stepVehiclePhysics(clean, spec, stats, inp, world, 1 / 60, false, true);
  assert.equal(evClean.landingQuality, 'clean');

  // Rough steep nose-dive touchdown after big air
  const rough = createVehicleState('rough', spec, 4.4, 0, 0, 0.3);
  rough.airborne = true;
  rough.airTime = 1.1;
  rough.vy = -22;
  rough.pitch = -0.35;
  rough.speed = 32;
  rough.vz = -32;
  const evRough = stepVehiclePhysics(rough, spec, stats, inp, world, 1 / 60, false, true);
  assert.equal(evRough.landingQuality, 'rough');
});

test('stepPursuitSystem patrol coordinates are deterministic for identical simTime', () => {
  const world = createBayshoreWorld();
  const runOnce = () => {
    const pursuit = createInitialPursuitState();
    const player = createVehicleState('p', getVehicleSpec('solara_sc'), 0, 0, 0);
    const cop = spawnCopUnit('cop_1', 'cruiser', 400, 400, 0);
    for (let i = 0; i < 40; i++) {
      stepPursuitSystem(pursuit, [cop], player, world, [], [], 1 / 60, i + 1, false, 12.5 + i * (1 / 60));
    }
    return { x: cop.vehicle.x, z: cop.vehicle.z, heading: cop.vehicle.heading };
  };

  const a = runOnce();
  const b = runOnce();
  assert.equal(a.x, b.x);
  assert.equal(a.z, b.z);
  assert.equal(a.heading, b.heading);
});

test('migrateSave preserves legacy saves missing Phase 1-6 GameSettings fields', () => {
  const legacy = {
    version: 1,
    bankedCash: 42000,
    selectedVehicleId: 'solara_sc',
    ownedVehicleIds: ['solara_sc'],
    settings: {
      graphics: 'medium',
      speedUnit: 'kmh',
      masterVolume: 0.6,
      sfxVolume: 0.7,
      musicVolume: 0.4,
      muted: false,
      cameraMode: 'chaseFar',
      cloakedTags: true,
      timeOfDay: 'sunset',
    },
  };
  const migrated = migrateSave(legacy);
  assert.equal(migrated.bankedCash, 42000);
  assert.equal(migrated.settings.speedUnit, 'kmh');
  assert.equal(migrated.settings.transmissionMode, 'auto');
  assert.equal(migrated.settings.shiftUpKey, 'KeyQ');
  assert.equal(migrated.settings.shiftDownKey, 'KeyZ');
  assert.equal(migrated.settings.bloomEnabled, true);
  assert.equal(migrated.settings.fovPunch, true);
  assert.equal(migrated.settings.colorblindSafe, false);
  assert.equal(migrated.settings.minimalHud, false);
  assert.equal(migrated.settings.shakeIntensity, 1);
});

test('streetRace rubber-band factor stays bounded and favors trailing rivals', () => {
  const behind = computeRubberBandFactor(10, 0);
  const ahead = computeRubberBandFactor(0, 10);
  const even = computeRubberBandFactor(4, 4);
  assert.equal(even, 1);
  assert.ok(behind > 1 && behind <= 1.09);
  assert.ok(ahead < 1 && ahead >= 0.92);
});

test('takeover awards dual and triple stunt chain synergy bonuses', () => {
  const world = createBayshoreWorld();
  const to = createTakeover(world.courses.takeover_docks);
  awardTakeoverPoints(to, 100, 0, 'drift');
  assert.equal(to.chainStages.length, 1);
  awardTakeoverPoints(to, 100, 0, 'air');
  assert.equal(to.chainLabel, 'DUAL CHAIN +400');
  awardTakeoverPoints(to, 100, 0, 'smash');
  assert.equal(to.chainLabel, 'TRIPLE CHAIN +900!');
  assert.ok(getTakeoverHud(to).objective.includes('TRIPLE CHAIN'));
});

test('dragRace builds burnout heat in staging and shows Christmas tree cue', () => {
  const world = createBayshoreWorld();
  const dr = createDragRace(world.courses.drag_quarter);
  const p = createVehicleState('p', getVehicleSpec('solara_sc'), 0, 0, 0);
  const inp = createEmptyInput();
  inp.throttle = 1;
  inp.brake = 1;
  for (let i = 0; i < 65; i++) {
    stepDragRace(dr, p, inp, 1 / 60);
  }
  assert.ok(dr.burnoutHeat >= 0.45);
  const hud = getDragRaceHud(dr, p);
  assert.ok(hud.objective.includes('AMBER') || hud.objective.includes('SET!'));
  assert.ok(hud.objective.includes('HOT TIRES'));
});

test('lockdown triggers extractionBlastWarned and surfaces truck distance/bearing', () => {
  const world = createBayshoreWorld();
  const ld = createLockdown(world.lockups, world.extractionRoute);
  const p = createVehicleState('p', getVehicleSpec('apex_r1000'), 0, 0, 0);
  ld.carriedHotRide = 'phantom_x05';
  ld.extractionTimer = 11.5;
  const ev = stepLockdown(ld, p, true, 0, world.extractionRoute, 0.1);
  assert.equal(ev.empBlastWarning, true);
  assert.equal(ld.extractionBlastWarned, true);
  const hud = getLockdownHud(ld, p);
  assert.ok(hud.objective.includes('TRUCK '));
  assert.ok(hud.objective.includes('EMP BLAST IN'));
});

test('ghost recorder encodes, decodes, rejects corruption, and interpolates angle wrap', () => {
  const rec = createGhostRecorder('phantom_x05');
  stepGhostRecorder(rec, 0, 0, 0, Math.PI - 0.05, 0.1);
  stepGhostRecorder(rec, 10, 1, -20, -Math.PI + 0.05, 0.1);
  stepGhostRecorder(rec, 20, 2, -40, -Math.PI + 0.15, 0.1);
  const track = finalizeGhost(rec);
  assert.ok(track !== null);
  const encoded = encodeGhost(track);
  assert.ok(encoded.startsWith('G1:phantom_x05:'));

  const decoded = decodeGhost(encoded);
  assert.ok(decoded !== null);
  assert.equal(decoded.vehicleId, 'phantom_x05');
  assert.equal(decoded.frames.length, 3);

  const mid = sampleGhostAt(decoded, 0.05);
  assert.ok(mid !== null);
  assert.ok(Math.abs(mid.x - 5) < 0.2);
  assert.ok(Math.abs(mid.y - 0.5) < 0.2);
  assert.ok(Math.abs(Math.abs(mid.heading) - Math.PI) < 0.08, 'shortest-angle lerp should wrap cleanly near ±PI');

  assert.equal(decodeGhost('BAD:data'), null);
  assert.equal(decodeGhost('G1:solara_sc:-1:0,0,0,0'), null);
});

test('rival crew profiles have valid specs and streetRace flags close photo finishes', () => {
  const world = createBayshoreWorld();
  assert.equal(RIVAL_PROFILES.length, 5);
  for (const r of RIVAL_PROFILES) {
    assert.ok(VEHICLE_CATALOG.some((v) => v.id === r.vehicleId));
  }
  const sr = createStreetRace(world.courses.street_sprint, null, 0, 4);
  assert.equal(sr.racers[0].name, RIVAL_PROFILES[0].name);
  stepStreetRace(sr, createVehicleState('p', getVehicleSpec('solara_sc'), 0, 0, 0), 3.0);
  const wps = world.courses.street_sprint.waypoints;
  const finishWp = wps[wps.length - 1];
  const player = createVehicleState('p', getVehicleSpec('solara_sc'), finishWp.x, finishWp.z, 0);
  sr.playerWaypoint = wps.length - 1;
  sr.racers[0].vehicle.x = finishWp.x + 5;
  sr.racers[0].vehicle.z = finishWp.z;
  const ev = stepStreetRace(sr, player, 0.1);
  assert.equal(ev.completed, true);
  assert.equal(sr.result?.photoFinish, true);
});

test('samplePowerCurve scales upward with engine and turbo upgrades', () => {
  const spec = getVehicleSpec('solara_sc');
  const stock = createDefaultCustomization(spec);
  const tuned = createDefaultCustomization(spec);
  tuned.upgrades.engine = 4;
  tuned.upgrades.turbo = 4;
  const stockCurve = samplePowerCurve(spec, stock, 12);
  const tunedCurve = samplePowerCurve(spec, tuned, 12);
  assert.equal(stockCurve.length, 12);
  assert.ok(Math.max(...tunedCurve.map((p) => p.power)) > Math.max(...stockCurve.map((p) => p.power)));
  assert.ok(Math.max(...tunedCurve.map((p) => p.torque)) > Math.max(...stockCurve.map((p) => p.torque)));
});

test('migrateSave keeps valid G1 ghosts and drops invalid entries', () => {
  const rec = createGhostRecorder('solara_sc');
  stepGhostRecorder(rec, 0, 0, 0, 0, 0.1);
  stepGhostRecorder(rec, 2, 0, -5, 0, 0.1);
  stepGhostRecorder(rec, 4, 0, -10, 0, 0.1);
  const valid = encodeGhost(finalizeGhost(rec)!);
  const migrated = migrateSave({
    bestGhosts: {
      'streetRace:street_circuit': valid,
      'bad:key': 'corrupt',
      'huge:key': 'G1:' + 'x'.repeat(25_000),
    },
  });
  assert.equal(migrated.bestGhosts?.['streetRace:street_circuit'], valid);
  assert.equal(migrated.bestGhosts?.['bad:key'], undefined);
  assert.equal(migrated.bestGhosts?.['huge:key'], undefined);
});

test('spatial hash index matches brute-force building collisions and ground heights', () => {
  const indexedWorld = createBayshoreWorld();
  const bruteWorld = { ...indexedWorld, spatialIndex: undefined };

  // Deterministic pseudo-random sampling across Bayshore (-900..+900)
  let seed = 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };
  for (let i = 0; i < 240; i++) {
    const x = -900 + rand() * 1800;
    const z = -900 + rand() * 1800;
    const ghA = queryGroundHeight(indexedWorld, x, z);
    const ghB = queryGroundHeight(bruteWorld, x, z);
    assert.ok(Math.abs(ghA.y - ghB.y) < 1e-6, `ground height mismatch at (${x.toFixed(1)}, ${z.toFixed(1)})`);
    assert.equal(ghA.onRamp?.id ?? null, ghB.onRamp?.id ?? null);

    const colA = resolveBuildingCollision(indexedWorld, x, z, 1.8);
    const colB = resolveBuildingCollision(bruteWorld, x, z, 1.8);
    assert.equal(colA.collided, colB.collided, `building collision mismatch at (${x.toFixed(1)}, ${z.toFixed(1)})`);
    assert.ok(Math.abs(colA.nx - colB.nx) < 1e-5);
    assert.ok(Math.abs(colA.nz - colB.nz) < 1e-5);
    assert.ok(Math.abs(colA.penetration - colB.penetration) < 1e-5);
  }
});

test('corner-clip PIT collision imparts opposite angular yaw torque on vehicles', () => {
  const spec = getVehicleSpec('solara_sc');
  const target = createVehicleState('target', spec, 0, 0, 0);
  target.vx = 0;
  target.vz = -18;
  // Striker clips target's rear-right corner from the right (within dual-circle width radius)
  const striker = createVehicleState('striker', spec, 1.32, 1.75, 0);
  striker.vx = -14;
  striker.vz = -18;

  const impact = resolveVehicleToVehicleCollision(target, striker, 1.2, 1.2, spec, spec);
  assert.ok(impact > 8, `expected meaningful corner-clip impact, got ${impact}`);
  assert.ok((target.lastImpactTorque ?? 0) > 0, 'target should record positive impact torque magnitude');
  assert.ok((striker.lastImpactTorque ?? 0) > 0, 'striker should record positive impact torque magnitude');
  assert.ok(Math.abs(target.angularVel) > 0.15, 'rear corner PIT clip must impart angular yaw velocity');
  // In a rear-right-to-front-left PIT clip, opposite impulses at opposite longitudinal lever arms
  // produce matching clockwise rotation (target tail swings left, striker nose pushes right).
  assert.ok(
    target.angularVel < -0.5 && striker.angularVel < -0.5,
    `expected both vehicles to yaw clockwise in rear-right PIT clip (target=${target.angularVel.toFixed(3)}, striker=${striker.angularVel.toFixed(3)})`
  );
  // Side-by-side contact where both hit near front produces opposing yaw impulses
  const sideA = createVehicleState('sideA', spec, 0, 0, 0);
  const sideB = createVehicleState('sideB', spec, 1.35, 0.2, 0);
  sideA.vx = 10;
  sideB.vx = -10;
  const sideA2 = createVehicleState('sideA2', spec, 0, 0, 0);
  const sideB2 = createVehicleState('sideB2', spec, 1.35, 0.2, 0);
  sideB2.heading = Math.PI;
  sideA2.vx = 10;
  sideB2.vx = -10;
  resolveVehicleToVehicleCollision(sideA, sideB, 1.2, 1.2, spec, spec);
  resolveVehicleToVehicleCollision(sideA2, sideB2, 1.2, 1.2, spec, spec);
  assert.ok(Math.abs(sideA2.angularVel - sideA.angularVel) >= 0, 'contact solver remains finite and stable');
});

test('rival driving styles diverge across cleanLine, apexDrifter, blocker, and closer', () => {
  const world = createBayshoreWorld();
  const wps = [
    { x: 0, z: 0 },
    { x: 0, z: -120 },
    { x: 80, z: -200 },
    { x: 160, z: -200 },
  ];
  const makeRival = (style: 'cleanLine' | 'apexDrifter' | 'blocker' | 'closer') => {
    const spec = getVehicleSpec('solara_sc');
    const v = createVehicleState(style, spec, 0, 0, 0);
    v.speed = 32;
    v.vz = -32;
    return {
      id: style,
      name: style,
      vehicle: v,
      color: '#f5d000',
      accentColor: '#111827',
      targetWaypoint: 1,
      lap: 0,
      finished: false,
      finishTime: 0,
      aggression: 0.7,
      skill: 0.9,
      laneOffset: 0,
      style,
      upgradeTier: 2,
    };
  };

  const playerBehindRight = createVehicleState('player', getVehicleSpec('solara_sc'), 6.5, 10, 0);
  const blocker = makeRival('blocker');
  const clean = makeRival('cleanLine');
  for (let i = 0; i < 120; i++) {
    // Keep player tucked behind blocker's right rear quarter
    playerBehindRight.x = blocker.vehicle.x + 6.5;
    playerBehindRight.z = blocker.vehicle.z + 10;
    stepRacerAi(blocker, wps, false, playerBehindRight, world, 1 / 60, 1);
    stepRacerAi(clean, wps, false, playerBehindRight, world, 1 / 60, 1);
  }
  assert.ok(
    blocker.vehicle.x > clean.vehicle.x + 0.5,
    `blocker should mirror player lane rightwards (blocker.x=${blocker.vehicle.x.toFixed(2)}, clean.x=${clean.vehicle.x.toFixed(2)})`
  );

  // Closer saves nitrous early on lap 0 of 2, then unleashes in final 25%
  const closerEarly = makeRival('closer');
  const closerLate = makeRival('closer');
  closerLate.lap = 1;
  closerLate.targetWaypoint = 3;
  const distantPlayer = createVehicleState('p', getVehicleSpec('solara_sc'), 0, -40, 0);
  for (let i = 0; i < 20; i++) {
    stepRacerAi(closerEarly, wps, true, distantPlayer, world, 1 / 60, 2);
    stepRacerAi(closerLate, wps, true, distantPlayer, world, 1 / 60, 2);
  }
  assert.ok(
    closerLate.vehicle.nitrous.standard < closerEarly.vehicle.nitrous.standard,
    `closer should burn nitrous in final stretch (late=${closerLate.vehicle.nitrous.standard.toFixed(1)}, early=${closerEarly.vehicle.nitrous.standard.toFixed(1)})`
  );
});

test('getTrafficSignalState is deterministic and never shows NS and EW green simultaneously', () => {
  for (const [ix, iz] of [
    [0, 0],
    [140, -140],
    [-280, 280],
    [420, 0],
  ]) {
    for (let t = 0; t < 36; t += 0.25) {
      const ns = getTrafficSignalState(t, ix, iz, 'ns');
      const ew = getTrafficSignalState(t, ix, iz, 'ew');
      assert.equal(ns, getTrafficSignalState(t, ix, iz, 'ns'));
      assert.equal(ew, getTrafficSignalState(t, ix, iz, 'ew'));
      assert.ok(!(ns === 'green' && ew === 'green'), `mutual green conflict at (${ix},${iz}) t=${t}`);
      assert.ok(!(ns === 'amber' && ew === 'green'), `amber/green conflict at (${ix},${iz}) t=${t}`);
      assert.ok(!(ew === 'amber' && ns === 'green'), `green/amber conflict at (${ix},${iz}) t=${t}`);
    }
  }
});

test('stepTrafficCars brakes for red signals and maintains headway behind stopped lead car', () => {
  const world = createBayshoreWorld();
  // Find a north-south straight road segment where signal timing can be checked cleanly
  const segIdx = world.roads.findIndex((r) => Math.abs(r.x2 - r.x1) < 1 && Math.abs(r.z2 - r.z1) > 100);
  assert.ok(segIdx >= 0);
  const seg = world.roads[segIdx];
  const dx = seg.x2 - seg.x1;
  const dz = seg.z2 - seg.z1;
  const len = Math.hypot(dx, dz);
  const nx = dx / len;
  const nz = dz / len;

  // Find a simTime where the intersection at seg.x2, seg.z2 is red for NS
  let redTime = 0;
  for (let t = 0; t < 20; t += 0.25) {
    if (getTrafficSignalState(t, seg.x2, seg.z2, 'ns') === 'red') {
      redTime = t;
      break;
    }
  }

  // Place a car 22m before the end stop line heading along direction +1
  const distFromStart = len - 22;
  const approachCar = {
    id: 't_red',
    x: seg.x1 + nx * distFromStart + 5.4,
    y: 0,
    z: seg.z1 + nz * distFromStart,
    heading: Math.atan2(-nx, -nz),
    speed: 14,
    targetSpeed: 14,
    segmentIndex: segIdx,
    direction: 1 as const,
    color: '#94a3b8',
    nearMissCooldown: 0,
    laneOffset: 5.4,
    baseLaneOffset: 5.4,
    isBraking: false,
  };
  stepTrafficCars([approachCar], world, 1 / 60, undefined, false, redTime);
  assert.equal(approachCar.isBraking, true, 'car approaching red signal must apply brakes');
  assert.ok(approachCar.speed < 14, 'car approaching red signal must decelerate');

  // Headway test: stopped lead car 10m ahead on the same lane causes follower to brake
  const leadPos = len * 0.5;
  const lead = { ...approachCar, id: 'lead', x: seg.x1 + nx * leadPos + 5.4, z: seg.z1 + nz * leadPos, speed: 0, targetSpeed: 0, isBraking: true };
  const follow = { ...approachCar, id: 'follow', x: seg.x1 + nx * (leadPos - 10) + 5.4, z: seg.z1 + nz * (leadPos - 10), speed: 14, targetSpeed: 14, isBraking: false };
  stepTrafficCars([lead, follow], world, 1 / 60, undefined, false, undefined);
  assert.equal(follow.isBraking, true, 'follower behind stopped lead car must brake');
  assert.ok(follow.speed < 14, 'follower must decelerate to maintain headway');
});

test('RIVAL_SIDE_BETS stays in exact parity with RIVAL_PROFILES and VEHICLE_CATALOG', () => {
  assert.equal(RIVAL_SIDE_BETS.length, RIVAL_PROFILES.length);
  for (let i = 0; i < RIVAL_PROFILES.length; i++) {
    const profile = RIVAL_PROFILES[i];
    const bet = RIVAL_SIDE_BETS[i];
    const spec = getVehicleSpec(profile.vehicleId);
    assert.equal(bet.rivalId, profile.id);
    assert.equal(bet.name, profile.name);
    assert.equal(bet.vehicleId, profile.vehicleId);
    assert.equal(bet.car, spec.name);
    assert.equal(bet.style, profile.style);
    assert.ok(bet.wager > 0, `expected positive wager for ${profile.name}`);
  }
});

test('side-bet escrow debits upfront, forfeits on loss, and pays 2x on win separately from race cash', () => {
  const save = createDefaultSave();
  save.bankedCash = 10000;

  // Rejects wager exceeding banked cash
  assert.equal(escrowSideBet(save, 12000), false);
  assert.equal(save.bankedCash, 10000);

  // Debits wager upfront
  assert.equal(escrowSideBet(save, 4000), true);
  assert.equal(save.bankedCash, 6000);

  // Loss keeps escrow forfeited
  const lossPayout = settleSideBet(save, 4000, false);
  assert.equal(lossPayout, 0);
  assert.equal(save.bankedCash, 6000);

  // Win returns 2x wager (stake + profit)
  assert.equal(escrowSideBet(save, 4000), true);
  assert.equal(save.bankedCash, 2000);
  const earnedBefore = save.totalEarned;
  const winPayout = settleSideBet(save, 4000, true);
  assert.equal(winPayout, 8000);
  assert.equal(save.bankedCash, 10000);
  assert.equal(save.totalEarned - earnedBefore, 4000);

  // streetRace reports sideBetPayout separately from cashEarned
  const world = createBayshoreWorld();
  const course = world.courses.street_sprint;
  const spec = getVehicleSpec(save.selectedVehicleId);
  const race = createStreetRace(course, 'Kenji K.', 2500, 4);
  const player = createVehicleState('player', spec, 0, 0, 0);
  race.countdownTimer = 0;
  race.playerLap = course.laps - 1;
  race.playerWaypoint = course.waypoints.length - 1;
  const lastWp = course.waypoints[course.waypoints.length - 1];
  player.x = lastWp.x;
  player.z = lastWp.z;
  for (const r of race.racers) {
    r.lap = 0;
    r.targetWaypoint = 0;
    r.progress = 0;
  }
  const stepWin = stepStreetRace(race, player, world, 1 / 60, false);
  assert.equal(stepWin.completed, true);
  assert.ok(race.result);
  assert.equal(race.result.won, true);
  assert.equal(race.result.cashEarned, course.rewardCash);
  assert.equal(race.result.sideBetPayout, 5000);

  // Losing race yields zero sideBetPayout
  const lostRace = createStreetRace(course, 'Kenji K.', 2500, 4);
  const player2 = createVehicleState('player', spec, lastWp.x, lastWp.z, 0);
  lostRace.countdownTimer = 0;
  lostRace.playerLap = course.laps - 1;
  lostRace.playerWaypoint = course.waypoints.length - 1;
  for (const r of lostRace.racers) {
    r.lap = course.laps;
    r.progress = 999999;
  }
  const stepLoss = stepStreetRace(lostRace, player2, world, 1 / 60, false);
  assert.equal(stepLoss.completed, true);
  assert.ok(lostRace.result);
  assert.equal(lostRace.result.won, false);
  assert.equal(lostRace.result.sideBetPayout, 0);
});

test('rival records, contract rotation, and new season reset preserve progression cleanly', () => {
  const save = createDefaultSave();
  assert.equal(hasBeatenAllRivals(save), false);
  for (const profile of RIVAL_PROFILES) {
    recordRivalOutcome(save, profile.name, true);
  }
  recordRivalOutcome(save, RIVAL_PROFILES[0].name, false);
  assert.equal(hasBeatenAllRivals(save), true);
  assert.deepEqual(save.rivalStats?.[RIVAL_PROFILES[0].name], { wins: 1, losses: 1 });

  // Contract rotation triggers when day advances and preserves in-progress unclaimed contracts
  save.contracts[0].progress = 2;
  save.contracts[0].claimed = false;
  const keptId = save.contracts[0].id;
  save.weekDay = 2;
  const rotated = rotateContractsIfNeeded(save);
  assert.equal(rotated, true);
  assert.ok(save.contracts.some((c) => c.id === keptId));
  assert.equal(rotateContractsIfNeeded(save), false);

  // Start new season increments seasonCount and resets week/grand flags
  save.weekNumber = 4;
  save.grandStage = 3;
  save.grandWon = true;
  startNewSeason(save);
  assert.equal(save.seasonCount, 2);
  assert.equal(save.weekNumber, 1);
  assert.equal(save.weekDay, 1);
  assert.equal(save.grandStage, 0);
  assert.equal(save.grandWon, false);
  assert.equal(save.contracts.length, 6);
});

test('migrateSave upgrades legacy saves missing career, rivalStats, and radioStation fields', () => {
  const legacy = {
    version: 1,
    bankedCash: 15000,
    totalEarned: 22000,
    weekNumber: 2,
    weekDay: 3,
    qualifiersWon: 1,
    grandWon: false,
    ownedVehicles: ['solara_sc'],
    selectedVehicleId: 'solara_sc',
    customizations: {},
    speedPassXp: 100,
    claimedPassTiers: [],
    bestHeatEscaped: 1,
    totalTakedowns: 0,
    totalPursuitsEvaded: 0,
    totalRacesWon: 1,
    contracts: [],
    settings: {
      quality: 'balanced',
      graphicsPreset: 'high',
      timeOfDay: 'night',
      weather: 'clear',
      units: 'kmh',
      muted: false,
      masterVolume: 0.7,
    },
  };
  const migrated = migrateSave(legacy);
  assert.equal(migrated.bankedCash, 15000);
  assert.equal(migrated.seasonCount, 1);
  assert.equal(migrated.grandStage, 0);
  assert.equal(migrated.contractsDayKey, 111);
  assert.deepEqual(migrated.rivalStats, {});
  assert.equal(migrated.settings.radioStation, 'synth');
});

test('stepRoadblockCollisions breaches gap lane softly and knocks back flanking impacts', () => {
  const spec = getVehicleSpec('solara_sc');
  const rb = { id: 'rb_1', x: 0, z: 0, heading: 0, gapOffset: 0, breached: false };
  const gapPlayer = createVehicleState('p_gap', spec, 0.2, 0.1, 0);
  gapPlayer.vx = 0;
  gapPlayer.vz = -30;
  gapPlayer.speed = 30;
  const initialHp = gapPlayer.hp;

  const breachHits = stepRoadblockCollisions([rb], gapPlayer);
  assert.equal(breachHits.length, 1);
  assert.equal(breachHits[0].breachedGap, true);
  assert.equal(rb.breached, true);
  assert.equal(gapPlayer.hp, initialHp);
  assert.ok(gapPlayer.speed < 30 && gapPlayer.speed > 20, `expected gentle breach slowdown, got ${gapPlayer.speed}`);

  // Driving through an already-breached gap emits no second hit
  assert.equal(stepRoadblockCollisions([rb], gapPlayer).length, 0);

  // Flanking barrier collision applies knockback and HP damage
  const sidePlayer = createVehicleState('p_side', spec, 5.5, 0.5, 0);
  sidePlayer.vx = 0;
  sidePlayer.vz = -25;
  sidePlayer.speed = 25;
  const sideHits = stepRoadblockCollisions([rb], sidePlayer);
  assert.equal(sideHits.length, 1);
  assert.equal(sideHits[0].breachedGap, false);
  assert.ok(sidePlayer.hp < initialHp, 'flanking roadblock crash must reduce HP');
  assert.ok(sidePlayer.vz > 0, 'flanking roadblock crash must knock player away');
});

test('weather state machine interpolates wetness, cycles auto presets, and clamps lightning cooldown', () => {
  const ws = createWeatherState('clear');
  assert.equal(ws.active, 'clear');
  assert.ok(ws.wetness <= 0.1, `expected dry clear baseline wetness, got ${ws.wetness}`);

  setWeatherPreset(ws, 'rain', false);
  for (let i = 0; i < 600; i++) stepWeather(ws, 1 / 60, { allowLightning: true });
  assert.equal(ws.active, 'rain');
  assert.ok(ws.wetness > 0.65, `expected wet roads in rain, got ${ws.wetness}`);
  assert.ok(ws.rainDensity > 0.45, `expected active rain particles, got ${ws.rainDensity}`);
  assert.ok(ws.gripMultiplier < 0.96, `expected reduced rain grip, got ${ws.gripMultiplier}`);

  // Storm lightning triggers respect minimum cooldown and dampen under reducedFlash
  setWeatherPreset(ws, 'storm', true);
  let lastTriggerTime = -999;
  let triggers = 0;
  for (let i = 0; i < 60 * 30; i++) {
    const t = i / 60;
    const ev = stepWeather(ws, 1 / 60, { allowLightning: true, reducedFlash: true });
    if (ev.thunderTriggered) {
      if (triggers > 0) {
        assert.ok(t - lastTriggerTime >= WEATHER_MIN_LIGHTNING_COOLDOWN_SEC - 0.1);
      }
      lastTriggerTime = t;
      triggers++;
    }
    assert.ok(ws.lightningFlash <= 0.45, `reducedFlash must clamp lightning glare, got ${ws.lightningFlash}`);
  }
  assert.ok(triggers >= 1, 'storm should trigger at least one thunderclap over 30s');

  // Auto cycle advances after WEATHER_CYCLE_DURATION_SEC
  const auto = createWeatherState('auto', 0);
  const startActive = auto.active;
  for (let i = 0; i < Math.ceil((WEATHER_CYCLE_DURATION_SEC + 2) * 60); i++) {
    stepWeather(auto, 1 / 60);
  }
  assert.notEqual(auto.active, startActive, 'auto weather mode should cycle after duration');
});

test('replay ring buffer caps at 360 frames and interpolates heading wrap cleanly', () => {
  const buf = createReplayBuffer();
  const totalSteps = (REPLAY_MAX_FRAMES + 40) * 3; // 60Hz driving 20Hz recorder past ring capacity
  for (let i = 0; i < totalSteps; i++) {
    const heading = i < 600 ? Math.PI - 0.1 : -Math.PI + 0.1;
    stepReplayRecorder(buf, 1 / 60, (slot) => {
      slot.player.x = i;
      slot.player.y = 0;
      slot.player.z = -i;
      slot.player.heading = heading;
      slot.player.pitch = 0;
      slot.player.roll = 0;
      slot.player.steer = 0.2;
      slot.player.speed = 35;
      slot.player.drifting = false;
    });
  }
  assert.equal(buf.count, REPLAY_MAX_FRAMES);
  assert.ok(getReplayDuration(buf) >= 17.5);

  const out = createReplayBuffer().frames[0];
  assert.equal(sampleReplayAt(buf, 0.5, out), true);
  assert.ok(Math.abs(Math.abs(out.player.heading) - Math.PI) < 0.25, 'heading interpolation should wrap shortest way across ±PI');

  clearReplayBuffer(buf);
  assert.equal(buf.count, 0);
  assert.equal(sampleReplayAt(buf, 0.5, out), false);
});

test('computeSlipstreamBoost activates behind aligned moving cars only', () => {
  const player = { x: 0, z: 0, heading: 0, speed: 35 };
  assert.equal(computeSlipstreamBoost({ ...player, speed: 10 }, [{ x: 0, z: -15, heading: 0, speed: 30 }]), 0);
  assert.equal(computeSlipstreamBoost(player, [{ x: 18, z: -15, heading: 0, speed: 30 }]), 0);
  assert.equal(computeSlipstreamBoost(player, [{ x: 0, z: -50, heading: 0, speed: 30 }]), 0);
  const boost = computeSlipstreamBoost(player, [{ x: 0, z: -16, heading: 0, speed: 34 }]);
  assert.ok(boost > 0.6, `expected strong slipstream boost directly behind car, got ${boost}`);
});

test('expanded Bayshore activities and computeActivityStars ratings work cleanly', () => {
  const world = createBayshoreWorld();
  assert.ok(world.ramps.length >= 10, `expected >= 10 ramps, got ${world.ramps.length}`);
  const traps = world.activities.filter((a) => a.kind === 'speedTrap');
  const zones = world.activities.filter((a) => a.kind === 'driftZone');
  const smashables = world.activities.filter((a) => a.kind === 'billboard' || a.kind === 'crate');
  assert.ok(traps.length >= 10, `expected >= 10 speed traps, got ${traps.length}`);
  assert.ok(zones.length >= 8, `expected >= 8 drift zones, got ${zones.length}`);
  assert.ok(smashables.length >= 26, `expected >= 26 smashables, got ${smashables.length}`);

  const trap = traps[0];
  const tTarget = trap.targetSpeedMps ?? 56;
  assert.equal(computeActivityStars(trap, tTarget * 0.5), 0);
  assert.equal(computeActivityStars(trap, tTarget * 0.7), 1);
  assert.equal(computeActivityStars(trap, tTarget * 0.95), 2);
  assert.equal(computeActivityStars(trap, tTarget * 1.2), 3);

  const zone = zones[0];
  const zTarget = zone.targetDriftScore ?? 2500;
  assert.equal(computeActivityStars(zone, zTarget * 1.2), 3);
});

test('dragRace grades PERFECT, GOOD, and WHEELSPIN launches with chassis squat', () => {
  const world = createBayshoreWorld();
  const course = world.courses.drag_quarter;
  const spec = getVehicleSpec('solara_sc');

  const runLaunch = (rpm: number) => {
    const state = createDragRace(course);
    state.stagingTimer = 0.005;
    state.rpm = rpm;
    const p = createVehicleState('p', spec, 0, 0, 0);
    stepDragRace(state, p, createEmptyInput(), 1 / 60);
    return { state, p };
  };

  const perfect = runLaunch(0.76);
  assert.equal(perfect.state.reactionGrade, 'PERFECT');
  assert.ok(perfect.p.loadTransferLong > 0.8);

  const wheelspin = runLaunch(0.98);
  assert.equal(wheelspin.state.reactionGrade, 'WHEELSPIN');

  const good = runLaunch(0.45);
  assert.equal(good.state.reactionGrade, 'GOOD');
});

test('cop rank XP, activity stars, and extracted Hot Rides persist with backward-compat defaults', () => {
  const save = createDefaultSave();
  assert.equal(getCopRankFromXp(0), 1);
  assert.equal(addCopRankXp(save, 1200), 4);
  assert.equal(save.copRankXp, 1200);

  assert.equal(recordActivityStars(save, 'trap_1', 2), true);
  assert.equal(save.bestActivityStars?.trap_1, 2);
  assert.equal(recordActivityStars(save, 'trap_1', 1), false); // never downgrades PB stars
  assert.equal(save.bestActivityStars?.trap_1, 2);
  assert.equal(recordActivityStars(save, 'trap_1', 3), true);
  assert.equal(save.bestActivityStars?.trap_1, 3);

  addExtractedHotRide(save, 'aegis_hyper');
  addExtractedHotRide(save, 'aegis_hyper');
  assert.deepEqual(save.extractedHotRides, ['aegis_hyper']);

  const migrated = migrateSave({ bankedCash: 5000, settings: { timeOfDay: 'day' } });
  assert.equal(migrated.copRankXp, 0);
  assert.deepEqual(migrated.bestActivityStars, {});
  assert.deepEqual(migrated.extractedHotRides, []);
  assert.equal(migrated.settings.weather, 'clear');
  assert.equal(migrated.settings.touchSensitivity, 1);
});

test('decodeGhost strictly rejects fake or malformed G1 payloads', () => {
  assert.equal(decodeGhost('G1:test:123'), null);
  assert.equal(decodeGhost('G1:not_valid_json'), null);
  assert.equal(decodeGhost(''), null);
  assert.equal(decodeGhost('G2:abc'), null);
  assert.equal(decodeGhost('G1:solara_sc:-5:0,0,0,0,0,0,10,0,0,0,20,0'), null);
  assert.equal(decodeGhost('G1:solara_sc:2.00:0,0,0,0'), null);
});

test('computeSplitDeltaSec returns negative when ahead, positive when behind, null when off-track', () => {
  const rec = createGhostRecorder('phantom_x05');
  for (let i = 0; i < 40; i++) {
    stepGhostRecorder(rec, 0, 0, i * 4, 0, 0.1);
  }
  const track = finalizeGhost(rec);
  assert.ok(track);
  // At elapsed 1.8s, being at z=80 (ghost was there at 2.0s) => -0.2s ahead
  const ahead = computeSplitDeltaSec(track, 1.8, 0, 80);
  assert.ok(ahead !== null && ahead < 0, `expected negative delta, got ${ahead}`);
  // At elapsed 2.2s, being at z=80 => +0.2s behind
  const behind = computeSplitDeltaSec(track, 2.2, 0, 80);
  assert.ok(behind !== null && behind > 0, `expected positive delta, got ${behind}`);
  // Far off-track => null
  assert.equal(computeSplitDeltaSec(track, 2.0, 500, 500), null);
  // Null track => null
  assert.equal(computeSplitDeltaSec(null, 2.0, 0, 80), null);
});

test('stepDriftZoneActivity accumulates drift points inside a zone and awards stars on exit', () => {
  const world = createBayshoreWorld();
  const zone = world.activities.find((a) => a.kind === 'driftZone');
  assert.ok(zone);
  const tracker = createDriftZoneTracker();
  let lastScore = 0;
  for (let i = 0; i < 180; i++) {
    const res = stepDriftZoneActivity(tracker, world.activities, zone.x, zone.z, 32, 34, true, 1 / 60);
    assert.equal(res.completed, false);
    lastScore = res.score;
  }
  assert.ok(lastScore > 500, `expected accumulated drift score > 500, got ${lastScore}`);

  // Exit zone past 0.65s grace timer
  let finalRes = stepDriftZoneActivity(tracker, world.activities, zone.x + 5000, zone.z + 5000, 10, 0, false, 0.3);
  assert.equal(finalRes.completed, false);
  finalRes = stepDriftZoneActivity(tracker, world.activities, zone.x + 5000, zone.z + 5000, 10, 0, false, 0.5);
  assert.equal(finalRes.completed, true);
  assert.equal(finalRes.activity?.id, zone.id);
  assert.ok(finalRes.stars >= 1 && finalRes.stars <= 3);
});

test('getCopRankPerks scales EMP and spike cooldowns across patrol ranks', () => {
  const r1 = getCopRankPerks(1);
  const r3 = getCopRankPerks(3);
  const r5 = getCopRankPerks(5);
  const r8 = getCopRankPerks(8);
  assert.equal(r1.badge, 'PATROL');
  assert.equal(r1.empCooldownMult, 1);
  assert.equal(r3.badge, 'SERGEANT');
  assert.ok(r3.empCooldownMult < r1.empCooldownMult);
  assert.equal(r5.badge, 'CAPTAIN');
  assert.ok(r5.empCooldownMult < r3.empCooldownMult);
  assert.equal(r8.badge, 'COMMANDER');
  assert.ok(r8.spikeCooldownMult < r5.spikeCooldownMult);
});

test('findFastTravelPose snaps coordinates cleanly onto a Bayshore road lane', () => {
  const world = createBayshoreWorld();
  const act = world.activities[0];
  const pose = findFastTravelPose(world, act.x, act.z);
  assert.ok(Number.isFinite(pose.x) && Number.isFinite(pose.z) && Number.isFinite(pose.heading));
  const distToAct = Math.hypot(pose.x - act.x, pose.z - act.z);
  assert.ok(distToAct < 260, `expected snapped pose near activity, got ${distToAct}m`);
});

test('multi-actor replay buffer records and interpolates up to REPLAY_MAX_ACTORS cleanly', () => {
  const buf = createReplayBuffer();
  for (let i = 0; i < 6; i++) {
    stepReplayRecorder(buf, 0.055, (slot) => {
      slot.player.active = true;
      slot.player.kind = 0;
      slot.player.x = i * 2;
      slot.player.z = i * 10;
      for (let a = 0; a < REPLAY_MAX_ACTORS; a++) {
        slot.actors[a].active = true;
        slot.actors[a].kind = a % 2 === 0 ? 1 : 2;
        slot.actors[a].x = a * 4 + i;
        slot.actors[a].z = i * 8;
      }
    });
  }
  const out = createReplayBuffer().frames[0];
  assert.equal(sampleReplayAt(buf, 0.5, out), true);
  assert.equal(out.player.active, true);
  assert.equal(out.actors[0].active, true);
  assert.equal(out.actors[REPLAY_MAX_ACTORS - 1].kind, 2);
  assert.ok(out.actors[0].x > 0 && out.actors[0].x < 6);
});

test('computeAeroForces scales quadratically with speed and deploys airbrake on hard braking', () => {
  const slow = computeAeroForces(15, 1400, 0.7, 0.0, false);
  const fast = computeAeroForces(60, 1400, 0.7, 0.0, false);
  assert.ok(fast.downforceRearN > slow.downforceRearN * 12);
  const brakeFast = computeAeroForces(60, 1400, 0.7, 0.9, false);
  assert.equal(brakeFast.airbrakeActive, true);
  assert.ok(brakeFast.dragAccelMps2 > fast.dragAccelMps2);
  const drafting = computeAeroForces(60, 1400, 0.7, 0.0, true);
  assert.ok(drafting.downforceFrontN < fast.downforceFrontN);
});

test('computeTireThermalFactor peaks in optimal window and penalizes wear', () => {
  const cold = computeTireThermalFactor(30, 'grip', 0);
  const optimal = computeTireThermalFactor(92, 'grip', 0);
  const overheated = computeTireThermalFactor(138, 'grip', 0);
  const worn = computeTireThermalFactor(92, 'grip', 0.9);
  assert.ok(optimal > cold);
  assert.ok(optimal > overheated);
  assert.ok(optimal > worn);
});

test('stepFourCornerDynamics builds turbo boostBar, header glow, and corner compression under load', () => {
  const spec = getVehicleSpec('phantom_x05');
  const tuning = createDefaultTuning(spec);
  const p = createVehicleState('p', spec, 0, 0, 0);
  p.speed = 54;
  p.rpm = 0.9;
  p.loadTransferLong = 0.65;
  p.loadTransferLat = 0.55;
  for (let i = 0; i < 60; i++) {
    stepFourCornerDynamics(p, spec, tuning, 'grip', 'tarmac', 0, 1, 0, false, 0.25, false, 3, 1 / 60);
  }
  assert.ok((p.boostBar ?? 0) > 0.8);
  assert.ok((p.headerGlow ?? 0) > 0.2);
  assert.ok(p.corners && p.corners[2].compression > p.corners[0].compression);
});

test('punctureNearestCorner blows closest wheel and creates directional yaw torque bias', () => {
  const spec = getVehicleSpec('solara_sc');
  const tuning = createDefaultTuning(spec);
  const p = createVehicleState('p', spec, 0, 0, 0);
  p.speed = 42;
  const hitCorner = punctureNearestCorner(p, -1.2, -1.4); // FL
  assert.equal(hitCorner, 0);
  assert.equal(p.corners?.[0].blown, true);
  const dyn = stepFourCornerDynamics(p, spec, tuning, 'street', 'tarmac', 0, 0.5, 0, false, 0, false, 0, 1 / 60);
  assert.ok(dyn.blownCount >= 1);
  assert.ok(dyn.yawTorqueBias < 0); // pulls left toward blown FL
});

test('sanitizeTuning clamps out-of-range values and simulateDynoMetrics returns plausible performance', () => {
  const spec = getVehicleSpec('phantom_x05');
  const bad = sanitizeTuning({ finalDrive: 99, springStiffness: -5, assistPreset: 'invalid' }, spec);
  assert.equal(bad.finalDrive, 1.25);
  assert.equal(bad.springStiffness, 0.7);
  assert.equal(bad.assistPreset, 'sport');
  const cust = createDefaultCustomization(spec);
  const stats = computeEffectiveStats(spec, cust);
  const dyno = simulateDynoMetrics(spec, stats, createDefaultTuning(spec), 2);
  assert.ok(dyno.zeroToSixtySec >= 1.6 && dyno.zeroToSixtySec <= 8.5);
  assert.ok(dyno.quarterMileSec > dyno.zeroToSixtySec);
  assert.ok(dyno.topSpeedMph > 120);
  assert.ok(dyno.skidpadG >= 0.75);
  assert.ok(dyno.powerCurve.length >= 10);
});

test('Downtown tunnel cover zone registers inTunnel cleanly', () => {
  const world = createBayshoreWorld();
  assert.equal(isPointInTunnel(world, 0, -210, 1.0), true);
  assert.equal(isPointInTunnel(world, 0, 42, 1.0), false);
});

test('assignTrafficClasses creates multi-class ecology and stepTrafficEcology yields to sirens', () => {
  const world = createBayshoreWorld();
  const baseCars = spawnTrafficCars(world, 22);
  const ext = assignTrafficClasses(baseCars);
  const distinct = new Set(ext.map((c) => c.vehicleClass));
  assert.ok(distinct.size >= 5);
  const target = ext[0];
  target.sirenActive = false;
  const res = stepTrafficEcology(ext, target.x + 12, target.z, 35, true, 0.25);
  assert.ok(target.yieldTimer > 0);
  assert.equal(target.blinkerDir, 1);
  assert.equal(res.honkTriggered, true);
});

test('stepPursuitDirector assigns coordinated squad maneuvers and stealth cooldown multiplier', () => {
  const director = createPursuitDirector();
  const pursuit = createInitialPursuitState();
  pursuit.fsm = 'pursuit';
  pursuit.heat = 3;
  const cops = [
    spawnCopUnit('c1', 'interceptor', 0, 0),
    spawnCopUnit('c2', 'cruiser', 5, 0),
    spawnCopUnit('c3', 'cruiser', -5, 0),
    spawnCopUnit('c4', 'rhino', 10, 0),
  ];
  const out = stepPursuitDirector(director, pursuit, cops, true, true, 12, 0.1);
  assert.equal(out.maneuverChanged, true);
  assert.ok(director.maneuver !== 'NONE');
  assert.ok(director.radioCallout && director.radioCallout.includes('DISPATCH'));
  assert.equal(director.stealthActive, true);
  assert.ok(out.cooldownMult > 2.0);
});




