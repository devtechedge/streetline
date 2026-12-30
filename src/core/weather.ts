import { ActiveWeather, WeatherPreset } from './types';

export interface WeatherState {
  preset: WeatherPreset;
  active: ActiveWeather;
  /** 0 = bone dry matte tarmac, 1 = rain-soaked mirror puddles */
  wetness: number;
  /** 0 = no falling rain, 1 = torrential downpour */
  rainDensity: number;
  /** Multiplier applied to scene exponential fog density */
  fogMultiplier: number;
  /** Wind vector driving rain streak slant */
  windX: number;
  windZ: number;
  /** Tire grip scalar fed into vehicle physics (0.76..1.0) */
  gripMultiplier: number;
  /** Standing-puddle aerodynamic/hydroplane drag coefficient */
  aquaplaneDrag: number;
  /** Normalized sky/ambient lightning flash (0..1, clamped to prevent rapid flicker) */
  lightningFlash: number;
  lightningCooldown: number;
  /** Timer for auto-cycling weather during Free Roam */
  autoTimer: number;
  autoIndex: number;
  /** Internal elapsed seconds */
  elapsed: number;
}

interface WeatherTarget {
  wetness: number;
  rainDensity: number;
  fogMultiplier: number;
  windX: number;
  windZ: number;
  gripMultiplier: number;
  aquaplaneDrag: number;
}

const WEATHER_TARGETS: Record<ActiveWeather, WeatherTarget> = {
  clear: {
    wetness: 0.08,
    rainDensity: 0.0,
    fogMultiplier: 0.92,
    windX: 0.04,
    windZ: 0.06,
    gripMultiplier: 1.0,
    aquaplaneDrag: 0.0,
  },
  overcast: {
    wetness: 0.34,
    rainDensity: 0.0,
    fogMultiplier: 1.28,
    windX: 0.14,
    windZ: 0.18,
    gripMultiplier: 0.96,
    aquaplaneDrag: 0.008,
  },
  rain: {
    wetness: 0.85,
    rainDensity: 0.68,
    fogMultiplier: 1.58,
    windX: 0.32,
    windZ: 0.42,
    gripMultiplier: 0.84,
    aquaplaneDrag: 0.032,
  },
  storm: {
    wetness: 1.0,
    rainDensity: 1.0,
    fogMultiplier: 1.92,
    windX: 0.64,
    windZ: 0.78,
    gripMultiplier: 0.76,
    aquaplaneDrag: 0.056,
  },
};

export const WEATHER_AUTO_CYCLE: ActiveWeather[] = ['clear', 'overcast', 'rain', 'storm', 'overcast'];
export const WEATHER_CYCLE_DURATION_SEC = 75;
export const WEATHER_MIN_LIGHTNING_COOLDOWN_SEC = 7.5;

export function resolveActiveWeather(preset: WeatherPreset, autoIndex = 0): ActiveWeather {
  if (preset === 'auto') {
    return WEATHER_AUTO_CYCLE[((autoIndex % WEATHER_AUTO_CYCLE.length) + WEATHER_AUTO_CYCLE.length) % WEATHER_AUTO_CYCLE.length];
  }
  return preset;
}

export function createWeatherState(preset: WeatherPreset = 'clear', startAutoIndex = 0): WeatherState {
  const active = resolveActiveWeather(preset, startAutoIndex);
  const t = WEATHER_TARGETS[active];
  return {
    preset,
    active,
    wetness: t.wetness,
    rainDensity: t.rainDensity,
    fogMultiplier: t.fogMultiplier,
    windX: t.windX,
    windZ: t.windZ,
    gripMultiplier: t.gripMultiplier,
    aquaplaneDrag: t.aquaplaneDrag,
    lightningFlash: 0,
    lightningCooldown: WEATHER_MIN_LIGHTNING_COOLDOWN_SEC,
    autoTimer: 0,
    autoIndex: startAutoIndex,
    elapsed: 0,
  };
}

