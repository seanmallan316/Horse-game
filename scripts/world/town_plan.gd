class_name TownPlan
extends RefCounted
## The street plan of the town at the centre of a world: streets, building lots,
## the central feature (fountain, pond, oasis, village green), lamp posts, trees,
## bunting and the race routes through town.
##
## Pure 2D data, computed once per world and cached. WorldGen uses it to flatten
## the ground and carve ponds and streams; Town turns it into meshes; the terrain
## shader paves the streets from `pave_image()`.
##
## A 1 m occupancy grid answers "what is here?" quickly:
##   0 free ground   1 paved street   2 building   3 solid prop / reserved
##   4 water         5 ice (rideable, no grass)

enum { FREE, PAVED, BUILDING, PROP, WATER, ICE }

const HALF := 300.0          # grid covers -HALF..HALF on both axes
const N := 600               # cells per side (1 m)

var id := ""
var style := ""
var t: Dictionary = {}
var core := 120.0
var blend := 100.0
var y := 0.0
var plaza := 28.0
var edge := 120.0
var grid := PackedByteArray()

var streets: Array = []       # {pts: PackedVector2Array, w, closed, kind, setback}
var lots: Array = []          # {c, yaw, w, d, floors, shop, seed, front_street}
var lamps: Array = []         # {p, yaw}
var trees: Array = []         # {p, kind, s}
var bunting: Array = []       # [Vector2 a, Vector2 b]
var benches: Array = []       # {p, yaw}
var stalls: Array = []        # {p, yaw}
var snowmen: Array = []       # Vector2
var beds: Array = []          # {p, yaw, w, d}  flower beds
var bridges: Array = []       # {c, yaw, len, w}
var stable := Vector2.ZERO
var spawn := Vector2.ZERO
var spawn_heading := 0.0
var pond: Dictionary = {}     # {c, r, ice}
var stream := PackedVector2Array()
var stream_half := 4.0
var stream_depth := 2.6
var mill := Vector2.INF
var _stream_cells := PackedInt32Array()   # 64 m cells -> bitmask of nearby stream segments
const SC := 64.0
const SN := 70                            # stream lookup grid covers +-2240 m

static var _cache := {}


static func for_def(d: Dictionary) -> TownPlan:
	if not d.has("town"):
		return null
	if _cache.has(d.id):
		return _cache[d.id]
	var p := TownPlan.new()
	p._build(d)
	_cache[d.id] = p
	return p


## Direction of an avenue given in compass degrees (0 = north = -z, 90 = east).
static func dir_of(deg: float) -> Vector2:
	var a := deg_to_rad(deg)
	return Vector2(sin(a), -cos(a))


