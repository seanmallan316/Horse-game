import type { Surface } from '../core/types';

/**
 * Fully synthesized ambience: wind (filtered noise with gusts), birdsong chirps,
 * hoofbeats whose timbre depends on the surface. Starts on the first user gesture.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private noise: AudioBuffer | null = null;
  private volume = 0.7;
  private muted = false;
  private birdTimer = 2;
  private gustTimer = 0;
  private gustTarget = 0.5;
  /** current gust level 0..1, also drives vegetation sway */
  wind = 0.5;
  private hoofBudget = 0;
  private rainGain: GainNode | null = null;
  private rainLevel = 0;
  private patterTimer = 0;
  daylight = 1;

  get started(): boolean {
    return !!this.ctx;
  }

  start(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
    } catch {
      return;
    }
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;
    this.master.connect(ctx.destination);

    // shared 2 s white noise buffer
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    let b = 0;
    for (let i = 0; i < len; i++) {
      // slightly pinked noise
      const w = Math.random() * 2 - 1;
      b = 0.97 * b + 0.03 * w;
      d[i] = w * 0.5 + b * 3;
    }

    // wind bed
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 420;
    this.windFilter.Q.value = 0.6;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1400;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0.05;
    src.connect(this.windFilter).connect(lp).connect(this.windGain).connect(this.master);
    src.start();

    // rain bed: brighter filtered noise, silent until it rains
    const rsrc = ctx.createBufferSource();
    rsrc.buffer = this.noise;
    rsrc.loop = true;
    rsrc.playbackRate.value = 1.3;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 900;
    const rl = ctx.createBiquadFilter();
    rl.type = 'lowpass';
    rl.frequency.value = 6500;
    this.rainGain = ctx.createGain();
    this.rainGain.gain.value = 0;
    rsrc.connect(hp).connect(rl).connect(this.rainGain).connect(this.master);
    rsrc.start();
  }

  setVolume(v: number): void {
    this.volume = v;
    this.applyGain();
  }

  setMuted(m: boolean): void {
    this.muted = m;
    this.applyGain();
  }

  private applyGain(): void {
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.05);
  }

  /** dt real seconds. Updates gusts and schedules bird calls. */
  update(dt: number, simRunning: boolean): void {
    // gusts are computed even without audio so trees can sway
    this.gustTimer -= dt;
    if (this.gustTimer <= 0) {
      this.gustTimer = 2 + Math.random() * 6;
      this.gustTarget = Math.random() < 0.3 ? 0.8 + Math.random() * 0.4 : 0.2 + Math.random() * 0.4;
    }
    this.wind += (this.gustTarget - this.wind) * Math.min(1, dt * 0.6);
    this.hoofBudget = Math.min(10, this.hoofBudget + dt * 18);
    const ctx = this.ctx;
    if (!ctx || !this.windGain || !this.windFilter) return;
    const t = ctx.currentTime;
    this.windGain.gain.setTargetAtTime(0.025 + this.wind * 0.07, t, 0.3);
    this.windFilter.frequency.setTargetAtTime(260 + this.wind * 520, t, 0.4);

    this.rainGain?.gain.setTargetAtTime(this.rainLevel * 0.16, t, 0.8);
    if (this.rainLevel > 0.1) {
      this.patterTimer -= dt;
      if (this.patterTimer <= 0) {
        this.patterTimer = 0.03 + Math.random() * (0.25 / this.rainLevel);
        this.patter();
      }
    }

    if (simRunning && this.daylight > 0.3 && this.rainLevel < 0.4) {
      this.birdTimer -= dt;
      if (this.birdTimer <= 0) {
        this.birdTimer = 1.5 + Math.random() * 6;
        this.bird();
      }
    }
  }

  /** 0..1 rain intensity (drives the rain bed and patter). */
  setRain(level: number): void {
    this.rainLevel = level;
  }

  /** Single soft drop on a roof / puddle. */
  private patter(): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1800 + Math.random() * 3500;
    f.Q.value = 6;
    const g = ctx.createGain();
    const p = ctx.createStereoPanner();
    p.pan.value = Math.random() * 2 - 1;
    const v = 0.02 + Math.random() * 0.03 * this.rainLevel;
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.05);
    src.connect(f).connect(g).connect(p).connect(this.master!);
    src.start(t, Math.random() * 1.8, 0.06);
    src.onended = () => {
      src.disconnect();
      f.disconnect();
      g.disconnect();
      p.disconnect();
    };
  }

  private bird(): void {
    const ctx = this.ctx!;
    const t0 = ctx.currentTime + 0.02;
    const base = 2600 + Math.random() * 2000;
    const notes = 2 + Math.floor(Math.random() * 5);
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.random() * 1.6 - 0.8;
    const g = ctx.createGain();
    g.gain.value = 0;
    pan.connect(this.master!);
    g.connect(pan);
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.connect(g);
    let t = t0;
    const vol = 0.025 + Math.random() * 0.02;
    for (let i = 0; i < notes; i++) {
      const dur = 0.05 + Math.random() * 0.09;
      const f = base * (0.85 + Math.random() * 0.4);
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.exponentialRampToValueAtTime(f * (Math.random() < 0.5 ? 1.35 : 0.7), t + dur);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.012);
      g.gain.linearRampToValueAtTime(0, t + dur);
      t += dur + 0.03 + Math.random() * 0.06;
    }
    osc.start(t0);
    osc.stop(t + 0.1);
    osc.onended = () => {
      osc.disconnect();
      g.disconnect();
      pan.disconnect();
    };
  }

  /**
   * Hoofbeat. distance = metres from the camera focus; pan in -1..1.
   * Sand gives a soft, hissy thump; dirt/path a firmer, lower knock.
   */
  hoof(surface: Surface, distance: number, pan: number, fast: boolean): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noise || this.muted) return;
    if (this.hoofBudget < 1) return;
    const att = 1 / (1 + Math.pow(distance / 14, 2));
    if (att < 0.03) return;
    this.hoofBudget -= 1;
    const t = ctx.currentTime + Math.random() * 0.01;
    const vol = att * (fast ? 0.55 : 0.35);

    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    if (surface === 'sand') {
      f.type = 'bandpass';
      f.frequency.value = 900 + Math.random() * 300;
      f.Q.value = 0.8;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vol * 0.7, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0008, t + 0.16);
    } else {
      f.type = 'lowpass';
      f.frequency.value = surface === 'stall' ? 900 : 520 + Math.random() * 120;
      f.Q.value = 3;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0008, t + 0.11);
    }
    src.connect(f).connect(g).connect(p).connect(this.master);
    src.start(t, Math.random() * 1.5, 0.25);

    // body thump (low sine)
    const o = ctx.createOscillator();
    const og = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(surface === 'sand' ? 70 : 95, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.08);
    og.gain.setValueAtTime(vol * (surface === 'sand' ? 0.5 : 0.8), t);
    og.gain.exponentialRampToValueAtTime(0.0008, t + 0.1);
    o.connect(og).connect(p);
    o.start(t);
    o.stop(t + 0.12);
    o.onended = () => {
      src.disconnect();
      f.disconnect();
      g.disconnect();
      og.disconnect();
      p.disconnect();
    };
  }

  /** Small UI click / cash sounds. */
  blip(kind: 'build' | 'cash' | 'error' | 'click' | 'woof' | 'meow'): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || this.muted) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const map = { build: [180, 90, 0.15], cash: [880, 1320, 0.08], error: [220, 150, 0.08], click: [660, 600, 0.04], woof: [260, 140, 0.14], meow: [700, 980, 0.07] } as const;
    const [f0, f1, v] = map[kind];
    o.type = kind === 'build' ? 'triangle' : 'sine';
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + 0.12);
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.18);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 0.2);
  }
}
