# Equinox Realms

An open-world horse riding, racing and discovery game for **Godot 4.7** (Forward+ on desktop, Mobile renderer on phones, Jolt Physics).

Ride through four worlds, each a real town you can gallop into with open country all around it (4 km x 4 km each): **Bloom Heart City**, **Snowville**, **Dry Sandy Town** and **Rainy Hills**. Win 2 races in a world to open the next one; finish Rainy Hills and Prismara, the flying crystal feather-wing horse, comes down from the sky to join your stable. Race for new horses, bond with your stable, and follow the hints toward something nobody will tell you about.

## Play it in your browser
**https://seanmallan316.github.io/Horse-game/** (latest build, updated with every release; desktop Chrome/Edge/Firefox recommended, click the page once to enable sound).

The web version uses Godot's Compatibility renderer, so a few desktop-only effects (volumetric fog, SSAO/SSR, subsurface, hoofprint decals, shell manes) are skipped there. Publish a new web build with `tools/publish_web.sh`.

## Run it
Open the folder in Godot 4.7.x and press Play, or:
```
godot --path .
```

## Controls
| Action | Keyboard / mouse | Gamepad | Touch |
|---|---|---|---|
| Ride | W A S D (camera relative) | Left stick (push further = faster gait) | Left half: virtual stick |
| Spur on / ease off | Shift (tap up a gait, hold to gallop) / Ctrl | A (hold = gallop) / B | Gallop button |
| Jump / Rear | Space / R | X / Y | Jump / Rear |
| Interact | E | RB | Act |
| Camera | Mouse, wheel to zoom | Right stick | Right half drag |
| Map / Menu | M / Esc or Tab | Back / Start | Menu |
| Spur burst (while galloping) | Shift again | A again | Gallop again |
| Photo mode | P | | |
| Camera style (chase / side tracking / front / wide) | V | Right stick click | |

## Project layout
| Path | What lives there |
|---|---|
| `scripts/core/` | Autoload managers: `Game`, `Worlds` (WorldManager), `Horses` (HorseManager), `Races` (RaceManager), `Inventory`, `SaveData`, `Lore`, `Net` (multiplayer), `Audio` |
| `scripts/world/` | `WorldGen` terrain math, `WorldDefs` world data, `TownPlan` (street plan, lots, props, race routes), `TownKit` (procedural houses/roofs/windows/props in Poly Haven materials), `Town` (merged town meshes, colliders, fountain, pond, stream, mill), streamed terrain + Jolt heightfields, wind grass, scatter, rivers, landmarks, atmosphere (day/night, weather, rainbows) |
| `scripts/horse/` | `Horse` (CharacterBody3D), `HorseRig` (model, coat, AnimationTree), `HorseGait` (procedural gaits baked into clips), brains (player, race AI, network), effects |
| `scripts/rider/` | Procedurally posed rider and the stable NPCs |
| `scripts/ui/` | All menus, HUD, map, compass, touch controls |
| `shaders/` | Terrain, grass, sky, water, coat patterns, crystal, hair, portal |
| `assets/` | Horse and rider models (CC-BY, see CREDITS.md) and synthesized audio |
| `tools/` | `check_scripts.sh` (compile all scripts), `shot.sh` (headless screenshot), `lab.sh` (horse animation strips), `gen_audio.py` (sound synthesis) |

## How the big systems work
- **Worlds**: each world is described in `WorldDefs` (terrain shape, palette, weather, flora, and its `town` block). `WorldGen` turns that into a deterministic height function shared by rendering, physics, AI and the map. Terrain streams in 64 m chunks with three LODs plus one coarse far mesh including the mountain ring.
- **Towns**: `TownPlan` lays out avenues, a ring road, lanes and a central square on a 1 m occupancy grid, then fills the street frontage with building lots and places lamps, trees, bunting, benches, market stalls, snowmen, bridges and the mill. The ground under the town is levelled; the terrain shader paves the streets from an R8 mask of that grid. `TownKit` builds every house from parts (plinth, walls, cornices, framed windows with shutters and flower boxes, doors, shopfronts with awnings and signs, gable/hip/flat roofs, chimneys, icicles, vigas, domes) straight into per-material buckets, and `Town` merges them per ~100 m block (one mesh per block, one surface per material) with a Jolt box collider per house. Trees, lamps and benches are MultiMeshes.
- **Horse animation**: `HorseGait` describes real footfall patterns (walk 4-beat, trot diagonal pairs, canter 3-beat, gallop 4-beat) and bakes them into 1 s clips. `HorseRig` drives them with an AnimationTree BlendSpace1D on speed, with TimeScale = stride frequency so blends stay in phase, plus OneShots for jump/rear and a procedural SkeletonModifier3D layer (head turns, tail spring, ears).
- **Coat patterns**: the rest-pose position of every vertex is baked into a custom vertex channel, so `coat.gdshader` paints 12 pattern families (appaloosa, pinto, dapple, roan, dun, tribal paint, crystal veins, ember, frost, starfield, storm...) that stay glued to the body while it moves. Bond evolution deepens markings.
- **Races**: courses are generated from real terrain and landmarks. Rewards: 1st = a new unique horse, 2nd = a chest with a common horse, last = carrots and hay.
- **Progression**: win 2 races in a world to open the next (Bloom Heart City, then Snowville, Dry Sandy Town, Rainy Hills). The goal is shown under the clock, on the map and in the world splash. Finishing Rainy Hills triggers Prismara's arrival cutscene and she joins the stable. Lore stones and glimmers are optional; what happens when every world is fully complete is deliberately not documented in game. Old saves from the three-realm version are migrated (verdant_steppe to bloom_heart_city, pine_highlands to snowville, ember_canyons to dry_sandy_town).
- **Multiplayer**: host/join over ENet (LAN discovery included), up to 12 riders, 20 Hz snapshots with smoothing and dead reckoning, host starts races for everyone.

## Realism and effects (overnight pass)
- **Horses**: subdivided body mesh, matte hair sheen with hair-grain and muscle relief from ten anatomical muscle groups, coat variation, wet/sweat/mud states, glossy eyes, horn hooves, layered shell manes and tails that stream in the wind, visible breathing that follows fatigue, head shakes, ear posture.
- **Motion**: two-bone IK plants every grounded hoof on the terrain; acceleration/braking pitch, landing compression, turn lean; longer gallop reach.
- **Camera**: trauma shake from hoofbeats and landings, handheld drift, surge lag, FOV punch on spur and race start, look-ahead into turns, slow motion over big jumps, head-on countdown shot, opening flyover.
- **Post**: speed blur with chromatic fringe, sun flare occluded by terrain, raindrops on the lens, lightning flash, vignette, grain, menu blur.
- **World**: volumetric fog and god rays (desktop), SSIL/SSR, moving cloud shadows, cirrus, snow caps and snowfall, wet ground with puddles, river foam, wildflowers, surface relief on soil/rocks/foliage, hoofprints, clods and dust, breath vapour, pollen, fireflies, lightning storms with distance-delayed thunder, birds.
- **Sound**: stride-locked gallop breathing, saddle creak and tack, per-surface hooves, birdsong/crickets/river by proximity, realm reverb (canyon echo), crowd cheer, overtaking whooshes, thunder, music that swells with speed.
- **Racing feel**: spur burst, slipstream drafting, confetti finish.
- **Performance**: automatic quality fallback when the frame rate stays low; `--quality=0|1|2` override.
