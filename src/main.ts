import * as THREE from 'three';
import { EventBus } from './core/EventBus';
import type { GameSettings, QualityLevel, SuitComponentId } from './core/Types';
import { AudioManager } from './systems/AudioManager';
import { CameraManager } from './systems/CameraManager';
import { EnvironmentManager } from './systems/EnvironmentManager';
import { FlightController } from './systems/FlightController';
import { HUDManager, type ScreenState } from './systems/HUDManager';
import { InputManager } from './systems/InputManager';
import {
  COMPONENT_DEFS,
  ModularComponentManager,
} from './systems/ModularComponentManager';
import { PhysicsSystem } from './systems/PhysicsSystem';
import { SuitDeploymentSystem } from './systems/SuitDeploymentSystem';
import { SuitManager } from './systems/SuitManager';

interface PatchGlobal {
  quality?: QualityLevel;
  addEventListener?: (type: string, fn: () => void) => void;
}

const SETTINGS_KEY = 'aether:settings:v1';

function loadSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<GameSettings>;
      return {
        sensitivity: parsed.sensitivity ?? 1.0,
        volume: parsed.volume ?? 0.6,
        invertY: parsed.invertY ?? false,
        timeOfDay: parsed.timeOfDay ?? 13.5,
      };
    }
  } catch {
    // Ignore storage errors
  }
  return { sensitivity: 1.0, volume: 0.6, invertY: false, timeOfDay: 13.5 };
}

function saveSettings(settings: GameSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage errors
  }
}

class AetherGame {
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private bus = new EventBus();
  private physics = new PhysicsSystem();
  private environment: EnvironmentManager;
  private suit = new SuitManager();
  private modularComponents = new ModularComponentManager(this.bus);
  private deployment: SuitDeploymentSystem;
  private flight: FlightController;
  private cameraMgr: CameraManager;
  private input: InputManager;
  private audio: AudioManager;
  private hud: HUDManager;

  private settings: GameSettings = loadSettings();
  private screen: ScreenState = 'title';
  private lastTime = performance.now();
  private simAccumulator = 0;
  private elapsedS = 0;
  private wasLocked = false;
  private quality: QualityLevel = 'high';

  constructor() {
    this.canvas = document.getElementById('aether-canvas') as HTMLCanvasElement;
    const uiRoot = document.getElementById('ui-root') as HTMLElement;

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.scene = new THREE.Scene();
    this.environment = new EnvironmentManager(this.scene, this.renderer);
    this.physics.setColliders(this.environment.colliders);

    this.scene.add(this.suit.root);
    this.audio = new AudioManager(this.bus);
    this.audio.setVolume(this.settings.volume);

    this.deployment = new SuitDeploymentSystem(
      this.scene,
      this.bus,
      this.suit,
      this.modularComponents,
      this.audio,
    );
    this.flight = new FlightController(this.bus, this.physics);
    this.cameraMgr = new CameraManager(window.innerWidth / window.innerHeight);

    this.input = new InputManager(this.canvas, () => {
      this.audio.unlock();
    });

    this.hud = new HUDManager(uiRoot, this.bus, this.settings, {
      onStart: () => this.startGame(),
      onResume: () => this.resumeGame(),
      onRestart: () => this.restartGame(),
      onSettingsChange: (next) => {
        this.settings = next;
        this.audio.setVolume(next.volume);
        saveSettings(next);
      },
      onCloseSuitBay: () => this.closeSuitBay(),
      onDeployStyle: (style) => {
        this.audio.playClick();
        this.deployment.summonSuit(style);
      },
      onStripSuit: () => {
        this.audio.playClick();
        this.deployment.stripAll();
      },
      onRecallAll: () => {
        this.audio.playClick();
        this.deployment.recallAll();
      },
      onDeployGauntletsAuto: () => {
        this.audio.playClick();
        this.deployment.deployGauntletsAutonomous();
      },
      onSelectComponent: () => {
        this.audio.playClick();
      },
      onComponentAction: (id, action) => this.handleComponentAction(id, action),
    });

    this.bus.on('component_state', () => {
      this.hud.setComponents(this.modularComponents.getAll());
    });
    this.hud.setComponents(this.modularComponents.getAll());
    this.hud.setScreen('title');

    this.setupQualityHandling();
    this.resize();
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('blur', () => {
      if (this.screen === 'playing') {
        this.pauseGame();
      }
    });
    this.canvas.addEventListener('click', () => {
      this.audio.unlock();
      if (this.screen === 'playing') {
        void this.input.requestPointerLock();
      }
    });

    requestAnimationFrame((t) => this.loop(t));
  }

