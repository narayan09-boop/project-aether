import * as THREE from 'three';
import type {
  CameraPerspective,
  FlightTelemetry,
  SuitComponentId,
} from '../core/Types';

interface ComponentAssemblyRig {
  group: THREE.Group;
  sockets: THREE.Object3D;
  unfoldParts: Array<{
    mesh: THREE.Object3D;
    closedPos: THREE.Vector3;
    closedRot: THREE.Euler;
    openOffset: THREE.Vector3;
    openRotOffset: THREE.Euler;
  }>;
}

/**
 * Renders the articulated pilot in a tactical flight undersuit plus all
 * 11 independently detachable & mechanically unfolding Aether MK-I armor modules.
 */
export class SuitManager {
  readonly root = new THREE.Group();
  readonly components = new Map<SuitComponentId, THREE.Group>();

  private assemblyRigs = new Map<SuitComponentId, ComponentAssemblyRig>();
  private headPivot = new THREE.Group();
  private torsoPivot = new THREE.Group();
  private leftShoulderPivot = new THREE.Group();
  private rightShoulderPivot = new THREE.Group();
  private leftElbowPivot = new THREE.Group();
  private rightElbowPivot = new THREE.Group();
  private leftHipPivot = new THREE.Group();
  private rightHipPivot = new THREE.Group();
  private leftKneePivot = new THREE.Group();
  private rightKneePivot = new THREE.Group();

  private exhaustCones: THREE.Mesh[] = [];
  private coreGlowMat: THREE.MeshStandardMaterial;
  private visorGlowMat: THREE.MeshStandardMaterial;
  private thrusterGlowMat: THREE.MeshStandardMaterial;
  private shockCone: THREE.Mesh;
  private pilotHeadGroup = new THREE.Group();
  private walkPhase = 0;

  private gunmetalMat: THREE.MeshStandardMaterial;
  private titaniumMat: THREE.MeshStandardMaterial;
  private carbonMat: THREE.MeshStandardMaterial;
  private cobaltMat: THREE.MeshStandardMaterial;

