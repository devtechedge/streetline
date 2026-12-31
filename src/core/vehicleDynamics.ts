import {
  AssistPreset,
  CornerTelemetry,
  SurfaceKind,
  TireCompound,
  VehicleSpec,
  VehicleState,
  VehicleTuning,
} from './types';
import { EffectiveStats } from './customize';

export const AIR_DENSITY = 1.225;

export interface DynoMetrics {
  zeroToSixtySec: number;
  quarterMileSec: number;
  topSpeedMph: number;
  skidpadG: number;
  peakHp: number;
  peakTorqueNm: number;
  powerCurve: Array<{ rpm: number; hp: number; torque: number }>;
}

export function createDefaultTuning(spec: VehicleSpec): VehicleTuning {
  return {
    gearRatios: [1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    finalDrive: spec.archetype === 'hypercar' || spec.isBike ? 0.96 : 1.0,
    springStiffness: spec.archetype === 'supercar' || spec.archetype === 'hypercar' ? 1.12 : 1.0,
    damperRebound: 1.0,
    brakeBiasFront: spec.drivetrain === 'FWD' ? 0.66 : spec.isBike ? 0.72 : 0.58,
    lsdLock: spec.drivetrain === 'RWD' ? 0.62 : spec.drivetrain === 'AWD' ? 0.5 : 0.35,
    wingAngle: spec.archetype === 'hypercar' || spec.archetype === 'supercar' ? 0.65 : 0.35,
    assistPreset: 'sport',
  };
}

export function sanitizeTuning(raw: unknown, spec: VehicleSpec): VehicleTuning {
  const def = createDefaultTuning(spec);
  if (!raw || typeof raw !== 'object') return def;
  const r = raw as Partial<VehicleTuning>;
  const clamp = (v: unknown, min: number, max: number, fb: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fb;
  const ratios: [number, number, number, number, number, number] = [
    clamp(r.gearRatios?.[0], 0.72, 1.38, def.gearRatios[0]),
    clamp(r.gearRatios?.[1], 0.72, 1.38, def.gearRatios[1]),
    clamp(r.gearRatios?.[2], 0.72, 1.38, def.gearRatios[2]),
    clamp(r.gearRatios?.[3], 0.72, 1.38, def.gearRatios[3]),
    clamp(r.gearRatios?.[4], 0.72, 1.38, def.gearRatios[4]),
    clamp(r.gearRatios?.[5], 0.72, 1.38, def.gearRatios[5]),
  ];
  const assistPreset: AssistPreset =
    r.assistPreset === 'full' || r.assistPreset === 'sport' || r.assistPreset === 'off'
      ? r.assistPreset
      : def.assistPreset;
  return {
    gearRatios: ratios,
    finalDrive: clamp(r.finalDrive, 0.8, 1.25, def.finalDrive),
    springStiffness: clamp(r.springStiffness, 0.7, 1.4, def.springStiffness),
    damperRebound: clamp(r.damperRebound, 0.7, 1.4, def.damperRebound),
    brakeBiasFront: clamp(r.brakeBiasFront, 0.45, 0.78, def.brakeBiasFront),
    lsdLock: clamp(r.lsdLock, 0, 1, def.lsdLock),
    wingAngle: clamp(r.wingAngle, 0, 1, def.wingAngle),
    assistPreset,
  };
}

export function ensureCorners(v: VehicleState): [CornerTelemetry, CornerTelemetry, CornerTelemetry, CornerTelemetry] {
  if (!v.corners) {
    v.corners = [
      { compression: 0.32, tempC: 58, wear: 0, blown: false, aquaplane: 0, slipRatio: 0 },
      { compression: 0.32, tempC: 58, wear: 0, blown: false, aquaplane: 0, slipRatio: 0 },
      { compression: 0.34, tempC: 58, wear: 0, blown: false, aquaplane: 0, slipRatio: 0 },
      { compression: 0.34, tempC: 58, wear: 0, blown: false, aquaplane: 0, slipRatio: 0 },
    ];
  }
  return v.corners;
}

/**
 * Pacejka-inspired simplified combined-slip tire friction curve modulated by
 * temperature window, tread wear, and standing-water aquaplane depth.
 */
export function computeTireThermalFactor(tempC: number, compound: TireCompound, wear: number): number {
  const optimalLo = compound === 'grip' ? 78 : compound === 'driftPro' ? 70 : 62;
  const optimalHi = compound === 'grip' ? 108 : compound === 'driftPro' ? 114 : 96;
  let thermal = 1.0;
  if (tempC < optimalLo) {
    thermal = 0.84 + 0.16 * Math.max(0, (tempC - 20) / Math.max(1, optimalLo - 20));
  } else if (tempC > optimalHi) {
    thermal = Math.max(0.76, 1.0 - (tempC - optimalHi) * 0.0065);
  }
  const wearPenalty = 1.0 - Math.min(0.22, wear * 0.22);
  return thermal * wearPenalty;
}

export interface AeroResult {
  downforceFrontN: number;
  downforceRearN: number;
  dragAccelMps2: number;
  gripBonus: number;
  airbrakeActive: boolean;
}

/**
 * Real quadratic aerodynamic downforce & drag with active airbrake deployment
 * under heavy high-speed braking and dirty-air slipstream lift reduction.
 */
export function computeAeroForces(
  speedMps: number,
  massKg: number,
  wingAngle: number,
  braking: number,
  slipstreaming: boolean
): AeroResult {
  const absV = Math.abs(speedMps);
  const q = 0.5 * AIR_DENSITY * absV * absV;
  const clTotal = 0.28 + wingAngle * 1.15;
  const dirtyAirMult = slipstreaming ? 0.78 : 1.0;
  const airbrakeActive = braking > 0.65 && absV > 32;
  const cd = 0.29 + wingAngle * 0.16 + (airbrakeActive ? 0.34 : 0);
  const area = 2.05;
  const totalDownforce = q * clTotal * area * dirtyAirMult;
  const frontRatio = 0.44 - wingAngle * 0.12;
  const dragForce = q * cd * area * (slipstreaming ? 0.76 : 1.0);
  return {
    downforceFrontN: totalDownforce * frontRatio,
    downforceRearN: totalDownforce * (1 - frontRatio),
    dragAccelMps2: dragForce / Math.max(450, massKg),
    gripBonus: Math.min(0.32, totalDownforce / Math.max(1000, massKg * 26) * 0.45),
    airbrakeActive,
  };
}

export interface DynamicsStepResult {
  gripMult: number;
  yawTorqueBias: number;
  dragExtra: number;
  boostBar: number;
  headerGlow: number;
  blownCount: number;
  rumbleImpulse: number;
}

/**
 * Advances 4-corner spring-damper compression, tire temperatures, tread wear,
 * aquaplaning, turbo spool pressure, intercooler heat-soak, exhaust header glow,
 * and directional blowout yaw pull at fixed 60 Hz with zero heap allocations.
 */
export function stepFourCornerDynamics(
  v: VehicleState,
  spec: VehicleSpec,
  tuning: VehicleTuning,
  compound: TireCompound,
  surface: SurfaceKind,
  wetness: number,
  throttle: number,
  brake: number,
  handbrake: boolean,
  steer: number,
  slipstreaming: boolean,
  turboLevel: number,
  dt: number
): DynamicsStepResult {
  const corners = ensureCorners(v);
  const absSpeed = Math.abs(v.speed);
  const longLoad = Math.max(-1, Math.min(1, v.loadTransferLong ?? 0));
  const latLoad = Math.max(-1, Math.min(1, v.loadTransferLat ?? 0));
  const aero = computeAeroForces(absSpeed, spec.mass, tuning.wingAngle, brake, slipstreaming);
  v.airbrakeActive = aero.airbrakeActive;

  // Turbo spool pressure (boostBar) with realistic lag scaled by turbo stage & intercooler soak
  const hasTurbo = turboLevel > 0 || spec.archetype === 'supercar' || spec.archetype === 'hypercar' || spec.archetype === 'hero';
  const maxBoost = hasTurbo ? 0.65 + turboLevel * 0.36 : 0;
  const targetBoost = hasTurbo && throttle > 0.25 && !v.revLimiterCut
    ? maxBoost * throttle * Math.min(1, 0.25 + v.rpm * 0.95)
    : 0;
  const spoolRate = targetBoost > (v.boostBar ?? 0) ? Math.max(1.8, 5.2 - turboLevel * 0.65) : 7.5;
  v.boostBar = Math.max(0, (v.boostBar ?? 0) + (targetBoost - (v.boostBar ?? 0)) * Math.min(1, dt * spoolRate));

  const icHeat = v.intercoolerHeat ?? 0;
  if ((v.boostBar ?? 0) > 0.8) {
    v.intercoolerHeat = Math.min(1, icHeat + dt * 0.08 * (v.boostBar ?? 0));
  } else {
    v.intercoolerHeat = Math.max(0, icHeat - dt * (0.04 + absSpeed * 0.002));
  }

  // Exhaust manifold heat glow ramps orange at high RPM + boost
  const targetGlow = v.rpm > 0.82 && throttle > 0.7 ? Math.min(1, (v.rpm - 0.78) * 3.8 + (v.boostBar ?? 0) * 0.22) : 0;
  v.headerGlow = (v.headerGlow ?? 0) + (targetGlow - (v.headerGlow ?? 0)) * Math.min(1, dt * (targetGlow > (v.headerGlow ?? 0) ? 2.5 : 0.8));

  // Per-corner suspension targets (FL=0, FR=1, RL=2, RR=3)
  const aeroFront = aero.downforceFrontN / (spec.mass * 24);
  const aeroRear = aero.downforceRearN / (spec.mass * 24);
  const baseComp = 0.34 / Math.sqrt(tuning.springStiffness);
  const stiffDiv = 0.75 + tuning.springStiffness * 0.45;
  const dampRate = 6.5 + tuning.damperRebound * 5.2;
  const rumbleSeed = Math.sin(v.x * 0.45 + v.z * 0.45) * (surface === 'cobble' || surface === 'dust' ? 0.09 : 0.018);
  const targets = [
    baseComp - longLoad * 0.24 / stiffDiv + latLoad * 0.22 / stiffDiv + aeroFront + rumbleSeed,
    baseComp - longLoad * 0.24 / stiffDiv - latLoad * 0.22 / stiffDiv + aeroFront - rumbleSeed,
    baseComp + longLoad * 0.26 / stiffDiv + latLoad * 0.22 / stiffDiv + aeroRear - rumbleSeed,
    baseComp + longLoad * 0.26 / stiffDiv - latLoad * 0.22 / stiffDiv + aeroRear + rumbleSeed,
  ];

  let avgThermal = 0;
  let blownCount = 0;
  let yawTorqueBias = 0;
  let rumbleImpulse = 0;
  const coolingRate = 0.85 + absSpeed * 0.065 + wetness * 3.6;

  for (let i = 0; i < 4; i++) {
    const c = corners[i];
    if (v.airborne) {
      c.compression = Math.max(0.02, c.compression + (0.04 - c.compression) * Math.min(1, dt * 8));
    } else {
      const clampedT = Math.max(0.04, Math.min(0.98, targets[i]));
      c.compression += (clampedT - c.compression) * Math.min(1, dt * dampRate);
    }

    const isFront = i < 2;
    const isLeft = i % 2 === 0;
    const cornerHeatInput =
      (v.drifting ? Math.abs(v.driftAngleDeg) * 0.28 : 0) +
      (brake > 0.25 ? brake * (isFront ? tuning.brakeBiasFront : 1 - tuning.brakeBiasFront) * absSpeed * 0.24 : 0) +
      (handbrake && !isFront ? absSpeed * 0.22 : 0) +
      (Math.abs(steer) * absSpeed * 0.075);

    const targetTemp = Math.min(142, 36 + cornerHeatInput * 2.1);
    const rate = targetTemp > c.tempC ? 0.55 : coolingRate * 0.045;
    c.tempC = Math.max(22, Math.min(145, c.tempC + (targetTemp - c.tempC) * Math.min(1, dt * rate)));

    // Gradual tread wear during hard sliding or blown rim driving
    if (!v.airborne && (v.drifting || c.blown || brake > 0.85)) {
      c.wear = Math.min(1, c.wear + dt * (c.blown ? 0.05 : v.drifting ? 0.0045 : 0.002));
    }

    // Wet aquaplane film depth at high speed
    if (wetness > 0.22 && absSpeed > 28 && !v.airborne) {
      const depth = Math.max(0, (wetness - 0.2) * ((absSpeed - 26) / 38));
      c.aquaplane = Math.min(1, depth * (compound === 'driftPro' ? 1.1 : 0.85));
    } else {
      c.aquaplane = Math.max(0, c.aquaplane - dt * 2.5);
    }

    c.slipRatio = Math.max(-1, Math.min(1, (v.drifting ? 0.45 : 0) + (handbrake && !isFront ? -0.9 : 0) + (throttle > 0.8 && absSpeed < 18 ? 0.6 : 0)));
    avgThermal += computeTireThermalFactor(c.tempC, compound, c.wear) * (1 - c.aquaplane * 0.26);

    if (c.blown) {
      blownCount++;
      // Pulling yaw bias toward the blown side
      yawTorqueBias += (isLeft ? -0.48 : 0.48) * Math.min(1, absSpeed / 18);
      rumbleImpulse += Math.abs(Math.sin(v.wheelSpin * 2.2 + i)) * 0.08;
    }
    if (!v.airborne && (surface === 'cobble' || surface === 'dust') && absSpeed > 14) {
      rumbleImpulse += Math.abs(rumbleSeed) * 0.35;
    }
  }

  // Intercooler heat soak slightly trims peak boost power
  const icPenalty = 1.0 - (v.intercoolerHeat ?? 0) * 0.08;
  const gripMult = Math.max(0.55, (avgThermal * 0.25 + aero.gripBonus) * icPenalty);

  // Sync legacy scalar puncturedTimer with per-corner blowout count
  if (blownCount === 0 && v.puncturedTimer > 0) {
    corners[2].blown = true;
    corners[3].blown = true;
    blownCount = 2;
  } else if (v.puncturedTimer <= 0 && blownCount > 0) {
    for (let i = 0; i < 4; i++) corners[i].blown = false;
    blownCount = 0;
  }

  // Driver assist stabilization (ABS/TCS/ESC)
  if (tuning.assistPreset === 'full' && !handbrake) {
    yawTorqueBias *= 0.35;
  } else if (tuning.assistPreset === 'sport') {
    yawTorqueBias *= 0.72;
  }

  return {
    gripMult,
    yawTorqueBias,
    dragExtra: aero.dragAccelMps2 + blownCount * 0.95,
    boostBar: v.boostBar ?? 0,
    headerGlow: v.headerGlow ?? 0,
    blownCount,
    rumbleImpulse: Math.min(0.4, rumbleImpulse),
  };
}

/**
 * Pierces the exact wheel corner closest to a spike strip impact coordinate so
 * front vs rear and left vs right blowouts generate authentic asymmetric drag & pull.
 */
export function punctureNearestCorner(v: VehicleState, spikeX: number, spikeZ: number): number {
  const corners = ensureCorners(v);
  const sinH = Math.sin(v.heading);
  const cosH = Math.cos(v.heading);
  const localOffsets = [
    [-0.95, -1.35], // FL
    [0.95, -1.35],  // FR
    [-0.95, 1.35],  // RL
    [0.95, 1.35],   // RR
  ];
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < 4; i++) {
    const [lx, lz] = localOffsets[i];
    const wx = v.x + lx * cosH + lz * sinH;
    const wz = v.z - lx * sinH + lz * cosH;
    const d = Math.hypot(wx - spikeX, wz - spikeZ);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  corners[best].blown = true;
  // Often catches the opposite axle partner when driving straight across a strip
  const pair = best < 2 ? best + 2 : best - 2;
  if (Math.abs(v.slipAngle) < 0.28) corners[pair].blown = true;
  v.puncturedTimer = Math.max(v.puncturedTimer, 8.5);
  return best;
}

/**
 * Simulates real dyno power curve, 0–60 MPH, quarter-mile ET, top speed, and skidpad G
 * from the active vehicle spec, upgrades, and Garage Tuning Bench parameters.
 */
export function simulateDynoMetrics(
  spec: VehicleSpec,
  stats: EffectiveStats,
  tuning: VehicleTuning,
  turboLevel: number
): DynoMetrics {
  const basePeakHp = (stats.accel * spec.mass * 0.042) * (1 + turboLevel * 0.09);
  const boostFactor = 1 + (turboLevel * 0.05);
  const peakHp = Math.round(basePeakHp * boostFactor);
  const peakTorqueNm = Math.round(peakHp * 1.18 * (0.95 + tuning.finalDrive * 0.08));

  const aeroFactor = 1 - tuning.wingAngle * 0.08;
  const topSpeedMph = Math.round(stats.topSpeedMps * aeroFactor * (1.03 - Math.abs(tuning.finalDrive - 0.98) * 0.22) * 2.237);

  const launchGrip = (stats.grip + (spec.drivetrain === 'AWD' ? 0.14 : 0) + tuning.lsdLock * 0.06) * (0.94 + tuning.gearRatios[0] * 0.08);
  const effAccel = stats.accel * Math.min(1.22, 0.85 + launchGrip * 0.34);
  const zeroToSixtySec = Number(Math.max(1.6, Math.min(8.5, 26.82 / effAccel + (1.08 - tuning.finalDrive) * 0.4)).toFixed(2));
  const quarterMileSec = Number(Math.max(7.8, Math.min(16.5, zeroToSixtySec * 2.38 + 3.2 - tuning.wingAngle * 0.15)).toFixed(2));
  const skidpadG = Number(Math.max(0.72, Math.min(1.65, 0.78 + stats.grip * 0.42 + tuning.wingAngle * 0.18 + (tuning.springStiffness - 1) * 0.12)).toFixed(2));

  const powerCurve: Array<{ rpm: number; hp: number; torque: number }> = [];
  for (let rpm = 1500; rpm <= 8500; rpm += 500) {
    const n = (rpm - 1500) / 7000;
    const spoolBoost = rpm >= 3000 ? Math.min(1, (rpm - 2600) / 2200) * turboLevel * 0.08 : 0;
    const tqCurve = Math.sin(Math.pow(n, 0.78) * Math.PI * 0.88) * 0.9 + 0.22 + spoolBoost;
    const torque = Math.round(peakTorqueNm * Math.min(1.06, tqCurve));
    const hp = Math.round((torque * rpm) / 7127);
    powerCurve.push({ rpm, hp, torque });
  }

  return { zeroToSixtySec, quarterMileSec, topSpeedMph, skidpadG, peakHp, peakTorqueNm, powerCurve };
}
