import * as THREE from 'three';
import type { SpectatorCameraMode } from '../core/types';

const _desiredPos = new THREE.Vector3();
const _desiredLook = new THREE.Vector3();
const _freeFwd = new THREE.Vector3();
const _freeRight = new THREE.Vector3();

export interface SpectatorFreeInput {
  moveX: number;
  moveY: number;
  elevate: number;
  yawDelta: number;
  pitchDelta: number;
  boost?: boolean;
}

export class ThirdPersonCamera {
  public yaw = 0;
  public pitch = 0.24;
  public distance = 3.35;
  public heightOffset = 1.58;

  private currentPos = new THREE.Vector3(0, 2.5, 4.5);
  private currentLook = new THREE.Vector3(0, 1.2, 0);
  private titleOrbitAngle = 0.35;

  // Non-physical spectator camera state
  public freePos = new THREE.Vector3(0, 4.5, 10.0);
  public freeYaw = 0;
  public freePitch = 0.3;
  private cinematicAngle = 0.4;

  constructor(public readonly camera: THREE.PerspectiveCamera) {}

  public resetBehind(yaw: number, targetPos: THREE.Vector3): void {
    this.yaw = yaw;
    this.pitch = 0.24;
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    this.currentPos.set(
      targetPos.x + sinY * this.distance,
      targetPos.y + this.heightOffset * 0.85 + Math.sin(this.pitch) * this.distance * 0.5,
      targetPos.z + cosY * this.distance,
    );
    this.currentLook.set(targetPos.x, targetPos.y + 0.45, targetPos.z);
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);
  }

  public syncFreeFromCurrent(): void {
    this.freePos.copy(this.camera.position);
    this.freeYaw = this.yaw;
    this.freePitch = THREE.MathUtils.clamp(this.pitch, -1.1, 1.25);
  }

  public addInputDelta(yawDelta: number, pitchDelta: number): void {
    this.yaw += yawDelta;
    this.pitch = THREE.MathUtils.clamp(this.pitch - pitchDelta, -0.32, 0.98);
  }

  public updateTitleOrbit(dt: number): void {
    this.titleOrbitAngle += dt * 0.14;
    const radius = 8.8;
    const cx = Math.sin(this.titleOrbitAngle) * radius;
    const cz = Math.cos(this.titleOrbitAngle) * radius;
    _desiredPos.set(cx, 3.6 + Math.sin(this.titleOrbitAngle * 0.7) * 0.35, cz);
    _desiredLook.set(0, 1.25, 0);

    this.currentPos.lerp(_desiredPos, 1 - Math.exp(-3.5 * dt));
    this.currentLook.lerp(_desiredLook, 1 - Math.exp(-3.5 * dt));
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);
  }

  public updateCombat(
    dt: number,
    playerPelvisPos: THREE.Vector3,
    shakeIntensity: number,
  ): void {
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const horizDist = Math.cos(this.pitch * 0.65) * this.distance;
    const vertOffset =
      Math.max(0.45, this.heightOffset - 0.72) + Math.sin(this.pitch) * this.distance * 0.72;

    // Slight right-shoulder offset for clear sightline of weapon & target
    const shoulderOffsetX = cosY * 0.34;
    const shoulderOffsetZ = -sinY * 0.34;

    _desiredPos.set(
      playerPelvisPos.x + sinY * horizDist + shoulderOffsetX,
      Math.max(0.55, playerPelvisPos.y + vertOffset),
      playerPelvisPos.z + cosY * horizDist + shoulderOffsetZ,
    );

    // Keep camera inside arena radius so perimeter walls never occlude player
    const radialDist = Math.hypot(_desiredPos.x, _desiredPos.z);
    if (radialDist > 13.8) {
      const scale = 13.8 / radialDist;
      _desiredPos.x *= scale;
      _desiredPos.z *= scale;
    }

    _desiredLook.set(
      playerPelvisPos.x - sinY * 1.4,
      playerPelvisPos.y + 0.44 - this.pitch * 0.36,
      playerPelvisPos.z - cosY * 1.4,
    );

    this.currentPos.x = THREE.MathUtils.damp(this.currentPos.x, _desiredPos.x, 12.5, dt);
    this.currentPos.y = THREE.MathUtils.damp(this.currentPos.y, _desiredPos.y, 12.5, dt);
    this.currentPos.z = THREE.MathUtils.damp(this.currentPos.z, _desiredPos.z, 12.5, dt);

    this.currentLook.x = THREE.MathUtils.damp(this.currentLook.x, _desiredLook.x, 16.5, dt);
    this.currentLook.y = THREE.MathUtils.damp(this.currentLook.y, _desiredLook.y, 16.5, dt);
    this.currentLook.z = THREE.MathUtils.damp(this.currentLook.z, _desiredLook.z, 16.5, dt);

    this.camera.position.copy(this.currentPos);
    if (shakeIntensity > 0.005) {
      this.camera.position.x += (Math.random() - 0.5) * shakeIntensity;
      this.camera.position.y += (Math.random() - 0.5) * shakeIntensity;
      this.camera.position.z += (Math.random() - 0.5) * shakeIntensity;
    }
    this.camera.lookAt(this.currentLook);
  }

  public updateSpectator(
    dt: number,
    mode: SpectatorCameraMode,
    targetPos: THREE.Vector3 | null,
    freeInput: SpectatorFreeInput,
  ): void {
    const safeDt = Math.min(dt, 0.05);

    if (mode === 'free') {
      this.freeYaw += freeInput.yawDelta;
      this.freePitch = THREE.MathUtils.clamp(this.freePitch - freeInput.pitchDelta, -1.2, 1.3);

      const speed = freeInput.boost ? 14.5 : 8.5;
      _freeFwd.set(-Math.sin(this.freeYaw), 0, -Math.cos(this.freeYaw));
      _freeRight.set(Math.cos(this.freeYaw), 0, -Math.sin(this.freeYaw));

      this.freePos.x += (_freeRight.x * freeInput.moveX + _freeFwd.x * freeInput.moveY) * speed * safeDt;
      this.freePos.z += (_freeRight.z * freeInput.moveX + _freeFwd.z * freeInput.moveY) * speed * safeDt;
      this.freePos.y += freeInput.elevate * speed * safeDt;

      this.freePos.x = THREE.MathUtils.clamp(this.freePos.x, -34, 34);
      this.freePos.z = THREE.MathUtils.clamp(this.freePos.z, -34, 34);
      this.freePos.y = THREE.MathUtils.clamp(this.freePos.y, 0.65, 22);

      this.currentPos.x = THREE.MathUtils.damp(this.currentPos.x, this.freePos.x, 14, safeDt);
      this.currentPos.y = THREE.MathUtils.damp(this.currentPos.y, this.freePos.y, 14, safeDt);
      this.currentPos.z = THREE.MathUtils.damp(this.currentPos.z, this.freePos.z, 14, safeDt);

      const lookDist = 4.0;
      _desiredLook.set(
        this.currentPos.x - Math.sin(this.freeYaw) * Math.cos(this.freePitch) * lookDist,
        this.currentPos.y - Math.sin(this.freePitch) * lookDist,
        this.currentPos.z - Math.cos(this.freeYaw) * Math.cos(this.freePitch) * lookDist,
      );
      this.currentLook.copy(_desiredLook);
      this.camera.position.copy(this.currentPos);
      this.camera.lookAt(this.currentLook);
      return;
    }

    if (mode === 'cinematic') {
      this.cinematicAngle += safeDt * 0.36;
      const focusX = targetPos ? targetPos.x : 0;
      const focusY = targetPos ? targetPos.y + 0.55 : 1.1;
      const focusZ = targetPos ? targetPos.z : 0;
      const radius = targetPos ? 5.6 : 10.5;
      _desiredPos.set(
        focusX + Math.sin(this.cinematicAngle) * radius,
        Math.max(1.8, focusY + 2.1 + Math.sin(this.cinematicAngle * 0.7) * 0.55),
        focusZ + Math.cos(this.cinematicAngle) * radius,
      );
      _desiredLook.set(focusX, focusY, focusZ);
      this.currentPos.x = THREE.MathUtils.damp(this.currentPos.x, _desiredPos.x, 5.5, safeDt);
      this.currentPos.y = THREE.MathUtils.damp(this.currentPos.y, _desiredPos.y, 5.5, safeDt);
      this.currentPos.z = THREE.MathUtils.damp(this.currentPos.z, _desiredPos.z, 5.5, safeDt);
      this.currentLook.x = THREE.MathUtils.damp(this.currentLook.x, _desiredLook.x, 8, safeDt);
      this.currentLook.y = THREE.MathUtils.damp(this.currentLook.y, _desiredLook.y, 8, safeDt);
      this.currentLook.z = THREE.MathUtils.damp(this.currentLook.z, _desiredLook.z, 8, safeDt);
      this.camera.position.copy(this.currentPos);
      this.camera.lookAt(this.currentLook);
      return;
    }

    // 'follow' mode
    this.yaw += freeInput.yawDelta;
    this.pitch = THREE.MathUtils.clamp(this.pitch - freeInput.pitchDelta, -0.22, 1.05);
    const focus = targetPos ?? _desiredLook.set(0, 1.0, 0);
    const orbitDist = Math.max(3.6, this.distance + 0.7);
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    _desiredPos.set(
      focus.x + sinY * Math.cos(this.pitch * 0.7) * orbitDist,
      Math.max(0.8, focus.y + 0.9 + Math.sin(this.pitch) * orbitDist * 0.75),
      focus.z + cosY * Math.cos(this.pitch * 0.7) * orbitDist,
    );
    _desiredLook.set(focus.x, focus.y + 0.42, focus.z);

    this.currentPos.x = THREE.MathUtils.damp(this.currentPos.x, _desiredPos.x, 10, safeDt);
    this.currentPos.y = THREE.MathUtils.damp(this.currentPos.y, _desiredPos.y, 10, safeDt);
    this.currentPos.z = THREE.MathUtils.damp(this.currentPos.z, _desiredPos.z, 10, safeDt);
    this.currentLook.x = THREE.MathUtils.damp(this.currentLook.x, _desiredLook.x, 12, safeDt);
    this.currentLook.y = THREE.MathUtils.damp(this.currentLook.y, _desiredLook.y, 12, safeDt);
    this.currentLook.z = THREE.MathUtils.damp(this.currentLook.z, _desiredLook.z, 12, safeDt);
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);
  }
}
