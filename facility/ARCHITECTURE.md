# Meadowbrook Equestrian: Architecture

A browser-based isometric builder / management game for a horse training facility.
Three.js 0.170 + Vite 5 + TypeScript 5 (strict). No external runtime downloads: textures are
drawn to canvases at startup, and the authored GLB models, audio samples and title art are
local files in `public/`. Every model and sound has a procedural / synthesized fallback, so the
game also runs with an empty manifest.

## Folder structure

```
facility/
  index.html            entry page (Vite)
  vite.config.ts        base './' so the build works from any sub-path
  src/
    main.ts             bootstrap: create Game, attach to #app
    game.ts             composition root: wires state, systems, views, UI, input, loop
    core/
      constants.ts      tile size, grid size, prices, upkeep, timing constants
      types.ts          GameState, Structure, Horse, Settings ... (plain serialisable data)
      state.ts          createInitialState()
      events.ts         typed EventBus (pub/sub)
      actions.ts        the ONLY code that mutates GameState (build, demolish, buy, feed ...)
      rng.ts            seeded PRNG + value noise / fbm (shared by logic and visuals)
      save.ts           localStorage save/load + settings persistence (all try/catch)
    grid/
      grid.ts           world<->grid math, footprint rotation, occupancy + path maps
      pathfinding.ts    A* over path tiles
    structures/
      defs.ts           data definitions (size, cost, upkeep, entrance cell, anchor points)
      stable.ts         Stables mesh factory
      arena.ts          Riding arena mesh factory
      path.ts           Dirt-path tile factory (16 auto-connect masks)
    horses/
      horseData.ts      starter / market horse generation
      horseModel.ts     procedural low-poly horse + gait animation (walk / trot / canter)
      horseAI.ts        horse behaviour state machine (logic only, no three.js meshes)
    sim/
      clock.ts          day/time helpers (weekday, hh:mm)
      simulation.ts     fixed systems tick: clock, care meters, AI, economy
      economy.ts        daily feed / staff upkeep / lesson income
      competition.ts    weekend show scoring
    world/
      terrain.ts        heightfield (flat plateau + rolling hills), grass shader
      sky.ts            gradient sky dome shader
      lighting.ts       sun / moon / hemisphere / fog, keyed to the in-game clock
      vegetation.ts     instanced trees + hedges with vertex-shader sway
      gridOverlay.ts    build-mode grid lines
    render/
      renderer.ts       WebGLRenderer creation + quality presets
      camera.ts         isometric camera rig (pan / zoom / 90-degree rotate)
      textures.ts       procedural canvas textures (wood, roof, sand, dirt, grass ...)
      particles.ts      dust particle pool (custom ShaderMaterial points)
      structureView.ts  keeps structure / path meshes in sync with state
      horseView.ts      keeps horse meshes in sync with state, runs animation
    ui/
      styles.css        equestrian theme (wood, cream, forest green, brass)
      hud.ts            top bar, toolbar, banners, toasts
      panels.ts         market, roster, competition, settings, game over
      input.ts          pointer/keyboard -> camera + build tool actions, ghost preview
    audio/
      audio.ts          synthesized wind, birdsong, hoofbeats, rain bed + patter
    staff/              (phase 2)
      staffData.ts      roles, wages, applicant generation, skill effectiveness
      staffAI.ts        groom / trainer / vet job selection, A* walking, job effects
      staffModel.ts     procedural people with role outfits and walk animation
    breeding/           (phase 2)
      genetics.ts       E/A/G/Cr coat-colour loci, Mendelian inheritance, phenotypes
      breeding.ts       eligibility, pregnancies, foal generation and growth
    weather/            (phase 2)
      weather.ts        clear / overcast / rain state machine, auto cycle, wetness, pasture
      rainFx.ts         GPU instanced rain streaks (vertex-shader fall + wrap)
```

Phase 2 also added `core/query.ts` (read-only lookups shared by systems), `core/migrate.ts`
(save upgrades), `grid/navigation.ts` (structure-to-structure routes), `horses/venues.ts`
(training figures per venue), `sim/rating.ts`, `sim/boarding.ts`, `render/staffView.ts` and
one mesh factory per new structure (`feedbarn.ts`, `washbay.ts`, `jumping.ts`, `dressage.ts`,
breeding barn in `stable.ts` via a shared parametrised shedrow builder, `batch.ts` helper).

## Grid placement math

* `TILE = 2` m, `GRID = 48` tiles per side; the grid is centred on the world origin, so the
  buildable square spans `[-48 m, +48 m]` on X and Z. The terrain is exactly flat (y = 0)
  inside that square plus a margin, and rolls into hills outside it, so snapping is exact.
* World -> grid: `gx = floor(x / TILE + GRID / 2)`, `gz = floor(z / TILE + GRID / 2)`.
* Grid -> world (tile centre): `x = (gx + 0.5 - GRID / 2) * TILE` (same for z).
* Tile index: `i = gz * GRID + gx`.
* **Footprint / rotation.** A structure definition has a size `w x d` (tiles) in its *local*
  frame, front facing +Z. Rotation `rot in {0,1,2,3}` (90-degree steps). The rotated footprint
  is `W x D = rot odd ? d x w : w x d`, anchored at the minimum corner tile `(gx, gz)`.
  A local cell `(lx, lz)` is rotated by centring it (`x = lx + 0.5 - w/2`, `z = lz + 0.5 - d/2`),
  applying `(x, z) -> (z, -x)` `rot` times, then un-centring with `W, D`. That is exactly the
  rotation Three.js applies for `object.rotation.y = rot * PI / 2`, so the mesh (built centred
  on its own origin) and the logical cells always agree. The same rotation maps local metre
  offsets (stall positions, gates, arena loop centres) into world space.
* **Occupancy map.** `Int32Array(GRID*GRID)` holding the structure id (0 = free) plus a
  `Uint8Array` path map. Placement is valid when every footprint cell is in bounds, free of
  structures and free of paths, and the player can afford it. Paths may only go on free cells.
