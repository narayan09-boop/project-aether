import * as THREE from 'three';
import type { EventBus } from '../core/EventBus';
import type { DeploymentStyle, SuitComponentId } from '../core/Types';
import type { AudioManager } from './AudioManager';
import { COMPONENT_DEFS, type ModularComponentManager } from './ModularComponentManager';
import type { SuitManager } from './SuitManager';

interface FlyingComponent {
  id: SuitComponentId;
  mesh: THREE.Group;
  trail: THREE.Mesh;
  phase: 'inbound' | 'assembling' | 'detaching' | 'deployed' | 'autonomous' | 'returning' | 'storing';
  delayTimer: number;
  assembleTimer: number;
  speed: number;
  targetPoint: THREE.Vector3;
  orbitPhase: number;
  pulseCooldown: number;
  velocity: THREE.Vector3;
}

interface RepulsorBolt {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
}

const SEQUENTIAL_ORDER: SuitComponentId[] = [
  'leftLeg',
  'rightLeg',
  'chest',
  'auxEnergy',
  'leftArm',
  'rightArm',
  'shoulders',
  'leftGauntlet',
  'rightGauntlet',
  'propulsion',
  'helmet',
];

const COMBAT_ORDER: SuitComponentId[] = [
  'chest',
  'shoulders',
  'leftGauntlet',
  'rightGauntlet',
  'helmet',
  'propulsion',
  'leftArm',
  'rightArm',
  'auxEnergy',
  'leftLeg',
  'rightLeg',
];

export class SuitDeploymentSystem {
  private scene: THREE.Scene;
  private bus: EventBus;
  private suit: SuitManager;
  private compMgr: ModularComponentManager;
  private audio: AudioManager;

  private active = new Map<SuitComponentId, FlyingComponent>();
  private gantryPod: THREE.Group;
  private gantryBeaconMat: THREE.MeshBasicMaterial;
  private targetMarker: THREE.Group;
  private bolts: RepulsorBolt[] = [];

  private tmpSocketPos = new THREE.Vector3();
  private tmpSocketQuat = new THREE.Quaternion();
  private tmpGantryPos = new THREE.Vector3();

  constructor(
    scene: THREE.Scene,
    bus: EventBus,
    suit: SuitManager,
    compMgr: ModularComponentManager,
    audio: AudioManager,
  ) {
    this.scene = scene;
    this.bus = bus;
    this.suit = suit;
    this.compMgr = compMgr;
    this.audio = audio;

    // Visible remote Aether Orbital Staging Pod hovering above Metro Plaza skyline
    this.gantryPod = new THREE.Group();
    const podBody = new THREE.Mesh(
      new THREE.CylinderGeometry(1.4, 2.1, 3.8, 8),
      new THREE.MeshStandardMaterial({ color: 0x263140, metalness: 0.82, roughness: 0.25 }),
    );
    this.gantryPod.add(podBody);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(2.5, 0.14, 8, 24),
      new THREE.MeshStandardMaterial({ color: 0x9bb2cc, metalness: 0.9, roughness: 0.2 }),
    );
    ring.rotation.x = Math.PI / 2;
    this.gantryPod.add(ring);

