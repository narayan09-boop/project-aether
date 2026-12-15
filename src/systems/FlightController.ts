import * as THREE from 'three';
import type { EventBus } from '../core/EventBus';
import type {
  CameraPerspective,
  FlightTelemetry,
  InputState,
  LocomotionMode,
  SuitCapabilities,
} from '../core/Types';
import type { PhysicsSystem } from './PhysicsSystem';

const GRAVITY = 22.0;
const MACH_1_MS = 340.0;

export class FlightController {
  readonly position = new THREE.Vector3(0, 0, 120);
  readonly velocity = new THREE.Vector3();
  readonly orientation = new THREE.Quaternion();

  private mode: LocomotionMode = 'ground';
  private grounded = true;
  private energy = 100;
  private integrity = 100;
  private throttle = 0;
  private takeoffTimer = 0;
  private airborneHoldTimer = 0;
  private prevGForce = 1;
  private prevVel = new THREE.Vector3();
  private wasSupersonic = false;
  private pitchDeg = 0;
  private rollDeg = 0;
  private headingDeg = 0;
  private bus: EventBus;
  private physics: PhysicsSystem;

  constructor(bus: EventBus, physics: PhysicsSystem) {
    this.bus = bus;
    this.physics = physics;
  }

  reset(): void {
    this.position.set(0, 0, 120);
    this.velocity.set(0, 0, 0);
    this.prevVel.set(0, 0, 0);
    this.orientation.identity();
    this.setMode('ground');
    this.grounded = true;
    this.energy = 100;
    this.integrity = 100;
    this.throttle = 0;
    this.wasSupersonic = false;
  }

  getMode(): LocomotionMode {
    return this.mode;
  }

  private setMode(next: LocomotionMode): void {
    if (this.mode === next) return;
    const prev = this.mode;
    this.mode = next;
    this.bus.emit('mode_changed', { prev, next });
  }

