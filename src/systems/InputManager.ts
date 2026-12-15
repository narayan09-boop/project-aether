import type { InputDevice, InputState } from '../core/Types';

const STICK_DEADZONE = 0.15;

const DIGIT_MAP: Record<string, number> = {
  Digit1: 0, // helmet
  Digit2: 1, // chest
  Digit3: 2, // propulsion
  Digit4: 3, // shoulders
  Digit5: 4, // leftArm
  Digit6: 5, // rightArm
  Digit7: 6, // leftGauntlet
  Digit8: 7, // rightGauntlet
  Digit9: 8, // leftLeg
  Digit0: 9, // rightLeg
  Minus: 10, // auxEnergy
};

function applyRadialDeadzone(x: number, y: number): [number, number] {
  const mag = Math.hypot(x, y);
  if (mag <= STICK_DEADZONE) return [0, 0];
  const scaled = Math.min(1, (mag - STICK_DEADZONE) / (1 - STICK_DEADZONE));
  const inv = scaled / mag;
  return [x * inv, y * inv];
}

export class InputManager {
  private keysDown = new Set<string>();
  private keysPressed = new Set<string>();
  private prevPadButtons = new Map<number, boolean>();
  private lookX = 0;
  private lookY = 0;
  private lastDevice: InputDevice = 'kbm';
  private pointerLocked = false;
  private canvas: HTMLCanvasElement;
  private onUserGesture: () => void;

  constructor(canvas: HTMLCanvasElement, onUserGesture: () => void) {
    this.canvas = canvas;
    this.onUserGesture = onUserGesture;

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('blur', this.handleBlur);
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('blur', this.handleBlur);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
  }

  isPointerLocked(): boolean {
    return this.pointerLocked;
  }

  async requestPointerLock(): Promise<void> {
    try {
      if (document.pointerLockElement !== this.canvas) {
        await this.canvas.requestPointerLock();
      }
    } catch {
      // Browsers reject pointer lock outside user gestures or in headless checks.
    }
  }

  exitPointerLock(): void {
    try {
      if (document.pointerLockElement === this.canvas) {
        document.exitPointerLock();
      }
    } catch {
      // Ignore exit errors
    }
  }

