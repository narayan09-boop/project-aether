import type { EventBus } from '../core/EventBus';
import type {
  DeploymentStyle,
  FlightTelemetry,
  GameSettings,
  InputDevice,
  SuitCapabilities,
  SuitComponentId,
  SuitComponentStatus,
} from '../core/Types';

export type ScreenState = 'title' | 'playing' | 'paused' | 'suitBay';

export interface HUDCallbacks {
  onStart: () => void;
  onResume: () => void;
  onRestart: () => void;
  onSettingsChange: (next: GameSettings) => void;
  onCloseSuitBay: () => void;
  onDeployStyle: (style: DeploymentStyle) => void;
  onStripSuit: () => void;
  onRecallAll: () => void;
  onDeployGauntletsAuto: () => void;
  onSelectComponent: (id: SuitComponentId) => void;
  onComponentAction: (
    id: SuitComponentId,
    action: 'summon' | 'detach' | 'send' | 'autonomous' | 'recall',
  ) => void;
}

export class HUDManager {
  private root: HTMLElement;
  private hudLayer: HTMLElement;
  private visorFrame: HTMLElement;
  private titleOverlay: HTMLElement;
  private pauseOverlay: HTMLElement;
  private suitBayOverlay: HTMLElement;

  private elSpeed: HTMLElement;
  private elMach: HTMLElement;
  private elAlt: HTMLElement;
  private elVsi: HTMLElement;
  private elHeading: HTMLElement;
  private elMode: HTMLElement;
  private elEnergyBar: HTMLElement;
  private elIntegrityBar: HTMLElement;
  private elAiMsg: HTMLElement;
  private elControlsHint: HTMLElement;
  private elModulesStrip: HTMLElement;
  private elPauseControls: HTMLElement;
  private elSuitGrid: HTMLElement;
  private elSelectedLabel: HTMLElement;

  private pauseButtons: HTMLButtonElement[] = [];
  private pauseIndex = 0;
  private selectedId: SuitComponentId = 'helmet';
  private latestComponents: SuitComponentStatus[] = [];
  private callbacks: HUDCallbacks;