* **Entrances / path adjacency.** Each building definition names an entrance cell *just
  outside* its front edge (local `lz = d`). A building is "connected" when its entrance cell
  holds a path tile. Path tiles connect 4-ways; each path tile's visual is chosen from a
  16-entry mask (N=1, E=2, S=4, W=8) of neighbouring path tiles *or* building entrances.
* **A\*** runs on the path map (4-neighbour, Manhattan heuristic, binary-heap open list).
  Horse routes are: stall -> under the stable overhang -> stable entrance -> A\* path tiles ->
  arena entrance -> through the gate -> training loop. The reverse is used to return.

## State management

* One plain, JSON-serialisable `GameState` object (funds, reputation, clock, structures, path
  tile list, horses, market, log, flags). It is the single source of truth and is what is
  saved to localStorage.
* `actions.ts` contains every mutation (place / demolish / buy / feed / rest / train /
  schedule / compete). Actions validate, mutate, update the grid index and emit events.
* `EventBus` is a small typed pub/sub (`funds`, `structuresChanged`, `pathsChanged`,
  `horsesChanged`, `toast`, `newDay`, `connectivity`, `gameOver`, ...). UI and views subscribe
  to events instead of polling where possible.
* `Simulation.update(simDt)` advances all systems with **sim-time** dt
  (`realDt * speed`, clamped), so pause / 1x / 3x affect everything consistently:
  clock -> care meters -> horse AI (movement along routes, training) -> economy (daily ticks).
* Rendering is read-only with respect to state: each frame the views read state and update
  transforms; they never mutate it.

## Decoupling visuals from logic

* Logic stores only data: positions in metres, headings, a `gait` enum, the surface under the
  horse, the current task. It never touches Three.js objects.
* Views (`structureView`, `horseView`) own the meshes and map data -> visuals. Each structure
  kind has one factory module returning a `THREE.Group` (plus optional animated parts such as
  stall doors), so geometry or materials can be swapped without touching game rules.
* The horse model exposes `setGait()/update(dt)` and emits `onFootfall(surface, position)`
  callbacks. The audio engine and dust particle system subscribe to those, so gait, sound and
  particle effects are independent and replaceable.
* Shader customisations (grass tone blending, tree sway) are applied via `onBeforeCompile`
  on standard materials in the world modules, so lighting/shadows/fog keep working and the
  shaders can be replaced in one place.
* Lighting is a pure function of the clock (`lighting.update(hours)`), and quality presets
  (shadow map size/softness, pixel ratio, particles, tree count, antialias) live in
  `renderer.ts` and are persisted separately from the save game.

## Extra notes

* **Roof cutaway.** Stable roofs and the walls above 2.45 m live in a `roof` group with their own
  shared materials; `StructureView` fades them (and turns off their shadow casting) when the
  camera zooms in, so stalls, doors and horses stay visible.
* **Camera.** Perspective rig with a 32-degree FOV; pitch eases from 48 degrees (overview) to
  30 degrees when zoomed in. The "Find" button makes the camera follow a horse until the player pans.
* **Testing hook.** `window.__game` exposes the running `Game` (state, rig, `api` = actions) so
  automated browser tests can drive and inspect the simulation.

## Phase 2 systems

* **Structures.** Seven kinds share the same footprint/rotation/entrance rules (`structures/defs.ts`):
  Stables, Riding Arena, Feed & Tack Barn, Wash Bay, Show Jumping Course, Covered Dressage Arena,
  Breeding Barn (needs a 3-star rating). Housing kinds (stable, breeding) expose a stall layout and
  carry per-stall `clean[]` values that decay over time (faster when occupied).
* **Navigation.** `pathRouteBetween(a, b)` gives inside(A) -> entrance -> A* over path tiles ->
  entrance -> inside(B). Horses require that path connection; staff use `navigate()` which
  falls back to walking straight across the grass if a building isn't connected yet.
* **Training venues.** Each venue has two alternating 25-minute modes built from closed figures
  parameterised by arc length (`horses/venues.ts`): arena lunge/loop, jump course flatwork/course
  (jump positions are shared with the course mesh, so `jumpT` lines up with the fences),
  dressage circles/serpentines. A Trainer on site multiplies gains by `1 + 0.12 * skill` and, at
  skill 3+, swaps in advanced drills (transitions, gridwork, lateral work). Rain and cloud slow
  outdoor venues via `weatherFactor()`; the covered dressage arena is exempt. After a session a
  horse visits a connected Wash Bay (energy, morale, fatigue recovery) before returning home.
* **Care.** Fatigue builds during training; injury probability grows with fatigue squared and
  is reduced by the best vet's skill. Grooms pick the stall with the highest need (dirt + hunger
  + low morale), restock from the Feed Barn and muck out; vets treat fatigue/injuries once per
  horse per day.
* **Facility rating** (`sim/rating.ts`): weighted cleanliness 25%, horse care 20%, competition
  record 25% (reputation + recent podiums, weighted by tier), staff coverage 20%, amenities 10%,
  mapped to 1-5 stars and smoothed. It gates Regional (2) / National (3.5) shows, the Breeding
  Barn (3) and the wealth of boarding owners (`sim/boarding.ts`: daily fee scales with rating,
  satisfaction tracks care, owners leave below 25).
* **Competitions**: Dressage, Show Jumping, Cross-Country, each with stat weights; tiers
  Local / Regional / National with fees, prizes, rival strength. Podiums are stored as trophies.
* **Breeding**: mare x stallion (retired or 60+ average). Foal stat potential is a weighted mix
  of the parents with variation; coat colour comes from four Mendelian loci; blaze/star/socks are
  inherited probabilistically. Foals grow for 6 days (scaled model) before training. Dapple grey
  coats use a procedural dapple texture on the horse model.
* **Weather**: logic owns smoothed `cloud`, `rain`, `wetness` and `pastureHealth`; visuals read
  them each frame (lighting desaturation/dimming, fog, sky, rain streaks, darker wet ground with a
  lower roughness sheen on sand/dirt/paths, greener grass with pasture health; rain audio).
* **Saves**: `STATE_VERSION = 3`. `core/migrate.ts` upgrades v2 saves in place (genotypes inferred
  from the old coat colour, new per-horse fields defaulted, stall cleanliness added).

