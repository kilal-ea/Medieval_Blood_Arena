import type { GameSettings, HandSide, KeyBindings } from '../core/types';
import { CONTROL_TUNING, DEFAULT_KEY_BINDINGS, DEFAULT_SETTINGS } from './ControlTuning';

export { DEFAULT_KEY_BINDINGS };

export interface InputSnapshot {
  moveX: number; // -1..1 (strafe right +)
  moveY: number; // -1..1 (forward +)
  yawDelta: number;
  pitchDelta: number;
  swingX: number; // -1..1 smoothed right weapon/hand target X
  swingY: number; // -1..1 smoothed right weapon/hand target Y
  swingSpeed: number; // physical instantaneous manipulation speed (0..2.4)
  weaponRoll: number; // -PI..PI blade edge angle
  weaponPitchOffset: number; // subtle tip pitch adjust
  weaponManipActive: boolean;
  leftSwingX: number; // -1..1 smoothed left hand target X
  leftSwingY: number; // -1..1 smoothed left hand target Y
  leftSwingSpeed: number; // instantaneous left hand sweep speed
  leftWeaponRoll: number; // -PI..PI left wrist roll
  leftWeaponPitchOffset: number; // left wrist pitch adjust
  leftManipActive: boolean;
  leftThrustActive: boolean;
  activeUnarmedHand: HandSide;
  dualHandActive: boolean;
  freeLookActive: boolean;
  guardX: number;
  guardY: number;
  defendHeld: boolean;
  thrustActive: boolean;
  dodgeJustPressed: boolean;
  jumpJustPressed: boolean;
  leftHandJustPressed: boolean;
  rightHandJustPressed: boolean;
  recoverJustPressed: boolean;
  pointerLocked: boolean;
}

export class InputManager {
  private bindings: KeyBindings = { ...DEFAULT_KEY_BINDINGS };
  private settings: GameSettings = { ...DEFAULT_SETTINGS, keyBindings: { ...DEFAULT_KEY_BINDINGS } };
  private sensitivity = 1.0;
  private enabled = false;
  private targetEl: HTMLElement | null = null;
  private onPauseCallback: (() => void) | null = null;

  private keys = new Set<string>();
  private mouseButtons = new Set<number>();

  private yawDelta = 0;
  private pitchDelta = 0;

  // Right weapon / hand persistent manipulation channel
  private rawSwingX = 0;
  private rawSwingY = 0;
  private smoothedSwingX = 0;
  private smoothedSwingY = 0;
  private rawWeaponRoll = 0;
  private smoothedWeaponRoll = 0;
  private weaponPitchOffset = 0;
  private pointerIdleTimer = 10;
  private stepDistAccum = 0;
  private instantSwingSpeed = 0;

  // Independent left-hand persistent manipulation channel (used in unarmed dual-hand combat)
  private rawLeftSwingX = 0;
  private rawLeftSwingY = 0;
  private smoothedLeftSwingX = 0;
  private smoothedLeftSwingY = 0;
  private rawLeftWeaponRoll = 0;
  private smoothedLeftWeaponRoll = 0;
  private leftWeaponPitchOffset = 0;
  private leftPointerIdleTimer = 10;
  private leftStepDistAccum = 0;
  private instantLeftSwingSpeed = 0;

  private unarmedMode = false;
  private spectatorMode = false;
  private activeUnarmedHand: HandSide = 'right';

  private freeLookToggled = false;
  private prevClientX: number | null = null;
  private prevClientY: number | null = null;
  private pointerLocked = false;

  // One-shot latches cleared per frame
  private dodgeLatch = false;
  private jumpLatch = false;
  private leftHandLatch = false;
  private rightHandLatch = false;
  private recoverLatch = false;

  // Mobile touch states
  private mobileMoveX = 0;
  private mobileMoveY = 0;
  private mobileWeaponActive = false;
  private mobileLeftHandActive = false;
  private mobileDefendHeld = false;
  private mobileThrustHeld = false;
  private mobileLeftThrustHeld = false;

  private attached = false;

