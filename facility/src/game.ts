import * as THREE from 'three';
import { AudioEngine } from './audio/audio';
import * as actions from './core/actions';
import { checkConnectivity } from './core/actions';
import type { Ctx } from './core/context';
import { EventBus } from './core/events';
import { mulberry32 } from './core/rng';
import { clearSave, loadGame, loadSettings, saveGame, saveSettings } from './core/save';
import { createInitialState } from './core/state';
import type { GameState, Settings, ToolId } from './core/types';
import { GridIndex } from './grid/grid';
import { CameraRig } from './render/camera';
import { HorseView } from './render/horseView';
import { DustSystem } from './render/particles';
import { createRenderer, qualityPreset, type QualityPreset } from './render/renderer';
import { StructureView } from './render/structureView';
import { StaffView } from './render/staffView';
import { RainFx } from './weather/rainFx';
import { PostFX } from './render/post';
import { EnvLight } from './render/envLight';
import { Decals } from './render/decals';
import { Critters } from './world/critters';
import { WorldDecor } from './world/decor';
import { cellOf, gridToWorld, localToWorld } from './grid/grid';
import { VENUE_HALF } from './structures/defs';
import { cycleWeather, setWeather } from './weather/weather';
import { startBreeding } from './breeding/breeding';
import { enterCompetition } from './sim/competition';
import { computeRating } from './sim/rating';
import { setPathWetness } from './structures/path';
import { hourOf } from './sim/clock';
import { Simulation } from './sim/simulation';
import { setGroundWetness, setLampLevel } from './structures/materials';
import { HUD } from './ui/hud';
import { InputController } from './ui/input';
import { createGridOverlay } from './world/gridOverlay';
import { createLighting, type LightingRig } from './world/lighting';
import { createSky, type Sky } from './world/sky';
import { createTerrain, type Terrain } from './world/terrain';
import { createVegetation, type Vegetation } from './world/vegetation';
import { S } from './ui/strings';

/** Composition root: owns state, systems, views, UI and the frame loop. */
export class Game {
  readonly ctx: Ctx;
  readonly settings: Settings;
  readonly preset: QualityPreset;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly rig: CameraRig;
  readonly audio = new AudioEngine();
  private sim: Simulation;
  private terrain: Terrain;
  private sky: Sky;
  private lighting: LightingRig;
  private veg: Vegetation;
  private structures: StructureView;
  private horses: HorseView;
  private dust: DustSystem;
  private staffView: StaffView;
  private rain: RainFx;
  private lastWet = -1;
  private sprayTimer = 0;
  private post: PostFX;
  private env: EnvLight;
  private decals: Decals;
  private critters: Critters;
  private decor: WorldDecor;
  private downAt = { x: 0, y: 0 };
  private sparkles: DustSystem;
  private lampLights: THREE.PointLight[] = [];
  private lampTimer = 0;
  private rippleAcc = 0;
  private tmpV = new THREE.Vector3();
  private grassColor = new THREE.Color('#6d8f45');
  private tmpColor = new THREE.Color();
  private tmpColor2 = new THREE.Color();
  private tmpV2 = new THREE.Vector2();
  readonly input: InputController;
  readonly hud: HUD;
  private last = performance.now();
  private time = 0;
  private selected = 0;
  private gridOverlay: THREE.Group;
  frames = 0;

