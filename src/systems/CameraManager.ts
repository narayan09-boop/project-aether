import * as THREE from 'three';
import type { CameraPerspective, FlightTelemetry, InputState } from '../core/Types';
import type { PhysicsSystem } from './PhysicsSystem';

export class CameraManager {
  readonly camera: THREE.PerspectiveCamera;

  private yaw = 0;
  private pitch = 0.06;
  private perspective: CameraPerspective = 'third-person';
  private currentPos = new THREE.Vector3(0, 2.2, 125);
  private currentLookAt = new THREE.Vector3(0, 1.6, 118);
  private shakeTime = 0;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(62, aspect, 0.12, 3200);
    this.camera.position.copy(this.currentPos);
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  getYaw(): number {
    return this.yaw;
  }

  getPitch(): number {
    return this.pitch;
  }

  getPerspective(): CameraPerspective {
    return this.perspective;
  }

  togglePerspective(): CameraPerspective {
    this.perspective =
      this.perspective === 'third-person' ? 'first-person' : 'third-person';
    return this.perspective;
  }

  reset(): void {
    this.yaw = 0;
    this.pitch = 0.06;
    this.perspective = 'third-person';
    this.currentPos.set(0, 2.2, 125);
    this.currentLookAt.set(0, 1.6, 118);
  }

  updateTitleFlyby(timeS: number): void {
    const r = 190;
    const angle = timeS * 0.14;
    this.camera.position.set(
      Math.cos(angle) * r,
      125 + Math.sin(timeS * 0.22) * 20,
      Math.sin(angle) * r,
    );
    this.camera.lookAt(0, 75, -35);
    this.camera.fov = 56;
    this.camera.updateProjectionMatrix();
  }

  update(
    dt: number,
    input: InputState,
    suitPos: THREE.Vector3,
    suitOrientation: THREE.Quaternion,
    telemetry: FlightTelemetry,
    physics: PhysicsSystem,
  ): void {
    this.yaw -= input.lookDeltaX;
    this.pitch = THREE.MathUtils.clamp(
      this.pitch - input.lookDeltaY,
      -1.32,
      1.32,
    );

    const speedRatio = THREE.MathUtils.clamp(telemetry.speedMs / 340, 0, 1);

    // Dynamic FOV widening with airspeed
    const targetFov =
      this.perspective === 'first-person'
        ? 74 + speedRatio * 18
        : 62 + speedRatio * 24;
    this.camera.fov = THREE.MathUtils.lerp(
      this.camera.fov,
      targetFov,
      1 - Math.exp(-8 * dt),
    );
    this.camera.updateProjectionMatrix();

    // Acceleration / supersonic micro-shake
    const shakeMag =
      telemetry.mode === 'supersonic'
        ? 0.08
        : telemetry.throttle > 0.75
          ? 0.03 * speedRatio
          : 0;
    this.shakeTime += dt * 42;
    const shakeOffset = new THREE.Vector3(
      Math.sin(this.shakeTime * 1.3) * shakeMag,
      Math.cos(this.shakeTime * 1.9) * shakeMag,
      0,
    );

    if (this.perspective === 'first-person') {
      const eyeLocal = new THREE.Vector3(0, 1.66, -0.06);
      eyeLocal.applyQuaternion(suitOrientation);
      const eyeWorld = suitPos.clone().add(eyeLocal).add(shakeOffset);

      const lookDir = new THREE.Vector3(
        -Math.sin(this.yaw) * Math.cos(this.pitch),
        Math.sin(this.pitch),
        -Math.cos(this.yaw) * Math.cos(this.pitch),
      );
      this.currentPos.copy(eyeWorld);
      this.camera.position.copy(eyeWorld);
      this.camera.lookAt(eyeWorld.clone().addScaledVector(lookDir, 40));
      return;
    }

    // Third-person dynamic chase camera
    const baseDist =
      telemetry.mode === 'ground'
        ? 4.4
        : telemetry.mode === 'hover'
          ? 5.2
          : 5.8 + speedRatio * 2.6;

    const dirToCam = new THREE.Vector3(
      Math.sin(this.yaw) * Math.cos(this.pitch),
      -Math.sin(this.pitch),
      Math.cos(this.yaw) * Math.cos(this.pitch),
    );

    const anchor = suitPos.clone().add(new THREE.Vector3(0, 1.45, 0));
    const desiredPos = anchor.clone().addScaledVector(dirToCam, baseDist);
    const occludedPos = physics.sweepCamera(anchor, desiredPos);

    const posFollow = telemetry.mode === 'ground' ? 18 : 13;
    this.currentPos.lerp(occludedPos, 1 - Math.exp(-posFollow * dt));

    const lookAhead = new THREE.Vector3(
      -Math.sin(this.yaw) * Math.cos(this.pitch),
      Math.sin(this.pitch),
      -Math.cos(this.yaw) * Math.cos(this.pitch),
    ).multiplyScalar(14 + speedRatio * 18);

    const targetLook = anchor.clone().add(lookAhead.multiplyScalar(0.25));
    this.currentLookAt.lerp(targetLook, 1 - Math.exp(-16 * dt));

    this.camera.position.copy(this.currentPos).add(shakeOffset);
    this.camera.lookAt(this.currentLookAt);
  }
}
