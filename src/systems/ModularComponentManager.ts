import type { EventBus } from '../core/EventBus';
import type {
  ComponentDeploymentState,
  SuitCapabilities,
  SuitComponentId,
  SuitComponentStatus,
} from '../core/Types';

export const COMPONENT_DEFS: Array<{
  id: SuitComponentId;
  label: string;
  shortLabel: string;
  hotkey: string;
  powerDraw: number;
}> = [
  { id: 'helmet', label: 'AERO-VISOR HELM', shortLabel: 'HELM', hotkey: '1', powerDraw: 6 },
  { id: 'chest', label: 'CORE CHASSIS', shortLabel: 'CHEST', hotkey: '2', powerDraw: 18 },
  { id: 'propulsion', label: 'VECTOR THRUST PACK', shortLabel: 'THRUST', hotkey: '3', powerDraw: 32 },
  { id: 'shoulders', label: 'PAULDRON PODS', shortLabel: 'SHLDR', hotkey: '4', powerDraw: 8 },
  { id: 'leftArm', label: 'L-BRACHIAL FRAME', shortLabel: 'L-ARM', hotkey: '5', powerDraw: 5 },
  { id: 'rightArm', label: 'R-BRACHIAL FRAME', shortLabel: 'R-ARM', hotkey: '6', powerDraw: 5 },
  { id: 'leftGauntlet', label: 'L-REPULSOR GAUNTLET', shortLabel: 'L-GNT', hotkey: '7', powerDraw: 9 },
  { id: 'rightGauntlet', label: 'R-REPULSOR GAUNTLET', shortLabel: 'R-GNT', hotkey: '8', powerDraw: 9 },
  { id: 'leftLeg', label: 'L-VECTOR GREAVE', shortLabel: 'L-LEG', hotkey: '9', powerDraw: 6 },
  { id: 'rightLeg', label: 'R-VECTOR GREAVE', shortLabel: 'R-LEG', hotkey: '0', powerDraw: 6 },
  { id: 'auxEnergy', label: 'AUX CAPACITOR CELLS', shortLabel: 'AUX', hotkey: '-', powerDraw: 12 },
];

export class ModularComponentManager {
  private statuses = new Map<SuitComponentId, SuitComponentStatus>();
  private bus: EventBus;

  constructor(bus: EventBus) {
    this.bus = bus;
    for (const def of COMPONENT_DEFS) {
      this.statuses.set(def.id, {
        id: def.id,
        label: def.label,
        shortLabel: def.shortLabel,
        hotkey: def.hotkey,
        state: 'stored',
        integrity: 100,
        powerDraw: def.powerDraw,
      });
    }
  }

  getAll(): SuitComponentStatus[] {
    return COMPONENT_DEFS.map((d) => {
      const s = this.statuses.get(d.id);
      if (!s) throw new Error(`Missing component ${d.id}`);
      return { ...s };
    });
  }

  getState(id: SuitComponentId): ComponentDeploymentState {
    return this.statuses.get(id)?.state ?? 'stored';
  }

  setState(id: SuitComponentId, state: ComponentDeploymentState): void {
    const item = this.statuses.get(id);
    if (!item || item.state === state) return;
    item.state = state;
    this.bus.emit('component_state', { id, state });
    this.bus.emit('suit_capabilities', this.getCapabilities());
  }

  getCapabilities(): SuitCapabilities {
    const attached = (id: SuitComponentId) => this.statuses.get(id)?.state === 'attached';
    const hasPropulsion = attached('propulsion');
    const hasBoots = attached('leftLeg') || attached('rightLeg');
    const hasBothBoots = attached('leftLeg') && attached('rightLeg');
    const hasAux = attached('auxEnergy');
    const hasHelm = attached('helmet');

    let attachedCount = 0;
    for (const s of this.statuses.values()) {
      if (s.state === 'attached') attachedCount++;
    }

    const canHover = hasPropulsion || hasBoots;
    const canHighSpeedFlight = hasPropulsion;
    const maxFlightSpeedMs = hasPropulsion
      ? hasBothBoots
        ? 380
        : 290
      : hasBothBoots
        ? 58
        : hasBoots
          ? 34
          : 0;

    return {
      canHover,
      canHighSpeedFlight,
      maxFlightSpeedMs,
      energyRegenMult: hasAux ? 1.45 : 1.0,
      visorHudActive: hasHelm,
      leftRepulsorReady: attached('leftGauntlet'),
      rightRepulsorReady: attached('rightGauntlet'),
      attachedCount,
    };
  }
}
