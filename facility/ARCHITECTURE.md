# Meadowbrook Equestrian: Architecture

A browser-based isometric builder / management game for a horse training facility.
Three.js 0.170 + Vite 5 + TypeScript 5 (strict). No external runtime assets: every texture is
drawn to a canvas at startup and every sound is synthesized with Web Audio.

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
      audio.ts          synthesized wind, birdsong, hoofbeats (distance attenuated)
```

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