  update(
    dt: number,
    input: InputState,
    cameraYaw: number,
    cameraPitch: number,
    cameraPerspective: CameraPerspective,
    capabilities: SuitCapabilities,
  ): FlightTelemetry {
    this.prevVel.copy(this.velocity);

    const forwardFlat = new THREE.Vector3(-Math.sin(cameraYaw), 0, -Math.cos(cameraYaw));
    const rightFlat = new THREE.Vector3(Math.cos(cameraYaw), 0, -Math.sin(cameraYaw));
    const forward3D = new THREE.Vector3(
      -Math.sin(cameraYaw) * Math.cos(cameraPitch),
      Math.sin(cameraPitch),
      -Math.cos(cameraYaw) * Math.cos(cameraPitch),
    ).normalize();

    // If all propulsion modules were stripped mid-flight, disengage powered flight
    if (this.mode !== 'ground' && !capabilities.canHover) {
      this.setMode('ground');
      this.bus.emit('ai_telemetry', {
        level: 'alert',
        message: 'Propulsion stripped mid-air! Falling to surface — summon Thrust Pack (3) or Full Suit (G).',
      });
    }

    if (input.toggleFlightPressed) {
      if (this.mode === 'ground') {
        if (capabilities.canHover) {
          this.initiateTakeoff();
        } else {
          this.bus.emit('ai_telemetry', {
            level: 'caution',
            message: 'Propulsion offline. Press G for Full Suit or 3 for Vector Thrust Pack.',
          });
        }
      } else if (!this.grounded) {
        if (this.mode === 'flight' || this.mode === 'supersonic' || this.mode === 'braking') {
          this.setMode('hover');
        } else {
          const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
          if (horizSpeed > 8 && capabilities.canHighSpeedFlight) {
            this.setMode('flight');
          } else {
            this.setMode('ground');
          }
        }
      }
    }

    if (this.mode === 'ground') {
      if (!this.grounded && input.ascend > 0.25 && capabilities.canHover) {
        this.airborneHoldTimer += dt;
        if (this.airborneHoldTimer > 0.14 || input.jumpPressed) {
          this.initiateTakeoff();
        }
      } else {
        this.airborneHoldTimer = 0;
      }
    }

    if (this.mode === 'ground') {
      this.stepGround(dt, input, forwardFlat, rightFlat, cameraYaw);
    } else {
      this.stepFlight(
        dt,
        input,
        forwardFlat,
        rightFlat,
        forward3D,
        cameraYaw,
        cameraPitch,
        capabilities,
      );
    }

    const col = this.physics.resolveCharacter(this.position, this.velocity, dt);
    const wasGrounded = this.grounded;
    this.grounded = col.grounded;

    if (col.impactSpeed > 18) {
      const armorMitigation = capabilities.attachedCount >= 4 ? 0.22 : 0.42;
      const dmg = Math.min(22, (col.impactSpeed - 18) * armorMitigation);
      this.integrity = Math.max(10, this.integrity - dmg);
      if (col.impactSpeed > 32) {
        this.bus.emit('ai_telemetry', {
          level: 'caution',
          message: `Impact ${col.impactSpeed.toFixed(0)} m/s registered on ${col.surfaceName}.`,
        });
      }
    }

    if (this.grounded && !wasGrounded && this.mode !== 'ground' && this.takeoffTimer <= 0) {
      if (input.descend > 0.05 || this.velocity.y <= 0.5) {
        const touchSpeed = Math.hypot(this.velocity.x, this.velocity.z);
        this.setMode('ground');
        this.pitchDeg = 0;
        this.rollDeg = 0;
        this.bus.emit('landing', { speedMs: touchSpeed, surface: col.surfaceName });
        this.bus.emit('ai_telemetry', {
          level: 'info',
          message: `Touchdown on ${col.surfaceName}. Thrusters on standby.`,
        });
      }
    }

    if (this.mode === 'supersonic') {
      this.energy = Math.max(5, this.energy - dt * 4.5);
    } else if (this.mode === 'flight' && input.boost) {
      this.energy = Math.max(10, this.energy - dt * 2.2);
    } else if (this.mode === 'ground') {
      this.energy = Math.min(100, this.energy + dt * 14 * capabilities.energyRegenMult);
      this.integrity = Math.min(100, this.integrity + dt * 1.5);
    } else {
      this.energy = Math.min(100, this.energy + dt * 4.0 * capabilities.energyRegenMult);
    }

    const speedMs = this.velocity.length();
    const mach = speedMs / MACH_1_MS;
    const isSupersonic = speedMs >= MACH_1_MS;
    if (isSupersonic && !this.wasSupersonic) {
      this.wasSupersonic = true;
      this.bus.emit('supersonic_enter', { mach });
      this.bus.emit('ai_telemetry', {
        level: 'info',
        message: 'Mach 1.0 threshold exceeded. Sonic shock cone stabilized.',
      });
    } else if (!isSupersonic && this.wasSupersonic) {
      this.wasSupersonic = false;
      this.bus.emit('supersonic_exit', { mach });
    }

    const accel = this.velocity.clone().sub(this.prevVel).divideScalar(Math.max(0.001, dt));
    accel.y += GRAVITY;
    const rawG = accel.length() / GRAVITY;
    this.prevGForce = THREE.MathUtils.lerp(this.prevGForce, rawG, Math.min(1, dt * 8));

    const telemetry: FlightTelemetry = {
      mode: this.mode,
      speedMs,
      mach,
      altitudeM: Math.max(0, this.position.y),
      verticalSpeedMs: this.velocity.y,
      headingDeg: ((this.headingDeg % 360) + 360) % 360,
      pitchDeg: this.pitchDeg,
      rollDeg: this.rollDeg,
      throttle: this.throttle,
      energy: this.energy,
      integrity: this.integrity,
      grounded: this.grounded,
      cameraPerspective,
      gForce: this.prevGForce,
    };

    this.bus.emit('telemetry', telemetry);
    return telemetry;
  }

  private initiateTakeoff(): void {
    this.setMode('takeoff');
    this.takeoffTimer = 0.28;
    this.grounded = false;
    this.velocity.y = Math.max(this.velocity.y, 14.5);
    this.throttle = 0.85;
    this.bus.emit('takeoff', { altitudeM: this.position.y });
    this.bus.emit('ai_telemetry', {
      level: 'info',
      message: 'Repulsor propulsion online. Vertical ascent engaged.',
    });
  }