func _build(d: Dictionary) -> void:
	id = d.id
	t = d.town
	style = t.style
	core = t.core
	blend = t.blend
	y = t.y
	plaza = t.plaza
	edge = t.edge
	grid.resize(N * N)
	grid.fill(FREE)
	var rng := RandomNumberGenerator.new()
	rng.seed = int(d.seed) * 13 + 5
	pond = t.get("pond", {})
	if t.has("stream"):
		stream = PackedVector2Array(t.stream)
		_index_stream()
	mill = t.get("mill", Vector2.INF)
	stable = t.stable

	# --- streets ---------------------------------------------------------------
	var aw: float = t.avenue_w
	var sb: float = t.setback
	for deg in t.avenues:
		var dv := dir_of(deg)
		var pts := PackedVector2Array([dv * (plaza - 2.0), dv * float(t.avenue_len)])
		streets.append({"pts": pts, "w": aw, "closed": false, "kind": "avenue", "setback": sb, "deg": deg})
	# narrower lanes between the avenues (from the ring road out to the edge)
	for ln in t.get("lanes", []):
		var dl := dir_of(ln[0])
		streets.append({"pts": PackedVector2Array([dl * float(ln[1]), dl * float(ln[2])]), "w": float(ln[3]), "closed": false,
			"kind": "lane", "setback": sb * 0.5, "deg": ln[0]})
	if float(t.ring) > 0.0:
		var ring := PackedVector2Array()
		for i in 48:
			var a := TAU * i / 48.0
			ring.append(Vector2(cos(a), sin(a)) * float(t.ring))
		streets.append({"pts": ring, "w": float(t.ring_w), "closed": true, "kind": "ring", "setback": sb})
	# paving: the plaza disc (not on the village green), then every street
	if style != "rainy":
		_stamp_disc(Vector2.ZERO, plaza, PAVED)
	else:
		# a cobbled ring path around the green
		for i in 72:
			var a := TAU * i / 72.0
			_stamp_disc(Vector2(cos(a), sin(a)) * (plaza - 1.5), 2.6, PAVED)
	for s in streets:
		_stamp_street(s, PAVED)

	# --- the centre and reserved places -------------------------------------------
	match String(t.get("centre", "")):
		"heart_fountain":
			_stamp_disc(Vector2.ZERO, 10.5, PROP)
		"frozen_pond":
			_stamp_disc(Vector2.ZERO, float(pond.r), ICE)
		"oasis":
			_stamp_disc(Vector2.ZERO, float(pond.r) + 1.0, WATER)
		"village_green":
			_stamp_disc(Vector2.ZERO, 2.2, PROP)    # the well
	_stamp_disc(stable, 24.0, PROP)
	if mill != Vector2.INF:
		_stamp_disc(mill, 9.0, PROP)
	if not stream.is_empty():
		_stamp_stream()

	# spawn: on the avenue closest to south, facing the centre
	var best := 999.0
	for deg in t.avenues:
		var dd := absf(wrapf(float(deg) - 180.0, -180.0, 180.0))
		if dd < best:
			best = dd
			spawn = dir_of(deg) * (plaza + 30.0)
	spawn_heading = atan2(spawn.x, spawn.y)

	# --- props that must claim space before the houses ------------------------------
	if style == "desert":
		_place_stalls(rng)
	_place_trees_on_streets(rng)

	# --- building lots: around the plaza, then along every street ----------------------
	if style != "rainy":
		var pl := PackedVector2Array()
		for i in 10:
			var a := TAU * (i + 0.5) / 10.0
			pl.append(Vector2(cos(a), sin(a)) * (plaza + 1.0))
		_lots_along({"pts": pl, "w": 0.0, "closed": true, "kind": "plaza", "setback": 0.6}, rng, true)
	for s in streets:
		_lots_along(s, rng, false)
	if style == "rainy" or style == "snow":
		_fill_back_lots(rng)

	if style in ["bloom", "desert"]:
		_pave_inner_gaps()

	# --- street furniture ---------------------------------------------------------
	_place_lamps(rng)
	_place_plaza_props(rng)
	if style in ["bloom", "desert"]:
		_place_bunting(rng)
	_place_garden_trees(rng)
	_find_bridges()


# --- grid helpers ----------------------------------------------------------------

func cell(x: float, z: float) -> int:
	var i := int(floor(x + HALF))
	var j := int(floor(z + HALF))
	if i < 0 or j < 0 or i >= N or j >= N:
		return FREE
	return grid[j * N + i]


func _setc(i: int, j: int, v: int) -> void:
	if i >= 0 and j >= 0 and i < N and j < N:
		grid[j * N + i] = v


func _stamp_disc(c: Vector2, r: float, v: int, only_free := false) -> void:
	for j in range(int(floor(c.y - r + HALF)), int(ceil(c.y + r + HALF)) + 1):
		for i in range(int(floor(c.x - r + HALF)), int(ceil(c.x + r + HALF)) + 1):
			var p := Vector2(i - HALF + 0.5, j - HALF + 0.5)
			if p.distance_squared_to(c) <= r * r and i >= 0 and j >= 0 and i < N and j < N:
				if only_free and grid[j * N + i] != FREE:
					continue
				grid[j * N + i] = v


