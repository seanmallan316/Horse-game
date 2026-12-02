extends Node
## WorldGen (autoload): the deterministic shape of the current realm.
##
## Terrain, grass, scatter, water and every horse ask this node "how high is the
## ground here?", so visuals, AI and physics always agree. Call configure() with a
## WorldDefs entry when a realm loads.

const MOUNT_START := 1150.0   # foothills begin (distance from realm centre)
const MOUNT_FULL := 2300.0    # mountain wall at full height
const WORLD_LIMIT := 2000.0   # riders are turned back past this radius

var def: Dictionary = {}
var water_enabled := false

var n_hills := FastNoiseLite.new()
var n_swell := FastNoiseLite.new()
var n_detail := FastNoiseLite.new()
var n_mount := FastNoiseLite.new()
var n_warp := FastNoiseLite.new()
var n_patch := FastNoiseLite.new()
var n_river := FastNoiseLite.new()

# cached params (avoid dictionary lookups in the hot path)
var _hill_amp := 26.0
var _swell_amp := 5.0
var _detail_amp := 0.9
var _terrace := 0.0
var _river_depth := 0.0
var _mount_amp := 420.0
var _dry_bias := 0.0
var _dune_amp := 0.0

## The town at the centre of the current world (streets, lots, ponds, stream).
var town: TownPlan
var _t_core := 0.0
var _t_outer := 0.0
var _t_y := 0.0

## Rocks, trees and ruins register here for AI avoidance and quick queries.
## key: Vector2i cell -> Array of [Vector3 base, float radius, float top_height]
var obstacles := {}
var town_obstacles := {}   # same layout, owned by the Town (trees, fountain, stalls)
const OBST_CELL := 64.0


func _init() -> void:
	configure(WorldDefs.all()[0])


func configure(d: Dictionary) -> void:
	def = d
	var seed_v: int = d.seed
	_hill_amp = d.hill_amp
	_swell_amp = d.swell_amp
	_detail_amp = d.detail_amp
	_terrace = d.terrace
	_river_depth = d.river_depth
	_mount_amp = d.mount_amp
	_dry_bias = d.dry_bias
	water_enabled = d.water
	_dune_amp = d.get("dune_amp", 0.0)
	town = TownPlan.for_def(d)
	if town:
		_t_core = town.core
		_t_outer = town.core + town.blend
		_t_y = town.y
	obstacles.clear()

	n_hills.noise_type = FastNoiseLite.TYPE_SIMPLEX_SMOOTH
	n_hills.seed = seed_v
	n_hills.frequency = d.hill_freq
	n_hills.fractal_type = FastNoiseLite.FRACTAL_FBM
	n_hills.fractal_octaves = 3
	n_hills.fractal_gain = 0.42

	n_swell.noise_type = FastNoiseLite.TYPE_SIMPLEX_SMOOTH
	n_swell.seed = seed_v + 1
	n_swell.frequency = 1.0 / 150.0
	n_swell.fractal_type = FastNoiseLite.FRACTAL_NONE

	n_detail.noise_type = FastNoiseLite.TYPE_SIMPLEX_SMOOTH
	n_detail.seed = seed_v + 2
	n_detail.frequency = 1.0 / 38.0
	n_detail.fractal_octaves = 2

	n_mount.noise_type = FastNoiseLite.TYPE_SIMPLEX_SMOOTH
	n_mount.seed = seed_v + 3
	n_mount.frequency = 1.0 / 900.0
	n_mount.fractal_type = FastNoiseLite.FRACTAL_RIDGED
	n_mount.fractal_octaves = 4
	n_mount.fractal_gain = 0.42

	n_warp.noise_type = FastNoiseLite.TYPE_SIMPLEX_SMOOTH
	n_warp.seed = seed_v + 4
	n_warp.frequency = 1.0 / 700.0

	n_patch.noise_type = FastNoiseLite.TYPE_SIMPLEX_SMOOTH
	n_patch.seed = seed_v + 5
	n_patch.frequency = 1.0 / 90.0
	n_patch.fractal_octaves = 2

	n_river.noise_type = FastNoiseLite.TYPE_SIMPLEX_SMOOTH
	n_river.seed = seed_v + 6
	n_river.frequency = 1.0 / 900.0
	n_river.fractal_type = FastNoiseLite.FRACTAL_FBM
	n_river.fractal_octaves = 2