    this.gantryBeaconMat = new THREE.MeshBasicMaterial({ color: 0x5ae2ff });
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.45, 12, 12), this.gantryBeaconMat);
    beacon.position.y = -2.2;
    this.gantryPod.add(beacon);

    this.gantryPod.position.set(18, 42, 48);
    this.scene.add(this.gantryPod);

    // Tactical deployment waypoint ring for sent components
    this.targetMarker = new THREE.Group();
    const ringGeo = new THREE.RingGeometry(0.85, 1.05, 24);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x5ee4ff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.8,
    });
    this.targetMarker.add(new THREE.Mesh(ringGeo, ringMat));
    this.targetMarker.visible = false;
    this.scene.add(this.targetMarker);
  }

  resetAll(): void {
    for (const [id, ent] of this.active) {
      this.scene.remove(ent.mesh);
      this.suit.setComponentAttachedVisible(id, false);
      this.suit.setComponentAssemblyOpen(id, 0);
      this.compMgr.setState(id, 'stored');
    }
    this.active.clear();
    for (const def of COMPONENT_DEFS) {
      this.suit.setComponentAttachedVisible(def.id, false);
      this.compMgr.setState(def.id, 'stored');
    }
    for (const b of this.bolts) this.scene.remove(b.mesh);
    this.bolts = [];
    this.targetMarker.visible = false;
  }

  summonSuit(style: DeploymentStyle): void {
    const order =
      style === 'sequential'
        ? SEQUENTIAL_ORDER
        : style === 'combat'
          ? COMBAT_ORDER
          : SEQUENTIAL_ORDER;

    const stagger =
      style === 'sequential' ? 0.28 : style === 'combat' ? 0.14 : style === 'emergency' ? 0.03 : 0.08;
    const speed = style === 'emergency' ? 115 : style === 'combat' ? 84 : 62;

    let launched = 0;
    order.forEach((id, idx) => {
      const state = this.compMgr.getState(id);
      if (state === 'attached' || state === 'inbound' || state === 'assembling') return;
      this.launchComponent(id, idx * stagger, speed);
      launched++;
    });

    if (launched > 0) {
      this.bus.emit('deployment_started', { style, count: launched });
      this.bus.emit('ai_telemetry', {
        level: 'info',
        message: `${style.toUpperCase()} suit assembly initiated (${launched} modules inbound).`,
      });
    }
  }

  summonComponent(id: SuitComponentId, emergency = false): void {
    const state = this.compMgr.getState(id);
    if (state === 'attached' || state === 'inbound' || state === 'assembling') return;
    this.launchComponent(id, 0, emergency ? 105 : 64);
    const label = COMPONENT_DEFS.find((d) => d.id === id)?.label ?? id;
    this.bus.emit('ai_telemetry', {
      level: 'info',
      message: `${label} launched from staging pod.`,
    });
  }

  detachToStore(id: SuitComponentId): void {
    const state = this.compMgr.getState(id);
    if (state === 'stored' || state === 'detaching') return;

    const existing = this.active.get(id);
    if (existing) {
      existing.phase = 'storing';
      existing.delayTimer = 0;
      this.compMgr.setState(id, 'detaching');
      this.bus.emit('component_detached', { id });
      return;
    }

    if (state === 'attached') {
      const ent = this.spawnDetachedFromSocket(id, 'storing');
      ent.velocity.set((Math.random() - 0.5) * 4, 5, 4);
      this.compMgr.setState(id, 'detaching');
      this.bus.emit('component_detached', { id });
    }
  }

  stripAll(): void {
    let count = 0;
    for (const def of COMPONENT_DEFS) {
      if (this.compMgr.getState(def.id) !== 'stored') {
        this.detachToStore(def.id);
        count++;
      }
    }
    if (count > 0) {
      this.bus.emit('ai_telemetry', {
        level: 'info',
        message: `Suit disarmament sequence: returning ${count} modules to staging pod.`,
      });
    }
  }

  sendToLocation(id: SuitComponentId, worldPoint: THREE.Vector3, hitLabel: string): void {
    const state = this.compMgr.getState(id);
    let ent = this.active.get(id);

    if (!ent) {
      if (state === 'attached') {
        ent = this.spawnDetachedFromSocket(id, 'deployed');
        this.bus.emit('component_detached', { id });
      } else {
        ent = this.spawnAtGantry(id, 'deployed', 0, 58);
      }
    } else {
      ent.phase = 'deployed';
      ent.delayTimer = 0;
    }

    ent.targetPoint.copy(worldPoint);
    ent.targetPoint.y += 1.4;
    this.compMgr.setState(id, 'deployed');
    this.targetMarker.position.copy(worldPoint).add(new THREE.Vector3(0, 0.15, 0));
    this.targetMarker.visible = true;

    const label = COMPONENT_DEFS.find((d) => d.id === id)?.label ?? id;
    this.bus.emit('ai_telemetry', {
      level: 'info',
      message: `${label} dispatched to ${hitLabel}.`,
    });
  }

  toggleAutonomous(id: SuitComponentId): void {
    const state = this.compMgr.getState(id);
    if (state === 'autonomous') {
      this.recallComponent(id);
      return;
    }

    let ent = this.active.get(id);
    if (!ent) {
      if (state === 'attached') {
        ent = this.spawnDetachedFromSocket(id, 'autonomous');
        this.bus.emit('component_detached', { id });
      } else {
        ent = this.spawnAtGantry(id, 'autonomous', 0, 60);
      }
    } else {
      ent.phase = 'autonomous';
    }
    ent.orbitPhase = Math.random() * Math.PI * 2;
    ent.pulseCooldown = 0.6;
    this.compMgr.setState(id, 'autonomous');

    const label = COMPONENT_DEFS.find((d) => d.id === id)?.label ?? id;
    this.bus.emit('ai_telemetry', {
      level: 'info',
      message: `${label} switched to autonomous drone escort.`,
    });
  }

  deployGauntletsAutonomous(): void {
    this.toggleAutonomous('leftGauntlet');
    this.toggleAutonomous('rightGauntlet');
  }

  recallComponent(id: SuitComponentId): void {
    const ent = this.active.get(id);
    if (!ent) {
      if (this.compMgr.getState(id) === 'stored') {
        this.summonComponent(id);
      }
      return;
    }
    ent.phase = 'returning';
    ent.delayTimer = 0;
    ent.speed = 74;
    this.compMgr.setState(id, 'returning');
  }

  recallAll(): void {
    let recalled = 0;
    for (const [id, ent] of this.active) {
      if (
        ent.phase === 'deployed' ||
        ent.phase === 'autonomous' ||
        ent.phase === 'storing'
      ) {
        ent.phase = 'returning';
        ent.delayTimer = recalled * 0.08;
        ent.speed = 74;
        this.compMgr.setState(id, 'returning');
        recalled++;
      }
    }
    this.targetMarker.visible = false;
    if (recalled > 0) {
      this.audio.playFlybyWhoosh();
      this.bus.emit('ai_telemetry', {
        level: 'info',
        message: `Recalling ${recalled} deployed modules back to chassis.`,
      });
    }
  }

  private launchComponent(id: SuitComponentId, delay: number, speed: number): void {
    const existing = this.active.get(id);
    if (existing) {
      existing.phase = 'returning';
      existing.delayTimer = delay;
      existing.speed = speed;
      this.compMgr.setState(id, 'returning');
      return;
    }
    this.spawnAtGantry(id, 'inbound', delay, speed);
    this.compMgr.setState(id, 'inbound');
  }

  private spawnAtGantry(
    id: SuitComponentId,
    phase: FlyingComponent['phase'],
    delay: number,
    speed: number,
  ): FlyingComponent {
    const mesh = this.suit.createComponentMesh(id, false);
    const trail = this.createTrailMesh();
    mesh.add(trail);

    this.gantryPod.getWorldPosition(this.tmpGantryPos);
    mesh.position.copy(this.tmpGantryPos).add(
      new THREE.Vector3((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 3),
    );
    mesh.visible = delay <= 0;
    this.scene.add(mesh);

    const ent: FlyingComponent = {
      id,
      mesh,
      trail,
      phase,
      delayTimer: delay,
      assembleTimer: 0,
      speed,
      targetPoint: this.tmpGantryPos.clone(),
      orbitPhase: Math.random() * Math.PI * 2,
      pulseCooldown: 1.0,
      velocity: new THREE.Vector3(),
    };
    this.active.set(id, ent);
    if (delay <= 0) this.audio.playFlybyWhoosh();
    return ent;
  }

  private spawnDetachedFromSocket(
    id: SuitComponentId,
    phase: FlyingComponent['phase'],
  ): FlyingComponent {
    this.suit.getSocketWorldPose(id, this.tmpSocketPos, this.tmpSocketQuat);
    this.suit.setComponentAttachedVisible(id, false);

    const mesh = this.suit.createComponentMesh(id, false);
    const trail = this.createTrailMesh();
    mesh.add(trail);
    mesh.position.copy(this.tmpSocketPos);
    mesh.quaternion.copy(this.tmpSocketQuat);
    this.scene.add(mesh);

    const ent: FlyingComponent = {
      id,
      mesh,
      trail,
      phase,
      delayTimer: 0,
      assembleTimer: 0,
      speed: 54,
      targetPoint: this.tmpSocketPos.clone(),
      orbitPhase: Math.random() * Math.PI * 2,
      pulseCooldown: 0.8,
      velocity: new THREE.Vector3(0, 3, 0),
    };
    this.active.set(id, ent);
    return ent;
  }

  private createTrailMesh(): THREE.Mesh {
    const geo = new THREE.ConeGeometry(0.11, 1.4, 8, 1, true);
    geo.rotateX(Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x5be3ff,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const m = new THREE.Mesh(geo, mat);
    m.position.set(0, 0, 0.7);
    return m;
  }

  private spawnRepulsorBolt(origin: THREE.Vector3, dir: THREE.Vector3): void {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0x7ef0ff }),
    );
    mesh.position.copy(origin);
    this.scene.add(mesh);
    this.bolts.push({
      mesh,
      vel: dir.clone().normalize().multiplyScalar(95),
      life: 1.1,
    });
    this.audio.playRepulsorPulse();
  }

  update(dt: number, playerPos: THREE.Vector3, timeS: number): void {
    // Gently hover the staging pod slightly ahead/above player's broad metro quadrant
    this.gantryPod.position.y = 42 + Math.sin(timeS * 1.1) * 1.4;
    this.gantryPod.rotation.y += dt * 0.25;
    this.gantryPod.getWorldPosition(this.tmpGantryPos);

    if (this.targetMarker.visible) {
      this.targetMarker.rotation.y += dt * 2.2;
    }

    // Step autonomous repulsor tracer bolts
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.life -= dt;
      b.mesh.position.addScaledVector(b.vel, dt);
      if (b.life <= 0) {
        this.scene.remove(b.mesh);
        this.bolts.splice(i, 1);
      }
    }

    const finished: SuitComponentId[] = [];

    for (const [id, ent] of this.active) {
      if (ent.delayTimer > 0) {
        ent.delayTimer -= dt;
        if (ent.delayTimer <= 0) {
          ent.mesh.visible = true;
          ent.mesh.position.copy(this.tmpGantryPos);
          this.audio.playFlybyWhoosh();
        }
        continue;
      }

      if (ent.phase === 'inbound' || ent.phase === 'returning') {
        this.suit.getSocketWorldPose(id, this.tmpSocketPos, this.tmpSocketQuat);
        const toSocket = new THREE.Vector3().subVectors(this.tmpSocketPos, ent.mesh.position);
        const dist = toSocket.length();

        if (dist < 2.2) {
          // Enter mechanical unfolding & locking assembly around socket
          ent.phase = 'assembling';
          ent.assembleTimer = 0.36;
          this.scene.remove(ent.mesh);
          this.suit.setComponentAttachedVisible(id, true);
          this.suit.setComponentAssemblyOpen(id, 1.0);
          this.compMgr.setState(id, 'assembling');
          this.audio.playServoUnfold();
          continue;
        }

        // Arcing aerial convergence trajectory
        const dir = toSocket.divideScalar(dist);
        const arcLift = Math.min(1.0, dist / 28) * 0.32;
        dir.y += arcLift;
        dir.normalize();

        const desiredVel = dir.multiplyScalar(ent.speed);
        ent.velocity.lerp(desiredVel, 1 - Math.exp(-8 * dt));
        ent.mesh.position.addScaledVector(ent.velocity, dt);

        // Rotate smoothly toward socket orientation as it closes in
        const alignBlend = THREE.MathUtils.clamp(1 - dist / 24, 0.08, 1);
        const travelLook = new THREE.Quaternion().setFromUnitVectors(
          new THREE.Vector3(0, 0, -1),
          ent.velocity.clone().normalize(),
        );
        const targetRot = travelLook.slerp(this.tmpSocketQuat, alignBlend);
        ent.mesh.quaternion.slerp(targetRot, 1 - Math.exp(-10 * dt));
        ent.trail.visible = true;
      } else if (ent.phase === 'assembling') {
        ent.assembleTimer -= dt;
        const openAmt = THREE.MathUtils.clamp(ent.assembleTimer / 0.36, 0, 1);
        this.suit.setComponentAssemblyOpen(id, openAmt);
        if (ent.assembleTimer <= 0) {
          this.suit.setComponentAssemblyOpen(id, 0);
          this.compMgr.setState(id, 'attached');
          this.bus.emit('component_locked', { id });
          finished.push(id);
        }
      } else if (ent.phase === 'storing') {
        const toGantry = new THREE.Vector3().subVectors(this.tmpGantryPos, ent.mesh.position);
        const dist = toGantry.length();
        if (dist < 2.5) {
          this.scene.remove(ent.mesh);
          this.compMgr.setState(id, 'stored');
          finished.push(id);
          continue;
        }
        const desired = toGantry.normalize().multiplyScalar(68);
        ent.velocity.lerp(desired, 1 - Math.exp(-7 * dt));
        ent.mesh.position.addScaledVector(ent.velocity, dt);
        ent.mesh.rotateY(dt * 3.0);
        ent.trail.visible = true;
      } else if (ent.phase === 'deployed') {
        const hoverTarget = ent.targetPoint
          .clone()
          .add(new THREE.Vector3(0, Math.sin(timeS * 2.4 + ent.orbitPhase) * 0.28, 0));
        const toTarget = new THREE.Vector3().subVectors(hoverTarget, ent.mesh.position);
        const dist = toTarget.length();
        ent.trail.visible = dist > 2.5;
        if (dist > 0.05) {
          const spd = Math.min(54, dist * 4.2);
          ent.mesh.position.addScaledVector(toTarget.normalize(), spd * dt);
        }
        ent.mesh.rotation.y += dt * 1.4;
      } else if (ent.phase === 'autonomous') {
        // Orbit around player (or target waypoint) & fire periodic repulsor bursts
        ent.orbitPhase += dt * 1.85;
        const radius = id === 'helmet' ? 2.4 : 3.2;
        const phaseOffset = id === 'rightGauntlet' ? Math.PI : 0;
        const orbitTarget = playerPos.clone().add(
          new THREE.Vector3(
            Math.cos(ent.orbitPhase + phaseOffset) * radius,
            2.1 + Math.sin(timeS * 3 + phaseOffset) * 0.35,
            Math.sin(ent.orbitPhase + phaseOffset) * radius,
          ),
        );
        const toOrbit = new THREE.Vector3().subVectors(orbitTarget, ent.mesh.position);
        const dist = toOrbit.length();
        ent.trail.visible = dist > 1.8;
        if (dist > 0.05) {
          ent.mesh.position.addScaledVector(toOrbit.normalize(), Math.min(60, dist * 6) * dt);
        }
        ent.mesh.lookAt(orbitTarget.clone().add(new THREE.Vector3(0, 0, -4)));

        // Autonomous gauntlet repulsor pulse toward designated target or forward sweep
        if (id === 'leftGauntlet' || id === 'rightGauntlet') {
          ent.pulseCooldown -= dt;
          if (ent.pulseCooldown <= 0) {
            ent.pulseCooldown = 2.4;
            const aimTarget = this.targetMarker.visible
              ? this.targetMarker.position
              : ent.mesh.position.clone().add(new THREE.Vector3(Math.cos(ent.orbitPhase) * 20, -2, Math.sin(ent.orbitPhase) * 20));
            this.spawnRepulsorBolt(ent.mesh.position, aimTarget.clone().sub(ent.mesh.position));
          }
        }
      }
    }

    for (const id of finished) {
      this.active.delete(id);
    }
  }
}
