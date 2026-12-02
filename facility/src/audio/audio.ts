import type { Surface } from '../core/types';

interface SampleInfo {
  file: string;
  gain?: number;
  loop?: boolean;
  music?: boolean;
}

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
  // ---- authored samples (public/audio/sounds.json), preferred over synthesis
  private manifest: Record<string, SampleInfo> = {};
  private raw = new Map<string, ArrayBuffer>();
  private buffers = new Map<string, AudioBuffer>();
  private musicGain: GainNode | null = null;
  private musicLevel = 0.45;
  private musicTimer = 1.5;
  private musicPlaying = false;
  private duck = 1;
  private rainLoopGain: GainNode | null = null;
  private birdsLoopGain: GainNode | null = null;

  /** Fetch the sample manifest and raw files (decoding happens once audio starts). Never throws. */
  async preload(base = './audio/'): Promise<void> {
    try {
      const res = await fetch(`${base}sounds.json`, { cache: 'no-cache' });
      if (!res.ok) return;
      this.manifest = (await res.json()) as Record<string, SampleInfo>;
    } catch {
      return;
    }
    await Promise.all(
      Object.entries(this.manifest).map(async ([name, info]) => {
        if (!info?.file) return;
        try {
          const r = await fetch(`${base}${info.file}`);
          if (r.ok) this.raw.set(name, await r.arrayBuffer());
        } catch {
          /* missing sample: synthesis fallback */
        }
      }),
    );
    if (this.ctx) this.decodeAll();
  }

  private decodeAll(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    for (const [name, data] of this.raw) {
      this.raw.delete(name);
      ctx.decodeAudioData(data.slice(0)).then(
        (buf) => {
          this.buffers.set(name, buf);
          this.startLoops();
        },
        () => undefined,
      );
    }
  }

  has(name: string): boolean {
    return this.buffers.has(name);
  }

  /** Names of loaded samples starting with a prefix (e.g. "hoof_sand"). */
  private variants(prefix: string): string[] {
    return [...this.buffers.keys()].filter((k) => k === prefix || k.startsWith(`${prefix}_`));
  }

  /**
   * Play a one-shot sample: random pitch +-5%, optional stereo pan and distance attenuation.
   * Returns false when the sample isn't available (callers then use synthesis).
   */
  play(name: string, opts: { gain?: number; pan?: number; distance?: number; pitch?: number } = {}): boolean {
    const ctx = this.ctx;
    if (!ctx || !this.master || this.muted) return this.buffers.has(name);
    const names = this.variants(name);
    if (!names.length) return false;
    const pick = names[Math.floor(Math.random() * names.length)];
    const buf = this.buffers.get(pick)!;
    const info = this.manifest[pick] ?? this.manifest[name] ?? { file: '' };
    const att = opts.distance === undefined ? 1 : 1 / (1 + Math.pow(opts.distance / 22, 2));
    if (att < 0.02) return true;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = (opts.pitch ?? 1) * (1 + (Math.random() - 0.5) * 0.1);
    const g = ctx.createGain();
    g.gain.value = (info.gain ?? 1) * (opts.gain ?? 1) * att * 0.8;
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, opts.pan ?? 0));
    src.connect(g).connect(p).connect(this.master);
    src.start();
    src.onended = () => {
      src.disconnect();
      g.disconnect();
      p.disconnect();
    };
    if (name === 'fanfare' || name === 'cheer') this.duckMusic(buf.duration);
    return true;
  }

  private duckMusic(seconds: number): void {
    if (!this.ctx || !this.musicGain) return;
    const t = this.ctx.currentTime;
    this.duck = 0.25;
    this.musicGain.gain.setTargetAtTime(this.musicLevel * 0.25, t, 0.15);
    setTimeout(() => {
      this.duck = 1;
      if (this.ctx && this.musicGain) this.musicGain.gain.setTargetAtTime(this.musicLevel, this.ctx.currentTime, 0.8);
    }, seconds * 1000);
  }

  setMusic(v: number): void {
    this.musicLevel = v;
    if (this.ctx && this.musicGain) this.musicGain.gain.setTargetAtTime(v * this.duck, this.ctx.currentTime, 0.2);
  }

  private extraLoops = new Map<string, { gain: GainNode; src: AudioBufferSourceNode }>();

  /**
   * Named looping sample (e.g. gallop_loop) faded to `level` (0 = silent) at a playback `rate`.
   * Created on first use; returns false when the sample is not available.
   */
  setLoop(name: string, level: number, rate = 1): boolean {
    const ctx = this.ctx;
    if (!ctx || !this.master) return false;
    let l = this.extraLoops.get(name);
    if (!l) {
      if (level <= 0.001) return this.buffers.has(name);
      const buf = this.buffers.get(name);
      if (!buf) return false;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.loopStart = 0.03;
      src.loopEnd = Math.max(0.1, buf.duration - 0.03);
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(gain).connect(this.master);
      src.start(0, 0.03);
      l = { gain, src };
      this.extraLoops.set(name, l);
    }
    l.gain.gain.setTargetAtTime(Math.max(0, level) * (this.manifest[name]?.gain ?? 1), ctx.currentTime, 0.12);
    l.src.playbackRate.setTargetAtTime(rate, ctx.currentTime, 0.1);
    return true;
  }

  /** Seamless loops (trimmed of MP3 encoder padding) for rain and birds. */
  private startLoops(): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const mk = (name: string): GainNode | null => {
      const buf = this.buffers.get(name);
      if (!buf) return null;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.loopStart = 0.03;
      src.loopEnd = Math.max(0.1, buf.duration - 0.03);
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(g).connect(this.master!);
      src.start(0, 0.03);
      return g;
    };
    if (!this.rainLoopGain) this.rainLoopGain = mk('rain_loop');
    if (!this.birdsLoopGain) this.birdsLoopGain = mk('birds_loop');
  }

  private playMusic(): void {
    const ctx = this.ctx;
    const buf = this.buffers.get('music_farm') ?? [...this.buffers.entries()].find(([k]) => this.manifest[k]?.music)?.[1];
    if (!ctx || !buf || !this.musicGain) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.musicGain);
    src.start();
    this.musicPlaying = true;
    src.onended = () => {
      src.disconnect();
      this.musicPlaying = false;
      this.musicTimer = 2 + Math.random() * 2; // a short breather between plays
    };
  }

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
    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = this.musicLevel;
    this.musicGain.connect(this.master);
    this.decodeAll();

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

    // music: loop with a short pause between plays
    if (!this.musicPlaying && this.musicLevel > 0) {
      this.musicTimer -= dt;
      if (this.musicTimer <= 0) {
        this.musicTimer = 1e9;
        this.playMusic();
      }
    }
    const rainLoop = !!this.rainLoopGain;
    this.rainLoopGain?.gain.setTargetAtTime(this.rainLevel * 0.55, t, 0.8);
    this.birdsLoopGain?.gain.setTargetAtTime(simRunning ? Math.max(0, this.daylight - 0.3) * (1 - this.rainLevel) * 0.35 : 0, t, 1.2);
    this.rainGain?.gain.setTargetAtTime(this.rainLevel * (rainLoop ? 0.04 : 0.16), t, 0.8);
    if (this.rainLevel > 0.1 && !rainLoop) {
      this.patterTimer -= dt;
      if (this.patterTimer <= 0) {
        this.patterTimer = 0.03 + Math.random() * (0.25 / this.rainLevel);
        this.patter();
      }
    }

    if (simRunning && this.daylight > 0.3 && this.rainLevel < 0.4 && !this.birdsLoopGain) {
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
    const set = surface === 'sand' ? 'hoof_sand' : 'hoof_dirt';
    if (this.variants(set).length) {
      this.play(set, { gain: (fast ? 0.9 : 0.5) * att * 1.6, pan, pitch: surface === 'stall' ? 1.1 : 1 });
      return;
    }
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