func _stamp_segment(a: Vector2, b: Vector2, r: float, v: int, keep := []) -> void:
	var lo := Vector2(minf(a.x, b.x), minf(a.y, b.y)) - Vector2(r, r)
	var hi := Vector2(maxf(a.x, b.x), maxf(a.y, b.y)) + Vector2(r, r)
	for j in range(maxi(int(floor(lo.y + HALF)), 0), mini(int(ceil(hi.y + HALF)), N - 1) + 1):
		for i in range(maxi(int(floor(lo.x + HALF)), 0), mini(int(ceil(hi.x + HALF)), N - 1) + 1):
			var p := Vector2(i - HALF + 0.5, j - HALF + 0.5)
			if _seg_dist(p, a, b) <= r and not (grid[j * N + i] in keep):
				grid[j * N + i] = v


static func _seg_dist(p: Vector2, a: Vector2, b: Vector2) -> float:
	var ab := b - a
	var l2 := ab.length_squared()
	if l2 < 0.0001:
		return p.distance_to(a)
	var k := clampf((p - a).dot(ab) / l2, 0.0, 1.0)
	return p.distance_to(a + ab * k)


func _stamp_street(s: Dictionary, v: int) -> void:
	var pts: PackedVector2Array = s.pts
	var r: float = float(s.w) * 0.5 + float(t.get("pave", s.setback))
	var n := pts.size() if s.closed else pts.size() - 1
	for k in n:
		_stamp_segment(pts[k], pts[(k + 1) % pts.size()], r, v)


## Distance to the nearest street centreline (metres).
func street_dist(p: Vector2) -> float:
	var best := INF
	for s in streets:
		var pts: PackedVector2Array = s.pts
		var n := pts.size() if s.closed else pts.size() - 1
		for k in n:
			best = minf(best, _seg_dist(p, pts[k], pts[(k + 1) % pts.size()]) - float(s.w) * 0.5)
	return best


# --- stream (Rainy Hills) ---------------------------------------------------------

func _index_stream() -> void:
	_stream_cells.resize(SN * SN)
	_stream_cells.fill(0)
	var reach := stream_half + 8.0
	for k in stream.size() - 1:
		var a := stream[k]
		var b := stream[k + 1]
		var lo := Vector2(minf(a.x, b.x), minf(a.y, b.y)) - Vector2(reach, reach)
		var hi := Vector2(maxf(a.x, b.x), maxf(a.y, b.y)) + Vector2(reach, reach)
		for j in range(int(floor(lo.y / SC)) + SN / 2, int(floor(hi.y / SC)) + SN / 2 + 1):
			for i in range(int(floor(lo.x / SC)) + SN / 2, int(floor(hi.x / SC)) + SN / 2 + 1):
				if i >= 0 and j >= 0 and i < SN and j < SN:
					_stream_cells[j * SN + i] |= 1 << k


## Distance from the stream's centre line, or INF far from it.
func stream_dist(x: float, z: float) -> float:
	if stream.is_empty():
		return INF
	var i := int(floor(x / SC)) + SN / 2
	var j := int(floor(z / SC)) + SN / 2
	if i < 0 or j < 0 or i >= SN or j >= SN:
		return INF
	var mask := _stream_cells[j * SN + i]
	if mask == 0:
		return INF
	var best := INF
	var p := Vector2(x, z)
	for k in stream.size() - 1:
		if mask & (1 << k):
			best = minf(best, _seg_dist(p, stream[k], stream[k + 1]))
	return best


func _stamp_stream() -> void:
	for k in stream.size() - 1:
		_stamp_segment(stream[k], stream[k + 1], stream_half + 1.0, WATER, [PAVED])