## Phase 3: kid-friendly UI, VFX polish, authored GLB assets

### Folders added
```
src/assets/assets.ts     manifest + GLTFLoader, never throws; structures / props / characters
src/horses/gltfHorse.ts  skinned horse.glb rig (crossfaded clips, stride-synced playback, markings, dapple)
src/render/post.ts       EffectComposer chain + colour grade / vignette / sun-shaft pass
src/render/envLight.ts   PMREM environment baked from the live sky (re-baked when time/weather changes)
src/render/decals.ts     hoofprints, rain ripples (GPU-faded pools), reflective puddles
src/world/critters.ts    fireflies (dusk/night), butterflies and birds (day), all vertex-shader driven
src/ui/strings.ts        EVERY player-facing word (written for ages 6-15)
src/ui/nextStep.ts       "Next:" helper that always suggests the most useful action
public/models/           optional GLB models + manifest.json (Blender pipeline in /blender)
```

### Authored GLB assets (`public/models/manifest.json`)
* Loaded before the game starts (`main.ts`); both the flat `{ models: { name: { file } } }` form and
  the grouped form are accepted. Anything missing or failing to load falls back to procedural meshes.
* **Structures** `<kind>.glb`: origin = footprint centre on the ground, front/entrance +Z, footprint
  `w*2 x d*2` m. Node-name conventions: `roof*` -> cutaway fade (and shadow toggle), `lamp*` -> emissive
  glow at night (+ nearest-lamp point-light pool on Ultra), optional `door_N` (swing when the stall's
  horse is out) and `straw_N` (tinted by cleanliness). Ground-like materials (`sand*`, `grass*`,
  `stone*`, `tile*`) darken and gain sheen in rain. `jumping.glb` gets `jump_vertical` / `jump_oxer`
  props placed on the logical jump positions (`jumpPlacements()`), so jumps still line up with `jumpT`.
* **Props / vegetation**: tree_oak / tree_round / tree_pine replace the procedural trees, `hedge` (2 m
  segments) the hedgerow, `bush` / `flowers` / `hay_bale` are scattered inside the hedge line. Each file
  is merged per material into InstancedMeshes with the wind-sway shader. Unknown extra props in the
  manifest get a small deterministic scatter automatically.
* **Characters**: `horse.glb` (clips idle/walk/trot/canter/jump/graze; Coat/Mane tinted; `mark_*` and
  `tack` toggled per horse; dapple via onBeforeCompile object-space cellular noise; playback rate =
  ground speed / stride * clip length; jump clip scrubbed by `jumpT`; foals scaled). `person.glb` for
  staff and the lunge handler (Shirt/Pants/Skin/Hair tinted by role, `hat`, `prop_bucket` only while
  carrying). Both cloned with `SkeletonUtils.clone` and driven by an `AnimationMixer` with crossfades.
  Views only depend on the `HorseRig` / `PersonRig` interfaces, so procedural and GLB rigs are swappable.

