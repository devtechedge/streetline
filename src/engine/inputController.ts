import { GamePhase, InputState } from '../core/types';
import { createEmptyInput } from '../core/ai';
import { GamepadBindings, loadGamepadBindings } from '../core/gamepad';

export interface InputControllerHooks {
  getPhase: () => GamePhase;
  getShiftKeys: () => { up: string; down: string; isDrag: boolean };
  onUnlockAudio: () => void;
  onCycleCamera: () => void;
  onToggleMinimalHud: () => void;
  onCycleRadio?: () => void;
  onToggleLights?: () => void;
  onOpenMap: () => void;
  onTogglePause: () => void;
}

export class InputController {
  private readonly keys = new Set<string>();
  private touchInput: Partial<InputState> = {};
  private gamepadBindings: GamepadBindings = loadGamepadBindings();

  private edgeBurst = false;
  private edgeShiftUp = false;
  private edgeShiftDown = false;
  private edgeReset = false;
  private edgeSpike = false;
  private edgeEmp = false;
  private edgeEsf = false;

  private gamepadBurstWasPressed = false;
  private gamepadShiftUpWasPressed = false;
  private gamepadShiftDownWasPressed = false;

  private readonly hooks: InputControllerHooks;

  constructor(hooks: InputControllerHooks) {
    this.hooks = hooks;
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('pointerdown', this.handlePointerGesture, { passive: true });
    window.addEventListener('blur', this.clear);
    document.addEventListener('visibilitychange', this.clear);
  }

  private handlePointerGesture = (): void => {
    this.hooks.onUnlockAudio();
  };

  public isKeyDown(code: string): boolean {
    return this.keys.has(code);
  }

  public clear = (): void => {
    this.keys.clear();
    this.touchInput = {};
  };

  public setGamepadBindings(bindings: GamepadBindings): void {
    this.gamepadBindings = bindings;
  }

  public setTouchInput(patch: Partial<InputState>): void {
    this.hooks.onUnlockAudio();
    this.touchInput = { ...this.touchInput, ...patch };
    if (patch.burstJustPressed) this.edgeBurst = true;
    if (patch.shiftUpJustPressed) this.edgeShiftUp = true;
    if (patch.shiftDownJustPressed) this.edgeShiftDown = true;
    if (patch.resetJustPressed) this.edgeReset = true;
    if (patch.techJustPressed?.spikeStrip) this.edgeSpike = true;
    if (patch.techJustPressed?.emp) this.edgeEmp = true;
    if (patch.techJustPressed?.esf) this.edgeEsf = true;
  }

  public readCombined(): InputState {
    const inp = createEmptyInput();
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) inp.throttle = 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) inp.brake = 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) inp.steer -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) inp.steer += 1;
    if (this.keys.has('Space')) inp.handbrake = true;
    if (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) inp.nitrous = true;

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

    if (this.touchInput.throttle) inp.throttle = Math.max(inp.throttle, this.touchInput.throttle);
    if (this.touchInput.brake) inp.brake = Math.max(inp.brake, this.touchInput.brake);
    if (this.touchInput.steer) inp.steer = this.touchInput.steer;
    if (this.touchInput.handbrake) inp.handbrake = true;
    if (this.touchInput.nitrous) inp.nitrous = true;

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

  public isLookBackHeld(): boolean {
    return this.keys.has('KeyB');
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) {
      return;
    }
    this.hooks.onUnlockAudio();
    const k = e.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(k)) {
      e.preventDefault();
    }
    if (!this.keys.has(k)) {
      const phase = this.hooks.getPhase();
      const { up, down, isDrag } = this.hooks.getShiftKeys();
      if (k === 'KeyE') this.edgeBurst = true;
      if (k === up || (isDrag && k === 'KeyF')) this.edgeShiftUp = true;
      if (k === down) this.edgeShiftDown = true;
      if (k === 'KeyR' && phase === 'playing') this.edgeReset = true;
      if (k === 'Digit1') this.edgeSpike = true;
      if (k === 'Digit2') this.edgeEmp = true;
      if (k === 'Digit3') this.edgeEsf = true;
      if (k === 'KeyC' && phase === 'playing') this.hooks.onCycleCamera();
      if (k === 'KeyH' && phase === 'playing') this.hooks.onToggleMinimalHud();
      if (k === 'KeyN' && phase === 'playing') this.hooks.onCycleRadio?.();
      if (k === 'KeyL' && phase === 'playing') this.hooks.onToggleLights?.();
      if (k === 'KeyM' && (phase === 'playing' || phase === 'map')) {
        this.hooks.onOpenMap();
      }
      if ((k === 'Escape' || k === 'KeyP') && (phase === 'playing' || phase === 'paused')) {
        this.hooks.onTogglePause();
      }
    }
    this.keys.add(k);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  public dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('pointerdown', this.handlePointerGesture);
    window.removeEventListener('blur', this.clear);
    document.removeEventListener('visibilitychange', this.clear);
  }
}