func _find_bridges() -> void:
	if stream.is_empty():
		return
	for s in streets:
		var pts: PackedVector2Array = s.pts
		for k in pts.size() - 1:
			for m in stream.size() - 1:
				var hit = Geometry2D.segment_intersects_segment(pts[k], pts[k + 1], stream[m], stream[m + 1])
				if hit != null:
					var along: Vector2 = (pts[k + 1] - pts[k]).normalized()
					var sdir: Vector2 = (stream[m + 1] - stream[m]).normalized()
					var cross_len := (stream_half * 2.0 + 6.0) / maxf(absf(along.cross(sdir)), 0.4)
					bridges.append({"c": hit, "yaw": atan2(along.x, along.y), "len": cross_len, "w": float(s.w) + 1.0})


## Height of a bridge deck under (x, z), or -INF.
func deck_at(x: float, z: float) -> float:
	for b in bridges:
		var rel := Vector2(x, z) - (b.c as Vector2)
		var along := Vector2(sin(b.yaw), cos(b.yaw))
		var a := rel.dot(along)
		var s := absf(rel.dot(along.orthogonal()))
		if absf(a) < float(b.len) * 0.5 + 1.0 and s < float(b.w) * 0.5:
			return y + 0.05
	return -INF


# --- lots ----------------------------------------------------------------------

func _lots_along(s: Dictionary, rng: RandomNumberGenerator, plaza_ring: bool) -> void:
	var pts: PackedVector2Array = s.pts
	var n := pts.size() if s.closed else pts.size() - 1
	var hw: float = float(s.w) * 0.5 + float(s.setback)
	var wr: Array = t.lot_w
	var dr: Array = t.lot_d
	var gr: Array = t.gap
	var fl: Array = t.floors
	# long ring segments: merge consecutive ring points into ~24 m runs
	var step := 1
	if s.kind == "ring":
		step = 3
	var k := 0
	while k < n:
		var a := pts[k]
		var b := pts[(k + step) % pts.size()] if s.closed else pts[mini(k + step, pts.size() - 1)]
		k += step
		var dv := (b - a)
		var seg_len := dv.length()
		if seg_len < 4.0:
			continue
		dv /= seg_len
		var nv := dv.orthogonal()
		var sides := [1.0, -1.0]
		if plaza_ring:
			sides = [1.0 if nv.dot(a) > 0.0 else -1.0]
		for side in sides:
			var tpos := rng.randf_range(0.5, 2.5)
			while tpos < seg_len - 4.0:
				var w := rng.randf_range(wr[0], wr[1])
				var dd := rng.randf_range(dr[0], dr[1])
				if tpos + w > seg_len + 1.5:
					break
				var c: Vector2 = a + dv * (tpos + w * 0.5) + nv * float(side) * (hw + dd * 0.5)
				var face: Vector2 = -nv * float(side)
				var yaw := atan2(face.x, face.y)
				if _lot_fits(c, yaw, w, dd):
					var dist_c := c.length()
					var floors := rng.randi_range(int(fl[0]), int(fl[1]))
					if style == "bloom" and dist_c < plaza + 30.0:
						floors = int(fl[1])
					var shop: bool = (s.kind != "ring" or style == "desert") and dist_c < (float(t.ring) if float(t.ring) > 0.0 else 70.0) + 10.0 and rng.randf() < 0.6
					if plaza_ring:
						shop = rng.randf() < 0.75
					lots.append({"c": c, "yaw": yaw, "w": w, "d": dd, "floors": floors, "shop": shop,
						"seed": rng.randi(), "kind": s.kind, "sides": _street_sides(c, yaw, w, dd)})
					_stamp_lot(c, yaw, w, dd, BUILDING)
					tpos += w + rng.randf_range(gr[0], gr[1])
				else:
					tpos += 1.5


