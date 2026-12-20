// ─────────────────────────────────────────────────────────────
// WebAudio 절차적 신스 — 외부 음원 0개. 모든 타격/합성/배율음은 코드로 합성한다.
// (설계서 §7 사운드 스펙과 1:1 대응)
// ─────────────────────────────────────────────────────────────
import type { Family } from '../game/types';
import { createRng } from '../game/rng';

type Timbre = { wave: OscillatorType; freq: number; decay: number; gain: number; noise: number; detune: number };

const TIMBRE: Record<Family, Timbre> = {
  blade: { wave: 'sawtooth', freq: 220, decay: 0.16, gain: 0.2, noise: 0.22, detune: 12 },
  arrow: { wave: 'triangle', freq: 520, decay: 0.1, gain: 0.15, noise: 0.08, detune: 4 },
  arcane: { wave: 'sine', freq: 660, decay: 0.34, gain: 0.16, noise: 0.04, detune: 22 },
  aegis: { wave: 'square', freq: 150, decay: 0.13, gain: 0.14, noise: 0.12, detune: 0 },
  dagger: { wave: 'square', freq: 880, decay: 0.07, gain: 0.11, noise: 0.05, detune: 30 },
  spirit: { wave: 'triangle', freq: 740, decay: 0.2, gain: 0.12, noise: 0.03, detune: 9 },
};

const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
const MUTE_KEY = 'dm.muted';

function readMuted(): boolean {
  try {
    return window.localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false; // 사파리 프라이빗 모드 등 저장소 차단 시 기본값
  }
}

export class Synth {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private lastHit = 0;
  /** 노이즈 버퍼·타격음 지터 전용 결정론 RNG */
  private rng = createRng(0xa0d10);
  /** 새로고침 뒤에도 음소거 설정을 유지한다 */
  muted = readMuted();

  /** 사용자 제스처(첫 클릭)에서 호출 */
  init() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -12;
    limiter.knee.value = 12;
    limiter.ratio.value = 8;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.18;
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0.0001 : 0.85;
    master.connect(limiter);
    limiter.connect(ctx.destination);