### Rendering pipeline
* Ultra: MSAA half-float target -> RenderPass -> GTAO -> subtle UnrealBloom (stronger at night) ->
  OutputPass (ACES) -> grade pass (split toning, saturation/contrast, vignette, golden-hour and
  after-rain sun shafts from the sun's screen direction). VSM soft shadows (radius 5). PMREM sky
  environment, critters, decals, sparkles, lamp point lights.
* Performance: no AO/bloom/VSM, FXAA instead of MSAA, fewer particles/critters/decals, 1024 shadows,
  slower environment re-bakes. The grade pass stays (cheap).

### UI
* Chunky rounded panels, Fredoka/Nunito fonts bundled from `@fontsource` (OFL, served locally),
  inline multi-colour SVG icons (`ui/icons.ts`), every stat/meter paired with an icon, all care
  meters "full bar = good" (Energy, Tummy, Happy, Legs).
* Juice: squash on press, pop-in panels with overshoot, money counter roll, star sparkles when the
  farm rating rises, confetti on podium finishes, 3D sparkles on happy events (`celebrate` event).
* First-time picture guide (5 steps, skippable, replayable from Settings) and the "Next:" helper.

## Polish round 1

* **Start screen** (`ui/startScreen.ts`): Ken Burns pan over `public/ui/title.jpg`, bouncing horseshoe
  logo, drifting sparkles; Play / New farm / Settings. New farm offers *Little farm* (default;
  `core/starter.ts` builds barn, ring, grassy field, paths, decorations, a calm horse and a groom) or
  *Empty field*. Starting a new farm over an existing save reloads with a `sessionStorage` flag.
  The loading screen shows the same picture blurred.
* **Gentle early game**: the first 7 days bills are half price (`starterWeek()`), and a one-time
  $10,000 gift arrives if money drops below $3,000 in the first month.
* **Grassy Field (paddock, 6x6)**: resting horses are turned out during the day (`maybeTurnOut`) or
  sent with the Field button. Tasks `toPasture` / `grazing`: wander, play-trot/canter, roll, graze
  (GLB `graze` clip or procedural head-down), then walk home at dusk. Training can fetch a horse
  straight from the field.
* **Ground cover** (`world/groundCover.ts`): instanced swaying grass tufts and wildflower patches,
  density by quality, hidden on tiles with buildings/paths (re-filtered on layout changes), tinted by
  pasture health. Terrain shader adds drifting cloud shadows (clear weather, daytime).
* **Readability**: hover name tags for horses / staff / buildings (footprint glow for buildings,
  warm emissive tint for horses), heart-and-star selection ring, fresnel rim light on coats
  (`render/rim.ts`, stronger for dark coats and at night). Fireflies are now sized in world units.
* **Jumps**: fences are placed perpendicular to the track at the logical jump positions; the horse's
  arc is centred on the fence (lift 1.15 m, nose-up/nose-down pitch, jump clip scrubbed by `jumpT`).
  Take-off plays the jump sample; landing kicks up dust and, on a clear jump, sparkles and an
  occasional "Yay!" bubble.
* **Performance**: adaptive pixel ratio (drops when frames exceed ~32 ms, rises after sustained
  <18 ms), shadow map re-rendered only when the sun/view moved or (every 2nd/3rd frame) while
  horses or staff move, static meshes of procedural buildings merged per material
  (`render/mergeStatic.ts`), instanced vegetation with instance-aware bounding spheres. Debug overlay:
  `?debug` (FPS, ms, pixel ratio, draw calls) and `?fixedres`.
* **Audio samples** (`public/audio/sounds.json`): decoded with WebAudio and preferred over synthesis;
  one-shots get ±5% pitch, stereo pan and distance attenuation; `hoof_dirt_N` / `hoof_sand_N`
  variants per footfall; `rain_loop` / `birds_loop` loop with trimmed MP3 padding; `music_farm`
  plays with a 2-4 s gap, its own volume slider, and ducks under cheers/fanfares. Game events emit
  `sfx` on the bus (feed -> chew+snort, buy -> neigh, foal -> foal, build, coin, show win -> cheer +
  fanfare, wash, jump, star). Synthesized UI clicks are kept.

## Polish round 2: things kids love to do

* **Care mini-games** (`ui/careGame.ts`): tap a horse at home or in the field (or the Cuddle button on
  its card). The farm pauses, a stabled horse steps onto the walkway, the camera eases to a close-up
  (rig `minDist` lowered to 6.5, `lift` raises the look-at point to the horse's body, small decorations
  between camera and horse are hidden until it closes) and three big modes are offered: **Pet** (stroke the horse; hearts,
  snort sample), **Brush** (DOM mud blobs projected from horse-local points; rub them away),
  **Treats** (drag a carrot/apple onto the mouth; chew sample, `graze`/munch animation and a
  shrinking 3D carrot/apple prop). No fail state; each mode ends with praise + confetti. Effects go
  through `careHorse()` (morale, tummy, stall cleanliness) and count towards stickers.
* **Progress & stickers** (`core/progress.ts`): lifetime `counters` and per-day `today` maps in the
  save; `bump()` is called from logic (lessons, jumps, rides in the rain, rolls, foals, ribbons, treats,
  pets...). 24 stickers with conditions in `checkStickers()`; new ones emit `sticker` (pop + confetti +
  chime; pops are queued one at a time and wait while a card, show or care screen is open). Album panel "Stickers".
* **Read aloud** (`ui/speech.ts`): speechSynthesis with a friendly English voice at rate 0.95; speaker
  buttons on the Next hint, panel header, toasts, guide, story card and care screen; Settings toggle
  auto-reads hints, guides, stories and praise. Hidden when unsupported.
* **Naming**: popup with a text box and a "Pick for me" dice of kid-friendly names when buying, when a
  foal is born (`foalBorn` event) and from the horse card (tap the name).
* **Show day** (`render/showScene.ts`): when a horse competes, ~11 s skippable scene before the results:
  letterbox, crowd of person.glb clones in random shirts bobbing along the fence, grandstand and bunting,
  a copy of the horse performing on the matching venue's figure (dressage serpentine / jump course with
  real jumps / gallop), then the podium with a spinning trophy or rosette, fanfare. The horse trailer
  (`world/trailer.ts`) drives up the entrance road when a horse is bought and away when one leaves for a show.
* **Bedtime story**: at 21:00 once per day, a summary card of `today` (jumps, lessons, ribbons, foals,
  treats, money earned) with a "Tomorrow:" tip from the Next helper; the farm pauses until closed.
* **Fixes**: grazing horses roam only within 4.2 m of the field centre (heads stay ~1.3 m inside the rails)
  and are clamped there after separation; simple pairwise separation for free horses and walking staff
  (`sim/separation.ts`); the FPS readout only appears with `?debug` in the URL.
* **horse.glb accessories**: nodes named `acc_*` (horn, flower crown, bow, blanket, party hat) are hidden on
  every instance in `GltfHorse`, like the `mark_*` markings and `tack`; a dress-up wardrobe can toggle them later.

## Polish round 3: dress-up, unicorns, mud, crowds, cosy barns, juice, accessibility

* **Wardrobe** (`horses/wardrobe.ts` logic, Dress up mode in `ui/careGame.ts`): saddle, tail bow, flower crown,
  blanket and party hat map to horse.glb nodes (`tack`, `acc_*`). Bow and blanket take a colour swatch (tints the
  per-horse clone of the `Bow` / `Rug` material). Saved per horse in `Horse.outfit`; `lookSig()` lets the horse view
  re-apply looks cheaply, show-day copies are built from the same data. The saddle and blanket replace each other
  (they share the back). Unlocks: crown at 3 stickers, blanket at a 2-star farm, party hat at 8 stickers, with a
  one-time "New in the wardrobe" toast (`announceUnlocks`). At shows every pretty item adds a little to the score
  and a chance at the Best Dressed rosette (extra prize, `best_dressed` sticker).
* **Unicorns**: `HorseSpec.unicorn`. `GltfHorse` shows `acc_horn`, a pearly coat with a shifting pastel sheen
  (`addPearl`, shared `horseFx.uTime`) and a pastel rainbow mane/tail (`addRainbow`, object-space hue, no UVs);
  the horse view emits soft sparkles around them. One visits the Horse Shop on full-moon evenings (every 10th day,
  `isFullMoon`) and sometimes with the weekly horses on a 3-star farm; foals of a unicorn are unicorns 12% of the
  time (30% if both parents are).
* **Mud on the coat**: brushing clones the body geometry once and adds a per-vertex `aMud` attribute; the Coat
  shader shapes it with object-space noise into blotches. Pointer rays hit the skinned mesh (three's skinned
  raycast), the hit's barycentric bind-space point erases mud in a radius; flecks of dirt and water fly off.
  Keyboard (Enter on the horse) scrubs the muddiest spot. The procedural horse keeps the old screen-space blobs.
* **Show crowd**: person clones get skin tones and hair colours from a diverse palette, random hat / cap /
  ponytail, some wave (bone offsets on top of the idle clip), 30% are children (scale 0.65); flags flutter on
  poles (vertex wave) and balloon bunches bob at the corners.