  constructor(private container: HTMLElement) {
    this.settings = loadSettings();
    this.preset = qualityPreset(this.settings.quality);
    const loaded = loadGame();
    const state: GameState = loaded ?? createInitialState();
    const grid = new GridIndex();
    grid.rebuild(state);
    this.ctx = { state, grid, bus: new EventBus(), rand: mulberry32(state.seed ^ 0x5bd1e995) };
    state.speed = state.speed === 0 ? 1 : state.speed;

    this.renderer = createRenderer(container, this.preset);
    this.rig = new CameraRig(window.innerWidth / Math.max(1, window.innerHeight));

    // world
    this.sky = createSky();
    this.scene.add(this.sky.mesh);
    this.terrain = createTerrain();
    this.scene.add(this.terrain.mesh);
    this.lighting = createLighting(this.scene, this.sky, setLampLevel);
    this.lighting.sun.shadow.mapSize.set(this.preset.shadowMapSize, this.preset.shadowMapSize);
    this.veg = createVegetation(this.preset.trees);
    this.scene.add(this.veg.group);
    this.gridOverlay = createGridOverlay();
    this.scene.add(this.gridOverlay);

    // views
    this.structures = new StructureView(this.ctx);
    this.scene.add(this.structures.root);
    this.horses = new HorseView(this.ctx);
    this.scene.add(this.horses.root);
    this.dust = new DustSystem(this.preset.particles);
    this.scene.add(this.dust.points);
    this.horses.onFootfall = (f) => this.onFootfall(f);
    this.staffView = new StaffView(this.ctx);
    this.scene.add(this.staffView.root);
    this.rain = new RainFx(this.preset.rain);
    this.scene.add(this.rain.mesh);

    // VFX & lighting polish
    if (this.preset.softShadows) {
      this.lighting.sun.shadow.radius = 5;
      this.lighting.sun.shadow.blurSamples = 12;
      this.lighting.sun.shadow.bias = -0.0002;
      this.lighting.sun.shadow.normalBias = 0.02;
    }
    this.post = new PostFX(this.renderer, this.scene, this.rig.camera, this.preset);
    this.env = new EnvLight(this.renderer, this.scene, this.sky, this.preset.softShadows ? 6 : 2);
    this.decals = new Decals(this.preset.decals);
    this.scene.add(this.decals.group);
    this.critters = new Critters(this.preset.critters);
    this.scene.add(this.critters.group);
    this.decor = new WorldDecor();
    this.scene.add(this.decor.group);
    this.decor.setTrophies(this.ctx.state.trophies);
    this.ctx.bus.on('competition', () => this.decor.setTrophies(this.ctx.state.trophies));
    // poke the farm pets
    const cv = this.renderer.domElement;
    cv.addEventListener('pointerdown', (e) => (this.downAt = { x: e.clientX, y: e.clientY }));
    cv.addEventListener('pointerup', (e) => {
      if (Math.hypot(e.clientX - this.downAt.x, e.clientY - this.downAt.y) > 6 || this.input.tool !== 'select') return;
      const r = cv.getBoundingClientRect();
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.rig.camera);
      const hit = this.decor.poke(ray);
      if (!hit) return;
      const lines = S.pets[hit.kind];
      const p = hit.pos.project(this.rig.camera);
      this.hud.bubble(lines[Math.floor(Math.random() * lines.length)], r.left + ((p.x + 1) / 2) * r.width, r.top + ((1 - p.y) / 2) * r.height);
      if (!this.audio.play(hit.kind)) this.audio.blip(hit.kind === 'dog' ? 'woof' : 'meow');
      this.sparkles.emit(hit.pos.x, hit.pos.y, hit.pos.z, 10, 'sparkle', 0.8);
    });
    this.sparkles = new DustSystem(Math.round(this.preset.particles * 0.6), true);
    this.scene.add(this.sparkles.points);
    for (let i = 0; i < this.preset.lampLights; i++) {
      const l = new THREE.PointLight('#ffc070', 0, 9, 2);
      this.lampLights.push(l);
      this.scene.add(l);
    }
    this.ctx.bus.on('sfx', (e) => this.sfx(e.name, e.x, e.z));
    this.ctx.bus.on('celebrate', (c) => this.sparkles.emit(c.x, 1.6, c.z, c.big ? 40 : 14, 'sparkle', c.big ? 1.6 : 1));
    this.ctx.bus.on('pathsChanged', () => this.placePuddles());
    this.ctx.bus.on('structuresChanged', () => this.placePuddles());
    this.placePuddles();

    this.sim = new Simulation(this.ctx);

    this.hud = new HUD(container, {
      ctx: this.ctx,
      settings: this.settings,
      setTool: (t) => this.input.setTool(t),
      setSpeed: (s) => this.setSpeed(s),
      setMuted: (m) => {
        this.settings.muted = m;
        this.audio.setMuted(m);
        saveSettings(this.settings);
      },
      setVolume: (v) => {
        this.settings.volume = v;
        this.audio.setVolume(v);
        if (v > 0 && this.settings.muted) {
          this.settings.muted = false;
          this.audio.setMuted(false);
          this.hud.updateMute();
        }
        saveSettings(this.settings);
      },
      setQuality: (q) => {
        if (q === this.settings.quality) return;
        this.settings.quality = q;
        saveSettings(this.settings);
        saveGame(this.ctx.state);
        location.reload();
      },
      saveNow: () => {
        const ok = saveGame(this.ctx.state);
        this.ctx.bus.emit('toast', { text: ok ? S.toast.saved : S.toast.saveFail, kind: ok ? 'good' : 'bad' });
      },
      newGame: () => {
        clearSave();
        this.skipSave = true;
        location.reload();
      },
      focusHorse: (id) => {
        const h = this.ctx.state.horses.find((x) => x.id === id);
        if (h) {
          this.rig.follow = () => {
            const hh = this.ctx.state.horses.find((x) => x.id === id);
            return hh ? { x: hh.x, z: hh.z } : null;
          };
          this.rig.setZoom(Math.min(this.rig.distance, 30));
          this.selectHorse(id);
          this.ctx.bus.emit('toast', { text: S.toast.following(h.name), kind: 'info' });
        }
      },
      selectHorse: (id) => this.selectHorse(id),
      selectedHorse: () => this.selected,
      cycleWeather: () => cycleWeather(this.ctx),
      setWeather: (k) => setWeather(this.ctx, k),
      blip: (k) => this.audio.blip(k),
      sfx: (n) => this.sfx(n),
      setMusic: (v) => {
        this.settings.music = v;
        this.audio.setMusic(v);
        saveSettings(this.settings);
      },
    });