  constructor() {
    this.gunmetalMat = new THREE.MeshStandardMaterial({
      color: 0x3b4658,
      metalness: 0.78,
      roughness: 0.3,
    });
    this.titaniumMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e4,
      metalness: 0.85,
      roughness: 0.22,
    });
    this.carbonMat = new THREE.MeshStandardMaterial({
      color: 0x1e2430,
      metalness: 0.35,
      roughness: 0.58,
    });
    this.cobaltMat = new THREE.MeshStandardMaterial({
      color: 0x326ca3,
      metalness: 0.72,
      roughness: 0.25,
    });

    this.coreGlowMat = new THREE.MeshStandardMaterial({
      color: 0xbef5ff,
      emissive: 0x38d8ff,
      emissiveIntensity: 3.2,
      metalness: 0.1,
      roughness: 0.2,
    });

    this.visorGlowMat = new THREE.MeshStandardMaterial({
      color: 0x8beeff,
      emissive: 0x26c7ff,
      emissiveIntensity: 2.2,
      metalness: 0.2,
      roughness: 0.12,
    });

    this.thrusterGlowMat = new THREE.MeshStandardMaterial({
      color: 0xe6fbff,
      emissive: 0x45deff,
      emissiveIntensity: 2.5,
      metalness: 0.1,
      roughness: 0.2,
    });

    this.torsoPivot.position.set(0, 1.02, 0);
    this.root.add(this.torsoPivot);
    this.headPivot.position.set(0, 0.51, 0);
    this.torsoPivot.add(this.headPivot);

    this.buildUndersuitPilot();
    this.buildModularArmor();

    // Supersonic vapor shock cone
    const shockGeo = new THREE.ConeGeometry(1.15, 2.8, 28, 1, true);
    const shockMat = new THREE.MeshBasicMaterial({
      color: 0xd9f4ff,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.shockCone = new THREE.Mesh(shockGeo, shockMat);
    this.shockCone.position.set(0, 0.55, -0.2);
    this.torsoPivot.add(this.shockCone);
  }

  private buildUndersuitPilot(): void {
    const undersuitMat = new THREE.MeshStandardMaterial({
      color: 0x232934,
      metalness: 0.18,
      roughness: 0.74,
    });
    const seamMat = new THREE.MeshStandardMaterial({
      color: 0x3b495e,
      metalness: 0.35,
      roughness: 0.5,
    });
    const skinMat = new THREE.MeshStandardMaterial({
      color: 0xd0a489,
      roughness: 0.65,
      metalness: 0.05,
    });
    const hairMat = new THREE.MeshStandardMaterial({
      color: 0x1a1c22,
      roughness: 0.85,
    });

    // Pilot torso & collar
    const uTorso = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.48, 0.2), undersuitMat);
    uTorso.position.set(0, 0.21, 0);
    uTorso.castShadow = true;
    this.torsoPivot.add(uTorso);

    const uStripe = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.44, 0.21), seamMat);
    uStripe.position.set(0, 0.22, 0);
    this.torsoPivot.add(uStripe);

    const uPelvis = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.15, 0.18), undersuitMat);
    uPelvis.position.set(0, -0.05, 0);
    this.torsoPivot.add(uPelvis);

    // Pilot head
    const uNeck = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.09, 10), skinMat);
    uNeck.position.set(0, 0.02, 0);
    this.pilotHeadGroup.add(uNeck);

    const uHead = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.21, 0.19), skinMat);
    uHead.position.set(0, 0.14, 0);
    uHead.castShadow = true;
    this.pilotHeadGroup.add(uHead);

    const uHair = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.07, 0.2), hairMat);
    uHair.position.set(0, 0.23, 0.01);
    this.pilotHeadGroup.add(uHair);
    this.headPivot.add(this.pilotHeadGroup);

    // Pilot arms
    for (const side of [-1, 1] as const) {
      const sp = side === -1 ? this.leftShoulderPivot : this.rightShoulderPivot;
      const ep = side === -1 ? this.leftElbowPivot : this.rightElbowPivot;
      sp.position.set(side * 0.27, 0.41, 0);
      this.torsoPivot.add(sp);

      const uUpper = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.048, 0.27, 10), undersuitMat);
      uUpper.position.set(0, -0.14, 0);
      uUpper.castShadow = true;
      sp.add(uUpper);

      ep.position.set(0, -0.28, 0);
      sp.add(ep);

      const uFore = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.04, 0.25, 10), seamMat);
      uFore.position.set(0, -0.125, 0);
      uFore.castShadow = true;
      ep.add(uFore);

      const uHand = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.08, 0.065), undersuitMat);
      uHand.position.set(0, -0.27, 0);
      ep.add(uHand);
    }

    // Pilot legs
    for (const side of [-1, 1] as const) {
      const hp = side === -1 ? this.leftHipPivot : this.rightHipPivot;
      const kp = side === -1 ? this.leftKneePivot : this.rightKneePivot;
      hp.position.set(side * 0.11, -0.08, 0);
      this.torsoPivot.add(hp);

      const uThigh = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.06, 0.42, 10), undersuitMat);
      uThigh.position.set(0, -0.21, 0);
      uThigh.castShadow = true;
      hp.add(uThigh);

      kp.position.set(0, -0.43, 0);
      hp.add(kp);

      const uShin = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.048, 0.42, 10), seamMat);
      uShin.position.set(0, -0.21, 0);
      uShin.castShadow = true;
      kp.add(uShin);

      const uShoe = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.07, 0.18), undersuitMat);
      uShoe.position.set(0, -0.44, -0.03);
      kp.add(uShoe);
    }
  }

  private buildModularArmor(): void {
    // 1. Helmet (clamshell faceplate + crown + visor)
    const helmet = this.createComponentMesh('helmet', true);
    this.headPivot.add(helmet);

    // 2. Chest Armour
    const chest = this.createComponentMesh('chest', true);
    this.torsoPivot.add(chest);

    // 3. Back-mounted Propulsion
    const propulsion = this.createComponentMesh('propulsion', true);
    propulsion.position.set(0, 0.25, 0.16);
    this.torsoPivot.add(propulsion);

    // 4. Shoulder Armour
    const shoulders = this.createComponentMesh('shoulders', true);
    this.torsoPivot.add(shoulders);

    // 5. Aux Energy Modules
    const auxEnergy = this.createComponentMesh('auxEnergy', true);
    this.torsoPivot.add(auxEnergy);

    // 6-9. Arms & Gauntlets
    const leftArm = this.createComponentMesh('leftArm', true);
    this.leftShoulderPivot.add(leftArm);
    const rightArm = this.createComponentMesh('rightArm', true);
    this.rightShoulderPivot.add(rightArm);

    const leftGauntlet = this.createComponentMesh('leftGauntlet', true);
    this.leftElbowPivot.add(leftGauntlet);
    const rightGauntlet = this.createComponentMesh('rightGauntlet', true);
    this.rightElbowPivot.add(rightGauntlet);

    // 10-11. Legs & Greaves
    const leftLeg = this.createComponentMesh('leftLeg', true);
    this.leftHipPivot.add(leftLeg);
    const rightLeg = this.createComponentMesh('rightLeg', true);
    this.rightHipPivot.add(rightLeg);
  }

  /**
   * Builds a modular armor component either attached to the suit rig (registering
   * its split-plate unfolding keyframes) or as an independent flying world object.
   */
  createComponentMesh(id: SuitComponentId, registerOnSuit = false): THREE.Group {
    const group = new THREE.Group();
    group.name = id;
    const unfoldParts: ComponentAssemblyRig['unfoldParts'] = [];

    const addPart = (
      mesh: THREE.Object3D,
      openOffset: THREE.Vector3,
      openRotOffset = new THREE.Euler(0, 0, 0),
    ) => {
      group.add(mesh);
      unfoldParts.push({
        mesh,
        closedPos: mesh.position.clone(),
        closedRot: mesh.rotation.clone(),
        openOffset,
        openRotOffset,
      });
    };

    switch (id) {
      case 'helmet': {
        const backShell = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.24, 0.15), this.titaniumMat);
        backShell.position.set(0, 0.13, 0.05);
        backShell.castShadow = true;
        addPart(backShell, new THREE.Vector3(0, 0.06, 0.12), new THREE.Euler(-0.35, 0, 0));

        const crown = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.07, 0.26), this.cobaltMat);
        crown.position.set(0, 0.25, 0);
        addPart(crown, new THREE.Vector3(0, 0.14, 0), new THREE.Euler(0.25, 0, 0));

        const faceplate = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.16, 0.1), this.titaniumMat);
        faceplate.position.set(0, 0.12, -0.075);
        addPart(faceplate, new THREE.Vector3(0, 0.05, -0.14), new THREE.Euler(0.4, 0, 0));

        const visor = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.055, 0.03), this.visorGlowMat);
        visor.position.set(0, 0.145, -0.125);
        addPart(visor, new THREE.Vector3(0, 0.05, -0.15), new THREE.Euler(0.4, 0, 0));
        break;
      }

      case 'chest': {
        const backPlate = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.46, 0.14), this.gunmetalMat);
        backPlate.position.set(0, 0.22, 0.08);
        backPlate.castShadow = true;
        addPart(backPlate, new THREE.Vector3(0, 0, 0.16));

        const frontPlate = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.44, 0.14), this.gunmetalMat);
        frontPlate.position.set(0, 0.22, -0.08);
        frontPlate.castShadow = true;
        addPart(frontPlate, new THREE.Vector3(0, 0.03, -0.18));

        const sternum = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.26, 0.06), this.titaniumMat);
        sternum.position.set(0, 0.25, -0.16);
        addPart(sternum, new THREE.Vector3(0, 0.04, -0.22));

        const core = new THREE.Mesh(
          new THREE.CylinderGeometry(0.052, 0.052, 0.03, 20),
          this.coreGlowMat,
        );
        core.rotation.x = Math.PI / 2;
        core.position.set(0, 0.26, -0.19);
        addPart(core, new THREE.Vector3(0, 0.04, -0.24));
        break;
      }

      case 'propulsion': {
        const spine = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.42, 0.14), this.gunmetalMat);
        spine.castShadow = true;
        addPart(spine, new THREE.Vector3(0, 0, 0.08));

        for (const side of [-1, 1]) {
          const wing = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.09, 0.04), this.titaniumMat);
          wing.position.set(side * 0.24, 0.08, 0.04);
          wing.rotation.z = side * -0.28;
          wing.rotation.y = side * 0.2;
          addPart(wing, new THREE.Vector3(side * 0.14, 0.08, 0.06), new THREE.Euler(0, 0, side * 0.55));

          const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.065, 0.14, 14), this.carbonMat);
          nozzle.position.set(side * 0.11, -0.2, 0.03);
          nozzle.rotation.x = 0.2;
          addPart(nozzle, new THREE.Vector3(side * 0.04, -0.06, 0.04));

          const core = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.03, 12), this.thrusterGlowMat);
          core.position.set(side * 0.11, -0.27, 0.045);
          core.rotation.x = 0.2;
          addPart(core, new THREE.Vector3(side * 0.04, -0.06, 0.04));

          if (registerOnSuit) {
            this.exhaustCones.push(
              this.createExhaustCone(group, new THREE.Vector3(side * 0.11, -0.28, 0.05), 0.18),
            );
          }
        }
        break;
      }

      case 'shoulders': {
        for (const side of [-1, 1]) {
          const pod = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 0.24), this.titaniumMat);
          pod.position.set(side * 0.31, 0.44, 0);
          pod.rotation.z = side * -0.22;
          pod.castShadow = true;
          addPart(pod, new THREE.Vector3(side * 0.16, 0.14, 0), new THREE.Euler(0, 0, side * -0.45));
        }
        break;
      }

      case 'auxEnergy': {
        for (const side of [-1, 1]) {
          const cell = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.22, 10), this.cobaltMat);
          cell.position.set(side * 0.24, 0.12, 0.06);
          addPart(cell, new THREE.Vector3(side * 0.14, 0, 0.08));

          const strip = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.15, 0.018), this.coreGlowMat);
          strip.position.set(side * 0.28, 0.12, 0.06);
          addPart(strip, new THREE.Vector3(side * 0.15, 0, 0.08));
        }
        break;
      }

      case 'leftArm':
      case 'rightArm': {
        const side = id === 'leftArm' ? -1 : 1;
        const outer = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.28, 0.14), this.gunmetalMat);
        outer.position.set(side * 0.03, -0.14, 0);
        outer.castShadow = true;
        addPart(outer, new THREE.Vector3(side * 0.12, 0, 0));
        break;
      }

      case 'leftGauntlet':
      case 'rightGauntlet': {
        const side = id === 'leftGauntlet' ? -1 : 1;
        const shell = new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.28, 0.145), this.titaniumMat);
        shell.position.set(0, -0.13, 0);
        shell.castShadow = true;
        addPart(shell, new THREE.Vector3(side * 0.12, -0.04, 0));

        const palm = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.025, 12), this.thrusterGlowMat);
        palm.position.set(0, -0.28, 0);
        addPart(palm, new THREE.Vector3(side * 0.12, -0.04, 0));

        if (registerOnSuit) {
          this.exhaustCones.push(
            this.createExhaustCone(group, new THREE.Vector3(0, -0.3, 0), 0.1),
          );
        }
        break;
      }

      case 'leftLeg':
      case 'rightLeg': {
        const side = id === 'leftLeg' ? -1 : 1;
        const thigh = new THREE.Mesh(new THREE.BoxGeometry(0.155, 0.4, 0.175), this.gunmetalMat);
        thigh.position.set(0, -0.21, 0);
        thigh.castShadow = true;
        addPart(thigh, new THREE.Vector3(side * 0.14, 0, -0.08));

        const shin = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.42, 0.165), this.titaniumMat);
        shin.position.set(0, -0.63, 0);
        shin.castShadow = true;
        addPart(shin, new THREE.Vector3(side * 0.14, -0.05, 0.08));

        const boot = new THREE.Mesh(new THREE.BoxGeometry(0.155, 0.11, 0.24), this.cobaltMat);
        boot.position.set(0, -0.86, -0.03);
        boot.castShadow = true;
        addPart(boot, new THREE.Vector3(side * 0.14, -0.12, -0.06));

        const soleGlow = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.02, 12), this.thrusterGlowMat);
        soleGlow.position.set(0, -0.92, -0.02);
        addPart(soleGlow, new THREE.Vector3(side * 0.14, -0.12, -0.06));

        if (registerOnSuit) {
          this.exhaustCones.push(
            this.createExhaustCone(group, new THREE.Vector3(0, -0.93, -0.02), 0.14),
          );
        }
        break;
      }
    }

    if (registerOnSuit) {
      group.visible = false; // Starts stored until summoned
      this.components.set(id, group);
      this.assemblyRigs.set(id, { group, sockets: group, unfoldParts });
    }

    return group;
  }

  setComponentAttachedVisible(id: SuitComponentId, visible: boolean): void {
    const grp = this.components.get(id);
    if (grp) {
      grp.visible = visible;
    }
  }

  /**
   * 0 = locked shut on suit, 1 = clamshell armor plates unfolded mid-assembly.
   */
  setComponentAssemblyOpen(id: SuitComponentId, openAmount: number): void {
    const rig = this.assemblyRigs.get(id);
    if (!rig) return;
    const t = THREE.MathUtils.clamp(openAmount, 0, 1);
    for (const part of rig.unfoldParts) {
      part.mesh.position.copy(part.closedPos).addScaledVector(part.openOffset, t);
      part.mesh.rotation.set(
        part.closedRot.x + part.openRotOffset.x * t,
        part.closedRot.y + part.openRotOffset.y * t,
        part.closedRot.z + part.openRotOffset.z * t,
      );
    }
  }

  getSocketWorldPose(
    id: SuitComponentId,
    outPos: THREE.Vector3,
    outQuat: THREE.Quaternion,
  ): void {
    this.root.updateMatrixWorld(true);
    const grp = this.components.get(id);
    if (!grp) {
      outPos.copy(this.root.position);
      outQuat.copy(this.root.quaternion);
      return;
    }
    grp.getWorldPosition(outPos);
    grp.getWorldQuaternion(outQuat);
  }

  private createExhaustCone(
    parent: THREE.Object3D,
    pos: THREE.Vector3,
    radius: number,
  ): THREE.Mesh {
    const geo = new THREE.ConeGeometry(radius, 1.0, 12, 1, true);
    geo.translate(0, -0.5, 0);
    geo.rotateX(Math.PI);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x62e6ff,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const cone = new THREE.Mesh(geo, mat);
    cone.position.copy(pos);
    cone.rotation.x = Math.PI;
    parent.add(cone);
    return cone;
  }

  update(
    dt: number,
    position: THREE.Vector3,
    orientation: THREE.Quaternion,
    telemetry: FlightTelemetry,
    perspective: CameraPerspective,
    timeS: number,
  ): void {
    this.root.position.copy(position);
    this.root.quaternion.copy(orientation);

    const helmet = this.components.get('helmet');
    if (helmet) {
      helmet.visible = helmet.visible && perspective === 'third-person';
    }
    this.pilotHeadGroup.visible = perspective === 'third-person';

    const horizSpeed = telemetry.speedMs;
    const isMovingGround = telemetry.mode === 'ground' && horizSpeed > 0.6;
    if (isMovingGround) {
      this.walkPhase += dt * (4.5 + horizSpeed * 0.55);
    }

    let targetHeadX = 0;
    let targetLShoulderX = 0;
    let targetRShoulderX = 0;
    let targetLShoulderZ = 0.08;
    let targetRShoulderZ = -0.08;
    let targetLElbowX = -0.15;
    let targetRElbowX = -0.15;
    let targetLHipX = 0;
    let targetRHipX = 0;
    let targetLKneeX = 0;
    let targetRKneeX = 0;
    let torsoY = 1.02;

    if (telemetry.mode === 'ground') {
      if (isMovingGround) {
        const stride = Math.sin(this.walkPhase) * (horizSpeed > 10 ? 0.65 : 0.42);
        targetLHipX = stride;
        targetRHipX = -stride;
        targetLKneeX = Math.max(0, -Math.cos(this.walkPhase)) * 0.55;
        targetRKneeX = Math.max(0, Math.cos(this.walkPhase)) * 0.55;
        targetLShoulderX = -stride * 0.75;
        targetRShoulderX = stride * 0.75;
        targetLElbowX = -0.35;
        targetRElbowX = -0.35;
        torsoY = 1.0 + Math.abs(Math.sin(this.walkPhase * 2)) * 0.04;
      } else {
        torsoY = 1.02 + Math.sin(timeS * 2.1) * 0.012;
      }
      if (!telemetry.grounded) {
        targetLKneeX = 0.35;
        targetRKneeX = 0.25;
        targetLShoulderZ = 0.32;
        targetRShoulderZ = -0.32;
      }
    } else if (telemetry.mode === 'takeoff' || telemetry.mode === 'hover') {
      torsoY = 1.04 + Math.sin(timeS * 3.0) * 0.025;
      targetLShoulderZ = 0.24;
      targetRShoulderZ = -0.24;
      targetLShoulderX = 0.14;
      targetRShoulderX = 0.14;
      targetLElbowX = -0.22;
      targetRElbowX = -0.22;
      targetLHipX = -0.12;
      targetRHipX = 0.08;
      targetLKneeX = 0.28;
      targetRKneeX = 0.12;
    } else if (telemetry.mode === 'braking') {
      targetLShoulderZ = 0.85;
      targetRShoulderZ = -0.85;
      targetLShoulderX = -0.5;
      targetRShoulderX = -0.5;
      targetLHipX = -0.4;
      targetRHipX = -0.4;
      targetLKneeX = 0.55;
      targetRKneeX = 0.55;
      targetHeadX = -0.2;
    } else {
      const highFactor = THREE.MathUtils.clamp((telemetry.speedMs - 30) / 150, 0, 1);
      targetHeadX = 0.52 * highFactor;
      targetLShoulderX = 0.28 * highFactor;
      targetRShoulderX = 0.28 * highFactor;
      targetLShoulderZ = 0.14;
      targetRShoulderZ = -0.14;
      targetLElbowX = -0.05;
      targetRElbowX = -0.05;
      targetLHipX = 0.05;
      targetRHipX = 0.05;
      targetLKneeX = 0.06;
      targetRKneeX = 0.06;
    }

    const blend = 1 - Math.exp(-10 * dt);
    this.torsoPivot.position.y = THREE.MathUtils.lerp(this.torsoPivot.position.y, torsoY, blend);
    this.headPivot.rotation.x = THREE.MathUtils.lerp(this.headPivot.rotation.x, targetHeadX, blend);

    this.leftShoulderPivot.rotation.x = THREE.MathUtils.lerp(this.leftShoulderPivot.rotation.x, targetLShoulderX, blend);
    this.rightShoulderPivot.rotation.x = THREE.MathUtils.lerp(this.rightShoulderPivot.rotation.x, targetRShoulderX, blend);
    this.leftShoulderPivot.rotation.z = THREE.MathUtils.lerp(this.leftShoulderPivot.rotation.z, targetLShoulderZ, blend);
    this.rightShoulderPivot.rotation.z = THREE.MathUtils.lerp(this.rightShoulderPivot.rotation.z, targetRShoulderZ, blend);
    this.leftElbowPivot.rotation.x = THREE.MathUtils.lerp(this.leftElbowPivot.rotation.x, targetLElbowX, blend);
    this.rightElbowPivot.rotation.x = THREE.MathUtils.lerp(this.rightElbowPivot.rotation.x, targetRElbowX, blend);

    this.leftHipPivot.rotation.x = THREE.MathUtils.lerp(this.leftHipPivot.rotation.x, targetLHipX, blend);
    this.rightHipPivot.rotation.x = THREE.MathUtils.lerp(this.rightHipPivot.rotation.x, targetRHipX, blend);
    this.leftKneePivot.rotation.x = THREE.MathUtils.lerp(this.leftKneePivot.rotation.x, targetLKneeX, blend);
    this.rightKneePivot.rotation.x = THREE.MathUtils.lerp(this.rightKneePivot.rotation.x, targetRKneeX, blend);

    const thrustVisible = telemetry.mode !== 'ground';
    const flicker = 0.88 + Math.sin(timeS * 48) * 0.12;
    const plumeScale = thrustVisible ? (0.45 + telemetry.throttle * 1.9) * flicker : 0;
    const plumeOpacity = thrustVisible ? Math.min(0.85, 0.25 + telemetry.throttle * 0.6) : 0;

    for (const cone of this.exhaustCones) {
      cone.visible = thrustVisible;
      cone.scale.set(1, Math.max(0.05, plumeScale), 1);
      (cone.material as THREE.MeshBasicMaterial).opacity = plumeOpacity;
    }

    this.thrusterGlowMat.emissiveIntensity = thrustVisible ? 2.2 + telemetry.throttle * 3.8 : 0.4;
    this.coreGlowMat.emissiveIntensity = 2.4 + telemetry.throttle * 2.4;

    const shockOpacity = THREE.MathUtils.clamp((telemetry.mach - 0.92) * 2.5, 0, 0.38);
    (this.shockCone.material as THREE.MeshBasicMaterial).opacity = shockOpacity;
    this.shockCone.visible = shockOpacity > 0.01;
  }
}