  public attach(domElement: HTMLElement, onPause?: () => void): void {
    this.targetEl = domElement;
    this.onPauseCallback = onPause ?? null;
    if (this.attached || typeof window === 'undefined' || typeof document === 'undefined') return;
    this.attached = true;

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('wheel', this.onWheel, { passive: true });
    window.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
  }

  public setConfig(bindings: KeyBindings, sensitivity: number): void {
    this.bindings = { ...DEFAULT_KEY_BINDINGS, ...bindings };
    this.sensitivity = sensitivity;
  }

  public updateSettings(settings: GameSettings): void {
    this.settings = settings;
    this.bindings = { ...DEFAULT_KEY_BINDINGS, ...settings.keyBindings };
    this.sensitivity = settings.mouseSensitivity;
    if (settings.cameraMode !== 'toggle_c') {
      this.freeLookToggled = false;
    }
  }

  public setUnarmedMode(unarmed: boolean): void {
    this.unarmedMode = unarmed;
    if (!unarmed) {
      this.activeUnarmedHand = 'right';
      this.mobileLeftHandActive = false;
      this.mobileLeftThrustHeld = false;
    }
  }

  public setSpectatorMode(spectating: boolean): void {
    this.spectatorMode = spectating;
    if (spectating && this.pointerLocked) {
      this.exitPointerLock();
    }
  }

