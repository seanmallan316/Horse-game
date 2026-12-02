import * as THREE from 'three';
import { AudioEngine } from './audio/audio';
import * as actions from './core/actions';
import { checkConnectivity } from './core/actions';
import type { Ctx } from './core/context';
import { EventBus } from './core/events';
import { mulberry32 } from './core/rng';
import { activeSlot, clearSave, loadGame, loadSettings, saveGame, saveSettings, setActiveSlot, slotInfos } from './core/save';
import { createInitialState } from './core/state';
import type { GameState, Horse, Settings, ToolId } from './core/types';
import { addBond, BOND_GAIN, heartsOf } from './core/bond';
import { callHorse, nearPaddock, paddockGate } from './horses/horseAI';
import { GridIndex } from './grid/grid';
import { CameraRig, FARM_DEFAULT_DIST } from './render/camera';
import { HorseView } from './render/horseView';
import { HeartPuffs } from './render/hearts';
import { SeasonParticles, seasonOf, seasonState } from './world/seasons';
import { patchForSnow, SeasonProps, setTrodden, snowCap } from './world/winter';
import { LessonView } from './render/lessonView';
import { AnimalView } from './world/animals';
import { Rainbow } from './world/rainbow';
import { PAINTABLE } from './structures/paint';
import { checkJobs } from './core/jobs';
import { knownTricks } from './horses/tricks';
import { bump } from './core/progress';
import { checkLetterGoals, dueLetter, markShown } from './core/letters';
import { Tutorial } from './ui/tutorial';
import { speak } from './ui/speech';
import { DustSystem } from './render/particles';
import { createRenderer, qualityPreset, type QualityPreset } from './render/renderer';
import { StructureView } from './render/structureView';
import { StaffView } from './render/staffView';
import { BlobShadows } from './render/blobShadows';
import { LampPools } from './render/lampPools';
import { RainFx } from './weather/rainFx';
import { PostFX } from './render/post';
import { EnvLight } from './render/envLight';
import { Decals } from './render/decals';
import { Critters } from './world/critters';
import { WorldDecor } from './world/decor';
import { StartScreen } from './ui/startScreen';
import type { CareGame, CareHost } from './ui/careGame';
import type { ShowScene, ShowHost } from './render/showScene';
import { nextStep } from './ui/nextStep';
import { Trailer } from './world/trailer';
import { assets } from './assets/assets';
import { buildLittleFarm } from './core/starter';
import { GroundCover } from './world/groundCover';
import { cellOf, footprintSize, gridToWorld, localToWorld } from './grid/grid';
import { TILE } from './core/constants';
import { DEFS, stallLayout } from './structures/defs';
import { navigate } from './grid/navigation';
import { footprintCenter } from './grid/grid';
import { esc, ICONS } from './ui/icons';
import { taskLabel } from './ui/panels';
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
import { createVegetation, setSeasonLeaves, type Vegetation } from './world/vegetation';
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
  private ground!: GroundCover;
  /** loaded on first use (code-split) */
  private care: CareGame | null = null;
  private show: ShowScene | null = null;
  private careHost!: CareHost;
  private showHost!: ShowHost;
  private trailer!: Trailer;
  private lastHour = 0;
  private downAt = { x: 0, y: 0 };
  private hover: { kind: 'horse' | 'staff' | 'structure'; id: number } | null = null;
  private hoverAt: { x: number; y: number } | null = null;
  private hoverTimer = 0;
  private footGlow!: THREE.Mesh;
  private lastYay = 0;
  // performance
  private frameEma = 1 / 60;
  private resTimer = 0;
  private goodFrames = 0;
  private pixelRatio = 1;
  private fixedRes = false;
  private shadowFrame = 0;
  private lastSunDir = new THREE.Vector3();
  private lastFocus = new THREE.Vector3();
  private lastZoom = 0;
  private shadowDirty = true;
  private debugEl: HTMLElement | null = null;
  private debugAcc = { t: 0, n: 0 };
  private sparkles: DustSystem;
  private hearts = new HeartPuffs();
  private seasonFx!: SeasonParticles;
  private season = seasonState(0);
  private seasonTimer = 0;
  private seasonProps!: SeasonProps;
  private lessons!: LessonView;
  private rainbow!: Rainbow;
  private rainbowT = 0;
  private wasRaining = false;
  /** contact blobs under characters when there is no ambient occlusion (Performance) */
  private blobs: BlobShadows | null = null;
  private puddleSpots: { x: number; z: number; s: number }[] = [];
  private splashT = 0;
  private animals!: AnimalView;
  private lateWinter = false;
  private breathT = 0;
  private friendT = 0;
  private bellT = 8;
  private letterT = 3;
  private coolSky = new THREE.Color('#9fb6e6');
  private paleSun = new THREE.Color('#fff2e0');
  private snowFog = new THREE.Color('#b9c6da');
  private tutorial!: Tutorial;
  private jobsTimer = 0;
  private lampLights: THREE.PointLight[] = [];
  private barnLights: THREE.PointLight[] = [];
  private barnTimer = 0;
  private lampTimer = 0;
  private poolTimer = 0;
  /** warm lamplight pools on the ground at night */
  private lampPools = new LampPools();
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
    // the high farm overview; tall phone screens step back so the whole starter farm fits
    this.rig.setZoom(Math.max(FARM_DEFAULT_DIST, Math.min(98, this.rig.fitDistance(46))));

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
    this.horses.onSparkle = (x, y, z) => this.sparkles?.emit(x, y, z, this.settings.calmMotion ? 1 : 2, 'sparkle', 0.55);
    this.staffView = new StaffView(this.ctx);
    this.scene.add(this.staffView.root);
    this.rain = new RainFx(this.preset.rain);
    this.rainbow = new Rainbow();
    this.scene.add(this.rainbow.mesh);
    this.seasonFx = new SeasonParticles(this.settings.quality === 'ultra' ? 900 : 450);
    this.scene.add(this.seasonFx.points);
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
    // performance: adaptive resolution and throttled shadow-map updates
    const dbg = readDebug();
    this.fixedRes = dbg.fixedRes;
    this.pixelRatio = this.renderer.getPixelRatio();
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.info.autoReset = !dbg.fps;
    this.renderer.shadowMap.needsUpdate = true;
    this.ctx.bus.on('structuresChanged', () => (this.shadowDirty = true));
    if (dbg.fps) {
      this.debugEl = document.createElement('div');
      this.debugEl.className = 'debug-fps';
      container.appendChild(this.debugEl);
    }
    this.careHost = {
      ctx: this.ctx,
      rig: this.rig,
      canvas: this.renderer.domElement,
      root: () => container.querySelector('.ui-layer') as HTMLElement,
      setSpeed: (sp) => this.setSpeed(sp),
      setCareHorse: (id) => (this.horses.careId = id),
      munch: (id, treat) => {
        this.horses.munch(id);
        this.showTreat(id, treat);
      },
      horseScale: (id) => this.horses.scaleOf(id),
      sfx: (n, x, z) => this.sfx(n, x, z),
      confetti: () => this.hud.confetti(),
      sparkle: (x, y, z, big) => this.sparkles.emit(x, y, z, Math.round((big ? 24 : 8) * this.fx()), 'sparkle', big ? 1.3 : 0.8),
      flecks: (x, y, z) => {
        this.dust.emit(x, y, z, 2, 'dirt', 0.45);
        if (Math.random() < 0.5) this.dust.emit(x, y, z, 1, 'water', 0.5);
      },
      structureGroup: (id) => this.structures.structureGroup(id),
      horseRig: (id) => this.horses.rigOf(id),
      calm: () => !!this.settings.calmMotion,
    };
    this.showHost = {
      ctx: this.ctx,
      scene: this.scene,
      rig: this.rig,
      uiRoot: () => container.querySelector('.ui-layer') as HTMLElement,
      setSpeed: (sp) => this.setSpeed(sp),
      sfx: (n, x, z) => this.sfx(n, x, z),
      sparkle: (x, y, z) => this.sparkles.emit(x, y, z, Math.max(2, Math.round(18 * this.fx())), 'sparkle', 1.2),
      dust: (x, z) => this.dust.emit(x, 0.1, z, 12, 'sand', 1.2),
      calm: () => !!this.settings.calmMotion,
    };
    this.trailer = new Trailer(this.scene);
    this.ctx.bus.on('sfx', (e) => {
      if (e.name === 'trailer') this.trailer.drive('in');
    });
    this.ground = new GroundCover(this.ctx, this.preset.groundCover);
    this.scene.add(this.ground.group);
    this.decor = new WorldDecor();
    this.lessons = new LessonView(this.ctx, (id) => this.horses.rigOf(id));
    this.scene.add(this.lessons.group);
    this.animals = new AnimalView(this.ctx);
    this.scene.add(this.animals.group);
    if (!this.preset.ao) {
      const b = new BlobShadows();
      b.add((push) => this.horses.blobs(push));
      b.add((push) => this.staffView.blobs(push));
      b.add((push) => this.lessons.blobs(push));
      b.add((push) => this.animals.blobs(push));
      this.scene.add(b.mesh);
      this.blobs = b;
    }
    this.seasonProps = new SeasonProps(this.ctx);
    this.scene.add(this.seasonProps.group);
    // snow can settle on roofs, rails, trees and props (patched once; new buildings when built)
    const snowPatch = (): void => {
      patchForSnow(this.structures.root);
      patchForSnow(this.veg.group);
      patchForSnow(this.decor.group);
    };
    this.ctx.bus.on('structuresChanged', snowPatch);
    this.ctx.bus.on('paintChanged', snowPatch);
    window.setTimeout(snowPatch, 0);
    this.decor.barnRoute = (x, z) => {
      const barns = this.ctx.state.structures.filter((b) => b.kind === 'stable' || b.kind === 'breeding');
      if (!barns.length || this.careActive) return null;
      const b = barns[Math.floor(Math.random() * barns.length)];
      const lay = stallLayout(b.kind)!;
      const k = Math.floor(Math.random() * lay.x.length);
      return navigate(this.ctx, { x, z }, undefined, b, { x: lay.x[k] + (Math.random() - 0.5) * 0.8, z: lay.walkZ });
    };
    this.decor.onVisit = (kind, x, z) => {
      this.sfx(kind === 'dog' ? 'woof' : 'meow', x, z);
      this.hearts.emit(x, 1.0, z, 2);
    };
    this.scene.add(this.decor.group);
    this.decor.setTrophies(this.ctx.state.trophies);
    this.ctx.bus.on('competition', () => this.decor.setTrophies(this.ctx.state.trophies));
    // hover: name tags + highlight
    this.footGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#ffd34d', transparent: true, opacity: 0.32, depthWrite: false }),
    );
    this.footGlow.visible = false;
    this.footGlow.renderOrder = 4;
    this.scene.add(this.footGlow);
    // jumps: take-off sound, landing dust + a happy sparkle for a clear round
    this.horses.onJump = (x, z, land, clear, h) => {
      if (!land) {
        this.sfx('jump', x, z);
        return;
      }
      this.dust.emit(x, 0.1, z, 12, 'dirt', 1.3);
      if (!clear) return;
      this.sparkles.emit(x, 1.4, z, 8, 'sparkle', 0.8);
      if (this.rig.distance < 45 && this.time - this.lastYay > 6) {
        this.lastYay = this.time;
        const p = new THREE.Vector3(x, 2.6, z).project(this.rig.camera);
        if (Math.abs(p.x) < 0.95 && Math.abs(p.y) < 0.95 && p.z < 1) {
          const r = this.renderer.domElement.getBoundingClientRect();
          this.hud.bubble(`${S.jumpYay[Math.floor(Math.random() * S.jumpYay.length)]}`, r.left + ((p.x + 1) / 2) * r.width, r.top + ((1 - p.y) / 2) * r.height);
          void h;
        }
      }
    };
    // poke the farm pets
    const cv = this.renderer.domElement;
    cv.addEventListener('pointermove', (e) => {
      this.hoverAt = { x: e.clientX, y: e.clientY };
      if (e.pointerType === 'mouse') this.lureFollowers(e.clientX, e.clientY);
    });
    cv.addEventListener('pointerleave', () => (this.hoverAt = null));
    cv.addEventListener('pointerdown', (e) => {
      this.downAt = { x: e.clientX, y: e.clientY };
      this.lureFollowers(e.clientX, e.clientY);
    });
    cv.addEventListener('pointerup', (e) => {
      if (Math.hypot(e.clientX - this.downAt.x, e.clientY - this.downAt.y) > 6 || this.input.tool !== 'select') return;
      const r = cv.getBoundingClientRect();
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.rig.camera);
      // tapping a helper: they wave hello
      const sid = this.horses.pick(ray) ? 0 : this.staffView.pick(ray);
      if (sid) {
        const who = this.ctx.state.staff.find((x) => x.id === sid);
        const sp = this.staffView.positionOf(sid);
        this.staffView.wave(sid);
        if (who && sp) {
          const q = sp.clone().setY(2.1).project(this.rig.camera);
          this.hud.bubble(S.staffHi(who.name.split(' ')[0]), r.left + ((q.x + 1) / 2) * r.width, r.top + ((1 - q.y) / 2) * r.height);
        }
        this.audio.blip('click');
        return;
      }
      // farm friends: a happy noise and a heart; tapping eggs collects them
      const ah = this.animals.pick(ray) ?? (e.pointerType === 'touch' ? this.animals.pickNear(e.clientX, e.clientY, 48, this.rig.camera, r) : null);
      if (ah) {
        const q = ah.pos.clone().project(this.rig.camera);
        const sx = r.left + ((q.x + 1) / 2) * r.width;
        const sy = r.top + ((1 - q.y) / 2) * r.height;
        if (ah.eggsOf) {
          const coop = this.ctx.state.structures.find((x) => x.id === ah.eggsOf);
          const n = coop?.eggs ?? 0;
          if (coop && n) {
            coop.eggs = 0;
            const m = n * 40;
            actions.changeFunds(this.ctx, m, `Eggs (${n})`);
            bump(this.ctx, 'eggs', n);
            this.hud.bubble(S.friends.sold(n, actions.fmtMoney(m)), sx, sy);
            this.sfx('collect');
            this.sparkles.emit(ah.pos.x, ah.pos.y + 0.3, ah.pos.z, 12, 'sparkle', 0.8);
          }
          return;
        }
        const sp = ah.animal!;
        const lines = S.friends.hi[sp];
        this.hud.bubble(lines[Math.floor(Math.random() * lines.length)], sx, sy);
        const snd = { chicken: 'cluck', goat: 'bleat', bunny: 'boing', duck: 'quack' }[sp];
        if (!this.audio.play(snd, { gain: 0.8 })) this.audio.blip('click');
        this.hearts.emit(ah.pos.x, ah.pos.y, ah.pos.z, 1);
        bump(this.ctx, 'animalPets');
        return;
      }
      const hit = this.decor.poke(ray);
      if (!hit) {
        // a paintable building: offer the paint pot
        const sid = this.horses.pick(ray) ? 0 : this.structures.pick(ray);
        const b = sid ? this.ctx.state.structures.find((x) => x.id === sid) : undefined;
        if (b && PAINTABLE.has(b.kind)) this.hud.paintChip(b.id, e.clientX, e.clientY);
        return;
      }
      const lines = S.pets[hit.kind];
      const p = hit.pos.project(this.rig.camera);
      this.hud.bubble(lines[Math.floor(Math.random() * lines.length)], r.left + ((p.x + 1) / 2) * r.width, r.top + ((1 - p.y) / 2) * r.height);
      if (!this.audio.play(hit.kind)) this.audio.blip(hit.kind === 'dog' ? 'woof' : 'meow');
      this.sparkles.emit(hit.pos.x, hit.pos.y, hit.pos.z, 10, 'sparkle', 0.8);
    });
    this.sparkles = new DustSystem(Math.round(this.preset.particles * 0.6), true);
    this.scene.add(this.sparkles.points);
    this.scene.add(this.hearts.group);
    this.scene.add(this.lampPools.mesh);
    for (let i = 0; i < this.preset.lampLights; i++) {
      const l = new THREE.PointLight('#ffc070', 0, 9, 2);
      this.lampLights.push(l);
      this.scene.add(l);
    }
    // warm lights inside the nearest barns while the roofs are cut away, so dark horses show up
    for (let i = 0; i < (this.settings.quality === 'ultra' ? 3 : 2); i++) {
      const l = new THREE.PointLight('#ffd9a0', 0, 10, 1.6);
      l.position.set(0, -50, 0);
      this.barnLights.push(l);
      this.scene.add(l);
    }
    this.ctx.bus.on('sfx', (e) => this.sfx(e.name, e.x, e.z));
    this.ctx.bus.on('fullMoon', () => this.moonMoment());
    this.horses.onMoment = (h, m) => {
      if (m === 'shake') this.sfx('horse_shake', h.x, h.z);
      else if (m === 'play') this.sfx('snort', h.x, h.z);
      else if (m === 'nuzzle' && this.audio.has('nicker')) this.audio.play('nicker', { gain: 0.35, distance: Math.max(0, Math.hypot(h.x - this.rig.target.x, h.z - this.rig.target.z) - 6) });
    };
    this.ctx.bus.on('bondUp', ({ id, hearts }) => {
      const h = this.ctx.state.horses.find((v) => v.id === id);
      if (!h) return;
      const p = this.horses.positionOf(id);
      if (p) this.hearts.emit(p.x, 2.0, p.z, 5);
      this.sfx('heart_pop', h.x, h.z);
      const extra = hearts === 3 ? ` ${S.bond.up3(h.name)}` : hearts === 5 ? ` ${S.bond.up5(h.name)}` : '';
      this.hud.toast(S.bond.up(h.name, hearts) + extra, 'good');
    });
    this.ctx.bus.on('hearts', (id) => {
      const p = this.horses.positionOf(id);
      if (p) this.hearts.emit(p.x, 2.0, p.z);
    });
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
        this.persist();
        location.reload();
      },
      saveNow: () => {
        const ok = this.persist();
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
          this.rig.setZoom(Math.min(this.rig.distance, 52), true);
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
      setReadAloud: (v) => {
        this.settings.readAloud = v;
        (window as unknown as { __readAloud?: boolean }).__readAloud = v;
        saveSettings(this.settings);
      },
      openCare: (id, mode) => this.openCare(id, mode),
      photoMode: () => void this.openPhoto(),
      openRide: (id) => void this.openRide(id),
      talentShow: (id) => void this.talentShow(id),
      restartTutorial: () => this.tutorial.start(true),
      setLook: (v) => {
        if (v.textSize) this.settings.textSize = v.textSize;
        if (v.bigButtons !== undefined) this.settings.bigButtons = v.bigButtons;
        if (v.leftHanded !== undefined) this.settings.leftHanded = v.leftHanded;
        this.applyCalm();
        saveSettings(this.settings);
      },
      setCalm: (v) => {
        this.settings.calmMotion = v;
        this.applyCalm();
        saveSettings(this.settings);
      },
      setMusic: (v) => {
        this.settings.music = v;
        this.audio.setMusic(v);
        saveSettings(this.settings);
      },
    });

    this.tutorial = new Tutorial({
      ctx: this.ctx,
      root: () => container.querySelector('.ui-layer') as HTMLElement,
      readAloud: () => this.settings.readAloud,
      horseScreen: () => {
        const h = this.ctx.state.horses.find((x) => !x.boarder);
        const p = h && this.horses.positionOf(h.id);
        if (!p) return null;
        const v = p.clone().setY(1.6).project(this.rig.camera);
        if (v.z > 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1) return null;
        const r = this.renderer.domElement.getBoundingClientRect();
        return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
      },
      sfx: (n) => this.sfx(n),
    });
    // saves from before Biscuit existed count as already shown
    if (this.ctx.state.tutorial === undefined && this.ctx.state.horses.length) this.ctx.state.tutorial = -1;
    if ((this.ctx.state.tutorial ?? -1) >= 0) this.tutorial.start();

    this.input = new InputController({
      ctx: this.ctx,
      rig: this.rig,
      scene: this.scene,
      canvas: this.renderer.domElement,
      gridOverlay: this.gridOverlay,
      pickHorse: (ray) => this.horses.pick(ray),
      horseNear: (x, y, px) => this.horseNear(x, y, px),
      longPress: (ray, x, y, repeat) => {
        const id = this.horses.pick(ray) || this.horseNear(x, y, 56);
        if (id) return this.petHorse(id, x, y, repeat);
        if (repeat) return false;
        const sid = this.structures.pick(ray);
        const s = sid ? this.ctx.state.structures.find((v) => v.id === sid) : undefined;
        if (s) {
          this.hud.bubble(DEFS[s.kind].name, x, y - 20);
          this.audio.blip('click');
          if (this.settings.readAloud) speak(`${DEFS[s.kind].name}. ${DEFS[s.kind].description}`);
        }
      },
      selectHorse: (id) => this.selectHorse(id),
      tapHorse: (id) => this.tapHorse(id),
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
    (window as unknown as { __readAloud?: boolean }).__readAloud = this.settings.readAloud;
    this.audio.setMuted(this.settings.muted);
    this.applyCalm();
    window.addEventListener('resize', () => this.resize());
    // never lose progress: save when the tab is hidden and every two minutes of play
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && !this.skipSave && !this.ctx.state.gameOver) this.persist();
    });
    window.setInterval(() => {
      if (!this.skipSave && !this.ctx.state.gameOver) this.persist();
    }, 120_000);
    window.addEventListener('beforeunload', () => {
      if (!this.skipSave && !this.ctx.state.gameOver) this.persist();
    });
    document.addEventListener('pointerdown', () => this.startAudio(), { once: false, capture: true });
    this.resize();
    checkConnectivity(this.ctx);

    let newMode: string | null = null;
    try {
      newMode = sessionStorage.getItem('meadowbrook.newMode');
      sessionStorage.removeItem('meadowbrook.newMode');
    } catch {
      /* ignore */
    }
    this.setSpeed(0);
    if (newMode === 'little' || newMode === 'empty') {
      this.startFarm(newMode);
    } else {
      new StartScreen(container, {
        hasSave: !!loaded,
        slots: slotInfos(),
        active: activeSlot(),
        onOpenSlot: (slot) => {
          setActiveSlot(slot);
          this.skipSave = true;
          location.reload();
        },
        onDeleteSlot: (slot) => {
          clearSave(slot);
          if (slot === activeSlot()) this.skipSave = true;
          location.reload();
        },
        onFirstTap: () => this.startAudio(),
        onSettings: () => this.hud.openPanel('settings'),
        onPlay: () => {
          this.started = true;
          this.setSpeed(1);
          this.ctx.bus.emit('toast', { text: S.toast.welcomeBack, kind: 'good' });
          if (state.gameOver) this.ctx.bus.emit('gameOver', undefined);
        },
        onNewFarm: (mode, slot) => {
          if (slot !== activeSlot() || loaded) {
            setActiveSlot(slot);
            try {
              sessionStorage.setItem('meadowbrook.newMode', mode);
            } catch {
              /* ignore */
            }
            clearSave(slot);
            this.skipSave = true;
            location.reload();
            return;
          }
          this.startFarm(mode);
        },
      });
    }
    this.hud.updateSpeedButtons();
    this.hud.beforeResult = (r, done) => {
      this.trailer.drive('out');
      void this.loadShow().then((show) => {
        if (
          show?.play(r, () => {
            this.hud.quietResult = true;
            done();
          })
        )
          return;
        done();
      });
    };
    // fetch the rarely used screens quietly once the farm is up, so the first tap is instant
    window.setTimeout(() => {
      void this.loadCare();
      void this.loadShow();
    }, 8000);
    // expose for automated testing / debugging
    (window as unknown as { __game: Game }).__game = this;
  }

  private skipSave = false;

  private thumbAt = -1e9;
  private started = false;
  private lastThumb: string | undefined;

  /** Save the farm, with a small picture for the title screen's farm slots (refreshed now and then). */
  private persist(): boolean {
    // nothing to keep until a farm has actually been started from the title screen
    if (!this.started) return false;
    const now = performance.now();
    if (now - this.thumbAt > 30_000 && this.frames > 5) {
      this.thumbAt = now;
      try {
        this.post.render(0);
        const src = this.renderer.domElement;
        const c = document.createElement('canvas');
        c.width = 160;
        c.height = 100;
        const sw = Math.min(src.width, src.height * 1.6);
        const sh = sw / 1.6;
        c.getContext('2d')!.drawImage(src, (src.width - sw) / 2, (src.height - sh) / 2, sw, sh, 0, 0, 160, 100);
        this.lastThumb = c.toDataURL('image/jpeg', 0.6);
      } catch {
        /* keep the old picture */
      }
    }
    this.animals?.save();
    return saveGame(this.ctx.state, this.lastThumb);
  }

  /** 1 normally, smaller with calm motion (fewer sparkles). */
  private fx(): number {
    return this.settings.calmMotion ? 0.35 : 1;
  }

  private applyCalm(): void {
    const v = !!this.settings.calmMotion;
    this.rig.calm = v;
    document.documentElement.classList.toggle('calm', v);
    document.documentElement.classList.toggle('text-big', this.settings.textSize === 'big');
    document.documentElement.classList.toggle('big-buttons', !!this.settings.bigButtons);
    document.documentElement.classList.toggle('left-handed', !!this.settings.leftHanded);
  }

  /** Begin a brand-new farm (state is fresh): ready-made little farm or an empty field. */
  private startFarm(mode: 'little' | 'empty'): void {
    this.started = true;
    if (mode === 'little') {
      buildLittleFarm(this.ctx);
      this.rig.focus(-2, -8);
      this.rig.setZoom(Math.max(70, Math.min(98, this.rig.fitDistance(46))));
    } else this.ctx.state.mode = 'empty';
    this.hud.togglePanel(null);
    // Biscuit the farm dog walks new players through their first steps (never blocks play)
    this.startAudio();
    this.setSpeed(1);
    this.ctx.bus.emit('toast', { text: S.toast.starter, kind: 'good' });
    this.tutorial.start(true);
  }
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

  /** Tapping a horse that is at home or in the field opens the care mini-games. */
  /** Tap-and-hold on a horse: petting (hearts float up, a soft nicker, a little friendship). */
  private petHorse(id: number, x: number, y: number, repeat: number): boolean {
    const h = this.ctx.state.horses.find((v) => v.id === id);
    if (!h || h.task === 'training' || this.careActive) return false;
    const p = this.horses.positionOf(id);
    if (p) this.hearts.emit(p.x, 2.0 * this.horses.scaleOf(id), p.z, repeat ? 1 : 2);
    this.sfx('heart_pop', h.x, h.z);
    if (repeat % 3 === 0) this.audio.play(this.audio.has('nicker') ? 'nicker' : 'neigh', { gain: 0.45, pitch: this.audio.has('nicker') ? 1 : 1.3 });
    if (repeat === 0) {
      this.hud.bubble(S.bond.petBubble[Math.floor(Math.random() * S.bond.petBubble.length)], x, y - 40);
      bump(this.ctx, 'pets');
    }
    h.morale = Math.min(100, h.morale + 1.5);
    if (!h.bond) addBond(this.ctx, h, 20);
    addBond(this.ctx, h, BOND_GAIN.worldPet);
    this.horses.nuzzleKid(id);
    return repeat < 12;
  }

  /** A friend (3+ hearts) out in the field trots to the gate when you open its card. */
  private callToGate(h: Horse): void {
    if (heartsOf(h) < 3) return;
    const g = paddockGate(this.ctx, h);
    if (!g) return;
    callHorse(this.ctx, h, g.x, g.z, 90, true);
  }

  private followTimer = 0;
  /** Best buddies (5 hearts) follow the kid's pointer along the fence. */
  private lureFollowers(cx: number, cy: number): void {
    const now = performance.now();
    if (now < this.followTimer || this.input.tool !== 'select') return;
    this.followTimer = now + 250;
    const st = this.ctx.state;
    if (!st.horses.some((h) => h.task === 'grazing' && heartsOf(h) >= 5)) return;
    const r = this.renderer.domElement.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), this.rig.camera);
    const pt = new THREE.Vector3();
    if (!ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), pt)) return;
    for (const h of st.horses) {
      if (heartsOf(h) < 5 || !nearPaddock(this.ctx, h, pt.x, pt.z, 6)) continue;
      callHorse(this.ctx, h, pt.x, pt.z, 10);
    }
  }

  tapHorse(id: number): void {
    const h = this.ctx.state.horses.find((x) => x.id === id);
    if (h && (h.task === 'resting' || h.task === 'grazing') && !this.careActive) {
      this.openCare(id);
      return;
    }
    this.selectHorse(id);
  }

  openCare(id: number, mode: 'pet' | 'dress' = 'pet'): void {
    const h = this.ctx.state.horses.find((x) => x.id === id);
    if (h && (h.task === 'resting' || h.task === 'grazing')) {
      this.hud.togglePanel(null);
      void this.loadCare().then((c) => c.open(h, mode));
    } else if (h) {
      // never a dead button: say why, kindly
      this.hud.toast(S.toast.busy(h.name), 'info');
      this.audio.blip('error');
    }
  }

  private photo: import('./ui/photoMode').PhotoMode | null = null;

  /** Photo mode (its own chunk). */
  private async openPhoto(): Promise<void> {
    if (this.careActive) return;
    if (!this.photo) {
      const { PhotoMode } = await import('./ui/photoMode');
      this.photo ??= new PhotoMode({
        ctx: this.ctx,
        root: () => this.container.querySelector('.ui-layer') as HTMLElement,
        capture: () => {
          // draw a fresh frame and copy it before the browser clears the WebGL canvas
          this.post.render(0);
          const src = this.renderer.domElement;
          const c = document.createElement('canvas');
          c.width = src.width;
          c.height = src.height;
          c.getContext('2d')!.drawImage(src, 0, 0);
          return c;
        },
        sfx: (n) => this.sfx(n),
        blip: (k) => this.audio.blip(k),
        toast: (t) => this.hud.toast(t, 'good'),
        openAlbum: () => this.hud.openAlbum(0),
      });
    }
    this.photo.open();
  }

  private moonGoal = 0;

  /** Full-moon evening: tilt the camera up for a few seconds so the moon and stars show. */
  moonMoment(): void {
    if (this.careActive || this.photo?.active || this.ctx.state.gameOver) return;
    const rig = this.rig;
    const f = new THREE.Vector3(-Math.sin(rig.yaw), 0, -Math.cos(rig.yaw));
    this.sky.uniforms.moonDir.value.set(f.x, 0.1, f.z).normalize();
    this.moonGoal = 1;
    // (the farm view keeps its steep angle: no swoop down to the horizon; the moon shows in the sky glow)
    const cap = document.createElement('div');
    cap.className = 'sky-caption';
    cap.textContent = S.unicorn.moon;
    this.container.querySelector('.ui-layer')?.appendChild(cap);
    if (this.settings.readAloud) speak(S.unicorn.moon);
    window.setTimeout(() => {
      this.moonGoal = 0;
      cap.remove();
    }, 7000);
  }

  /** Nearest horse to a screen point (bigger tap targets for small fingers). */
  private horseNear(x: number, y: number, px: number): number {
    const r = this.renderer.domElement.getBoundingClientRect();
    let best = 0;
    let bestD = px;
    for (const h of this.ctx.state.horses) {
      const p = this.horses.positionOf(h.id);
      if (!p) continue;
      for (const hy of [0.6, 1.3]) {
        const v = p.clone().setY(hy).project(this.rig.camera);
        if (v.z > 1) continue;
        const d = Math.hypot(r.left + ((v.x + 1) / 2) * r.width - x, r.top + ((1 - v.y) / 2) * r.height - y);
        if (d < bestD) {
          bestD = d;
          best = h.id;
        }
      }
    }
    return best;
  }

  private ride: import('./ui/rideMode').RideMode | null = null;

  /** "Go for a ride!" (its own chunk). */
  private async openRide(id: number): Promise<void> {
    const h = this.ctx.state.horses.find((x) => x.id === id);
    if (!h || this.careActive || this.ride?.active) return;
    const mod = await import('./ui/rideMode');
    if (!mod.canRide(h)) {
      const R = S.ride;
      const why = h.growDays > 0 ? R.tooSmall(h.name) : h.injuryDays > 0 ? R.sore(h.name) : h.energy < 20 ? R.tired(h.name) : S.toast.busy(h.name);
      this.hud.toast(why, 'info');
      this.audio.blip('error');
      return;
    }
    this.ride ??= new mod.RideMode({
      ctx: this.ctx,
      rig: this.rig,
      scene: this.scene,
      root: () => this.container.querySelector('.ui-layer') as HTMLElement,
      setSpeed: (sp) => this.setSpeed(sp),
      setRideHorse: (rid) => {
        this.horses.rideId = rid;
      },
      horseRig: (hid) => this.horses.rigOf(hid),
      sfx: (n, x, z) => this.sfx(n, x, z),
      sparkle: (x, y, z, big) => this.sparkles.emit(x, y, z, Math.round((big ? 24 : 8) * this.fx()), 'sparkle', big ? 1.3 : 0.8),
      dust: (x, z) => this.dust.emit(x, 0.1, z, 10, 'sand', 1.1),
      confetti: () => this.hud.confetti(),
      toast: (t) => this.hud.toast(t, 'good'),
      calm: () => !!this.settings.calmMotion,
      readAloud: () => this.settings.readAloud,
      loop: (n, level, rate) => void this.audio.setLoop(n, level, rate),
      winter: () => this.season.snow > 0.4,
    });
    this.selectHorse(0);
    this.hud.togglePanel(null);
    this.ride.open(h);
  }

  /** Talent show: once a day, a horse shows off its tricks in the ring (everyone gets a rosette). */
  private async talentShow(id: number): Promise<void> {
    const st = this.ctx.state;
    const h = st.horses.find((x) => x.id === id);
    if (!h) return;
    const tricks = knownTricks(h);
    const day = Math.floor(st.minutes / 1440) + 1;
    if (!tricks.length || h.talentDay === day) return;
    const show = await this.loadShow();
    const reward = (): void => {
      h.talentDay = day;
      const prize = 300;
      actions.changeFunds(this.ctx, prize, `Talent show: ${h.name}`);
      h.morale = Math.min(100, h.morale + 8);
      this.ctx.bus.emit('celebrate', { x: h.x, z: h.z, big: true });
      bump(this.ctx, 'talent');
      const list = tricks.map((t) => S.tricks.name[t].toLowerCase()).join(', ');
      this.hud.talentResult(h.name, list, actions.fmtMoney(prize));
    };
    if (!show?.playTalent(h, tricks, reward)) {
      this.hud.toast(S.tricks.talentNone, 'info');
      return;
    }
  }

  get rideActive(): boolean {
    return !!this.ride?.active;
  }

  get careActive(): boolean {
    return !!this.care?.active;
  }

  /** The care / dress-up screen lives in its own chunk, fetched the first time it is needed. */
  private async loadCare(): Promise<CareGame> {
    if (!this.care) {
      const { CareGame } = await import('./ui/careGame');
      this.care ??= new CareGame(this.careHost);
    }
    return this.care;
  }

  private async loadShow(): Promise<ShowScene | null> {
    try {
      if (!this.show) {
        const { ShowScene } = await import('./render/showScene');
        this.show ??= new ShowScene(this.showHost);
      }
      return this.show;
    } catch {
      return null;
    }
  }

  selectHorse(id: number): void {
    const sh = this.ctx.state.horses.find((v) => v.id === id);
    if (sh && id !== this.selected) this.callToGate(sh);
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
      const n = this.settings.calmMotion ? 1 : sandy ? 3 : 2;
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
    // splashing through puddles on wet paths
    const wet = this.ctx.state.weather.wetness;
    if (wet > 0.25 && (f.surface === 'path' || sandy) && this.puddleSpots.some((p) => Math.hypot(p.x - f.x, p.z - f.z) < p.s * 0.55)) {
      this.dust.emit(f.x, 0.08, f.z, f.gaitFast ? 5 : 3, 'water', 0.9);
      if (this.time - this.splashT > 0.25) {
        this.splashT = this.time;
        this.audio.play('splash', { distance: Math.max(0, dist - 12), pan, gain: 0.5 * wet });
      }
    }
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
    this.puddleSpots = spots;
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

  /** Re-render the shadow map only when the sun or view moved, or (throttled) while things move. */
  private updateShadows(): void {
    const sun = this.lighting.sun;
    const dir = this.tmpV.copy(sun.position).sub(sun.target.position).normalize();
    const moved =
      this.shadowDirty ||
      dir.angleTo(this.lastSunDir) > 0.003 ||
      this.rig.target.distanceTo(this.lastFocus) > 0.4 ||
      Math.abs(this.rig.distance - this.lastZoom) > 0.5;
    this.shadowFrame++;
    const st = this.ctx.state;
    const animating = st.speed > 0 && (st.horses.some((h) => h.task !== 'resting') || st.staff.some((s) => s.task === 'walking'));
    const every = this.preset.softShadows ? 2 : 3;
    if (moved || (animating && this.shadowFrame % every === 0) || this.shadowFrame % 30 === 0) {
      this.renderer.shadowMap.needsUpdate = true;
      this.lastSunDir.copy(dir);
      this.lastFocus.copy(this.rig.target);
      this.lastZoom = this.rig.distance;
      this.shadowDirty = false;
    }
  }

  /** Drop the pixel ratio when frames are slow, raise it again when there is headroom. */
  private adaptResolution(dt: number): void {
    if (this.fixedRes || dt <= 0) return;
    this.frameEma += (dt - this.frameEma) * 0.08;
    this.resTimer += dt;
    if (this.resTimer < 1) return;
    this.resTimer = 0;
    const max = this.preset.pixelRatio;
    let pr = this.pixelRatio;
    // only step resolution down when it is really struggling (a 30 Hz phone is fine)
    if (this.frameEma > 1 / 24 && pr > this.preset.minPixelRatio) {
      pr = Math.max(this.preset.minPixelRatio, pr - 0.1);
      this.goodFrames = 0;
    } else if (this.frameEma < 1 / 55) {
      if (++this.goodFrames >= 3 && pr < max) {
        pr = Math.min(max, pr + 0.1);
        this.goodFrames = 0;
      }
    } else this.goodFrames = 0;
    if (Math.abs(pr - this.pixelRatio) > 0.01) {
      this.pixelRatio = pr;
      this.renderer.setPixelRatio(pr);
      this.post.composer.setPixelRatio(pr);
      this.resize();
    }
  }

  private updateDebug(dt: number): void {
    this.debugAcc.t += dt;
    this.debugAcc.n++;
    if (this.debugAcc.t < 0.5) return;
    const fps = this.debugAcc.n / this.debugAcc.t;
    const info = this.renderer.info.render;
    this.debugEl!.textContent = `${fps.toFixed(0)} fps · ${((1000 * this.debugAcc.t) / this.debugAcc.n).toFixed(1)} ms · x${this.pixelRatio.toFixed(2)} · ${info.calls} calls · ${(info.triangles / 1000).toFixed(0)}k tris`;
    this.debugAcc = { t: 0, n: 0 };
  }

  /** At 21:00 a gentle summary of the day (once per day), then night carries on. */
  private bedtimeStory(): void {
    const st = this.ctx.state;
    const hour = (st.minutes % 1440) / 60;
    const crossed = this.lastHour < 21 && hour >= 21;
    this.lastHour = hour;
    const day = Math.floor(st.minutes / 1440) + 1;
    if (!crossed || st.lastStoryDay === day || st.speed === 0 || this.careActive || st.gameOver) return;
    st.lastStoryDay = day;
    const t = st.today ?? {};
    const T = S.story;
    const lines: string[] = [];
    if (t.jumps) lines.push(T.jumps(t.jumps));
    if (t.sessions) lines.push(T.lessons(t.sessions));
    if (t.ribbons) lines.push(T.ribbons(t.ribbons));
    if (t.foals) lines.push(T.foals(t.foals));
    if (t.bought) lines.push(T.bought(t.bought));
    if (t.treats) lines.push(T.treats(t.treats));
    else if (t.pets) lines.push(T.pets(t.pets));
    if (t.earned) lines.push(T.earned(`$${Math.round(t.earned).toLocaleString('en-US')}`));
    if (!lines.length) lines.push(T.calm);
    const prevSpeed = st.speed;
    this.setSpeed(0);
    const tip = nextStep(this.ctx, actions.checkConnectivity(this.ctx)).text;
    this.hud.storyCard(T.title(day), lines, tip, () => this.setSpeed(prevSpeed || 1));
  }

  /** A 3D carrot or apple pops up at the horse's mouth and shrinks away as it's eaten. */
  private showTreat(id: number, kind: string): void {
    const src = assets.prop(kind);
    const h = this.ctx.state.horses.find((x) => x.id === id);
    if (!src || !h) return;
    const o = src.clone(true);
    const fwd = 1.2;
    o.position.set(h.x + Math.sin(h.heading) * fwd, 1.25, h.z + Math.cos(h.heading) * fwd);
    o.rotation.set(0.4, h.heading, Math.PI / 2.4);
    this.scene.add(o);
    const t0 = performance.now();
    const tick = (): void => {
      const k = (performance.now() - t0) / 1400;
      const s = k < 0.15 ? (k / 0.15) * 0.9 : 0.9 * (1 - (k - 0.15) / 0.85);
      o.scale.setScalar(Math.max(0.001, s * (kind === 'carrot' ? 0.6 : 1)));
      if (k < 1) requestAnimationFrame(tick);
      else this.scene.remove(o);
    };
    tick();
  }

  private updateHover(dt: number): void {
    this.hoverTimer -= dt;
    if (this.hoverTimer <= 0) {
      this.hoverTimer = 0.12;
      let next: typeof this.hover = null;
      if (this.hoverAt && this.input.tool === 'select') {
        const r = this.renderer.domElement.getBoundingClientRect();
        const ray = new THREE.Raycaster();
        ray.setFromCamera(new THREE.Vector2(((this.hoverAt.x - r.left) / r.width) * 2 - 1, -((this.hoverAt.y - r.top) / r.height) * 2 + 1), this.rig.camera);
        const hid = this.horses.pick(ray);
        const sid = hid ? 0 : this.staffView.pick(ray);
        const bid = hid || sid ? 0 : this.structures.pick(ray);
        if (hid) next = { kind: 'horse', id: hid };
        else if (sid) next = { kind: 'staff', id: sid };
        else if (bid) next = { kind: 'structure', id: bid };
      }
      this.hover = next;
      this.horses.hoveredId = next?.kind === 'horse' ? next.id : 0;
      this.renderer.domElement.style.cursor = next ? 'pointer' : '';
    }
    const st = this.ctx.state;
    let html: string | null = null;
    let at: THREE.Vector3 | null = null;
    this.footGlow.visible = false;
    if (this.hover?.kind === 'horse') {
      const h = st.horses.find((x) => x.id === this.hover!.id);
      const p = this.horses.positionOf(this.hover.id);
      if (h && p) {
        html = `${ICONS.horse}<span><b>${esc(h.name)}</b> <span class="meta">${taskLabel(this.ctx, h)[0]}</span></span>`;
        at = p.clone().add(new THREE.Vector3(0, 2.6, 0));
      }
    } else if (this.hover?.kind === 'staff') {
      const s = st.staff.find((x) => x.id === this.hover!.id);
      const p = this.staffView.positionOf(this.hover.id);
      if (s && p) {
        html = `${ICONS.staff}<span><b>${esc(s.name)}</b> <span class="meta">${S.roles[s.role].title}</span></span>`;
        at = p.clone().add(new THREE.Vector3(0, 2.2, 0));
      }
    } else if (this.hover?.kind === 'structure') {
      const s = st.structures.find((x) => x.id === this.hover!.id);
      if (s) {
        const { W, D } = footprintSize(s.kind, s.rot);
        const c = gridToWorld(s.gx, s.gz);
        const cx = c.x + ((W - 1) * TILE) / 2;
        const cz = c.z + ((D - 1) * TILE) / 2;
        this.footGlow.visible = true;
        this.footGlow.position.set(cx, 0.07, cz);
        this.footGlow.scale.set(W * TILE + 0.4, 1, D * TILE + 0.4);
        (this.footGlow.material as THREE.MeshBasicMaterial).opacity = 0.22 + Math.sin(this.time * 5) * 0.08;
        html = `${ICONS[s.kind] ?? ICONS.build}<span><b>${DEFS[s.kind].name}</b></span>`;
        at = new THREE.Vector3(cx, s.kind === 'stable' || s.kind === 'breeding' || s.kind === 'feedbarn' || s.kind === 'dressage' ? 6 : 2.5, cz);
      }
    }
    if (html && at) {
      const p = at.project(this.rig.camera);
      const r = this.renderer.domElement.getBoundingClientRect();
      this.hud.nameTag(html, r.left + ((p.x + 1) / 2) * r.width, r.top + ((1 - p.y) / 2) * r.height);
    } else this.hud.nameTag(null);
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
    // a soft, higher "nicker" made from the neigh sample
    if (name === 'nicker' && !this.audio.has('nicker')) {
      this.audio.play('neigh', { distance, pan, gain: 0.4, pitch: 1.32 });
      return;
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

    if (this.debugEl) this.renderer.info.reset();
    this.input.update(realDt);
    this.updateHover(realDt);
    this.rig.update(realDt);
    this.sim.update(realDt);

    this.structures.update(realDt * Math.max(1, st.speed), this.rig.distance);
    this.horses.update(realDt, st.speed);
    // soft breathing near sleeping horses (only when the camera is close to one)
    let near = Infinity;
    for (const h of this.horses.sleepers) near = Math.min(near, Math.hypot(h.x - this.rig.target.x, h.z - this.rig.target.z) + this.rig.distance * 0.35);
    this.audio.setLoop('sleep_breath', near < 26 ? 0.5 * (1 - near / 26) : 0);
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
    this.hearts.update(realDt);
    this.tutorial.update(realDt);
    // Grandma Rose's letters (never on top of another card, a ride or a show)
    this.letterT -= realDt;
    if (this.letterT <= 0 && this.started && !st.gameOver) {
      this.letterT = 2;
      for (const l of checkLetterGoals(this.ctx)) {
        const g = [l.gift.money ? actions.fmtMoney(l.gift.money) : '', l.gift.decor ? S.grandma.giftDecor(l.gift.decor) : ''].filter(Boolean).join(' + ');
        if (g) this.hud.toast(S.grandma.thanks(g), 'money');
        this.sfx('star');
        this.hud.confetti();
      }
      const busy = !!this.container.querySelector('.modal-wrap') || this.careActive || this.rideActive || this.photo?.active || st.speed === 0;
      const tutorialOn = (st.tutorial ?? -1) >= 0 && Math.floor(st.minutes / 1440) < 1;
      const due = busy || tutorialOn ? null : dueLetter(this.ctx);
      if (due) {
        markShown(this.ctx, due);
        const prev = st.speed;
        this.setSpeed(0);
        this.hud.letterCard(due.id, due.gift, () => this.setSpeed(prev || 1));
      }
    }
    this.animals.update(realDt, st.speed > 0, hourOf(st.minutes), this.season.season === 'summer');
    // a rainbow for ~30 s when the rain stops in daylight
    const wr = st.weather.rain;
    if (wr > 0.35) this.wasRaining = true;
    if (this.wasRaining && wr < 0.08 && this.season.snow < 0.3 && seasonOf(st.minutes) !== 'winter') {
      this.wasRaining = false;
      if (this.lighting.nightFactor < 0.4) {
        this.rainbowT = 30;
        this.rainbow.show();
        this.sfx('rainbow');
        bump(this.ctx, 'rainbows');
      }
    }
    if (this.rainbowT > 0) {
      this.rainbowT -= realDt;
      if (this.rainbowT <= 0) this.rainbow.hide();
    }
    this.rainbow.update(realDt, this.rig.camera, this.rig.target, this.rig.distance);
    this.lessons.update(realDt * (st.speed === 0 ? 0 : Math.min(st.speed, 2)));
    this.blobs?.update(this.lighting.nightFactor);
    // best friends grazing side by side: a little heart floats up between them now and then
    this.friendT -= realDt;
    if (this.friendT <= 0) {
      this.friendT = 4;
      for (const h of st.horses) {
        const f = h.bestFriend && h.id < h.bestFriend ? st.horses.find((x) => x.id === h.bestFriend) : undefined;
        if (!f || h.task !== 'grazing' || f.task !== 'grazing' || Math.hypot(h.x - f.x, h.z - f.z) > 4) continue;
        this.hearts.emit((h.x + f.x) / 2, 2.1, (h.z + f.z) / 2, 1);
      }
    }
    this.jobsTimer -= realDt;
    if (this.jobsTimer <= 0 && !st.gameOver) {
      this.jobsTimer = 0.5;
      const fresh = checkJobs(this.ctx);
      this.hud.updateJobs(fresh);
    }
    const mv = this.sky.uniforms.moonVis;
    mv.value += (this.moonGoal * this.lighting.nightFactor - mv.value) * Math.min(1, realDt * 1.5);

    const w = st.weather;
    this.lighting.update(hourOf(st.minutes), this.rig.target, this.rig.distance, w.cloud, w.rain);
    // snow: cool blue shade and a little less sun so white fields keep their shape
    const snowNow = this.season.snow;
    if (snowNow > 0.01) {
      // keep snow bluish-white: pull the (dusk-lavender) sky light and the sun towards neutral cool tones
      this.lighting.hemi.color.lerp(this.coolSky, 0.7 * snowNow);
      this.lighting.sun.color.lerp(this.paleSun, 0.45 * snowNow);
      this.lighting.sun.intensity *= 1 - 0.22 * snowNow;
      if (this.scene.fog) (this.scene.fog as THREE.Fog).color.lerp(this.snowFog, 0.5 * snowNow);
    }
    // seasons: in winter the rain falls as snow
    this.seasonTimer -= realDt;
    if (this.seasonTimer <= 0) {
      this.seasonTimer = 0.5;
      this.season = seasonState(st.minutes);
      this.terrain.uniforms.uSeason.value.copy(this.season.grass);
      this.terrain.uniforms.uSnow.value = this.season.snow;
      setSeasonLeaves(this.season.leaf, this.season.leafK, this.season.evergreenSnow);
      this.horses.winter = this.season.snow > 0.4;
      snowCap.value = this.season.snow;
      setTrodden(this.season.snow);
      const dayIn = Math.floor(st.minutes / 1440) % 7;
      this.lateWinter = this.season.season === 'winter' && dayIn >= 3;
    }
    const sn = this.season;
    this.seasonProps.update(realDt, sn.season, this.lateWinter, this.lighting.nightFactor);
    if (this.lateWinter && this.lighting.nightFactor > 0.3 && st.speed > 0) {
      this.bellT -= realDt;
      if (this.bellT <= 0) {
        this.bellT = 25 + Math.random() * 25;
        const barn = st.structures.find((b) => b.kind === 'stable');
        if (barn) {
          const c = footprintCenter(barn.kind, barn.gx, barn.gz, barn.rot);
          this.sfx('jingle_bells', c.x, c.z);
        }
      }
    }
    // frosty breath puffs from horses in the cold
    if (sn.snow > 0.4) {
      this.breathT -= realDt;
      if (this.breathT <= 0 && st.horses.length) {
        this.breathT = 0.35;
        const h = st.horses[Math.floor(Math.random() * st.horses.length)];
        const p = this.horses.positionOf(h.id);
        if (p && p.distanceTo(this.rig.target) < 45) {
          const sc = this.horses.scaleOf(h.id);
          this.dust.emit(p.x + Math.sin(h.heading) * 1.25 * sc, 1.65 * sc, p.z + Math.cos(h.heading) * 1.25 * sc, 2, 'breath', 0.3);
        }
      }
    }
    const snowy = sn.fall === 'snow';
    this.rain.update(this.time, this.rig.target, snowy ? 0 : w.rain, this.rig.distance, this.lighting.hemi.color);
    const fallAmt = snowy ? 0.45 + w.rain * 0.55 : sn.fall === 'none' ? 0 : w.rain > 0.3 ? 0.2 : 0.7;
    this.seasonFx.update(realDt * (st.speed === 0 ? 0.25 : 1), this.rig.target, sn.fall, this.settings.calmMotion ? fallAmt * 0.5 : fallAmt, 1 - this.lighting.nightFactor * 0.85);
    this.audio.setRain(w.rain);
    this.terrain.uniforms.uWet.value = w.wetness;
    this.terrain.uniforms.uLush.value = st.pastureHealth / 100;
    this.terrain.uniforms.uCloud.value = w.cloud;
    this.terrain.uniforms.uShade.value = (1 - w.cloud) * (1 - this.lighting.nightFactor);
    this.ground.update(st.pastureHealth, w.wetness, this.season.grass, this.season.snow);
    if (Math.abs(w.wetness - this.lastWet) > 0.01) {
      this.lastWet = w.wetness;
      setGroundWetness(w.wetness);
      setPathWetness(w.wetness);
    }
    this.renderer.toneMappingExposure = this.lighting.exposure * (1 - 0.2 * this.season.snow);
    this.sky.mesh.position.copy(this.rig.camera.position);
    this.dust.setLight(this.lighting.sun.color, Math.min(1.1, 0.25 + this.lighting.sun.intensity * 0.1 + this.lighting.hemi.intensity * 0.15));

    this.audio.daylight = 1 - this.lighting.nightFactor;
    this.audio.update(realDt, st.speed > 0);
    this.veg.update(this.time, Math.min(1.4, this.audio.wind + w.rain * 0.4));
    this.trailer.update(realDt);
    this.bedtimeStory();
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
        // keep the light count fixed (no shader rebuilds): unused lights just go dark
        l.userData.on = !!p;
        if (p) l.position.copy(p).add(new THREE.Vector3(0, -0.2, 0));
      });
    }
    for (const l of this.lampLights) l.intensity = l.userData.on === false ? 0 : night * 7;
    this.poolTimer -= realDt;
    if (this.poolTimer <= 0 && night > 0.2) {
      this.poolTimer = 1.5;
      this.lampPools.setLamps(this.structures.lampPositions());
    }
    this.lampPools.update(night, this.lampLights.length ? 0.75 : 1);
    this.barnTimer -= realDt;
    if (this.barnLights.length && this.barnTimer <= 0) {
      this.barnTimer = 0.5;
      const spots = this.structures.barnSpots().sort((a, b) => a.distanceToSquared(this.rig.target) - b.distanceToSquared(this.rig.target));
      this.barnLights.forEach((l, i) => {
        const p = spots[i];
        l.userData.on = !!p;
        if (p) l.position.copy(p);
      });
    }
    const cut = this.structures.cutaway;
    for (const l of this.barnLights) l.intensity = l.userData.on ? cut * (2.2 + night * 5) : 0;
    this.terrain.uniforms.uTime.value = this.time;

    this.hud.update(realDt, this.lighting.nightFactor);
    this.updateShadows();
    this.post.render(realDt);
    this.adaptResolution(realDt);
    if (this.debugEl) this.updateDebug(realDt);
  }
}

/** Debug flags: ?debug in the URL or localStorage "meadowbrook.debug" = {"fps":true,"fixedRes":true}. */
function readDebug(): { fps: boolean; fixedRes: boolean } {
  const out = { fps: false, fixedRes: false };
  try {
    const q = new URLSearchParams(location.search);
    if (q.has('debug')) out.fps = true;
    if (q.has('fixedres')) out.fixedRes = true;
    const raw = localStorage.getItem('meadowbrook.debug');
    if (raw) out.fixedRes = !!(JSON.parse(raw) as { fixedRes?: boolean }).fixedRes; // the FPS readout needs ?debug in the URL
  } catch {
    /* ignore */
  }
  return out;
}
