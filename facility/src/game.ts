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
import { hourOf } from './sim/clock';
import { Simulation } from './sim/simulation';
import { materials } from './structures/materials';
import { HUD } from './ui/hud';
import { InputController } from './ui/input';
import { createGridOverlay } from './world/gridOverlay';
import { createLighting, type LightingRig } from './world/lighting';
import { createSky, type Sky } from './world/sky';
import { createTerrain, type Terrain } from './world/terrain';
import { createVegetation, type Vegetation } from './world/vegetation';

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
    this.lighting = createLighting(this.scene, this.sky, materials().lamp);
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
        this.ctx.bus.emit('toast', { text: ok ? 'Game saved.' : 'Could not save (storage unavailable).', kind: ok ? 'good' : 'bad' });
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
          this.ctx.bus.emit('toast', { text: `Following ${h.name}. Pan to stop following.`, kind: 'info' });
        }
      },
      selectHorse: (id) => this.selectHorse(id),
      selectedHorse: () => this.selected,
      blip: (k) => this.audio.blip(k),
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
    this.audio.setMuted(this.settings.muted);
    window.addEventListener('resize', () => this.resize());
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
      this.ctx.bus.emit('toast', { text: 'Welcome back! Your yard has been restored.', kind: 'good' });
      if (state.gameOver) this.ctx.bus.emit('gameOver', undefined);
    }
    this.hud.updateSpeedButtons();
    // expose for automated testing / debugging
    (window as unknown as { __game: Game }).__game = this;
  }

  private skipSave = false;
  /** Action API exposed for automated tests and debugging. */
  readonly api = actions;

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

  private onFootfall(f: { x: number; z: number; surface: string; gaitFast: boolean; front: boolean }): void {
    if (this.ctx.state.speed === 0) return;
    const sandy = f.surface === 'sand';
    if (f.gaitFast && (sandy || f.surface === 'path')) {
      const n = sandy ? 3 : 2;
      this.dust.emit(f.x, 0.08, f.z, n, sandy, sandy ? 1 : 0.8);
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

  private resize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.rig.resize(w / Math.max(1, h));
    this.dust.setViewportHeight(h * this.renderer.getPixelRatio());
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
    this.dust.update(st.speed === 0 ? 0 : realDt * Math.min(st.speed, 2));

    this.lighting.update(hourOf(st.minutes), this.rig.target, this.rig.distance);
    this.renderer.toneMappingExposure = this.lighting.exposure;
    this.sky.mesh.position.copy(this.rig.camera.position);
    this.dust.setLight(this.lighting.sun.color, Math.min(1.1, 0.25 + this.lighting.sun.intensity * 0.1 + this.lighting.hemi.intensity * 0.15));

    this.audio.daylight = 1 - this.lighting.nightFactor;
    this.audio.update(realDt, st.speed > 0);
    this.veg.update(this.time, this.audio.wind);
    this.terrain.uniforms.uTime.value = this.time;

    this.hud.update(realDt, this.lighting.nightFactor);
    this.renderer.render(this.scene, this.rig.camera);
  }
}