## Smooth landform before rivers and small detail are applied.
func base_height(x: float, z: float) -> float:
	var hv := n_hills.get_noise_2d(x, z)
	var h: float
	if _terrace > 0.0:
		# mesas: flat tops, steep banded cliffs
		var t := (hv * 0.5 + 0.5) * _terrace
		var f := t - floorf(t)
		h = (floorf(t) + smoothstep(0.72, 0.95, f)) / _terrace * _hill_amp * 2.0 - _hill_amp * 0.6
	else:
		h = hv * _hill_amp
	h += n_swell.get_noise_2d(x, z) * _swell_amp
	var d := sqrt(x * x + z * z)
	if town:
		# gentle meadows around the town, then the town itself on level ground
		h *= lerpf(0.4, 1.0, smoothstep(_t_core, _t_core + 420.0, d))
		if _dune_amp > 0.0:
			var dm := smoothstep(_t_core, _t_core + 120.0, d) * (1.0 - smoothstep(520.0, 900.0, d))
			if dm > 0.0:
				var ph := (x * 0.82 + z * 0.35) / 21.0 + n_warp.get_noise_2d(x, z) * 9.0
				var crest := 1.0 - absf(sin(ph))
				h += crest * crest * _dune_amp * dm * (0.6 + 0.4 * n_swell.get_noise_2d(z, x))
		if d < _t_outer:
			h = lerpf(_t_y, h, smoothstep(_t_core, _t_outer, d))
	else:
		h *= lerpf(0.45, 1.0, smoothstep(40.0, 260.0, d))  # gentle spawn meadow
	if d > MOUNT_START:
		var w := n_warp.get_noise_2d(x, z) * 260.0
		var m := smoothstep(MOUNT_START, MOUNT_FULL, d + w)
		if m > 0.0:
			var r := n_mount.get_noise_2d(x, z) * 0.5 + 0.5
			h += m * m * (40.0 + pow(r, 1.6) * _mount_amp * 0.85)
	return h


## 0..1 how much of a river channel is at x, z.
func river_mask(x: float, z: float) -> float:
	if _river_depth <= 0.0:
		return 0.0
	var d := sqrt(x * x + z * z)
	if d < maxf(120.0, _t_outer + 30.0) or d > MOUNT_START:
		return 0.0
	var r := absf(n_river.get_noise_2d(x, z))
	return 1.0 - smoothstep(0.012, 0.035, r)


var flat := false   # dev scenes: perfectly flat ground at y = 0


## Final ground height (metres).
func height(x: float, z: float) -> float:
	if flat:
		return 0.0
	var h := base_height(x, z)
	var dd := x * x + z * z
	if town and dd < _t_outer * _t_outer:
		h += n_detail.get_noise_2d(x, z) * _detail_amp * smoothstep(_t_core, _t_outer, sqrt(dd))
	else:
		h += n_detail.get_noise_2d(x, z) * _detail_amp
	if _river_depth > 0.0:
		var m := river_mask(x, z)
		if m > 0.0:
			h = lerpf(h, base_height(x, z) - _river_depth, m)
	if town:
		h = _carve_town_water(x, z, h, dd)
	return h


## Oasis bowl and the village stream.
func _carve_town_water(x: float, z: float, h: float, dd: float) -> float:
	if not town.pond.is_empty() and not town.pond.ice:
		var r: float = town.pond.r
		if dd < (r + 4.0) * (r + 4.0):
			var d := sqrt(dd)
			h = lerpf(h, _t_y - 1.9, 1.0 - smoothstep(r * 0.45, r + 3.5, d))
	if not town.stream.is_empty():
		var sd := town.stream_dist(x, z)
		if sd < town.stream_half + 5.0:
			var k := 1.0 - smoothstep(town.stream_half * 0.4, town.stream_half + 5.0, sd)
			h = lerpf(h, base_height(x, z) - town.stream_depth, k)
	return h