* **Barns**: a fixed pool of warm point lights (2 or 3, never added/removed, so no shader rebuilds) follows the
  barns nearest the camera and fades in with the roof cutaway; brighter straw; an additive glow disc sits under
  the selected horse (above the straw when stabled). The lamp light pool also no longer toggles `visible`.
* **Juice**: one delegated click handler gives every button a click sound and a tiny pop; quiet actions (rest,
  train, field, retire) got sounds; a happy nicker and floating hearts (`render/hearts.ts`) when Happy crosses
  80; idle fidgets in `GltfHorse` (tail swish, quick head turns, weight shift) applied as model-space bone
  offsets after the mixer, with bones reset to rest first so nothing accumulates; the farm cat or dog sometimes
  walks into a barn along the paths (`WorldDecor.barnRoute`) and says hello.
* **Accessibility**: visible focus rings; Esc skips the show, presses the main button of the top card, closes
  the care screen or the open panel; modals focus their main button; Space/Enter on a focused button never
  triggers game shortcuts; care games, treats, wardrobe and swatches all work from the keyboard. Meters use
  stripes (low) and dots (middle) plus a "!" so colour is never the only cue. Settings "Calm motion" (defaults to
  the system reduced-motion preference): instant camera turns/zooms, a steady wide shot at shows, slower
  turntable, few confetti pieces and sparkles, no looping wiggles.

## Polish round 4: touch, Biscuit, jobs, photos, seasons, moon, smaller start

* **Highlight fix**: hovering / selecting a horse no longer adds a warm emissive tint (it washed out white coats
  and turned black ones tan). Instead `addRim` exposes its strength uniform (`mat.userData.rimK`) and the horse view
  brightens the cool rim; very bright coats get a weaker base rim (dark ones a softer one); the warm floor glow
  only shows inside stalls, and the roof cutaway now goes fully clear when zoomed in so its colour never tints horses.
  The flower crown geometry is enlarged once about its own centre (shared by all horses) and its petals glow a little.
* **Touch**: pinch zoom, two-finger pan and twist-to-rotate (`CameraRig.rotateBy`); long-press (550 ms, finger or
  mouse) opens the horse card or names the building; taps forgive near misses (`horseNear`, 56 px on touch);
  bigger targets on coarse pointers. Below 900 px wide the top bar and toolbar wrap and the side panel and build
  palette become bottom sheets; below 520 px everything compacts further (wardrobe becomes a bottom tray).
* **Biscuit** (`ui/tutorial.ts`): the farm dog helper replaces the old modal guide. Steps: barn, buy a horse, pet it,
  three path tiles, a riding ring, train. Each step has a "done" test on game state, steps already done are skipped
  (the Little farm starts at "pet"), a bouncing arrow finds the first visible target button (or the horse on screen),
  the bubble never blocks play, reads aloud when that setting is on, and progress lives in `GameState.tutorial`
  (-1 = finished or skipped; older saves count as finished). Settings, "Show me the guide again" restarts it.
* **Daily jobs** (`core/jobs.ts`): three jobs a day (one care, one building, one fun job) picked from what the farm
  can do, measured with the `today` counters (new counters: `fed`, `paths`, `fielded`, `built_<kind>`), $250 each and a
  $500 bonus + "Busy Bee" sticker for all three. Compact, foldable card (`HUD.updateJobs`).
* **Photo mode** (`ui/photoMode.ts`, lazy): hides the UI, normal camera controls frame the shot, three frames;
  "Snap!" renders a frame, copies the WebGL canvas, draws the frame, corner stickers and a caption, downloads a PNG
  and keeps a 200 px JPEG thumbnail in `GameState.photos` (max 12) for the Photo album in the sticker book.
* **Seasons** (`world/seasons.ts`): a week each, blended over the last half day. Terrain gets `uSeason` (tint) and
  `uSnow` (patchy then full snow), ground-cover tufts tint and hide under snow, deciduous leaf materials blend to
  blossom pink / orange / frosty pale and evergreens get a snow dusting (`setSeasonLeaves`), one Points draw call of
  petals / leaves / snowflakes wraps around the camera target (all motion in the vertex shader). In winter the rain
  falls as snow and horses without their own blanket wear a red one. The HUD date shows the season.
* **Moon moment**: the sky shader draws a full moon (`moonDir`, `moonVis`) and stars closer to the horizon; on
  full-moon evenings (when the unicorn visits) the camera tilts up for ~7 s (`CameraRig.tiltGoal`) with a caption.
* **Code splitting & loading**: `main.ts` shows the loading card at once and downloads the game chunk alongside
  the models (progress %, rotating tips). three.js is its own long-cached chunk; the care game, show scene,
  sticker book and photo mode are dynamic imports, prefetched quietly 8 s after start.

## Polish round 5: snow that reads, riding, lessons, personalities, save slots

* **Winter** (`world/winter.ts`): snow on the ground is darker and cooler (drift noise, blue hollows, tiny glints),
  the sun is a little weaker and the hemisphere light bluer in snow, and exposure drops a touch, so white fields
  keep their shape. `addSnowCap` patches lit materials once (structures, vegetation, world decor; path tiles are
  skipped via `userData.noSnow`) so anything facing up (roofs, rails, tree tops, hay) gets a snow cap from a shared
  `snowCap` uniform; arena sand and dirt turn darker and trodden (`setTrodden`). Horses breathe little frosty puffs
  (`'breath'` dust particles). Late winter (day 4+ of the season): coloured string lights along every barn front
  (glow brighter at night) and a decorated tree by the welcome sign. Autumn: a pile of pumpkins by each barn.
* **Go for a ride!** (`ui/rideMode.ts`, lazy chunk; "Ride!" on the horse card): chase camera behind the horse, an
  on-screen stick (touch/mouse) or arrows/WASD (hold to speed up, Shift = canter, Space/Jump button = hop). Ground
  speed eases to the gait's true speed (`WALK/TROT/CANTER_SPEED`), which is what the clip rates are synced to via
  `strideMetres`, so feet don't slide. Buildings block (grid occupancy; rings, jump fields and paddocks are open),
  little logs give automatic hops, and 7 golden horseshoes (+$50) and 3 carrots (happier horse) are scattered on
  free grass, new every day (`GameState.rideItems`). A child rider (person.glb at kid size with a sitting pose made
  from leg-bone offsets) sits on the saddled horse; the farm is paused, the ridden horse animates (`HorseView.rideId`).