  private handleComponentAction(
    id: SuitComponentId,
    action: 'summon' | 'detach' | 'send' | 'autonomous' | 'recall',
  ): void {
    this.audio.playClick();
    if (action === 'summon') {
      this.deployment.summonComponent(id);
    } else if (action === 'detach') {
      this.deployment.detachToStore(id);
    } else if (action === 'send') {
      const lookDir = new THREE.Vector3(0, 0, -1).applyQuaternion(
        this.cameraMgr.camera.quaternion,
      );
      const hit = this.physics.raycastWorld(
        this.cameraMgr.camera.position,
        lookDir,
        180,
      );
      this.deployment.sendToLocation(id, hit.point, hit.hitLabel);
    } else if (action === 'autonomous') {
      this.deployment.toggleAutonomous(id);
    } else if (action === 'recall') {
      this.deployment.recallComponent(id);
    }
  }

  private setupQualityHandling(): void {
    const patchObj = (window as unknown as { patch?: PatchGlobal }).patch;
    const apply = (lvl: QualityLevel) => {
      this.quality = lvl;
      const cap = lvl === 'low' ? 1 : lvl === 'medium' ? 1.25 : 2;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap));
      this.renderer.shadowMap.enabled = lvl !== 'low';
      this.environment.applyQuality(lvl);
      this.bus.emit('quality_changed', { level: lvl });
    };

    apply(patchObj?.quality ?? 'high');
    patchObj?.addEventListener?.('qualitychange', () => {
      if (patchObj.quality) apply(patchObj.quality);
    });
  }

  private resize(): void {
    const cap = this.quality === 'low' ? 1 : this.quality === 'medium' ? 1.25 : 2;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.cameraMgr.setAspect(window.innerWidth / window.innerHeight);
  }

  private startGame(): void {
    this.audio.unlock();
    this.audio.playClick();
    this.screen = 'playing';
    this.hud.setScreen('playing');
    this.audio.setPaused(false);
    this.input.clearHeld();
    void this.input.requestPointerLock();
  }

  private pauseGame(): void {
    if (this.screen !== 'playing' && this.screen !== 'suitBay') return;
    this.screen = 'paused';
    this.hud.setScreen('paused');
    this.audio.setPaused(true);
    this.input.clearHeld();
    this.input.exitPointerLock();
  }

  private openSuitBay(): void {
    if (this.screen !== 'playing') return;
    this.screen = 'suitBay';
    this.hud.setScreen('suitBay');
    this.input.clearHeld();
    this.input.exitPointerLock();
  }

  private closeSuitBay(): void {
    if (this.screen !== 'suitBay') return;
    this.screen = 'playing';
    this.hud.setScreen('playing');
    this.input.clearHeld();
    void this.input.requestPointerLock();
  }

  private resumeGame(): void {
    this.audio.unlock();
    this.audio.playClick();
    this.screen = 'playing';
    this.hud.setScreen('playing');
    this.audio.setPaused(false);
    this.input.clearHeld();
    void this.input.requestPointerLock();
  }

  private restartGame(): void {
    this.audio.playClick();
    this.flight.reset();
    this.cameraMgr.reset();
    this.deployment.resetAll();
    this.resumeGame();
  }

  private loop(now: number): void {
    const rawDt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.elapsedS += rawDt;

    const input = this.input.poll(rawDt, this.settings.sensitivity, this.settings.invertY);

    const locked = this.input.isPointerLocked();
    if (this.wasLocked && !locked && this.screen === 'playing') {
      this.pauseGame();
    }
    this.wasLocked = locked;

    if (this.screen === 'title') {
      this.environment.update(rawDt, new THREE.Vector3(0, 0, 0), this.settings.timeOfDay, this.elapsedS);
      this.cameraMgr.updateTitleFlyby(this.elapsedS);
      if (input.confirmPressed) {
        this.startGame();
      }
      this.renderer.render(this.scene, this.cameraMgr.camera);
      requestAnimationFrame((t) => this.loop(t));
      return;
    }

    if (this.screen === 'suitBay') {
      this.deployment.update(rawDt, this.flight.position, this.elapsedS);
      this.environment.update(rawDt, this.flight.position, this.settings.timeOfDay, this.elapsedS);
      if (input.toggleSuitBayPressed || input.backPressed) {
        this.closeSuitBay();
      }
      this.renderer.render(this.scene, this.cameraMgr.camera);
      requestAnimationFrame((t) => this.loop(t));
      return;
    }

    if (this.screen === 'paused') {
      if (input.pausePressed || input.backPressed) {
        this.resumeGame();
      } else {
        if (input.menuNavY !== 0) this.hud.navigatePause(Math.sign(input.menuNavY));
        if (input.confirmPressed) this.hud.activateSelectedPause();
      }
      this.renderer.render(this.scene, this.cameraMgr.camera);
      requestAnimationFrame((t) => this.loop(t));
      return;
    }

    if (input.pausePressed) {
      this.pauseGame();
      this.renderer.render(this.scene, this.cameraMgr.camera);
      requestAnimationFrame((t) => this.loop(t));
      return;
    }

    if (input.toggleSuitBayPressed) {
      this.openSuitBay();
      this.renderer.render(this.scene, this.cameraMgr.camera);
      requestAnimationFrame((t) => this.loop(t));
      return;
    }

    // Modular suit quick controls during active play
    if (input.summonFullSuitPressed) {
      const style = this.flight.getMode() === 'ground' ? 'sequential' : 'emergency';
      this.deployment.summonSuit(style);
    }
    if (input.stripSuitPressed) {
      this.deployment.stripAll();
    }
    if (input.recallAllPressed) {
      this.deployment.recallAll();
    }
    if (input.autonomousTogglePressed) {
      this.deployment.deployGauntletsAutonomous();
    }
    if (input.sendComponentPressed) {
      this.handleComponentAction(this.hud.getSelectedComponent(), 'send');
    }
    if (input.quickComponentIndex !== null) {
      const def = COMPONENT_DEFS[input.quickComponentIndex];
      if (def) {
        this.hud.setSelectedComponent(def.id);
        const state = this.modularComponents.getState(def.id);
        if (state === 'stored') {
          this.deployment.summonComponent(def.id, this.flight.getMode() !== 'ground');
        } else if (state === 'deployed' || state === 'autonomous') {
          this.deployment.recallComponent(def.id);
        } else if (state === 'attached') {
          this.bus.emit('ai_telemetry', {
            level: 'info',
            message: `${def.label} selected. Press T to dispatch, B for drone, or TAB for Suit Bay.`,
          });
        }
      }
    }

    const capabilities = this.modularComponents.getCapabilities();

    if (input.toggleCameraPressed) {
      const nextPerspective = this.cameraMgr.togglePerspective();
      this.bus.emit('ai_telemetry', {
        level: 'info',
        message:
          nextPerspective === 'first-person'
            ? capabilities.visorHudActive
              ? 'Helmet visor HUD engaged.'
              : 'First-person view active (Aero-Visor Helm unequipped).'
            : 'External tactical chase cam active.',
      });
    }

    const FIXED_STEP = 1 / 120;
    this.simAccumulator = Math.min(this.simAccumulator + rawDt, 0.1);

    let latestTelemetry = null;
    while (this.simAccumulator >= FIXED_STEP) {
      latestTelemetry = this.flight.update(
        FIXED_STEP,
        input,
        this.cameraMgr.getYaw(),
        this.cameraMgr.getPitch(),
        this.cameraMgr.getPerspective(),
        capabilities,
      );
      this.simAccumulator -= FIXED_STEP;
    }

    if (!latestTelemetry) {
      latestTelemetry = this.flight.update(
        rawDt,
        input,
        this.cameraMgr.getYaw(),
        this.cameraMgr.getPitch(),
        this.cameraMgr.getPerspective(),
        capabilities,
      );
    }

    this.suit.update(
      rawDt,
      this.flight.position,
      this.flight.orientation,
      latestTelemetry,
      this.cameraMgr.getPerspective(),
      this.elapsedS,
    );

    this.deployment.update(rawDt, this.flight.position, this.elapsedS);

    this.cameraMgr.update(
      rawDt,
      input,
      this.flight.position,
      this.flight.orientation,
      latestTelemetry,
      this.physics,
    );

    this.environment.update(
      rawDt,
      this.flight.position,
      this.settings.timeOfDay,
      this.elapsedS,
    );

    this.audio.update(latestTelemetry);
    this.hud.update(latestTelemetry, input.lastDevice, capabilities);

    this.renderer.render(this.scene, this.cameraMgr.camera);
    requestAnimationFrame((t) => this.loop(t));
  }
}

new AetherGame();
