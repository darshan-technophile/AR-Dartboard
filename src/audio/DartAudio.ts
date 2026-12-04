import * as xb from 'xrblocks';
import {HitZone} from '../types.ts';

/**
 * Procedural Web Audio synthesizer and multi-platform haptic feedback engine.
 * Supports WebXR controller hapticActuators as well as mobile navigator.vibrate.
 */
export class DartAudio {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  public muted = false;

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as {webkitAudioContext?: typeof AudioContext})
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => undefined);
    }
    if (!this.noiseBuffer && this.ctx) {
      const sampleRate = this.ctx.sampleRate;
      const length = Math.floor(sampleRate * 0.5);
      const buffer = this.ctx.createBuffer(1, length, sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buffer;
    }
    return this.ctx;
  }

  public unlock(): void {
    this.ensureContext();
  }

  /**
   * Triggers haptic pulse on XR controllers (if present) and mobile device vibration.
   */
  public triggerHaptic(
    intensity = 0.5,
    durationMs = 35,
    controller?: xb.Controller
  ): void {
    // 1. WebXR Gamepad Haptics
    const controllers = controller
      ? [controller]
      : (xb.core?.input?.controllers ?? []);
    for (const ctrl of controllers) {
      const gamepad = ctrl?.gamepad as
        | (Gamepad & {
            hapticActuators?: Array<{
              pulse?: (value: number, duration: number) => Promise<boolean>;
            }>;
            vibrationActuator?: {
              playEffect?: (
                type: string,
                params: {
                  duration: number;
                  strongMagnitude: number;
                  weakMagnitude: number;
                }
              ) => Promise<string>;
            };
          })
        | undefined;
      if (!gamepad) continue;

      const actuator = gamepad.hapticActuators?.[0];
      if (actuator?.pulse) {
        void actuator
          .pulse(Math.min(1, Math.max(0.05, intensity)), durationMs)
          .catch(() => undefined);
      } else if (gamepad.vibrationActuator?.playEffect) {
        void gamepad.vibrationActuator
          .playEffect('dual-rumble', {
            duration: durationMs,
            strongMagnitude: Math.min(1, intensity),
            weakMagnitude: Math.min(1, intensity * 0.7),
          })
          .catch(() => undefined);
      }
    }

    // 2. Mobile Browser Vibration API fallback
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(Math.max(8, Math.round(durationMs * intensity)));
      } catch {
        // Ignore on unsupported browsers
      }
    }
  }

  public playUiTick(controller?: xb.Controller): void {
    this.triggerHaptic(0.22, 16, controller);
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, now);
    osc.frequency.exponentialRampToValueAtTime(920, now + 0.035);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  public playChargePulse(progress: number, controller?: xb.Controller): void {
    this.triggerHaptic(0.15 + progress * 0.25, 14, controller);
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(240 + progress * 340, now);
    gain.gain.setValueAtTime(0.035, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  public playPlacementLock(controller?: xb.Controller): void {
    this.triggerHaptic(0.7, 55, controller);
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    // Solid wooden cabinet lock thud
    const thud = ctx.createOscillator();
    const thudGain = ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(160, now);
    thud.frequency.exponentialRampToValueAtTime(58, now + 0.09);
    thudGain.gain.setValueAtTime(0.26, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    thud.connect(thudGain);
    thudGain.connect(ctx.destination);
    thud.start(now);
    thud.stop(now + 0.12);

    // Bright mounting confirmation chime
    [523.25, 659.25, 783.99].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.045);
      gain.gain.setValueAtTime(0.001, now + idx * 0.045);
      gain.gain.linearRampToValueAtTime(0.1, now + idx * 0.045 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.045 + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.045);
      osc.stop(now + idx * 0.045 + 0.25);
    });
  }

  public playThrowWhoosh(power: number, controller?: xb.Controller): void {
    this.triggerHaptic(0.35 + power * 0.25, 28, controller);
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.6;
    const baseFreq = 650 + power * 650;
    filter.frequency.setValueAtTime(baseFreq, now);
    filter.frequency.exponentialRampToValueAtTime(baseFreq * 2.1, now + 0.07);
    filter.frequency.exponentialRampToValueAtTime(320, now + 0.18);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14 + power * 0.08, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.2);
  }

  public playBoardImpact(
    zone: HitZone,
    nearWire: boolean,
    controller?: xb.Controller
  ): void {
    const hapticStrength =
      zone === 'inner-bull'
        ? 0.95
        : zone === 'triple' || zone === 'outer-bull'
          ? 0.8
          : zone === 'double'
            ? 0.7
            : zone === 'miss'
              ? 0.2
              : 0.55;
    this.triggerHaptic(hapticStrength, zone === 'inner-bull' ? 75 : 42, controller);

    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;

    if (zone === 'miss') {
      // Soft distant clatter
      this.playSisalThump(ctx, now, 70, 0.08, 0.12);
      return;
    }

    if (zone === 'surround') {
      // Harder cabinet / rubber rim thud
      this.playSisalThump(ctx, now, 115, 0.22, 0.09);
      return;
    }

    // Authentic fibrous sisal bristle board thud
    this.playSisalThump(ctx, now, 138, 0.34, 0.085);

    if (nearWire) {
      this.playWirePing(ctx, now);
    }

    if (zone === 'inner-bull') {
      this.playRewardChime(ctx, now + 0.03, [587.33, 880, 1174.66], 0.13);
    } else if (zone === 'outer-bull') {
      this.playRewardChime(ctx, now + 0.03, [523.25, 783.99], 0.11);
    } else if (zone === 'triple') {
      this.playRewardChime(ctx, now + 0.03, [659.25, 987.77, 1318.51], 0.11);
    } else if (zone === 'double') {
      this.playRewardChime(ctx, now + 0.03, [587.33, 880], 0.09);
    }
  }

  public playDartClack(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1450, now);
    osc.frequency.exponentialRampToValueAtTime(620, now + 0.045);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  public playBust(): void {
    this.triggerHaptic(0.65, 90);
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [220, 165].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 600;
      osc.frequency.setValueAtTime(freq, now + idx * 0.13);
      gain.gain.setValueAtTime(0.1, now + idx * 0.13);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.13 + 0.18);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.13);
      osc.stop(now + idx * 0.13 + 0.2);
    });
  }

  public playRoundCelebration(): void {
    this.triggerHaptic(0.85, 85);
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.playRewardChime(ctx, now, [523.25, 659.25, 783.99, 1046.5], 0.12);
  }

  private playSisalThump(
    ctx: AudioContext,
    now: number,
    startFreq: number,
    volume: number,
    duration: number
  ): void {
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + duration);
    oscGain.gain.setValueAtTime(volume, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + duration + 0.02);
    osc.connect(oscGain);
    oscGain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.03);

    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(950, now);
      filter.frequency.exponentialRampToValueAtTime(220, now + 0.055);
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(volume * 0.85, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      src.connect(filter);
      filter.connect(nGain);
      nGain.connect(ctx.destination);
      src.start(now);
      src.stop(now + 0.07);
    }
  }

  private playWirePing(ctx: AudioContext, now: number): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(2150, now);
    osc.frequency.exponentialRampToValueAtTime(1780, now + 0.09);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  private playRewardChime(
    ctx: AudioContext,
    startTime: number,
    freqs: number[],
    volume: number
  ): void {
    freqs.forEach((freq, idx) => {
      const t = startTime + idx * 0.055;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(volume, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.3);
    });
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
    this.noiseBuffer = null;
  }
}
