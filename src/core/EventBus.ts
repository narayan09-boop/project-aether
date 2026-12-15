import type {
  ComponentDeploymentState,
  DeploymentStyle,
  FlightTelemetry,
  LocomotionMode,
  QualityLevel,
  SuitCapabilities,
  SuitComponentId,
} from './Types';

export interface AetherEventMap {
  mode_changed: { prev: LocomotionMode; next: LocomotionMode };
  takeoff: { altitudeM: number };
  landing: { speedMs: number; surface: string };
  supersonic_enter: { mach: number };
  supersonic_exit: { mach: number };
  ai_telemetry: { level: 'info' | 'caution' | 'alert'; message: string };
  component_state: { id: SuitComponentId; state: ComponentDeploymentState };
  component_locked: { id: SuitComponentId };
  component_detached: { id: SuitComponentId };
  deployment_started: { style: DeploymentStyle; count: number };
  suit_capabilities: SuitCapabilities;
  quality_changed: { level: QualityLevel };
  telemetry: FlightTelemetry;
}

type Listener<T> = (payload: T) => void;

export class EventBus {
  private listeners = new Map<keyof AetherEventMap, Set<Listener<never>>>();

  on<K extends keyof AetherEventMap>(
    event: K,
    listener: Listener<AetherEventMap[K]>,
  ): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener as Listener<never>);
    return () => {
      set?.delete(listener as Listener<never>);
    };
  }

  emit<K extends keyof AetherEventMap>(event: K, payload: AetherEventMap[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of set) {
      (fn as Listener<AetherEventMap[K]>)(payload);
    }
  }
}