* **Riding lessons** (`sim/lessons.ts` + `render/lessonView.ts`): weekday mornings at 9:30, one or two children walk
  in from the road along the paths to the riding ring; the calmest free horse is lunged with a child on board
  (forced `lunge` mode, so the existing trainer-and-line visual shows); then they pay ($180 each, +1 reputation),
  wave goodbye and walk home. All visuals are derived from `state.lesson` and the clock.
* **Personalities & friendships** (`horses/personality.ts`): Cheeky (trots about the field), Sleepy (rests faster,
  dozes head-down at night), Brave (small jumping bonus), Shy and Cuddly (love pets more), Greedy (hungrier, nose in
  the manger). Shown on the horse card with an icon and a one-line meaning. Horses grazing in the same field for 3
  game hours become best friends (one each): they graze side by side and hearts float up between them.
* **Sticker pops vs Biscuit**: a pop that would cover Biscuit's arrow or bubble moves to a second slot or waits;
  after a few tries it shows and the arrow hides for those seconds. Toasts sit higher while Biscuit is around.
* **Save slots** (`core/save.ts`): three farms. Slot 0 keeps the old save key (old farms appear in slot 1 on screen).
  The title screen shows a card per slot with a thumbnail (captured with saves, at most every 30 s), the farm name
  ("<first horse>'s Farm") and day / horses; empty slots start a new farm there; × deletes after a confirm.
  Nothing is saved until a farm has actually been started.

## Polish round 6: new sounds & clips, letters, tricks, bigger UI

* **Sounds**: `AudioEngine.setLoop(name, level, rate)` drives named loops. Ride mode plays `gallop_loop` at trot and
  canter (volume and rate follow speed) or `snow_steps` in winter, `ride_sting` on start, `woosh_jump` on hops and
  `collect` for horseshoes / carrots. `nicker` is the happy-horse sound (falls back to a pitched neigh),
  `kids_laugh` when lesson children arrive and leave, `jingle_bells` now and then near the barns on late-winter
  evenings.
* **person.glb clips**: `PersonRig.pose` ('wave' | 'cheer') plays the authored clip when present (bone-offset or
  arm-group fallbacks otherwise); riders use the `ride` clip (leg-bone bending only without it); lesson children
  wave; the show crowd switches to `cheer` when the prize appears; tapping a helper makes them stop, wave and say hi.
* **Snow at dusk**: season particles cap their point size (9 px) and fade out within ~4-12 m of the camera; in snow
  the sky light, sun colour and fog are pulled towards neutral cool tones so dusk stays bluish-white.
* **Letters from Grandma Rose** (`core/letters.ts`): eight letters over the first three weeks (at most one every two
  days, daytime, never over another card / ride / photo / the first-day tutorial), each with a small goal measured
  from lifetime counters and a gift (money or free decorations: `GameState.freeDecor`, shown as "Gift: N free" in
  the build palette). A final letter when the farm reaches 3 stars (sticker "Grandma's Star"). Read-aloud aware.
* **Tricks** (`horses/tricks.ts`): Bow, Nod yes, Wave a hoof, Spin; three practices learn one (90 game minutes rest
  between practices, cheeky/brave horses learn faster). Tricks are bone rotations layered after the mixer in
  `GltfHorse.applyTrick` (body/neck/head/front-leg bones; spin turns the model), with a group-based fallback in the
  procedural horse. Show off from the card, the care screen ("Trick!"), or the daily **Talent show** in the Shows
  panel: `ShowScene.playTalent` reuses the crowd staging (now `ShowScene.stage`), the horse performs each trick, the
  crowd waves then cheers, a rosette pops and the horse earns $300.
* **Settings**: Word size (Normal / Big) and Big buttons (`html.text-big`, `html.big-buttons`).
* **Kid-friendliness fixes**: Cuddle / Dress up / Ride are never greyed out; tapping them when the horse is busy,
  tired, hurt or a baby gives a kind reason instead. The ride Home button is bigger, the phone "Next" hint wraps
  instead of being cut off, and helpers react when tapped.

## Polish round 7: farm friends, horse types, paint, rainbow, quieter hints, performance

* **Farm friends** (`structures/friends.ts`, `world/animals.ts`): Chicken Coop (4 hens), Goat Pen (2 goats), Bunny
  Hutch (3 bunnies), Duck Pond (3 ducks): a "Farm friends" tab in the build palette. Homes are `friend` structures
  (no door / path needed: `needsPath()` in defs). Animals are visual only: they wander around their home (bunnies
  visit nearby flower beds, ducks swim on the pond and waddle round it, goats stay in the pen and sometimes climb
  the hay and do the `hop` pronk), steering around other buildings via grid occupancy. GLBs flagged `"animal": true`
  in the manifest load into `assets.animals` and are used automatically (clip rate = speed / strideMetres, ducks float
  9 cm deep, per-animal tints for hens / bunnies / goats); without them, one-draw-call toy placeholders. Hens lay up
  to 3 eggs every morning (`Structure.eggs`, max 8): tap the eggs to sell them ($40 each); tap an animal for a sound
  (cluck / bleat / boing / quack), a bubble and a heart. Each kind of farm friend adds to the facility score and a
  morning happiness boost for the horses. Stickers for each animal, 10 eggs, and a rainbow.
* **Horse types** (`horses/breeds.ts`): Riding horse, Pony, Draft horse, Arabian. Proportions are applied at runtime
  on the shared rig: model scale (size), `u_*` leg bone length, `body` bone width, raised tail (Arabian); the clips key
  bone scale, so the scales are re-applied after every mixer update, and the feet are put back on the ground by
  measuring the skinned body's bounding box before and after. Drafts get white feather tufts on the lower leg bones,
  ponies a fluffy mane. Types nudge stats and price (ponies are cheaper and calmer and are picked first for riding
  lessons), the breed name matches the type, older saves derive the type from the breed, and foals take a parent's
  type (pony x draft gives a riding horse). Shown as a chip on the card and in the shop.
