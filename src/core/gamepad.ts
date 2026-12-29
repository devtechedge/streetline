/**
 * Pure gamepad button binding helpers.
 * Zero DOM, React, or Three.js imports so validation is unit-testable.
 */

export type GamepadAction =
  | 'throttle'
  | 'brake'
  | 'handbrake'
  | 'nitrous'
  | 'burst'
  | 'shiftUp'
  | 'shiftDown';

export type GamepadBindings = Record<GamepadAction, number>;

export const GAMEPAD_STORAGE_KEY = 'streetline_gamepad_v1';

export const GAMEPAD_ACTIONS: ReadonlyArray<{ id: GamepadAction; label: string }> = [
  { id: 'throttle', label: 'Throttle' },
  { id: 'brake', label: 'Brake / Reverse' },
  { id: 'handbrake', label: 'Handbrake' },
  { id: 'nitrous', label: 'Nitrous' },
  { id: 'burst', label: 'Burst Nitrous' },
  { id: 'shiftUp', label: 'Shift Up' },
  { id: 'shiftDown', label: 'Shift Down' },
];

export const DEFAULT_GAMEPAD_BINDINGS: GamepadBindings = {
  throttle: 7,
  brake: 6,
  handbrake: 0,
  nitrous: 4,
  burst: 1,
  shiftUp: 5,
  shiftDown: 2,
};

export const MAX_GAMEPAD_BUTTON_INDEX = 19;

export function formatGamepadButton(index: number): string {
  const names: Record<number, string> = {
    0: 'A / Cross',
    1: 'B / Circle',
    2: 'X / Square',
    3: 'Y / Triangle',
    4: 'LB / L1',
    5: 'RB / R1',
    6: 'LT / L2',
    7: 'RT / R2',
    8: 'View / Share',
    9: 'Menu / Options',
    10: 'L3',
    11: 'R3',
    12: 'D-Pad Up',
    13: 'D-Pad Down',
    14: 'D-Pad Left',
    15: 'D-Pad Right',
  };
  return names[index] ?? `BTN ${index}`;
}

export function sanitizeGamepadBindings(raw: unknown): GamepadBindings {
  const out: GamepadBindings = { ...DEFAULT_GAMEPAD_BINDINGS };
  if (!raw || typeof raw !== 'object') return out;
  const obj = raw as Record<string, unknown>;
  for (const { id } of GAMEPAD_ACTIONS) {
    const val = obj[id];
    if (
      typeof val === 'number' &&
      Number.isInteger(val) &&
      val >= 0 &&
      val <= MAX_GAMEPAD_BUTTON_INDEX
    ) {
      out[id] = val;
    }
  }
  return out;
}

export function loadGamepadBindings(): GamepadBindings {
  if (typeof window === 'undefined') return { ...DEFAULT_GAMEPAD_BINDINGS };
  try {
    const raw = window.localStorage.getItem(GAMEPAD_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_GAMEPAD_BINDINGS };
    return sanitizeGamepadBindings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_GAMEPAD_BINDINGS };
  }
}

export function saveGamepadBindings(bindings: GamepadBindings): GamepadBindings {
  const clean = sanitizeGamepadBindings(bindings);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(GAMEPAD_STORAGE_KEY, JSON.stringify(clean));
    } catch {
      // Ignore storage write errors
    }
  }
  return clean;
}

export function resetGamepadBindings(): GamepadBindings {
  return saveGamepadBindings(DEFAULT_GAMEPAD_BINDINGS);
}