  clearHeld(): void {
    this.keysDown.clear();
    this.keysPressed.clear();
    this.lookX = 0;
    this.lookY = 0;
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    this.onUserGesture();
    this.lastDevice = 'kbm';
    if (!this.keysDown.has(e.code)) {
      this.keysPressed.add(e.code);
    }
    this.keysDown.add(e.code);
    if (
      e.code === 'Space' ||
      e.code === 'Tab' ||
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight'
    ) {
      e.preventDefault();
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keysDown.delete(e.code);
  };

  private handleMouseMove = (e: MouseEvent): void => {
    if (!this.pointerLocked) return;
    this.lastDevice = 'kbm';
    this.lookX += e.movementX;
    this.lookY += e.movementY;
  };

  private handleBlur = (): void => {
    this.clearHeld();
  };

  private handlePointerLockChange = (): void => {
    this.pointerLocked = document.pointerLockElement === this.canvas;
  };

  poll(dt: number, sensitivity: number, invertY: boolean): InputState {
    let moveX = 0;
    let moveZ = 0;
    let ascend = 0;
    let descend = 0;

    if (this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft')) moveX -= 1;
    if (this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight')) moveX += 1;
    if (this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp')) moveZ += 1;
    if (this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown')) moveZ -= 1;

    if (this.keysDown.has('Space') || this.keysDown.has('KeyE')) ascend = 1;
    if (this.keysDown.has('ControlLeft') || this.keysDown.has('KeyQ')) descend = 1;

    const sprint = this.keysDown.has('ShiftLeft') || this.keysDown.has('ShiftRight');
    const boost = sprint;
    const brake = this.keysDown.has('KeyX') || this.keysDown.has('KeyC');

    let toggleFlightPressed = this.keysPressed.has('KeyF');
    let jumpPressed = this.keysPressed.has('Space');
    let toggleCameraPressed = this.keysPressed.has('KeyV');
    let pausePressed = this.keysPressed.has('Escape');
    let confirmPressed =
      this.keysPressed.has('Enter') || this.keysPressed.has('Space');
    let backPressed = this.keysPressed.has('Escape');

    let toggleSuitBayPressed =
      this.keysPressed.has('Tab') || this.keysPressed.has('KeyM');
    let summonFullSuitPressed = this.keysPressed.has('KeyG');
    const stripSuitPressed = this.keysPressed.has('KeyH');
    const sendComponentPressed = this.keysPressed.has('KeyT');
    let recallAllPressed = this.keysPressed.has('KeyR');
    const autonomousTogglePressed = this.keysPressed.has('KeyB');

    let quickComponentIndex: number | null = null;
    for (const [code, idx] of Object.entries(DIGIT_MAP)) {
      if (this.keysPressed.has(code)) {
        quickComponentIndex = idx;
        break;
      }
    }

    let menuNavY = 0;
    if (this.keysPressed.has('ArrowUp') || this.keysPressed.has('KeyW')) menuNavY -= 1;
    if (this.keysPressed.has('ArrowDown') || this.keysPressed.has('KeyS')) menuNavY += 1;

    const mouseScale = 0.0022 * sensitivity;
    let lookDeltaX = this.lookX * mouseScale;
    let lookDeltaY = this.lookY * mouseScale * (invertY ? -1 : 1);

    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = Array.from(pads).find((p) => p && p.connected && p.mapping === 'standard');
    if (pad) {
      const [lx, ly] = applyRadialDeadzone(pad.axes[0] ?? 0, pad.axes[1] ?? 0);
      const [rx, ry] = applyRadialDeadzone(pad.axes[2] ?? 0, pad.axes[3] ?? 0);

      if (Math.abs(lx) > 0.01 || Math.abs(ly) > 0.01) {
        moveX = lx;
        moveZ = -ly;
      }

      if (Math.abs(rx) > 0.01 || Math.abs(ry) > 0.01) {
        const rxSigned = Math.sign(rx) * rx * rx;
        const rySigned = Math.sign(ry) * ry * ry;
        const padLookRate = 2.6 * sensitivity * dt;
        lookDeltaX += rxSigned * padLookRate;
        lookDeltaY += rySigned * padLookRate * (invertY ? -1 : 1);
      }

      const pressedNow = (idx: number): boolean => {
        const down = Boolean(pad.buttons[idx]?.pressed);
        const wasDown = this.prevPadButtons.get(idx) ?? false;
        this.prevPadButtons.set(idx, down);
        if (down) {
          this.onUserGesture();
          this.lastDevice = 'gamepad';
        }
        return down && !wasDown;
      };

      const held = (idx: number): boolean => {
        const down = Boolean(pad.buttons[idx]?.pressed);
        if (down) {
          this.onUserGesture();
          this.lastDevice = 'gamepad';
        }
        return down;
      };

      const rt = pad.buttons[7]?.value ?? 0;
      const lt = pad.buttons[6]?.value ?? 0;
      if (rt > 0.1) ascend = Math.max(ascend, rt);
      if (lt > 0.1) descend = Math.max(descend, lt);

      if (pressedNow(0)) {
        jumpPressed = true;
        confirmPressed = true;
      }
      if (pressedNow(1)) backPressed = true;
      if (pressedNow(2)) toggleCameraPressed = true;
      if (pressedNow(3)) toggleFlightPressed = true;
      if (pressedNow(8)) toggleSuitBayPressed = true; // Select -> Suit Bay
      if (pressedNow(9)) pausePressed = true; // Start -> Pause
      if (pressedNow(12)) menuNavY -= 1;
      if (pressedNow(13)) menuNavY += 1;
      if (pressedNow(14)) recallAllPressed = true; // D-pad left -> Recall
      if (pressedNow(15)) summonFullSuitPressed = true; // D-pad right -> Full suit

      const padBoost = held(5) || held(10);
      const padBrake = held(4);
      if (padBoost) {
        return this.finishState({
          moveX,
          moveZ,
          ascend,
          descend,
          lookDeltaX,
          lookDeltaY,
          sprint: true,
          boost: true,
          brake: brake || padBrake,
          toggleFlightPressed,
          jumpPressed,
          toggleCameraPressed,
          pausePressed,
          confirmPressed,
          backPressed,
          menuNavY,
          toggleSuitBayPressed,
          summonFullSuitPressed,
          stripSuitPressed,
          sendComponentPressed,
          recallAllPressed,
          autonomousTogglePressed,
          quickComponentIndex,
          lastDevice: this.lastDevice,
        });
      }

      if (Math.hypot(lx, ly) > 0.5 || Math.hypot(rx, ry) > 0.5) {
        this.lastDevice = 'gamepad';
      }
    }

    return this.finishState({
      moveX,
      moveZ,
      ascend,
      descend,
      lookDeltaX,
      lookDeltaY,
      sprint,
      boost,
      brake,
      toggleFlightPressed,
      jumpPressed,
      toggleCameraPressed,
      pausePressed,
      confirmPressed,
      backPressed,
      menuNavY,
      toggleSuitBayPressed,
      summonFullSuitPressed,
      stripSuitPressed,
      sendComponentPressed,
      recallAllPressed,
      autonomousTogglePressed,
      quickComponentIndex,
      lastDevice: this.lastDevice,
    });
  }

  private finishState(state: InputState): InputState {
    this.keysPressed.clear();
    this.lookX = 0;
    this.lookY = 0;
    return state;
  }
}