* **Paint** (`structures/paint.ts`): tap a barn, feed barn, wash bay, breeding barn, coop, hutch or goat pen, then
  "Paint": 8 wall and 8 roof colours plus "Like new", saved in `Structure.paint`. The building's wall / roof materials
  are cloned once (procedural shared materials stay untouched); copies of roof materials keep fading with the cutaway.
* **Rainbow** (`world/rainbow.ts`): when the rain stops in daylight, a soft see-through rainbow arcs across the view
  for ~30 s with the `rainbow` sound. **Puddles**: hooves on wet paths near a puddle splash water and play `splash`.
* **Next hint**: shown when its text changes (something new to do) and once after 30 s without any input; it fades
  out after 8 s otherwise.
* **Performance** (20 horses, 10 staff, 80 decorations, 16 farm animals, Performance preset, 1280×800):
  draw calls 846 -> 384 (without the shadow pass) and 1924 -> 796 (with it); visible meshes 1907 -> 1027.
  - `render/colorMerge.ts`: flat-coloured meshes (no textures, opaque, not emissive) are baked into vertex colours
    and merged per (roughness, metalness, side, shadow flags) into a few meshes that share one material for the
    whole farm: authored buildings (lamps, glass, water, wet ground and paintable walls / roofs, doors, straw and
    roof parts stay separate), fences, and the still world scenery. `mergeSkinned` does the same for the flat
    primitives of skinned characters (people, farm animals, horse muzzle / eyes / hooves) sharing one skeleton.
  - `render/decorInstancer.ts`: every placed decoration of a kind is drawn by a few InstancedMeshes (one per
    material); the per-decoration group stays empty for placement, picking, lamp markers and hiding.
  - Snow caps now apply after vertex colours, and characters use their own merged material set (no snow on heads).

## Polish round 8: authored homes, animal life, rainbow v2, shiny coats, Farm Day

* **Authored farm-friend homes**: `coop`, `goatpen`, `hutch`, `duckpond` are structure kinds in the asset loader, so
  their GLBs replace the procedural homes (same path as other buildings: roof nodes fade, colour merge, paint).
  Manifest extras are kept in `assets.structureMeta` and turned into a per-home `Layout` in `world/animals.ts`
  (only when the GLB actually loaded; procedural defaults otherwise): coop / hutch `doorway` (foot of the ramp) and
  house spot, goat `perches` ([x, z, topY]: goats climb and stand at that height, with the pronk), hutch log tunnel
  (bunnies hop through it), pond `water` ellipse (swimming area, surface height) and `duckHouse` (ducks keep out of
  that square while swimming, and sometimes waddle up to it). Eggs are laid in a little cluster beside the coop door.
* **Animal life**: at dusk (19:45) hens and bunnies walk to the ramp, up into the house and disappear until 6:15;
  ducks doze on the water (idle clip nearly frozen, head tipped, slow low bob). Summer nights: fireflies over ponds
  and flower beds (one additive Points draw). Positions, headings and "in bed" are saved in `GameState.animals`
  (by home id and index) and restored on load. Taps: bigger invisible hit spheres (0.75 m, goats 1 m) plus a
  48 px nearest-animal / eggs fallback for touch (`AnimalView.pickNear`). Hens stay inside their run.
* **Rainbow v2**: a thin (inner radius 0.92), pure-coloured, additive arc, depth-tested, standing square to the view
  just in front of its centre, so nearer things hide it and its ends fade into the farm. (The farm camera almost
  never shows the real horizon, so an arc out there could not be seen.)
* **One celebration at a time**: happy toasts (`good` / `money`) queue and show ~1.9 s apart (max 4 waiting), never
  while a sticker pop is up; sticker pops wait for a happy toast; confetti at most once every 3.5 s.
* **Shiny clean coat**: a full brush (`lastBrush`) and a wash (`lastWash`) within a day set `shinyUntil` for 24 h:
  glossy coat and mane (low roughness, stronger environment reflection), occasional sparkle glints, a toast.
* **Farm Day** on the bedtime card: six big-number tiles (eggs, rides, lessons, shows, trick practices, money earned)
  from today's counters (`trickPractice` is new).

## Polish round 9: quality pass (grading, contact shadows, mix, words, robustness, loading)