  private stepGround(
    dt: number,
    input: InputState,
    forwardFlat: THREE.Vector3,
    rightFlat: THREE.Vector3,
    cameraYaw: number,
  ): void {
    const wish = new THREE.Vector3()
      .addScaledVector(forwardFlat, input.moveZ)
      .addScaledVector(rightFlat, input.moveX);
    if (wish.lengthSq() > 1) wish.normalize();

    const maxSpeed = input.sprint ? 15.0 : 7.2;
    const targetVx = wish.x * maxSpeed;
    const targetVz = wish.z * maxSpeed;
    const accelRate = this.grounded ? 14.0 : 4.5;
    const lerpAlpha = 1 - Math.exp(-accelRate * dt);

    this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, targetVx, lerpAlpha);
    this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, targetVz, lerpAlpha);

    if (this.grounded && input.jumpPressed) {
      this.velocity.y = 10.2;
      this.grounded = false;
    }

    if (!this.grounded) {
      this.velocity.y -= GRAVITY * dt;
    }

    this.throttle = 0;

    let targetYaw = cameraYaw;
    if (wish.lengthSq() > 0.04) {
      targetYaw = Math.atan2(-wish.x, -wish.z);
    }
    this.headingDeg = THREE.MathUtils.radToDeg(-targetYaw);
    this.pitchDeg = THREE.MathUtils.lerp(this.pitchDeg, 0, 1 - Math.exp(-10 * dt));
    this.rollDeg = THREE.MathUtils.lerp(this.rollDeg, 0, 1 - Math.exp(-10 * dt));

    const targetQuat = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(0, targetYaw, 0, 'YXZ'),
    );
    this.orientation.slerp(targetQuat, 1 - Math.exp(-12 * dt));
  }

  private stepFlight(
    dt: number,
    input: InputState,
    forwardFlat: THREE.Vector3,
    rightFlat: THREE.Vector3,
    forward3D: THREE.Vector3,
    cameraYaw: number,
    cameraPitch: number,
    capabilities: SuitCapabilities,
  ): void {
    if (this.takeoffTimer > 0) {
      this.takeoffTimer -= dt;
      if (this.takeoffTimer <= 0 && this.mode === 'takeoff') {
        this.setMode('hover');
      }
    }

    const speed = this.velocity.length();
    const hasForwardThrust = input.moveZ > 0.15;
    const wantsHighSpeed =
      capabilities.canHighSpeedFlight &&
      ((hasForwardThrust && (input.boost || speed > 36)) || this.mode === 'supersonic');

    if (input.brake) {
      this.setMode('braking');
    } else if (this.takeoffTimer <= 0) {
      if (
        capabilities.canHighSpeedFlight &&
        speed >= MACH_1_MS * 0.92 &&
        hasForwardThrust &&
        input.boost
      ) {
        this.setMode('supersonic');
      } else if (wantsHighSpeed && !this.grounded) {
        this.setMode('flight');
      } else if (speed < 28 || !capabilities.canHighSpeedFlight) {
        this.setMode('hover');
      }
    }

    const airDensity = Math.exp(-Math.max(0, this.position.y) / 2200);

    if (this.mode === 'braking') {
      const brakeDrag = Math.exp(-4.2 * dt);
      this.velocity.multiplyScalar(brakeDrag);
      this.velocity.y -= GRAVITY * 0.18 * dt;
      this.throttle = THREE.MathUtils.lerp(this.throttle, 0.2, 1 - Math.exp(-8 * dt));

      const targetQuat = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(0.35, cameraYaw, 0, 'YXZ'),
      );
      this.orientation.slerp(targetQuat, 1 - Math.exp(-6 * dt));
      this.pitchDeg = THREE.MathUtils.lerp(this.pitchDeg, 20, 1 - Math.exp(-6 * dt));
      this.rollDeg = THREE.MathUtils.lerp(this.rollDeg, 0, 1 - Math.exp(-6 * dt));
      this.headingDeg = THREE.MathUtils.radToDeg(-cameraYaw);
      return;
    }

    if (this.mode === 'hover' || this.mode === 'takeoff') {
      const wishHoriz = new THREE.Vector3()
        .addScaledVector(forwardFlat, input.moveZ)
        .addScaledVector(rightFlat, input.moveX);
      if (wishHoriz.lengthSq() > 1) wishHoriz.normalize();

      const thrustHoriz = capabilities.canHighSpeedFlight ? (input.boost ? 56 : 36) : 26;
      this.velocity.addScaledVector(wishHoriz, thrustHoriz * dt);

      const vertInput = input.ascend - input.descend;
      const vertThrust = vertInput > 0 ? 42 : 34;
      this.velocity.y += vertInput * vertThrust * dt;

      if (input.descend < 0.05) {
        this.velocity.y -= this.velocity.y * (1 - Math.exp(-3.2 * dt));
      } else {
        this.velocity.y -= GRAVITY * 0.25 * dt;
      }

      const hoverDrag = Math.exp(-1.55 * airDensity * dt);
      this.velocity.x *= hoverDrag;
      this.velocity.z *= hoverDrag;

      // Clamp boot-only flight speed
      if (!capabilities.canHighSpeedFlight && this.velocity.length() > capabilities.maxFlightSpeedMs) {
        this.velocity.setLength(capabilities.maxFlightSpeedMs);
      }

      const inputMag = Math.min(1, Math.hypot(wishHoriz.length(), vertInput));
      this.throttle = THREE.MathUtils.lerp(
        this.throttle,
        0.25 + inputMag * 0.45,
        1 - Math.exp(-8 * dt),
      );

      const leanPitch = -input.moveZ * 0.28;
      const leanRoll = -input.moveX * 0.32;
      this.pitchDeg = THREE.MathUtils.lerp(
        this.pitchDeg,
        THREE.MathUtils.radToDeg(leanPitch),
        1 - Math.exp(-8 * dt),
      );
      this.rollDeg = THREE.MathUtils.lerp(
        this.rollDeg,
        THREE.MathUtils.radToDeg(leanRoll),
        1 - Math.exp(-8 * dt),
      );
      this.headingDeg = THREE.MathUtils.radToDeg(-cameraYaw);

      const targetQuat = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(leanPitch, cameraYaw, leanRoll, 'YXZ'),
      );
      this.orientation.slerp(targetQuat, 1 - Math.exp(-9 * dt));
      return;
    }

    const maxThrust = input.boost ? 175 : 92;
    const forwardDrive = Math.max(0.25, input.moveZ);
    const thrustAccel = maxThrust * forwardDrive;

    const speedFactor = THREE.MathUtils.clamp(speed / 360, 0, 1);
    const turnResponsiveness = THREE.MathUtils.lerp(7.5, 2.2, speedFactor);

    const right3D = new THREE.Vector3()
      .crossVectors(forward3D, new THREE.Vector3(0, 1, 0))
      .normalize();
    const steerDir = forward3D
      .clone()
      .addScaledVector(right3D, input.moveX * 0.45)
      .add(new THREE.Vector3(0, (input.ascend - input.descend) * 0.38, 0))
      .normalize();

    if (speed > 1) {
      const currentDir = this.velocity.clone().divideScalar(speed);
      const blendedDir = currentDir
        .lerp(steerDir, 1 - Math.exp(-turnResponsiveness * dt))
        .normalize();
      this.velocity.copy(blendedDir).multiplyScalar(speed);
    }

    this.velocity.addScaledVector(steerDir, thrustAccel * dt);
    this.velocity.y -= GRAVITY * 0.42 * dt;

    const dragCoeff = input.boost ? 0.00105 : 0.00195;
    const vSq = this.velocity.lengthSq();
    if (vSq > 0.01) {
      const dragDecel = Math.min(speed * 0.9, dragCoeff * airDensity * vSq * dt);
      this.velocity.addScaledVector(this.velocity.clone().normalize(), -dragDecel);
    }

    if (this.velocity.length() > capabilities.maxFlightSpeedMs) {
      this.velocity.setLength(capabilities.maxFlightSpeedMs);
    }

    this.throttle = THREE.MathUtils.lerp(
      this.throttle,
      input.boost ? 1.0 : 0.65 + forwardDrive * 0.25,
      1 - Math.exp(-10 * dt),
    );

    const lateralTurn = rightFlat.dot(this.velocity.clone().setY(0).normalize());
    const targetRoll = THREE.MathUtils.clamp(
      -lateralTurn * 0.95 - input.moveX * 0.45,
      -1.15,
      1.15,
    );
    const targetPitch = cameraPitch - Math.PI * 0.36;

    this.headingDeg = THREE.MathUtils.radToDeg(-cameraYaw);
    this.pitchDeg = THREE.MathUtils.radToDeg(cameraPitch);
    this.rollDeg = THREE.MathUtils.radToDeg(targetRoll);

    const targetQuat = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(targetPitch, cameraYaw, targetRoll, 'YXZ'),
    );
    this.orientation.slerp(targetQuat, 1 - Math.exp(-turnResponsiveness * 1.4 * dt));
  }
}