## Cottages tucked behind the lanes (Snowville, Rainy Hills).
func _fill_back_lots(rng: RandomNumberGenerator) -> void:
	var wr: Array = t.lot_w
	var dr: Array = t.lot_d
	var fl: Array = t.floors
	for attempt in 220:
		var a := rng.randf() * TAU
		var r := rng.randf_range(plaza + 22.0, edge - 8.0)
		var c := Vector2(cos(a), sin(a)) * r
		var sd := street_dist(c)
		if sd < 10.0 or sd > 34.0:
			continue
		var w := rng.randf_range(wr[0], wr[1])
		var dd := rng.randf_range(dr[0], dr[1])
		# face the nearest street
		var yaw := _yaw_to_nearest_street(c)
		if _lot_fits(c, yaw, w, dd, 2.5):
			lots.append({"c": c, "yaw": yaw, "w": w, "d": dd, "floors": rng.randi_range(int(fl[0]), int(fl[1])),
				"shop": false, "seed": rng.randi(), "kind": "back", "sides": _street_sides(c, yaw, w, dd)})
			_stamp_lot(c, yaw, w, dd, BUILDING)


func _yaw_to_nearest_street(c: Vector2) -> float:
	var best := INF
	var bp := Vector2.ZERO
	for s in streets:
		var pts: PackedVector2Array = s.pts
		var n := pts.size() if s.closed else pts.size() - 1
		for k in n:
			var a := pts[k]
			var b := pts[(k + 1) % pts.size()]
			var ab := b - a
			var kk := clampf((c - a).dot(ab) / maxf(ab.length_squared(), 0.001), 0.0, 1.0)
			var q := a + ab * kk
			if q.distance_to(c) < best:
				best = q.distance_to(c)
				bp = q
	var f := (bp - c).normalized()
	# snap to the 4 directions of the street so houses square up to it
	return atan2(f.x, f.y)


func _lot_corners(c: Vector2, yaw: float, w: float, d: float) -> Array:
	var fwd := Vector2(sin(yaw), cos(yaw))   # front (local +z)
	var right := Vector2(fwd.y, -fwd.x)       # local +x
	return [c + right * w * 0.5 + fwd * d * 0.5, c - right * w * 0.5 + fwd * d * 0.5,
		c - right * w * 0.5 - fwd * d * 0.5, c + right * w * 0.5 - fwd * d * 0.5]


func _lot_fits(c: Vector2, yaw: float, w: float, d: float, margin := 0.6) -> bool:
	for q in _lot_corners(c, yaw, w + margin * 2.0, d + margin * 2.0):
		if (q as Vector2).length() > edge:
			return false
	var fwd := Vector2(sin(yaw), cos(yaw))
	var right := Vector2(fwd.y, -fwd.x)
	var hw := w * 0.5 + margin
	var hd := d * 0.5 + margin
	var r := sqrt(hw * hw + hd * hd)
	for j in range(int(floor(c.y - r + HALF)), int(ceil(c.y + r + HALF)) + 1):
		for i in range(int(floor(c.x - r + HALF)), int(ceil(c.x + r + HALF)) + 1):
			if i < 0 or j < 0 or i >= N or j >= N:
				return false
			var rel := Vector2(i - HALF + 0.5, j - HALF + 0.5) - c
			var ax := absf(rel.dot(right))
			var az := absf(rel.dot(fwd))
			if ax <= hw and az <= hd:
				var v := grid[j * N + i]
				if ax <= w * 0.5 and az <= d * 0.5:
					if v != FREE:
						return false
				elif v == BUILDING or v == PROP or v == WATER:
					return false
	return true


## Which faces of a lot look onto open street: [front, back, right, left].
func _street_sides(c: Vector2, yaw: float, w: float, d: float) -> Array:
	var fwd := Vector2(sin(yaw), cos(yaw))
	var right := Vector2(fwd.y, -fwd.x)
	var out := []
	for probe in [fwd * (d * 0.5 + 3.0), -fwd * (d * 0.5 + 3.0), right * (w * 0.5 + 3.0), -right * (w * 0.5 + 3.0)]:
		var q: Vector2 = c + probe
		out.append(cell(q.x, q.y) == PAVED)
	return out