  public getActiveUnarmedHand(): HandSide {
    return this.activeUnarmedHand;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.clearHeld();
      this.exitPointerLock();
    }
  }

  public clearHeld(): void {
    this.keys.clear();
    this.mouseButtons.clear();
    this.mobileMoveX = 0;
    this.mobileMoveY = 0;
    this.mobileWeaponActive = false;
    this.mobileLeftHandActive = false;
    this.mobileDefendHeld = false;
    this.mobileThrustHeld = false;
    this.mobileLeftThrustHeld = false;
    this.yawDelta = 0;
    this.pitchDelta = 0;
    this.instantSwingSpeed = 0;
    this.stepDistAccum = 0;
    this.instantLeftSwingSpeed = 0;
    this.leftStepDistAccum = 0;
    this.prevClientX = null;
    this.prevClientY = null;
    this.freeLookToggled = false;
    this.dodgeLatch = false;
    this.jumpLatch = false;
    this.leftHandLatch = false;
    this.rightHandLatch = false;
    this.recoverLatch = false;
  }

  public resetWeaponNeutral(): void {
    this.rawSwingX = 0;
    this.rawSwingY = 0;
    this.smoothedSwingX = 0;
    this.smoothedSwingY = 0;
    this.rawWeaponRoll = 0;
    this.smoothedWeaponRoll = 0;
    this.weaponPitchOffset = 0;
    this.instantSwingSpeed = 0;
    this.stepDistAccum = 0;
    this.pointerIdleTimer = 10;

    this.rawLeftSwingX = 0;
    this.rawLeftSwingY = 0;
    this.smoothedLeftSwingX = 0;
    this.smoothedLeftSwingY = 0;
    this.rawLeftWeaponRoll = 0;
    this.smoothedLeftWeaponRoll = 0;
    this.leftWeaponPitchOffset = 0;
    this.instantLeftSwingSpeed = 0;
    this.leftStepDistAccum = 0;
    this.leftPointerIdleTimer = 10;
  }

  public requestPointerLock(): void {
    if (!this.targetEl || typeof document === 'undefined') return;
    if (this.settings.cameraMode === 'free_cursor') return;
    if (document.pointerLockElement !== this.targetEl && this.targetEl.requestPointerLock) {
      try {
        this.targetEl.requestPointerLock();
      } catch {
        // Ignore in sandboxed/automated environments
      }
    }
  }

  public exitPointerLock(): void {
    if (typeof document === 'undefined') return;
    if (document.pointerLockElement && document.exitPointerLock) {
      try {
        document.exitPointerLock();
      } catch {
        // Ignore
      }
    }
  }

  // --- Mobile Touch API (multitouch-safe, zero button attack triggers) ---

  public setMobileJoystick(x: number, y: number): void {
    const mag = Math.hypot(x, y);
    if (mag < 0.08) {
      this.mobileMoveX = 0;
      this.mobileMoveY = 0;
      return;
    }
    const sens = this.settings.mobileJoystickSensitivity ?? 1.0;
    const scaled = Math.min(1, ((mag - 0.08) / 0.92) * sens);
    this.mobileMoveX = (x / mag) * scaled;
    this.mobileMoveY = (y / mag) * scaled;
  }

  public setMobileWeaponActive(active: boolean): void {
    this.mobileWeaponActive = active;
    if (active) {
      this.pointerIdleTimer = 0;
    } else {
      this.instantSwingSpeed *= 0.4;
    }
  }

  public addTouchWeaponDelta(dx: number, dy: number): void {
    const sens = (this.settings.mobileWeaponSensitivity ?? 1.0) * this.sensitivity * 1.15;
    const sx = dx * CONTROL_TUNING.input.weaponDragScaleX * sens;
    const sy = -dy * CONTROL_TUNING.input.weaponDragScaleY * sens;
    this.rawSwingX = clamp(this.rawSwingX + sx, -1, 1);
    this.rawSwingY = clamp(this.rawSwingY + sy, -1, 1);
    this.stepDistAccum += Math.hypot(sx, sy);
    this.pointerIdleTimer = 0;
  }

  public setMobileLeftHandActive(active: boolean): void {
    this.mobileLeftHandActive = active;
    if (active) {
      this.leftPointerIdleTimer = 0;
    } else {
      this.instantLeftSwingSpeed *= 0.4;
    }
  }

  public addTouchLeftHandDelta(dx: number, dy: number): void {
    const sens = (this.settings.mobileWeaponSensitivity ?? 1.0) * this.sensitivity * 1.15;
    const sx = dx * CONTROL_TUNING.input.weaponDragScaleX * sens;
    const sy = -dy * CONTROL_TUNING.input.weaponDragScaleY * sens;
    this.rawLeftSwingX = clamp(this.rawLeftSwingX + sx, -1, 1);
    this.rawLeftSwingY = clamp(this.rawLeftSwingY + sy, -1, 1);
    this.leftStepDistAccum += Math.hypot(sx, sy);
    this.leftPointerIdleTimer = 0;
  }

  public addTouchCameraDelta(dx: number, dy: number): void {
    const camSens = (this.settings.cameraSensitivity ?? 1.0) * this.sensitivity;
    const ySign = this.settings.invertY ? -1 : 1;
    this.yawDelta -= dx * CONTROL_TUNING.input.cameraYawSens * 1.45 * camSens;
    this.pitchDelta -= dy * CONTROL_TUNING.input.cameraPitchSens * 1.45 * camSens * ySign;
  }

  public setMobileDefend(held: boolean): void {
    this.mobileDefendHeld = held;
  }

  public setMobileThrust(held: boolean): void {
    this.mobileThrustHeld = held;
  }

  public setMobileLeftThrust(held: boolean): void {
    this.mobileLeftThrustHeld = held;
  }

  public triggerMobileDodge(): void {
    this.dodgeLatch = true;
  }

  public triggerMobileRecover(): void {
    this.recoverLatch = true;
  }

  public triggerMobileInteract(): void {
    this.rightHandLatch = true;
  }

  public triggerMobileOffhandInteract(): void {
    this.leftHandLatch = true;
  }

  public toggleUnarmedHand(): void {
    if (this.unarmedMode) {
      this.activeUnarmedHand = this.activeUnarmedHand === 'right' ? 'left' : 'right';
    }
  }

  // --- Event Handlers ---

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.code === this.bindings.pause || e.code === 'Escape') {
      if (!e.repeat && this.onPauseCallback) {
        if (e.code === 'Tab') e.preventDefault();
        this.onPauseCallback();
      }
      return;
    }
    if (!this.enabled) return;

    if (e.code === 'Space') e.preventDefault();
    this.keys.add(e.code);

    if (!e.repeat) {
      if (e.code === this.bindings.jump) this.jumpLatch = true;
      if (e.code === this.bindings.dodge) this.dodgeLatch = true;
      if (e.code === this.bindings.leftHand) this.leftHandLatch = true;
      if (e.code === this.bindings.rightHand) this.rightHandLatch = true;
      if (e.code === this.bindings.recover) this.recoverLatch = true;
      if (e.code === this.bindings.switchHand && this.unarmedMode) {
        this.activeUnarmedHand = this.activeUnarmedHand === 'right' ? 'left' : 'right';
      }
      if (
        e.code === this.bindings.cameraToggle &&
        this.settings.cameraMode === 'toggle_c'
      ) {
        this.freeLookToggled = !this.freeLookToggled;
      }
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private onMouseDown = (e: MouseEvent): void => {
    if (!this.enabled) return;
    const targetIsCanvas = !this.targetEl || e.target === this.targetEl;
    if (!targetIsCanvas && !this.pointerLocked) return;

    this.mouseButtons.add(e.button);
    this.prevClientX = e.clientX;
    this.prevClientY = e.clientY;

    if (
      e.button === 0 &&
      !this.spectatorMode &&
      !this.pointerLocked &&
      this.settings.cameraMode !== 'free_cursor'
    ) {
      this.requestPointerLock();
    } else if (e.button === 1) {
      const dualHeld = this.unarmedMode && this.keys.has(this.bindings.dualHand);
      if (dualHeld || !this.unarmedMode || this.activeUnarmedHand === 'right') {
        this.rawWeaponRoll = 0;
      }
      if (dualHeld || (this.unarmedMode && this.activeUnarmedHand === 'left')) {
        this.rawLeftWeaponRoll = 0;
      }
    }
  };

  private onMouseUp = (e: MouseEvent): void => {
    this.mouseButtons.delete(e.button);
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (!this.enabled) return;
    if (!this.pointerLocked && this.targetEl && e.target !== this.targetEl && this.mouseButtons.size === 0) {
      this.prevClientX = null;
      this.prevClientY = null;
      return;
    }

    let dx = 0;
    let dy = 0;
    if (this.pointerLocked) {
      dx = e.movementX || 0;
      dy = e.movementY || 0;
    } else {
      if (this.prevClientX === null || this.prevClientY === null) {
        this.prevClientX = e.clientX;
        this.prevClientY = e.clientY;
        return;
      }
      dx = e.clientX - this.prevClientX;
      dy = e.clientY - this.prevClientY;
      this.prevClientX = e.clientX;
      this.prevClientY = e.clientY;
    }

    dx = clamp(dx, -140, 140);
    dy = clamp(dy, -140, 140);
    if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) return;

    const rmbHeld = this.mouseButtons.has(2);
    const lmbHeld = this.mouseButtons.has(0);
    const mmbHeld = this.mouseButtons.has(1);
    const isCameraOrbit = this.spectatorMode
      ? rmbHeld || lmbHeld || this.pointerLocked
      : rmbHeld || (this.settings.cameraMode === 'toggle_c' && this.freeLookToggled);

    if (isCameraOrbit) {
      const camSens = (this.settings.cameraSensitivity ?? 1.0) * this.sensitivity;
      const ySign = this.settings.invertY ? -1 : 1;
      this.yawDelta -= dx * CONTROL_TUNING.input.cameraYawSens * camSens;
      this.pitchDelta -= dy * CONTROL_TUNING.input.cameraPitchSens * camSens * ySign;
      return;
    }

    const wSens = (this.settings.weaponSensitivity ?? 1.0) * this.sensitivity;
    const dualHeld = this.unarmedMode && this.keys.has(this.bindings.dualHand);
    const driveRight = dualHeld || !this.unarmedMode || this.activeUnarmedHand === 'right';
    const driveLeft = dualHeld || (this.unarmedMode && this.activeUnarmedHand === 'left');

    if (mmbHeld) {
      if (driveRight) {
        this.rawWeaponRoll = clamp(this.rawWeaponRoll + dx * 0.005 * wSens, -Math.PI * 0.8, Math.PI * 0.8);
        this.weaponPitchOffset = clamp(this.weaponPitchOffset - dy * 0.003 * wSens, -0.55, 0.55);
        this.pointerIdleTimer = 0;
      }
      if (driveLeft) {
        const rollDx = dualHeld ? -dx : dx;
        this.rawLeftWeaponRoll = clamp(
          this.rawLeftWeaponRoll + rollDx * 0.005 * wSens,
          -Math.PI * 0.8,
          Math.PI * 0.8,
        );
        this.leftWeaponPitchOffset = clamp(
          this.leftWeaponPitchOffset - dy * 0.003 * wSens,
          -0.55,
          0.55,
        );
        this.leftPointerIdleTimer = 0;
      }
      return;
    }

    // Default desktop mouse motion: Direct weapon or active hand manipulation
    const stepX = dx * CONTROL_TUNING.input.weaponPointerScaleX * wSens;
    const stepY = -dy * CONTROL_TUNING.input.weaponPointerScaleY * wSens;
    const dist = Math.hypot(stepX, stepY);

    if (driveRight) {
      this.rawSwingX = clamp(this.rawSwingX + stepX, -1, 1);
      this.rawSwingY = clamp(this.rawSwingY + stepY, -1, 1);
      this.stepDistAccum += dist;
      this.pointerIdleTimer = 0;
    }
    if (driveLeft) {
      const leftStepX = dualHeld ? -stepX : stepX;
      this.rawLeftSwingX = clamp(this.rawLeftSwingX + leftStepX, -1, 1);
      this.rawLeftSwingY = clamp(this.rawLeftSwingY + stepY, -1, 1);
      this.leftStepDistAccum += dist;
      this.leftPointerIdleTimer = 0;
    }
  };

  private onWheel = (e: WheelEvent): void => {
    if (!this.enabled) return;
    if (!this.pointerLocked && this.targetEl && e.target !== this.targetEl) return;
    const wSens = (this.settings.weaponSensitivity ?? 1.0) * this.sensitivity;
    const delta = Math.sign(e.deltaY) * 0.16 * wSens;
    const dualHeld = this.unarmedMode && this.keys.has(this.bindings.dualHand);
    const driveRight = dualHeld || !this.unarmedMode || this.activeUnarmedHand === 'right';
    const driveLeft = dualHeld || (this.unarmedMode && this.activeUnarmedHand === 'left');

    if (driveRight) {
      this.rawWeaponRoll = clamp(this.rawWeaponRoll + delta, -Math.PI * 0.8, Math.PI * 0.8);
      this.pointerIdleTimer = 0;
    }
    if (driveLeft) {
      this.rawLeftWeaponRoll = clamp(
        this.rawLeftWeaponRoll + (dualHeld ? -delta : delta),
        -Math.PI * 0.8,
        Math.PI * 0.8,
      );
      this.leftPointerIdleTimer = 0;
    }
  };

  private onPointerLockChange = (): void => {
    this.pointerLocked = Boolean(this.targetEl && document.pointerLockElement === this.targetEl);
    this.prevClientX = null;
    this.prevClientY = null;
    if (!this.pointerLocked) {
      this.mouseButtons.clear();
    }
  };

  private onContextMenu = (e: MouseEvent): void => {
    if (this.enabled && (!this.targetEl || e.target === this.targetEl)) {
      e.preventDefault();
    }
  };

  private onBlur = (): void => {
    this.clearHeld();
  };

  private onVisibilityChange = (): void => {
    if (typeof document !== 'undefined' && document.hidden) {
      this.clearHeld();
    }
  };

  public consumeSnapshot(dt = 1 / 60): InputSnapshot {
    const kb = this.bindings;
    let moveX = this.mobileMoveX;
    let moveY = this.mobileMoveY;

    if (this.keys.has(kb.moveForward)) moveY += 1;
    if (this.keys.has(kb.moveBackward)) moveY -= 1;
    if (this.keys.has(kb.moveRight)) moveX += 1;
    if (this.keys.has(kb.moveLeft)) moveX -= 1;

    const mag = Math.hypot(moveX, moveY);
    if (mag > 1) {
      moveX /= mag;
      moveY /= mag;
    }

    const freeLookActive =
      this.mouseButtons.has(2) ||
      (this.settings.cameraMode === 'toggle_c' && this.freeLookToggled);

    const dualHandActive = this.unarmedMode && this.keys.has(kb.dualHand);
    const defendHeld = this.keys.has(kb.shieldGuard) || this.mobileDefendHeld;
    const desktopLmbHeld =
      this.mouseButtons.has(0) &&
      (this.pointerLocked || this.settings.cameraMode === 'free_cursor') &&
      !freeLookActive;

    const thrustActive =
      (desktopLmbHeld && (dualHandActive || !this.unarmedMode || this.activeUnarmedHand === 'right')) ||
      this.mobileThrustHeld;
    const leftThrustActive =
      (desktopLmbHeld && this.unarmedMode && (dualHandActive || this.activeUnarmedHand === 'left')) ||
      this.mobileLeftThrustHeld;

    const safeDt = Math.max(1 / 120, dt);
    const speedAlpha = 1 - Math.exp(-24 * safeDt);

    // Right channel filtering
    const rawSpeed = this.stepDistAccum / safeDt;
    this.stepDistAccum = 0;
    this.instantSwingSpeed =
      this.instantSwingSpeed + (Math.min(2.4, rawSpeed * 0.36) - this.instantSwingSpeed) * speedAlpha;

    const isActivelyTouchingRight =
      this.mobileWeaponActive || this.instantSwingSpeed > 0.04 || thrustActive;

    if (isActivelyTouchingRight) {
      this.pointerIdleTimer = 0;
    } else {
      this.pointerIdleTimer += safeDt;
      if (
        CONTROL_TUNING.input.weaponReturnRate > 0 &&
        this.pointerIdleTimer > CONTROL_TUNING.input.weaponReturnDelaySec &&
        !defendHeld
      ) {
        const returnDecay = Math.exp(-CONTROL_TUNING.input.weaponReturnRate * safeDt);
        this.rawSwingX *= returnDecay;
        this.rawSwingY *= returnDecay;
        this.weaponPitchOffset *= returnDecay;
      }
    }

    // Left channel filtering
    const rawLeftSpeed = this.leftStepDistAccum / safeDt;
    this.leftStepDistAccum = 0;
    this.instantLeftSwingSpeed =
      this.instantLeftSwingSpeed +
      (Math.min(2.4, rawLeftSpeed * 0.36) - this.instantLeftSwingSpeed) * speedAlpha;

    const isActivelyTouchingLeft =
      this.mobileLeftHandActive || this.instantLeftSwingSpeed > 0.04 || leftThrustActive;

    if (isActivelyTouchingLeft) {
      this.leftPointerIdleTimer = 0;
    } else {
      this.leftPointerIdleTimer += safeDt;
      if (
        CONTROL_TUNING.input.weaponReturnRate > 0 &&
        this.leftPointerIdleTimer > CONTROL_TUNING.input.weaponReturnDelaySec &&
        !defendHeld
      ) {
        const returnDecay = Math.exp(-CONTROL_TUNING.input.weaponReturnRate * safeDt);
        this.rawLeftSwingX *= returnDecay;
        this.rawLeftSwingY *= returnDecay;
        this.leftWeaponPitchOffset *= returnDecay;
      }
    }

    const smoothNorm = clamp(this.settings.weaponSmoothing ?? 0.32, 0, 0.85);
    const filterHz = 55 - smoothNorm * 49;
    const posAlpha = 1 - Math.exp(-filterHz * safeDt);

    this.smoothedSwingX += (this.rawSwingX - this.smoothedSwingX) * posAlpha;
    this.smoothedSwingY += (this.rawSwingY - this.smoothedSwingY) * posAlpha;
    this.smoothedWeaponRoll += (this.rawWeaponRoll - this.smoothedWeaponRoll) * posAlpha;

    this.smoothedLeftSwingX += (this.rawLeftSwingX - this.smoothedLeftSwingX) * posAlpha;
    this.smoothedLeftSwingY += (this.rawLeftSwingY - this.smoothedLeftSwingY) * posAlpha;
    this.smoothedLeftWeaponRoll += (this.rawLeftWeaponRoll - this.smoothedLeftWeaponRoll) * posAlpha;

    const snap: InputSnapshot = {
      moveX,
      moveY,
      yawDelta: this.yawDelta,
      pitchDelta: this.pitchDelta,
      swingX: this.smoothedSwingX,
      swingY: this.smoothedSwingY,
      swingSpeed: this.instantSwingSpeed,
      weaponRoll: this.smoothedWeaponRoll,
      weaponPitchOffset: this.weaponPitchOffset,
      weaponManipActive:
        this.mobileWeaponActive ||
        this.instantSwingSpeed > 0.04 ||
        this.pointerIdleTimer < 0.22 ||
        thrustActive,
      leftSwingX: this.smoothedLeftSwingX,
      leftSwingY: this.smoothedLeftSwingY,
      leftSwingSpeed: this.instantLeftSwingSpeed,
      leftWeaponRoll: this.smoothedLeftWeaponRoll,
      leftWeaponPitchOffset: this.leftWeaponPitchOffset,
      leftManipActive:
        this.mobileLeftHandActive ||
        this.instantLeftSwingSpeed > 0.04 ||
        this.leftPointerIdleTimer < 0.22 ||
        leftThrustActive,
      leftThrustActive,
      activeUnarmedHand: this.activeUnarmedHand,
      dualHandActive,
      freeLookActive,
      guardX: clamp(this.smoothedSwingX * 0.48, -0.5, 0.5),
      guardY: clamp(this.smoothedSwingY * 0.48, -0.5, 0.5),
      defendHeld,
      thrustActive,
      dodgeJustPressed: this.dodgeLatch,
      jumpJustPressed: this.jumpLatch,
      leftHandJustPressed: this.leftHandLatch,
      rightHandJustPressed: this.rightHandLatch,
      recoverJustPressed: this.recoverLatch,
      pointerLocked: this.pointerLocked,
    };

    this.yawDelta = 0;
    this.pitchDelta = 0;
    this.dodgeLatch = false;
    this.jumpLatch = false;
    this.leftHandLatch = false;
    this.rightHandLatch = false;
    this.recoverLatch = false;

    return snap;
  }

  public consumeSpectatorFreeInput(): {
    moveX: number;
    moveY: number;
    elevate: number;
    yawDelta: number;
    pitchDelta: number;
    boost: boolean;
  } {
    const kb = this.bindings;
    let moveX = this.mobileMoveX;
    let moveY = this.mobileMoveY;
    if (this.keys.has(kb.moveForward)) moveY += 1;
    if (this.keys.has(kb.moveBackward)) moveY -= 1;
    if (this.keys.has(kb.moveRight)) moveX += 1;
    if (this.keys.has(kb.moveLeft)) moveX -= 1;
    const mag = Math.hypot(moveX, moveY);
    if (mag > 1) {
      moveX /= mag;
      moveY /= mag;
    }
    let elevate = 0;
    if (this.keys.has(kb.jump) || this.keys.has('KeyE')) elevate += 1;
    if (this.keys.has('ControlLeft') || this.keys.has('KeyQ') || this.keys.has('KeyC')) elevate -= 1;

    const out = {
      moveX,
      moveY,
      elevate,
      yawDelta: this.yawDelta,
      pitchDelta: this.pitchDelta,
      boost: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'),
    };
    this.yawDelta = 0;
    this.pitchDelta = 0;
    this.dodgeLatch = false;
    this.jumpLatch = false;
    return out;
  }

  public dispose(): void {
    if (!this.attached || typeof window === 'undefined' || typeof document === 'undefined') return;
    this.attached = false;
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    this.exitPointerLock();
  }
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}