export function setWeatherPreset(state: WeatherState, preset: WeatherPreset, instant = false): void {
  state.preset = preset;
  state.active = resolveActiveWeather(preset, state.autoIndex);
  state.autoTimer = 0;
  if (instant) {
    const t = WEATHER_TARGETS[state.active];
    state.wetness = t.wetness;
    state.rainDensity = t.rainDensity;
    state.fogMultiplier = t.fogMultiplier;
    state.windX = t.windX;
    state.windZ = t.windZ;
    state.gripMultiplier = t.gripMultiplier;
    state.aquaplaneDrag = t.aquaplaneDrag;
    state.lightningFlash = 0;
  }
}

export function stepWeather(
  state: WeatherState,
  dt: number,
  options?: { allowLightning?: boolean; reducedFlash?: boolean }
): { thunderTriggered: boolean; weatherChanged: boolean } {
  const safeDt = Math.max(0, Math.min(0.1, dt));
  state.elapsed += safeDt;

  let weatherChanged = false;
  if (state.preset === 'auto') {
    state.autoTimer += safeDt;
    if (state.autoTimer >= WEATHER_CYCLE_DURATION_SEC) {
      state.autoTimer -= WEATHER_CYCLE_DURATION_SEC;
      state.autoIndex = (state.autoIndex + 1) % WEATHER_AUTO_CYCLE.length;
      const next = resolveActiveWeather('auto', state.autoIndex);
      if (next !== state.active) {
        state.active = next;
        weatherChanged = true;
      }
    }
  }

  const target = WEATHER_TARGETS[state.active];
  // Rain ramps faster than road drying for physical authenticity
  const wetRate = target.wetness > state.wetness ? 0.28 : 0.12;
  const kWet = 1 - Math.exp(-wetRate * safeDt * 6);
  const kGen = 1 - Math.exp(-0.55 * safeDt * 2.5);

  state.wetness += (target.wetness - state.wetness) * kWet;
  state.rainDensity += (target.rainDensity - state.rainDensity) * kGen;
  state.fogMultiplier += (target.fogMultiplier - state.fogMultiplier) * kGen;
  state.windX += (target.windX - state.windX) * kGen;
  state.windZ += (target.windZ - state.windZ) * kGen;
  state.gripMultiplier += (target.gripMultiplier - state.gripMultiplier) * kGen;
  state.aquaplaneDrag += (target.aquaplaneDrag - state.aquaplaneDrag) * kGen;

  // Decay any active flash smoothly (never strobes rapidly)
  state.lightningFlash = Math.max(0, state.lightningFlash - safeDt * 3.4);

  let thunderTriggered = false;
  const allowLightning = options?.allowLightning ?? true;
  if (state.active === 'storm' && state.rainDensity > 0.6 && allowLightning) {
    state.lightningCooldown -= safeDt;
    if (state.lightningCooldown <= 0) {
      const cap = options?.reducedFlash ? 0.42 : 0.85;
      state.lightningFlash = cap;
      // Deterministic varied spacing between 7.5s and 14.5s (no seizure-inducing flicker)
      const jitter = Math.abs(Math.sin(state.elapsed * 1.73 + 0.9)) * 7.0;
      state.lightningCooldown = WEATHER_MIN_LIGHTNING_COOLDOWN_SEC + jitter;
      thunderTriggered = true;
    }
  } else {
    state.lightningCooldown = Math.max(state.lightningCooldown, 2.5);
  }

  return { thunderTriggered, weatherChanged };
}

export function getWeatherLabel(weather: WeatherPreset | ActiveWeather): string {
  switch (weather) {
    case 'clear':
      return 'CLEAR';
    case 'overcast':
      return 'OVERCAST';
    case 'rain':
      return 'RAIN';
    case 'storm':
      return 'STORM';
    case 'auto':
      return 'AUTO';
  }
}