func _stamp_lot(c: Vector2, yaw: float, w: float, d: float, v: int) -> void:
	var fwd := Vector2(sin(yaw), cos(yaw))
	var right := Vector2(fwd.y, -fwd.x)
	var r := sqrt(w * w + d * d) * 0.5 + 1.0
	for j in range(int(floor(c.y - r + HALF)), int(ceil(c.y + r + HALF)) + 1):
		for i in range(int(floor(c.x - r + HALF)), int(ceil(c.x + r + HALF)) + 1):
			var rel := Vector2(i - HALF + 0.5, j - HALF + 0.5) - c
			if absf(rel.dot(right)) <= w * 0.5 and absf(rel.dot(fwd)) <= d * 0.5:
				_setc(i, j, v)


## Inside the ring road a city is paved wall to wall: little leftover gaps
## between houses and streets become paving instead of odd patches of lawn.
func _pave_inner_gaps() -> void:
	var r := float(t.ring) - float(t.ring_w) * 0.5
	if r <= 0.0:
		return
	var lo := int(floor(-r + HALF))
	var hi := int(ceil(r + HALF))
	var fill := []
	for j in range(lo, hi):
		for i in range(lo, hi):
			var k := j * N + i
			if grid[k] != FREE:
				continue
			var px := i - HALF + 0.5
			var pz := j - HALF + 0.5
			if px * px + pz * pz > r * r:
				continue
			if grid[k - 4] == PAVED or grid[k + 4] == PAVED or grid[k - 4 * N] == PAVED or grid[k + 4 * N] == PAVED:
				fill.append(k)
	for k in fill:
		grid[k] = PAVED


# --- props ---------------------------------------------------------------------

func _place_lamps(rng: RandomNumberGenerator) -> void:
	var spacing := 22.0 if style != "rainy" else 30.0
	for s in streets:
		var pts: PackedVector2Array = s.pts
		var n := pts.size() if s.closed else pts.size() - 1
		var off := float(s.w) * 0.5 + 0.7
		var acc := spacing * 0.5
		var side := 1.0
		for k in n:
			var a := pts[k]
			var b := pts[(k + 1) % pts.size()]
			var L := a.distance_to(b)
			var dv := (b - a) / maxf(L, 0.001)
			var tpos := acc
			while tpos < L:
				var p: Vector2 = a + dv * tpos + dv.orthogonal() * side * off
				if p.length() > plaza + 4.0 and p.length() < edge + 25.0 and cell(p.x, p.y) == PAVED:
					lamps.append({"p": p, "yaw": atan2(-dv.orthogonal().x * side, -dv.orthogonal().y * side)})
				side = -side
				tpos += spacing
			acc = tpos - L
	# around the plaza
	var n_pl := 8
	for i in n_pl:
		var a := TAU * (i + 0.5) / n_pl
		var p := Vector2(cos(a), sin(a)) * (plaza - 2.0)
		if cell(p.x, p.y) == PAVED:
			lamps.append({"p": p, "yaw": a})


func _place_trees_on_streets(rng: RandomNumberGenerator) -> void:
	var kind: String = {"bloom": "blossom", "snow": "pine", "desert": "palm", "rainy": "oak"}[style]
	if style == "rainy" or style == "snow":
		return
	for s in streets:
		if s.kind != "avenue":
			continue
		var pts: PackedVector2Array = s.pts
		var a := pts[0]
		var b := pts[1]
		var L := a.distance_to(b)
		var dv := (b - a) / L
		var off := float(s.w) * 0.5 + float(s.setback) * 0.55
		var tpos := 14.0
		while tpos < L - 6.0:
			for side in [1.0, -1.0]:
				var p: Vector2 = a + dv * tpos + dv.orthogonal() * side * off
				if p.length() < edge - 2.0 and p.length() > plaza + 6.0 and absf(p.length() - float(t.ring)) > float(t.ring_w) * 0.5 + 5.0:
					trees.append({"p": p, "kind": kind, "s": rng.randf_range(0.85, 1.15)})
					_stamp_disc(p, 0.8, PROP)
			tpos += 16.0


