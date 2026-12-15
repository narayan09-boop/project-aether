export type LocomotionMode =
  | 'ground'
  | 'takeoff'
  | 'hover'
  | 'flight'
  | 'supersonic'
  | 'braking';

export type CameraPerspective = 'third-person' | 'first-person';

export type QualityLevel = 'low' | 'medium' | 'high';

export type InputDevice = 'kbm' | 'gamepad';

export type SuitComponentId =
  | 'helmet'
  | 'chest'
  | 'propulsion'
  | 'shoulders'
  | 'leftArm'
  | 'rightArm'
  | 'leftGauntlet'
  | 'rightGauntlet'
  | 'leftLeg'
  | 'rightLeg'
  | 'auxEnergy';

export type ComponentDeploymentState =
  | 'stored'
  | 'inbound'
  | 'assembling'
  | 'attached'
  | 'detaching'
  | 'deployed'
  | 'autonomous'
  | 'returning';

export type DeploymentStyle =
  | 'full'
  | 'sequential'
  | 'emergency'
  | 'combat'
  | 'partial';

export interface SuitComponentStatus {
  id: SuitComponentId;
  label: string;
  shortLabel: string;
  hotkey: string;
  state: ComponentDeploymentState;
  integrity: number; // 0..100
  powerDraw: number;
}

export interface SuitCapabilities {
  canHover: boolean;
  canHighSpeedFlight: boolean;
  maxFlightSpeedMs: number;
  energyRegenMult: number;
  visorHudActive: boolean;
  leftRepulsorReady: boolean;
  rightRepulsorReady: boolean;
  attachedCount: number;
}

export interface FlightTelemetry {
  mode: LocomotionMode;
  speedMs: number;
  mach: number;
  altitudeM: number;
  verticalSpeedMs: number;
  headingDeg: number;
  pitchDeg: number;
  rollDeg: number;
  throttle: number; // 0..1
  energy: number; // 0..100
  integrity: number; // 0..100
  grounded: boolean;
  cameraPerspective: CameraPerspective;
  gForce: number;
}

export interface InputState {
  moveX: number; // -1 left, +1 right
  moveZ: number; // -1 back, +1 forward
  ascend: number; // 0..1
  descend: number; // 0..1
  lookDeltaX: number;
  lookDeltaY: number;
  sprint: boolean;
  boost: boolean;
  brake: boolean;
  toggleFlightPressed: boolean;
  jumpPressed: boolean;
  toggleCameraPressed: boolean;
  pausePressed: boolean;
  confirmPressed: boolean;
  backPressed: boolean;
  menuNavY: number; // -1 up, +1 down
  toggleSuitBayPressed: boolean;
  summonFullSuitPressed: boolean;
  stripSuitPressed: boolean;
  sendComponentPressed: boolean;
  recallAllPressed: boolean;
  autonomousTogglePressed: boolean;
  quickComponentIndex: number | null; // 0..10
  lastDevice: InputDevice;
}

export interface BuildingCollider {
  id: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  district: 'core' | 'commercial' | 'industrial' | 'residential' | 'bridge';
}

export interface GameSettings {
  sensitivity: number; // 0.3 .. 2.5
  volume: number; // 0 .. 1
  invertY: boolean;
  timeOfDay: number; // 0 .. 24 hours
}