  constructor(
    root: HTMLElement,
    bus: EventBus,
    settings: GameSettings,
    callbacks: HUDCallbacks,
  ) {
    this.root = root;
    this.callbacks = callbacks;

    this.root.innerHTML = `
      <div class="hud-layer hidden" id="hud-layer">
        <div class="hud-visor-frame hidden" id="visor-frame"></div>
        <div class="hud-reticle"></div>

        <div class="hud-top">
          <div class="hud-panel">
            <div class="hud-row">
              <div>
                <div class="hud-label">Airspeed</div>
                <div class="hud-value"><span id="hud-speed">0</span> m/s</div>
              </div>
              <div>
                <div class="hud-label">Mach</div>
                <div class="hud-value" id="hud-mach">0.00</div>
              </div>
              <div>
                <div class="hud-label">Altitude</div>
                <div class="hud-value"><span id="hud-alt">0</span> m</div>
              </div>
              <div>
                <div class="hud-label">VSI</div>
                <div class="hud-value"><span id="hud-vsi">0</span> m/s</div>
              </div>
              <div>
                <div class="hud-label">HDG</div>
                <div class="hud-value"><span id="hud-hdg">000</span>°</div>
              </div>
            </div>
          </div>

          <div class="hud-panel" style="text-align:right">
            <div class="hud-mode-badge" id="hud-mode">GROUND</div>
            <div class="modules-strip" id="modules-strip"></div>
          </div>
        </div>

        <div class="hud-bottom">
          <div class="hud-panel">
            <div class="bar-wrap">
              <div class="hud-label">Arc Reserve</div>
              <div class="bar-track"><div class="bar-fill" id="bar-energy" style="width:100%"></div></div>
            </div>
            <div class="bar-wrap">
              <div class="hud-label">Chassis Integrity</div>
              <div class="bar-track"><div class="bar-fill integrity" id="bar-integrity" style="width:100%"></div></div>
            </div>
          </div>

          <div class="hud-panel ai-feed">
            <div class="ai-feed-title">A.E.T.H.E.R. ONBOARD TELEMETRY</div>
            <div id="ai-msg">Standing by in flight undersuit. Press G for Full Suit, 1 for Helmet, or TAB for Suit Bay.</div>
          </div>

          <div class="hud-panel controls-hint" id="controls-hint"></div>
        </div>
      </div>

      <div class="overlay" id="title-overlay">
        <div class="menu-card">
          <div class="menu-kicker">Project Aether // Modular Exosuit Build</div>
          <h1 class="menu-title">PROJECT AETHER</h1>
          <p class="menu-subtitle">
            Summon your MK-I exosuit from the staging pod — piece by piece (1: Helmet, 3: Thrust Pack) or full-suit convergence (G) — deploy autonomous gauntlet drones, and fly across Metro Bay.
          </p>
          <div class="menu-buttons">
            <button class="menu-btn selected" id="btn-launch">Launch Simulation (Enter / Space)</button>
          </div>
          <div class="controls-list">
            G: Full Suit &nbsp;|&nbsp; 1-0/-: Summon Module &nbsp;|&nbsp; TAB/M: Modular Suit Bay<br />
            T: Send Module to Reticle &nbsp;|&nbsp; B: Autonomous Drone &nbsp;|&nbsp; R: Recall All &nbsp;|&nbsp; H: Strip Suit<br />
            WASD: Move/Thrust &nbsp;|&nbsp; F: Flight &nbsp;|&nbsp; Space/Ctrl: Ascend/Descend &nbsp;|&nbsp; Shift: Boost &nbsp;|&nbsp; V: Visor
          </div>
        </div>
      </div>

      <div class="overlay hidden" id="pause-overlay">
        <div class="menu-card">
          <div class="menu-kicker">Suit Systems Paused</div>
          <h2 class="menu-title" style="font-size:24px;">AETHER PAUSE MENU</h2>
          <div class="menu-buttons">
            <button class="menu-btn selected" id="btn-resume">Resume</button>
            <button class="menu-btn" id="btn-restart">Restart at Metro Plaza</button>
            <button class="menu-btn" id="btn-toggle-controls">Controls Reference</button>
          </div>

          <div class="controls-list hidden" id="pause-controls">
            Modular Suit: G Full Suit, H Strip Suit, TAB/M Suit Bay, 1-9/0/- Quick Module, T Send to Crosshair, B Autonomous Drone, R Recall All.<br />
            Flight: WASD move/thrust, Mouse look/steer, F flight, Space/E ascend, Ctrl/Q descend, Shift boost, X/C airbrake, V visor.
          </div>

          <div class="settings-grid">
            <label class="setting-row">
              <span>Look Sensitivity</span>
              <input type="range" id="set-sens" min="0.4" max="2.2" step="0.1" value="${settings.sensitivity}" />
            </label>
            <label class="setting-row">
              <span>Audio Volume</span>
              <input type="range" id="set-vol" min="0" max="1" step="0.05" value="${settings.volume}" />
            </label>
            <label class="setting-row">
              <span>Time of Day (Solar Arc)</span>
              <input type="range" id="set-time" min="0" max="23.5" step="0.5" value="${settings.timeOfDay}" />
            </label>
          </div>
        </div>
      </div>

      <div class="overlay hidden" id="suit-bay-overlay">
        <div class="suit-bay-card">
          <div class="suit-bay-header">
            <div>
              <div class="menu-kicker">Aether MK-I // Individual Module Matrix</div>
              <h2 class="menu-title" style="font-size:22px;margin:2px 0 0;">MODULAR SUIT BAY</h2>
            </div>
            <button class="suit-btn" id="btn-close-bay">Close (TAB)</button>
          </div>

          <div class="suit-styles-row">
            <button class="suit-btn" data-style="full">Full Suit (G)</button>
            <button class="suit-btn" data-style="sequential">Sequential</button>
            <button class="suit-btn" data-style="emergency">Emergency</button>
            <button class="suit-btn" data-style="combat">Combat</button>
            <button class="suit-btn" id="btn-auto-gauntlets">Drone Gauntlets (B)</button>
            <button class="suit-btn" id="btn-recall-all">Recall All (R)</button>
            <button class="suit-btn" id="btn-strip-all">Strip Suit (H)</button>
          </div>

          <div class="suit-grid" id="suit-grid"></div>

          <div class="suit-actions-bar">
            <div class="hud-label" id="suit-selected-label">SELECTED: AERO-VISOR HELM</div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button class="suit-btn" data-act="summon">Summon</button>
              <button class="suit-btn" data-act="detach">Remove</button>
              <button class="suit-btn" data-act="send">Send to Crosshair (T)</button>
              <button class="suit-btn" data-act="autonomous">Autonomous (B)</button>
              <button class="suit-btn" data-act="recall">Recall</button>
            </div>
          </div>
        </div>
      </div>
    `;

    this.hudLayer = this.mustGet('hud-layer');
    this.visorFrame = this.mustGet('visor-frame');
    this.titleOverlay = this.mustGet('title-overlay');
    this.pauseOverlay = this.mustGet('pause-overlay');
    this.suitBayOverlay = this.mustGet('suit-bay-overlay');

    this.elSpeed = this.mustGet('hud-speed');
    this.elMach = this.mustGet('hud-mach');
    this.elAlt = this.mustGet('hud-alt');
    this.elVsi = this.mustGet('hud-vsi');
    this.elHeading = this.mustGet('hud-hdg');
    this.elMode = this.mustGet('hud-mode');
    this.elEnergyBar = this.mustGet('bar-energy');
    this.elIntegrityBar = this.mustGet('bar-integrity');
    this.elAiMsg = this.mustGet('ai-msg');
    this.elControlsHint = this.mustGet('controls-hint');
    this.elModulesStrip = this.mustGet('modules-strip');
    this.elPauseControls = this.mustGet('pause-controls');
    this.elSuitGrid = this.mustGet('suit-grid');
    this.elSelectedLabel = this.mustGet('suit-selected-label');

    const btnLaunch = this.mustGet<HTMLButtonElement>('btn-launch');
    const btnResume = this.mustGet<HTMLButtonElement>('btn-resume');
    const btnRestart = this.mustGet<HTMLButtonElement>('btn-restart');
    const btnControls = this.mustGet<HTMLButtonElement>('btn-toggle-controls');
    this.pauseButtons = [btnResume, btnRestart, btnControls];

    btnLaunch.addEventListener('click', callbacks.onStart);
    btnResume.addEventListener('click', callbacks.onResume);
    btnRestart.addEventListener('click', callbacks.onRestart);
    btnControls.addEventListener('click', () => {
      this.elPauseControls.classList.toggle('hidden');
    });

    this.mustGet('btn-close-bay').addEventListener('click', callbacks.onCloseSuitBay);
    this.mustGet('btn-auto-gauntlets').addEventListener('click', callbacks.onDeployGauntletsAuto);
    this.mustGet('btn-recall-all').addEventListener('click', callbacks.onRecallAll);
    this.mustGet('btn-strip-all').addEventListener('click', callbacks.onStripSuit);

    this.suitBayOverlay.querySelectorAll<HTMLButtonElement>('[data-style]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const style = btn.dataset.style as DeploymentStyle | undefined;
        if (style) callbacks.onDeployStyle(style);
      });
    });

    this.suitBayOverlay.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.act as
          | 'summon'
          | 'detach'
          | 'send'
          | 'autonomous'
          | 'recall'
          | undefined;
        if (act) callbacks.onComponentAction(this.selectedId, act);
      });
    });

    const sensInput = this.mustGet<HTMLInputElement>('set-sens');
    const volInput = this.mustGet<HTMLInputElement>('set-vol');
    const timeInput = this.mustGet<HTMLInputElement>('set-time');

    const emitSettings = () => {
      callbacks.onSettingsChange({
        ...settings,
        sensitivity: Number(sensInput.value),
        volume: Number(volInput.value),
        timeOfDay: Number(timeInput.value),
      });
    };

    sensInput.addEventListener('input', emitSettings);
    volInput.addEventListener('input', emitSettings);
    timeInput.addEventListener('input', emitSettings);

    bus.on('ai_telemetry', ({ message }) => {
      this.elAiMsg.textContent = message;
    });

    this.updateHint('kbm');
  }

  setScreen(screen: ScreenState): void {
    this.hudLayer.classList.toggle('hidden', screen !== 'playing');
    this.titleOverlay.classList.toggle('hidden', screen !== 'title');
    this.pauseOverlay.classList.toggle('hidden', screen !== 'paused');
    this.suitBayOverlay.classList.toggle('hidden', screen !== 'suitBay');
    if (screen === 'paused') {
      this.pauseIndex = 0;
      this.highlightPauseBtn();
    }
  }

  setSelectedComponent(id: SuitComponentId): void {
    this.selectedId = id;
    this.renderComponents();
  }

  getSelectedComponent(): SuitComponentId {
    return this.selectedId;
  }

  navigatePause(delta: number): void {
    if (delta === 0) return;
    this.pauseIndex =
      (this.pauseIndex + delta + this.pauseButtons.length) % this.pauseButtons.length;
    this.highlightPauseBtn();
  }

  activateSelectedPause(): void {
    this.pauseButtons[this.pauseIndex]?.click();
  }

  private highlightPauseBtn(): void {
    this.pauseButtons.forEach((btn, i) => {
      btn.classList.toggle('selected', i === this.pauseIndex);
    });
  }

  setComponents(list: SuitComponentStatus[]): void {
    this.latestComponents = list;
    this.renderComponents();
  }

  private renderComponents(): void {
    const list = this.latestComponents;
    this.elModulesStrip.innerHTML = list
      .map((c) => {
        const cls =
          c.state === 'attached'
            ? 'attached'
            : c.state === 'stored'
              ? ''
              : 'active';
        const sel = c.id === this.selectedId ? 'selected' : '';
        return `<span class="mod-pip ${cls} ${sel}">${c.hotkey}:${c.shortLabel}</span>`;
      })
      .join('');

    const selected = list.find((c) => c.id === this.selectedId);
    if (selected) {
      this.elSelectedLabel.textContent = `SELECTED: ${selected.label} (${selected.state.toUpperCase()})`;
    }

    this.elSuitGrid.innerHTML = list
      .map((c) => {
        const sel = c.id === this.selectedId ? 'selected' : '';
        const stCls =
          c.state === 'attached'
            ? 'attached'
            : c.state === 'deployed' || c.state === 'autonomous'
              ? c.state
              : '';
        return `
          <div class="suit-mod-card ${sel}" data-mod="${c.id}">
            <div class="suit-mod-top">
              <strong>[${c.hotkey}] ${c.label}</strong>
              <span class="suit-mod-state ${stCls}">${c.state.toUpperCase()}</span>
            </div>
            <div class="hud-label">INT ${c.integrity}% &nbsp;|&nbsp; DRAW ${c.powerDraw}W</div>
          </div>
        `;
      })
      .join('');

    this.elSuitGrid.querySelectorAll<HTMLElement>('[data-mod]').forEach((card) => {
      card.addEventListener('click', () => {
        const id = card.dataset.mod as SuitComponentId | undefined;
        if (id) {
          this.setSelectedComponent(id);
          this.callbacks.onSelectComponent(id);
        }
      });
    });
  }

  update(
    telemetry: FlightTelemetry,
    device: InputDevice,
    capabilities: SuitCapabilities,
  ): void {
    this.elSpeed.textContent = Math.round(telemetry.speedMs).toString();
    this.elMach.textContent = telemetry.mach.toFixed(2);
    this.elAlt.textContent = Math.round(telemetry.altitudeM).toString();
    const vsi = Math.round(telemetry.verticalSpeedMs);
    this.elVsi.textContent = vsi > 0 ? `+${vsi}` : `${vsi}`;
    this.elHeading.textContent = Math.round(telemetry.headingDeg)
      .toString()
      .padStart(3, '0');
    this.elMode.textContent = telemetry.mode.toUpperCase();
    this.elEnergyBar.style.width = `${telemetry.energy.toFixed(0)}%`;
    this.elIntegrityBar.style.width = `${telemetry.integrity.toFixed(0)}%`;

    this.visorFrame.classList.toggle(
      'hidden',
      !(telemetry.cameraPerspective === 'first-person' && capabilities.visorHudActive),
    );
    this.updateHint(device);
  }

  private updateHint(device: InputDevice): void {
    if (device === 'gamepad') {
      this.elControlsHint.innerHTML =
        'TOP: Flight &nbsp;|&nbsp; SELECT: Suit Bay &nbsp;|&nbsp; D-PAD R/L: Full Suit / Recall<br />RT/LT: Ascend/Descend &nbsp;|&nbsp; RB/LB: Boost/Brake &nbsp;|&nbsp; START: Pause';
    } else {
      this.elControlsHint.innerHTML =
        'G: Full Suit &nbsp;|&nbsp; 1-0/-: Module &nbsp;|&nbsp; TAB: Suit Bay &nbsp;|&nbsp; T: Send &nbsp;|&nbsp; B: Drone &nbsp;|&nbsp; R: Recall<br />F: Flight &nbsp;|&nbsp; SPACE/CTRL: Ascend/Descend &nbsp;|&nbsp; SHIFT: Boost &nbsp;|&nbsp; V: Visor &nbsp;|&nbsp; ESC: Pause';
    }
  }

  private mustGet<T extends HTMLElement = HTMLElement>(id: string): T {
    const el = this.root.querySelector<T>(`#${id}`);
    if (!el) throw new Error(`Missing HUD element #${id}`);
    return el;
  }
}