func _place_plaza_props(rng: RandomNumberGenerator) -> void:
	var centre := String(t.get("centre", ""))
	match centre:
		"heart_fountain":
			# a ring of flower beds and blossom trees around the fountain, open toward each avenue
			for i in 8:
				var a := TAU * (i + 0.5) / 8.0
				var p := Vector2(cos(a), sin(a)) * 15.5
				beds.append({"p": p, "yaw": atan2(p.x, p.y), "w": 7.5, "d": 2.2, "curve": 15.5})
				_stamp_disc(p, 1.6, PROP)
			for i in 4:
				var a := TAU * (i + 0.5) / 4.0
				var p := Vector2(cos(a), sin(a)) * (plaza - 5.0)
				trees.append({"p": p, "kind": "blossom", "s": 1.25})
				_stamp_disc(p, 0.9, PROP)
		"frozen_pond":
			for i in 5:
				var a := TAU * (i + 0.2) / 5.0 + 0.3
				var p := Vector2(cos(a), sin(a)) * (float(pond.r) + 3.6)
				snowmen.append(p)
				_stamp_disc(p, 0.9, PROP)
			for i in 6:
				var a := TAU * i / 6.0
				var p := Vector2(cos(a), sin(a)) * (plaza - 4.0)
				trees.append({"p": p, "kind": "pine", "s": 0.8})
				_stamp_disc(p, 1.0, PROP)
		"oasis":
			for i in 9:
				var a := TAU * i / 9.0 + 0.2
				var p := Vector2(cos(a), sin(a)) * (float(pond.r) + 3.0)
				trees.append({"p": p, "kind": "palm", "s": rng.randf_range(0.9, 1.25)})
				_stamp_disc(p, 0.7, PROP)
		"village_green":
			trees.append({"p": Vector2(-9, -7), "kind": "oak", "s": 1.5})
			trees.append({"p": Vector2(10, 9), "kind": "oak", "s": 1.2})
			_stamp_disc(Vector2(-9, -7), 1.2, PROP)
			_stamp_disc(Vector2(10, 9), 1.0, PROP)
	# benches facing the middle
	if style != "desert":
		for i in 6:
			var a := TAU * (i + 0.25) / 6.0
			var p := Vector2(cos(a), sin(a)) * (plaza - (2.6 if style != "rainy" else 4.0))
			if cell(p.x, p.y) in [PAVED, FREE]:
				benches.append({"p": p, "yaw": atan2(-p.x, -p.y)})


func _place_stalls(rng: RandomNumberGenerator) -> void:
	var n := 16
	for i in n:
		var a := TAU * (i + 0.5) / n
		var p := Vector2(cos(a), sin(a)) * (plaza - 3.2)
		# keep the avenue mouths open
		if _near_avenue_mouth(p):
			continue
		stalls.append({"p": p, "yaw": atan2(-p.x, -p.y), "seed": rng.randi()})
		_stamp_lot(p, atan2(-p.x, -p.y), 4.0, 3.0, PROP)


func _near_avenue_mouth(p: Vector2) -> bool:
	for deg in t.avenues:
		var dv := dir_of(deg)
		if absf(p.dot(dv.orthogonal())) < float(t.avenue_w) * 0.5 + 3.0 and p.dot(dv) > 0.0:
			return true
	return false


func _place_bunting(rng: RandomNumberGenerator) -> void:
	for s in streets:
		if s.kind != "avenue":
			continue
		var pts: PackedVector2Array = s.pts
		var dv := (pts[1] - pts[0]).normalized()
		var off := float(s.w) * 0.5 + float(s.setback) + 0.3
		var tpos := 12.0
		var stop := (float(t.ring) - 8.0 if float(t.ring) > 0.0 else 60.0) - plaza
		while tpos < stop:
			var c := pts[0] + dv * tpos
			var l := c + dv.orthogonal() * off
			var r := c - dv.orthogonal() * off
			var l2 := c + dv.orthogonal() * (off + 1.5)
			var r2 := c - dv.orthogonal() * (off + 1.5)
			if cell(l2.x, l2.y) == BUILDING and cell(r2.x, r2.y) == BUILDING:
				bunting.append([l, r])
			tpos += 13.0