    const len = Math.floor(ctx.sampleRate * 0.4);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i += 1) data[i] = (this.rng.next() * 2 - 1) * Math.pow(1 - i / len, 2.2);
    this.noiseBuffer = buf;

    this.ctx = ctx;
    this.master = master;

    // 탭이 숨겨지면 오디오 엔진을 멈춰 배터리·백그라운드 소리를 막는다
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) void this.ctx.suspend();
      else void this.ctx.resume();
    });
  }

  private now() {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  private tone(
    opts: {
      wave: OscillatorType;
      freq: number;
      to?: number;
      dur: number;
      gain: number;
      delay?: number;
      detune?: number;
      filter?: number;
      q?: number;
    },
  ) {
    if (!this.ctx || !this.master || this.muted) return;
    const t0 = this.now() + (opts.delay ?? 0);
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = opts.wave;
    osc.frequency.setValueAtTime(opts.freq, t0);
    if (opts.to) osc.frequency.exponentialRampToValueAtTime(Math.max(30, opts.to), t0 + opts.dur);
    if (opts.detune) osc.detune.value = opts.detune;

    let node: AudioNode = osc;
    if (opts.filter) {
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(opts.filter, t0);
      f.Q.value = opts.q ?? 1;
      node.connect(f);
      node = f;
    }
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, opts.gain), t0 + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + opts.dur);
    node.connect(gain);
    gain.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + opts.dur + 0.02);
  }

  private noise(dur: number, gain: number, filter = 2600, delay = 0, q = 0.8) {
    if (!this.ctx || !this.master || !this.noiseBuffer || this.muted) return;
    const t0 = this.now() + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(filter, t0);
    f.frequency.exponentialRampToValueAtTime(Math.max(180, filter * 0.35), t0 + dur);
    f.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.master);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  }

  hit(family: Family, crit: boolean, intensity = 1) {
    if (!this.ctx || this.muted) return;
    const t = performance.now();
    if (t - this.lastHit < 32) return; // 과도한 동시 발음 제한
    this.lastHit = t;
    const tb = TIMBRE[family];
    const jitter = 1 + (this.rng.next() - 0.5) * 0.1;
    this.tone({
      wave: tb.wave,
      freq: tb.freq * jitter,
      to: tb.freq * (crit ? 0.35 : 0.7),
      dur: tb.decay * (crit ? 1.6 : 1),
      gain: tb.gain * (crit ? 1.5 : 1) * intensity,
      detune: tb.detune,
      filter: 5200,
    });
    this.noise(tb.decay * 0.9, tb.noise * intensity, family === 'blade' ? 3200 : 2000);
    if (crit) {
      this.tone({ wave: 'sine', freq: 1400, to: 520, dur: 0.22, gain: 0.14, delay: 0.01 });
      this.noise(0.18, 0.12, 6800, 0.01, 0.4);
    }
  }

  merge(tier: number) {
    const base = 220 * Math.pow(1.18, tier);
    [0, 4, 7, 12].forEach((semi, i) => {
      this.tone({
        wave: i % 2 === 0 ? 'triangle' : 'sine',
        freq: base * Math.pow(2, semi / 12),
        to: base * Math.pow(2, semi / 12) * 1.01,
        dur: 0.22,
        gain: 0.16 / (1 + i * 0.15),
        delay: i * 0.055,
        detune: 6,
      });
    });
    this.noise(0.3, 0.1, 5200, 0.02, 0.6);
  }

  overdrive() {
    [0, 7, 12, 16, 19, 24].forEach((semi, i) => {
      this.tone({
        wave: 'sawtooth',
        freq: 110 * Math.pow(2, semi / 12),
        dur: 0.5 + i * 0.05,
        gain: 0.12,
        delay: i * 0.07,
        filter: 3000,
        q: 4,
      });
    });
    this.noise(0.7, 0.18, 4200, 0.05, 0.5);
  }

  combo(chain: number) {
    const note = PENTA[Math.min(PENTA.length - 1, chain)] ?? 24;
    const freq = 330 * Math.pow(2, note / 12);
    this.tone({ wave: 'triangle', freq, dur: 0.18, gain: 0.13, detune: 4 });
    this.tone({ wave: 'sine', freq: freq * 2, dur: 0.12, gain: 0.06, delay: 0.03 });
  }

  coin() {
    this.tone({ wave: 'square', freq: 1180, dur: 0.05, gain: 0.07 });
    this.tone({ wave: 'square', freq: 1560, dur: 0.09, gain: 0.06, delay: 0.05 });
  }

  coreHit() {
    this.tone({ wave: 'sawtooth', freq: 92, to: 44, dur: 0.42, gain: 0.3, filter: 700, q: 6 });
    this.noise(0.3, 0.2, 900, 0, 0.4);
  }

  waveStart(isBoss: boolean) {
    const base = isBoss ? 82 : 130;
    this.tone({ wave: 'sawtooth', freq: base, to: base * 0.94, dur: 0.9, gain: 0.16, filter: 1200, q: 3 });
    this.tone({ wave: 'sawtooth', freq: base * 1.5, dur: 0.7, gain: 0.1, delay: 0.16, filter: 1800, q: 2 });
    if (isBoss) {
      this.tone({ wave: 'square', freq: 55, to: 38, dur: 1.4, gain: 0.22, filter: 380, q: 8 });
      this.noise(0.9, 0.14, 620, 0.05, 0.4);
    }
  }

  summon() {
    this.tone({ wave: 'triangle', freq: 420, to: 760, dur: 0.16, gain: 0.1 });
    this.noise(0.14, 0.06, 3600);
  }

  click() {
    this.tone({ wave: 'square', freq: 620, dur: 0.04, gain: 0.05 });
  }

  victory() {
    [0, 4, 7, 12, 16, 19, 24].forEach((semi, i) => {
      this.tone({
        wave: 'triangle',
        freq: 262 * Math.pow(2, semi / 12),
        dur: 0.5,
        gain: 0.14,
        delay: i * 0.11,
      });
    });
  }

  defeat() {
    [0, -3, -7, -12].forEach((semi, i) => {
      this.tone({
        wave: 'sawtooth',
        freq: 220 * Math.pow(2, semi / 12),
        dur: 0.6,
        gain: 0.18,
        delay: i * 0.16,
        filter: 900,
        q: 2,
      });
    });
  }

  setMuted(m: boolean) {
    this.muted = m;
    try {
      window.localStorage.setItem(MUTE_KEY, m ? '1' : '0');
    } catch {
      // 저장 실패해도 현재 세션 음소거는 그대로 동작
    }
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(m ? 0.0001 : 0.85, this.ctx.currentTime, 0.05);
    }
  }
}

export const synth = new Synth();