    this.input = new InputController({
      ctx: this.ctx,
      rig: this.rig,
      scene: this.scene,
      canvas: this.renderer.domElement,
      gridOverlay: this.gridOverlay,
      pickHorse: (ray) => this.horses.pick(ray),
      selectHorse: (id) => this.selectHorse(id),
      structureGroup: (id) => this.structures.structureGroup(id),
      onToolChanged: (t: ToolId) => this.hud.setToolActive(t),
      onHint: (html) => this.hud.setHint(html, this.input.tool),
      togglePause: () => this.setSpeed(this.ctx.state.speed === 0 ? 1 : 0),
      setSpeed: (s) => this.setSpeed(s),
      onUserGesture: () => this.startAudio(),
      blip: (k) => this.audio.blip(k),
    });

    this.audio.setVolume(this.settings.volume);
    this.audio.setMusic(this.settings.music);
    this.audio.setMuted(this.settings.muted);
    window.addEventListener('resize', () => this.resize());
    // never lose progress: save when the tab is hidden and every two minutes of play
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && !this.skipSave && !this.ctx.state.gameOver) saveGame(this.ctx.state);
    });
    window.setInterval(() => {
      if (!this.skipSave && !this.ctx.state.gameOver) saveGame(this.ctx.state);
    }, 120_000);
    window.addEventListener('beforeunload', () => {
      if (!this.skipSave && !this.ctx.state.gameOver) saveGame(this.ctx.state);
    });
    document.addEventListener('pointerdown', () => this.startAudio(), { once: false, capture: true });
    this.resize();
    checkConnectivity(this.ctx);

    if (!loaded) {
      this.setSpeed(0);
      this.hud.showWelcome(() => {
        this.startAudio();
        this.setSpeed(1);
        this.input.setTool('stable');
      });
    } else {
      this.ctx.bus.emit('toast', { text: S.toast.welcomeBack, kind: 'good' });
      if (state.gameOver) this.ctx.bus.emit('gameOver', undefined);
    }
    this.hud.updateSpeedButtons();
    // expose for automated testing / debugging
    (window as unknown as { __game: Game }).__game = this;
  }

  private skipSave = false;
  /** Action API exposed for automated tests and debugging. */
  readonly api = actions;
  readonly dbg = { startBreeding, enterCompetition, setWeather, computeRating };

  private startAudio(): void {
    if (!this.audio.started) this.audio.start();
  }

  setSpeed(s: 0 | 1 | 3): void {
    if (this.ctx.state.gameOver) s = 0;
    this.ctx.state.speed = s;
    this.ctx.bus.emit('speed', s);
  }

  selectHorse(id: number): void {
    this.selected = id;
    this.horses.selectedId = id;
    if (id && this.hud.openPanelId !== 'roster') this.hud.openPanel('roster');
    else if (this.hud.openPanelId === 'roster') this.hud.renderPanel();
  }

  private onFootfall(f: { x: number; z: number; surface: string; gaitFast: boolean; front: boolean; heading: number }): void {
    if (this.ctx.state.speed === 0) return;
    const sandy = f.surface === 'sand';
    if (sandy || f.surface === 'path') this.decals.hoofprint(f.x, f.z, f.heading, sandy, this.time);
    if (f.gaitFast && (sandy || f.surface === 'path')) {
      const n = sandy ? 3 : 2;
      this.dust.emit(f.x, 0.08, f.z, n, sandy ? 'sand' : 'dirt', (sandy ? 1 : 0.8) * (1 - 0.7 * this.ctx.state.weather.wetness));
    }
    // spatial hoofbeats: attenuate by camera distance, pan by screen side
    const cam = this.rig.camera;
    const dx = f.x - cam.position.x;
    const dz = f.z - cam.position.z;
    const dist = Math.hypot(dx, cam.position.y, dz);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
    const pan = (dx * right.x + dz * right.z) / 30;
    this.audio.hoof(f.surface as 'sand' | 'path' | 'grass' | 'stall', Math.max(0, dist - 12), pan, f.gaitFast);
  }

  /** Puddles sit on a deterministic subset of path tiles and in outdoor arenas. */
  private placePuddles(): void {
    const spots: { x: number; z: number; s: number; r: number }[] = [];
    for (const i of this.ctx.state.paths) {
      const h = (i * 2654435761) >>> 0;
      if (h % 5 !== 0) continue;
      const c = gridToWorld(cellOf(i).gx, cellOf(i).gz);
      spots.push({ x: c.x + ((h >> 8) % 7) / 10 - 0.3, z: c.z + ((h >> 12) % 7) / 10 - 0.3, s: 0.8 + ((h >> 16) % 6) / 10, r: (h % 628) / 100 });
    }
    for (const s of this.ctx.state.structures) {
      if (s.kind !== 'arena') continue;
      for (const [lx, lz, sz] of [[-5, 2, 2.2], [3.5, -2.6, 1.8], [6.5, 3, 1.5]]) {
        const w = localToWorld(s, lx, lz);
        spots.push({ x: w.x, z: w.z, s: sz, r: lx });
      }
    }
    this.decals.setPuddleSpots(spots);
  }

  private spawnRipples(dt: number, rain: number): void {
    const st = this.ctx.state;
    this.rippleAcc += dt * rain * 40;
    while (this.rippleAcc >= 1) {
      this.rippleAcc -= 1;
      const arenas = st.structures.filter((s) => s.kind === 'arena');
      if (st.paths.length && (Math.random() < 0.65 || !arenas.length)) {
        const i = st.paths[Math.floor(Math.random() * st.paths.length)];
        const c = gridToWorld(cellOf(i).gx, cellOf(i).gz);
        this.decals.ripple(c.x + (Math.random() - 0.5) * 1.3, c.z + (Math.random() - 0.5) * 1.3, this.time);
      } else if (arenas.length) {
        const a = arenas[Math.floor(Math.random() * arenas.length)];
        const h = VENUE_HALF.arena;
        const w = localToWorld(a, (Math.random() - 0.5) * 2 * h.x, (Math.random() - 0.5) * 2 * h.z);
        this.decals.ripple(w.x, w.z, this.time);
      }
    }
  }

  /** Positioned sample if available (distance from camera, pan by screen side), else a synth blip. */
  sfx(name: string, x?: number, z?: number): void {
    let distance: number | undefined;
    let pan = 0;
    if (x !== undefined && z !== undefined) {
      const cam = this.rig.camera;
      const dx = x - cam.position.x;
      const dz = z - cam.position.z;
      distance = Math.max(0, Math.hypot(dx, cam.position.y, dz) - 18);
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
      pan = (dx * right.x + dz * right.z) / 30;
    }
    if (this.audio.play(name, { distance, pan })) return;
    const fallback: Record<string, 'build' | 'cash' | 'click'> = { build: 'build', coin: 'cash', cheer: 'cash', fanfare: 'cash', star: 'cash' };
    if (fallback[name]) this.audio.blip(fallback[name]);
  }

  private resize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.rig.resize(w / Math.max(1, h));
    this.dust.setViewportHeight(h * this.renderer.getPixelRatio());
    this.sparkles?.setViewportHeight(h * this.renderer.getPixelRatio());
    this.post?.setSize(w, h);
    this.critters?.setViewport(h * this.renderer.getPixelRatio(), this.rig.camera.fov);
  }

  start(): void {
    const loop = (t: number): void => {
      requestAnimationFrame(loop);
      this.frame(t);
    };
    requestAnimationFrame(loop);
  }

  private frame(t: number): void {
    const realDt = Math.min(0.25, Math.max(0, (t - this.last) / 1000));
    this.last = t;
    this.time += realDt;
    this.frames++;
    const st = this.ctx.state;

    this.input.update(realDt);
    this.rig.update(realDt);
    this.sim.update(realDt);

    this.structures.update(realDt * Math.max(1, st.speed), this.rig.distance);
    this.horses.update(realDt, st.speed);
    this.staffView.update(realDt, st.speed);
    // water spray at the wash bay
    this.sprayTimer -= realDt * st.speed;
    if (this.sprayTimer <= 0) {
      this.sprayTimer = 0.12;
      for (const h of st.horses) {
        if (h.task !== 'washing') continue;
        const side = Math.random() < 0.5 ? -1 : 1;
        this.dust.emit(h.x + Math.cos(h.heading) * 0.5 * side, 1.4, h.z - Math.sin(h.heading) * 0.5 * side, 3, 'water', 0.6);
      }
    }
    this.dust.update(st.speed === 0 ? 0 : realDt * Math.min(st.speed, 2));
    this.sparkles.update(realDt);

    const w = st.weather;
    this.lighting.update(hourOf(st.minutes), this.rig.target, this.rig.distance, w.cloud, w.rain);
    this.rain.update(this.time, this.rig.target, w.rain, this.rig.distance, this.lighting.hemi.color);
    this.audio.setRain(w.rain);
    this.terrain.uniforms.uWet.value = w.wetness;
    this.terrain.uniforms.uLush.value = st.pastureHealth / 100;
    this.terrain.uniforms.uCloud.value = w.cloud;
    if (Math.abs(w.wetness - this.lastWet) > 0.01) {
      this.lastWet = w.wetness;
      setGroundWetness(w.wetness);
      setPathWetness(w.wetness);
    }
    this.renderer.toneMappingExposure = this.lighting.exposure;
    this.sky.mesh.position.copy(this.rig.camera.position);
    this.dust.setLight(this.lighting.sun.color, Math.min(1.1, 0.25 + this.lighting.sun.intensity * 0.1 + this.lighting.hemi.intensity * 0.15));

    this.audio.daylight = 1 - this.lighting.nightFactor;
    this.audio.update(realDt, st.speed > 0);
    this.veg.update(this.time, Math.min(1.4, this.audio.wind + w.rain * 0.4));
    this.decor.update(realDt, this.audio.wind + w.rain * 0.4, 1 - this.lighting.nightFactor);

    // ---- VFX polish
    const night = this.lighting.nightFactor;
    this.lighting.hemi.intensity *= 0.72; // the sky environment map now provides part of the ambient
    this.env.update(hourOf(st.minutes), w.cloud, night, this.grassColor);
    const lightCol = this.tmpColor.copy(this.lighting.hemi.color).multiplyScalar(0.5).add(this.tmpColor2.copy(this.lighting.sun.color).multiplyScalar(0.5 * (1 - night)));
    lightCol.multiplyScalar(Math.max(0.25, 1 - night * 0.75));
    this.critters.update(this.time, 1 - night, night, w.rain, lightCol);
    this.decals.update(this.time, w.wetness, lightCol);
    if (w.rain > 0.15 && st.speed > 0) this.spawnRipples(realDt, w.rain);
    this.sparkles.setLight(this.tmpColor2.set(1, 1, 1), 1);
    // golden-hour sun shafts, and light breaking through after rain
    const sunDir = this.tmpV.copy(this.lighting.sun.position).sub(this.rig.target).normalize();
    const golden = (1 - THREE.MathUtils.smoothstep(sunDir.y, 0.36, 0.75)) * (1 - night);
    const rainBreak = Math.max(0, w.wetness - 0.3) * (1 - w.cloud) * 1.4;
    const sp = this.tmpV.copy(this.rig.target).addScaledVector(sunDir, 300).project(this.rig.camera);
    const dir = this.tmpV2.set(sp.x, sp.y);
    if (sp.z > 1) dir.multiplyScalar(-1);
    if (dir.lengthSq() < 1e-4) dir.set(0.6, 0.8);
    this.post.update({
      shaft: Math.min(1, golden * (1 - w.cloud) * 0.85 + rainBreak),
      shaftDir: dir.normalize(),
      shaftColor: this.tmpColor.copy(this.lighting.sun.color),
      warmth: golden,
      night,
      time: this.time,
    });
    // a few real point lights follow the lanterns nearest the camera at night
    this.lampTimer -= realDt;
    if (this.lampLights.length && this.lampTimer <= 0) {
      this.lampTimer = 1;
      const lamps = this.structures.lampPositions().sort((a, b) => a.distanceToSquared(this.rig.target) - b.distanceToSquared(this.rig.target));
      this.lampLights.forEach((l, i) => {
        const p = lamps[i];
        l.visible = !!p;
        if (p) l.position.copy(p).add(new THREE.Vector3(0, -0.2, 0));
      });
    }
    for (const l of this.lampLights) l.intensity = night * 7;
    this.terrain.uniforms.uTime.value = this.time;

    this.hud.update(realDt, this.lighting.nightFactor);
    this.post.render(realDt);
  }
}