func _place_garden_trees(rng: RandomNumberGenerator) -> void:
	var kind: String = {"bloom": "blossom", "snow": "pine", "desert": "palm", "rainy": "oak"}[style]
	var want: int = {"bloom": 40, "snow": 70, "desert": 18, "rainy": 45}[style]
	var placed := 0
	for attempt in 900:
		if placed >= want:
			break
		var a := rng.randf() * TAU
		var r := rng.randf_range(plaza + 8.0, edge + 10.0)
		var p := Vector2(cos(a), sin(a)) * r
		var clear := true
		for dx in [-3, 0, 3]:
			for dz in [-3, 0, 3]:
				if cell(p.x + dx, p.y + dz) != FREE:
					clear = false
		if not clear:
			continue
		var k2 := kind
		if style == "desert" and rng.randf() < 0.5:
			k2 = "cactus"
		trees.append({"p": p, "kind": k2, "s": rng.randf_range(0.8, 1.3)})
		_stamp_disc(p, 1.0, PROP)
		placed += 1


# --- queries used elsewhere ----------------------------------------------------------

## Points for a race through town: in along one avenue, around the plaza, out along another.
func town_route(from_i: int, to_i: int, extra_out := 140.0) -> PackedVector2Array:
	var avs: Array = t.avenues
	var a := dir_of(avs[from_i % avs.size()])
	var b := dir_of(avs[to_i % avs.size()])
	var out := PackedVector2Array()
	var L: float = t.avenue_len
	out.append(a * (L + 20.0))
	out.append(a * (L * 0.55 + plaza * 0.45))
	out.append(a * (plaza + 4.0))
	var arc_r := plaza - 7.0
	var a0 := atan2(a.y, a.x)
	var a1 := atan2(b.y, b.x)
	var span := wrapf(a1 - a0, 0.0, TAU)
	if span > PI:
		span -= TAU   # go the short way round
	var steps := maxi(2, int(absf(span) / 0.45))
	for k in range(1, steps):
		var ang := a0 + span * k / steps
		out.append(Vector2(cos(ang), sin(ang)) * arc_r)
	out.append(b * (plaza + 4.0))
	out.append(b * (L * 0.55 + plaza * 0.45))
	out.append(b * (L + 15.0))
	out.append(b * (L + extra_out))
	return out


## The ring road as a closed loop (clockwise seen from above), starting on the south side.
func ring_loop(points := 12) -> PackedVector2Array:
	var out := PackedVector2Array()
	var r: float = t.ring
	for i in points:
		var a := PI * 0.5 + TAU * i / points
		out.append(Vector2(cos(a), sin(a)) * r)
	return out


## Just outside the end of avenue i (race starts), optionally off to one side (gates).
func avenue_end(i: int, beyond := 22.0, aside := 0.0) -> Vector2:
	var avs: Array = t.avenues
	var dv := dir_of(avs[i % avs.size()])
	return dv * (float(t.avenue_len) + beyond) + dv.orthogonal() * aside


## R8 image of paved ground over the grid, for the terrain shader.
func pave_image() -> Image:
	var data := PackedByteArray()
	data.resize(N * N)
	for k in N * N:
		var v := grid[k]
		if v == PAVED:
			data[k] = 255
		elif v == PROP and style != "rainy":
			# tree pits, lamp bases and the like sit in the paving
			var i := k % N
			var j := k / N
			var px := i - HALF + 0.5
			var pz := j - HALF + 0.5
			if px * px + pz * pz < plaza * plaza:
				data[k] = 255
			elif i > 2 and j > 2 and i < N - 3 and j < N - 3 and (grid[k - 3] == PAVED or grid[k + 3] == PAVED or grid[k - 3 * N] == PAVED or grid[k + 3 * N] == PAVED):
				data[k] = 255
	return Image.create_from_data(N, N, false, Image.FORMAT_R8, data)