## Ground height, or the top of a bridge deck where there is one.
func ride_height(x: float, z: float) -> float:
	var h := height(x, z)
	if town and not town.bridges.is_empty():
		h = maxf(h, town.deck_at(x, z))
	return h


## Height of the water surface, or -INF when there is no water here.
func water_height(x: float, z: float) -> float:
	if town:
		if not town.pond.is_empty() and not town.pond.ice:
			var pc: Vector2 = town.pond.c
			if Vector2(x - pc.x, z - pc.y).length() < float(town.pond.r) + 0.5:
				return _t_y - 0.45
		if not town.stream.is_empty() and town.stream_dist(x, z) < town.stream_half:
			return base_height(x, z) - town.stream_depth + 1.1
	if not water_enabled:
		return -INF
	var m := river_mask(x, z)
	if m < 0.25:
		return -INF
	return base_height(x, z) - _river_depth + 1.3


func normal(x: float, z: float, e: float = 1.0) -> Vector3:
	var hl := height(x - e, z)
	var hr := height(x + e, z)
	var hd := height(x, z - e)
	var hu := height(x, z + e)
	return Vector3(hl - hr, 2.0 * e, hd - hu).normalized()


## 0 = lush, 1 = dry. Used for grass height and scatter density.
func dryness(x: float, z: float) -> float:
	return clampf(n_patch.get_noise_2d(x, z) * 0.8 + 0.45 + _dry_bias, 0.0, 1.0)


func mountain_factor(x: float, z: float) -> float:
	return smoothstep(MOUNT_START - 150.0, MOUNT_START + 350.0, sqrt(x * x + z * z))


## What the hooves are striking: "grass", "dirt", "rock", "sand" or "water".
func surface_at(p: Vector3) -> String:
	var wh := water_height(p.x, p.z)
	if wh > p.y - 0.2:
		return "water"
	if town:
		var c := town.cell(p.x, p.z)
		if c == TownPlan.PAVED or c == TownPlan.ICE or town.deck_at(p.x, p.z) > -INF:
			return "rock"
	var n := normal(p.x, p.z, 1.5)
	if n.y < 0.8 or p.y > 160.0:
		return "rock"
	return def.get("surface", "grass")


# --- obstacles ------------------------------------------------------------

func obst_key(x: float, z: float) -> Vector2i:
	return Vector2i(floori(x / OBST_CELL), floori(z / OBST_CELL))


func add_town_obstacle(p: Vector3, radius: float, top: float) -> void:
	var k := obst_key(p.x, p.z)
	if not town_obstacles.has(k):
		town_obstacles[k] = []
	town_obstacles[k].append([p, radius, top])


func set_obstacles(key: Vector2i, list: Array) -> void:
	obstacles[key] = list


func clear_obstacles(key: Vector2i) -> void:
	obstacles.erase(key)


func nearby_obstacles(p: Vector3) -> Array:
	var out := []
	var k := obst_key(p.x, p.z)
	for dx in range(-1, 2):
		for dz in range(-1, 2):
			var l = obstacles.get(Vector2i(k.x + dx, k.y + dz))
			if l:
				out.append_array(l)
			var l2 = town_obstacles.get(Vector2i(k.x + dx, k.y + dz))
			if l2:
				out.append_array(l2)
	return out


## Streets, buildings, ponds and props have no grass growing on them.
func no_grass(x: float, z: float) -> bool:
	if town == null or absf(x) > TownPlan.HALF or absf(z) > TownPlan.HALF:
		return false
	return town.cell(x, z) != TownPlan.FREE


## 0 outside the town, 1 inside its built-up core (scatter keeps out).
func in_town(x: float, z: float, margin := 0.0) -> bool:
	return town != null and x * x + z * z < (town.edge + margin) * (town.edge + margin)


## Is this a reasonable place to ride (not cliff, not mountain wall, not deep water)?
func rideable(x: float, z: float) -> bool:
	if town:
		var c := town.cell(x, z)
		if c == TownPlan.BUILDING or c == TownPlan.PROP or c == TownPlan.WATER:
			return false
	if mountain_factor(x, z) > 0.2:
		return false
	if normal(x, z, 3.0).y < 0.82:
		return false
	return water_height(x, z) == -INF
