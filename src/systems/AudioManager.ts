import type { EventBus } from '../core/EventBus';
import type { FlightTelemetry } from '../core/Types';

export class AudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private subOsc: OscillatorNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private volume = 0.6;
  private muted = false;

  constructor(bus: EventBus) {
    bus.on('takeoff', () => this.playImpulse(190, 62, 0.38, 0.25));
    bus.on('landing', ({ speedMs }) => {
      const amp = Math.min(0.45, 0.08 + speedMs * 0.012);
      this.playImpulse(95, 36, 0.24, amp);
    });
    bus.on('supersonic_enter', () => this.playSonicBoom());
    bus.on('component_locked', () => this.playMechanicalLock());
    bus.on('component_detached', () => this.playDetachHiss());
  }

  unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.setupGraph();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.muted ? 0 : this.volume * 0.45,
        this.ctx.currentTime,
        0.04,
      );
    }
  }

  setPaused(paused: boolean): void {
    this.muted = paused;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        paused ? 0 : this.volume * 0.45,
        this.ctx.currentTime,
        0.05,
      );
    }
  }

  update(telemetry: FlightTelemetry): void {
    if (
      !this.ctx ||
      !this.engineGain ||
      !this.engineOsc ||
      !this.subOsc ||
      !this.windGain ||
      !this.windFilter
    ) {
      return;
    }
    const now = this.ctx.currentTime;
    const isFlying = telemetry.mode !== 'ground';
    const speedNorm = Math.min(1, telemetry.speedMs / 160);
    const thrustAmt = isFlying ? 0.12 + telemetry.throttle * 0.55 + speedNorm * 0.35 : 0;

    this.engineGain.gain.setTargetAtTime(thrustAmt * 0.16, now, 0.08);
    this.engineOsc.frequency.setTargetAtTime(
      78 + speedNorm * 185 + telemetry.throttle * 55,
      now,
      0.08,
    );
    this.subOsc.frequency.setTargetAtTime(39 + speedNorm * 65, now, 0.08);

    const windAmp = Math.min(0.28, Math.pow(speedNorm, 1.35) * 0.28);
    this.windGain.gain.setTargetAtTime(windAmp, now, 0.08);
    this.windFilter.frequency.setTargetAtTime(240 + speedNorm * 2400, now, 0.08);
  }

  playClick(): void {
    this.playImpulse(880, 620, 0.05, 0.08);
  }

  playFlybyWhoosh(): void {
    this.playImpulse(240, 520, 0.22, 0.12);
  }

  playServoUnfold(): void {
    this.playImpulse(420, 680, 0.14, 0.1);
  }

  playMechanicalLock(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    // Two-stage hydraulic latch + heavy titanium snap
    this.playImpulse(520, 180, 0.09, 0.18);
    window.setTimeout(() => {
      this.playImpulse(1280, 290, 0.07, 0.2);
    }, 55);
  }

  playDetachHiss(): void {
    this.playImpulse(760, 220, 0.16, 0.14);
  }

  playRepulsorPulse(): void {
    this.playImpulse(980, 260, 0.12, 0.12);
  }

  private setupGraph(): void {
    if (!this.ctx) return;
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.volume * 0.45;
    this.masterGain.connect(this.ctx.destination);

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0;

    const engineFilter = this.ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 460;

    this.engineOsc = this.ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 82;

    this.subOsc = this.ctx.createOscillator();
    this.subOsc.type = 'triangle';
    this.subOsc.frequency.value = 41;

    this.engineOsc.connect(engineFilter);
    this.subOsc.connect(engineFilter);
    engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.masterGain);

    this.engineOsc.start();
    this.subOsc.start();

    const bufferSize = this.ctx.sampleRate * 2;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 320;
    this.windFilter.Q.value = 0.8;

    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0;

    noise.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.masterGain);
    noise.start();
  }

  private playImpulse(
    startHz: number,
    endHz: number,
    duration: number,
    gainPeak: number,
  ): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(startHz, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endHz), now + duration);

    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(gainPeak, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  private playSonicBoom(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    this.playImpulse(140, 28, 0.55, 0.45);
  }

  dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