* **Colour grading** (`render/grade.ts`): every model / procedural material is graded once on load — plain colours
  are capped at ~0.8 sRGB luminance (pale sand, cream walls and white rails no longer clip), very light textured
  materials (sand, dirt, turf, trim...) get x0.84. Tone mapping is now `NeutralToneMapping` (keeps the toy colours
  without ACES's yellow shift), sun x2.2 / hemisphere x1.75 / environment 0.45 (night 0.2), a slightly brighter
  morning key. Terrain grass is desaturated (mix 0.72 toward grey, a cool tint); seasons' light floor is lower.
  A rainbow never appears in winter (`seasonOf`).
* **Contact shadows on Performance** (`render/blobShadows.ts`): when ambient occlusion is off, one InstancedMesh of soft
  radial blobs sits under horses (stretched along the body, shrinks while jumping), lunge trainers, helpers, lesson
  kids and farm animals (not while swimming or in bed; goats on their perch height). Sources register a
  `blobs(push)` callback; one draw call for all.
* **Audio mix** (`audio/audio.ts`): each decoded sample's integrated loudness is measured in an OfflineAudioContext
  (BS.1770-style K-weighting, 400 ms blocks, -70 / -10 LU gates; `measureLoudness`) and a per-sample gain brings it,
  as actually played (sample gain x mixer gain x category level), to its category target: one-shots -20 LUFS,
  hooves -26, loops (rain, birds, gallop, snow steps) -32, music -28. `audio.loudnessReport()` returns the table.
  Master chain: gain -> gentle compressor (-18 dB, 3:1, soft knee) -> fast limiter (-3 dB, 20:1).
* **Words**: long sentences in `ui/strings.ts` cut to about 12 words or fewer; spoken text must match what is on
  screen — the Next hint is only read out while it is visible, finished jobs read "job. +$250" like the card shows
  (a folded phone jobs card peeks open for 4.5 s), sticker pops hidden behind a card are not read.
* **Robustness**: a 30-day fuzz (random taps / buttons / builds / demolishes / paths / buys / sells / hires / fires,
  desktop + phone) found a GPU leak: character rigs never freed their skeleton bone textures or their merged skin
  geometry (lesson kids every day, sold horses, fired helpers, demolished animal homes). `disposeOwned(root)`
  (`render/colorMerge.ts`) frees bone textures plus geometry / materials flagged `userData.owned`; horse view also
  frees the lunge trainer rig and lunge line.
* **Loading**: models are Draco-compressed (5.95 MB -> 1.23 MB). `npm run compress-models` (tools/compress-models.mjs)
  copies each not-yet-compressed `public/models/*.glb` to `models-src/` (kept, not shipped) and writes the Draco
  version in place; run it after the Blender scripts re-export. The decoder is three's own copy in `public/draco/`
  (wasm + wrapper, JS fallback) loaded from the site, never from the internet; workers are disposed after loading.
  Uncompressed GLBs still load fine (the decoder is only used when a file needs it).

## Fix pass: camera, phone bottom bar, realistic horse

* **Camera** (`render/camera.ts`): two modes. The farm view is the original high, steep isometric-style overview
  at every zoom (pitch 54° far to 48° nearest, closest distance 34 m, default 92 m; tall phone screens get a
  wider vertical FOV and step back to fit the starter farm via `fitDistance`). Only explicit close-ups
  (`beginCloseUp` / `endCloseUp`: care mini-game, ride mode, show day) may come close and look lower; ending one
  returns to the overview where the player was. The full-moon moment and "find horse" no longer swoop down.
* **Phone bottom bar**: at <=520 px the tools are a 6-column grid (two rows, sub-labels hidden); the jobs chip,
  hint line, Biscuit and toasts are placed above the bar from its measured height (`--bar-h`, set by a
  ResizeObserver in hud.ts), so nothing covers a tool button (checked at 360x780, 390x844, 412x915). Cards
  (naming a horse, letters) now sit above open panels; sticker pops stay in the top hint slot.
* **Realistic horse** (`horses/gltfHorse.ts`): detected by its `Head` bone. Toy bone names are aliased
  (`REAL_BONES`), coat colour multiplies the `Coat` detail texture, `Hair` takes the mane colour, model scale 0.9
  (ponies / drafts scale as a whole, draft feathers on the ankles). Gait clips are synced to ground speed via
  strideMetres; ride mode at full stick plays `gallop` at 9.2 m/s. Missing clips fall back: play -> rear (rare,
  4+ hearts), sleep -> graze pose held at 40% (standing doze), nuzzle -> head turn, shake -> body wobble.
  Dress-up pieces (horn, flower crown, party hat, bow, blanket) and a simple saddle are built in code and
  attached to the Head / Neck_02 / Bone_001 bones when the GLB has no acc_* / tack nodes. The procedural toy horse
  (no-models fallback) is unchanged.

## Polish round 10: charm & bonding

* **Friendship hearts** (`core/bond.ts`): `Horse.bond` 0..100 (20 per heart, 0-5 hearts), daily cap 26. Grows from the
  kid's own care: pet / brush (+6), treats (+3, favourite +7), rides over 12 s (+9), tap-and-hold petting in the
  world (+1.5 per pulse; `input.ts` long-press repeats while held). The first bit of care fills the first heart.
  `bondUp` event -> toast, heart burst, `heart_pop`. Hearts row + favourite treat on the horse card. Stickers
  "Good Friends" (3 hearts), "Best Buddy" (5), "Postcard Fan" (5 postcards).
* **Favourite treat**: carrot / apple / sugar cube (tray of three in the care game); the first favourite says
  "X LOVES carrots!" and marks it in the tray from then on.
* **3 / 5 hearts**: opening a 3+ heart horse's card calls it to its paddock gate (`callHorse` / `Horse.lure`);
  5-heart horses follow the pointer / tap along the fence (`lureFollowers`, grazing AI walks to the clamped point).
* **Life moments** (`HorseRig.setMoment`, director in `HorseView.life`): sleep at night in stalls / fields (and
  after-lunch naps for sleepy horses) with a "z z z" sprite and the positional `sleep_breath` loop; shake after
  a wash and when rain stops (`horse_shake`); best friends nuzzle (friend turned to the horse's left, facing it);
  4+ heart horses sometimes play. Clips when the GLB has them, otherwise fallbacks (see the fix pass).
* **Night lift**: moonlit blue key, brighter neutral fill, exposure 1.26, warm additive lamp pools under every
  lantern (`render/lampPools.ts`, one draw call), dimmer petals at night.
* **Postcards** (`ui/photoMode.ts`): 720x480 card (picture, frame charms, farm name, day + season, a stamp and an
  optional sticker from the kid's collection), JPEG <= 60 KB, album of 24 in the save (oldest dropped if storage
  is full). Preview with Save to device; full-screen Photo album from the Stickers screen (`stickerBook.openAlbum`:
  page through with `page_turn`, save, throw away). `camera_click` on snap.
* **Settings**: Reduce motion (no confetti, fewer particles, no swoops), Big text, Read aloud, Left-handed
  (mirrored bottom bar, `html.left-handed`), all in localStorage.
* **First 5 minutes**: a Playwright "kid" that only follows Biscuit and the Next hint found dead ends: Train while a
  horse walked to the field said "busy" (now it turns round; while walking home / washing it trains on arrival,
  `Horse.trainNext`), the naming card was hidden under the panel on phones, "Get more stars" gave nothing to tap
  (Next now names today's jobs with where to tap, making friends, decorating or a ride), My Horses opens at the
  horse the hint names, and the care close-up framed the horse tiny on phones (now fitted to the screen, petting
  amount independent of screen size).
