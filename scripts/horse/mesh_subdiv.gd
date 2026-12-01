class_name MeshSubdiv
## Loop subdivision for skinned meshes. Each triangle becomes four, and vertex
## positions are smoothed (Loop rules) on the position-welded topology so UV
## seams don't crack. UVs, custom data, bone indices and weights are carried
## over to the new vertices, so the result still deforms with the skeleton.


static func subdivide(src: ArrayMesh, surface: int) -> Array:
	var arr := src.surface_get_arrays(surface)
	var fmt := src.surface_get_format(surface)
	var per := 8 if (fmt & Mesh.ARRAY_FLAG_USE_8_BONE_WEIGHTS) else 4
	var V: PackedVector3Array = arr[Mesh.ARRAY_VERTEX]
	var UV = arr[Mesh.ARRAY_TEX_UV]
	var C0 = arr[Mesh.ARRAY_CUSTOM0]
	var BO = arr[Mesh.ARRAY_BONES]
	var WE = arr[Mesh.ARRAY_WEIGHTS]
	var idx: PackedInt32Array = arr[Mesh.ARRAY_INDEX]
	if idx.is_empty():
		idx.resize(V.size())
		for i in V.size():
			idx[i] = i
	var nv := V.size()

	# weld by position
	var weld := PackedInt32Array()
	weld.resize(nv)
	var wmap := {}
	var wpos: Array[Vector3] = []
	for i in nv:
		var key := Vector3i(roundi(V[i].x * 1e4), roundi(V[i].y * 1e4), roundi(V[i].z * 1e4))
		if not wmap.has(key):
			wmap[key] = wpos.size()
			wpos.append(V[i])
		weld[i] = wmap[key]
	var nw := wpos.size()

	# welded edges -> opposite vertices
	var wedge := {}
	var tri_n := idx.size() / 3
	for t in tri_n:
		for e in 3:
			var a := weld[idx[t * 3 + e]]
			var b := weld[idx[t * 3 + (e + 1) % 3]]
			var c := weld[idx[t * 3 + (e + 2) % 3]]
			var k := Vector2i(mini(a, b), maxi(a, b))
			if not wedge.has(k):
				wedge[k] = []
			wedge[k].append(c)
	var neighbors := []
	neighbors.resize(nw)
	for i in nw:
		neighbors[i] = {}
	var boundary := PackedByteArray()
	boundary.resize(nw)
	for k in wedge.keys():
		neighbors[k.x][k.y] = true
		neighbors[k.y][k.x] = true
		if wedge[k].size() < 2:
			boundary[k.x] = 1
			boundary[k.y] = 1

	# new positions for original (welded) vertices
	var smooth: Array[Vector3] = []
	smooth.resize(nw)
	for i in nw:
		if boundary[i]:
			smooth[i] = wpos[i]
			continue
		var nb: Dictionary = neighbors[i]
		var n := nb.size()
		if n < 3:
			smooth[i] = wpos[i]
			continue
		var beta := 3.0 / (8.0 * n) if n > 3 else 3.0 / 16.0
		var sum := Vector3.ZERO
		for j in nb.keys():
			sum += wpos[j]
		smooth[i] = wpos[i] * (1.0 - n * beta) + sum * beta

	var ctx := {"V": [], "UV": [], "C": [], "B": [], "W": [], "edge": {}, "weld": weld, "wedge": wedge,
		"wpos": wpos, "per": per, "UVin": UV, "Cin": C0, "Bin": BO, "Win": WE}
	for i in nv:
		ctx.V.append(smooth[weld[i]])
		if UV != null:
			ctx.UV.append(UV[i])
		if C0 != null:
			for c in 4:
				ctx.C.append(C0[i * 4 + c])
		if BO != null:
			for q in per:
				ctx.B.append(BO[i * per + q])
				ctx.W.append(WE[i * per + q])
	var outI := PackedInt32Array()
	for t in tri_n:
		var a := idx[t * 3]
		var b := idx[t * 3 + 1]
		var c := idx[t * 3 + 2]
		var ab := _mid(ctx, a, b)
		var bc := _mid(ctx, b, c)
		var ca := _mid(ctx, c, a)
		outI.append_array([a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca])
	var outV := PackedVector3Array(ctx.V)

	# smooth normals over the welded surface
	var acc_n := {}
	var outN := PackedVector3Array()
	outN.resize(outV.size())
	for t in outI.size() / 3:
		var i0 := outI[t * 3]
		var i1 := outI[t * 3 + 1]
		var i2 := outI[t * 3 + 2]
		var fn := (outV[i2] - outV[i0]).cross(outV[i1] - outV[i0])
		for v in [i0, i1, i2]:
			var kk := _key(outV[v])
			acc_n[kk] = acc_n.get(kk, Vector3.ZERO) + fn
	for v in outV.size():
		var nn: Vector3 = acc_n.get(_key(outV[v]), Vector3.UP)
		outN[v] = nn.normalized() if nn.length_squared() > 0.0 else Vector3.UP
	# keep the original facing convention
	var orig_n = arr[Mesh.ARRAY_NORMAL]
	if orig_n != null and orig_n.size() > 0 and outN[0].dot(orig_n[0]) < 0.0:
		for v in outN.size():
			outN[v] = -outN[v]

	var out := []
	out.resize(Mesh.ARRAY_MAX)
	out[Mesh.ARRAY_VERTEX] = outV
	out[Mesh.ARRAY_NORMAL] = outN
	out[Mesh.ARRAY_INDEX] = outI
	if UV != null:
		out[Mesh.ARRAY_TEX_UV] = PackedVector2Array(ctx.UV)
	if C0 != null:
		out[Mesh.ARRAY_CUSTOM0] = PackedFloat32Array(ctx.C)
	if BO != null:
		out[Mesh.ARRAY_BONES] = PackedInt32Array(ctx.B)
		out[Mesh.ARRAY_WEIGHTS] = PackedFloat32Array(ctx.W)
	var flags := (fmt & Mesh.ARRAY_FLAG_USE_8_BONE_WEIGHTS) | (Mesh.ARRAY_CUSTOM_RGBA_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT)
	return [out, flags]


static func _key(p: Vector3) -> Vector3i:
	return Vector3i(roundi(p.x * 1e4), roundi(p.y * 1e4), roundi(p.z * 1e4))


## Midpoint vertex of edge (i, j), created once and shared by both triangles.
static func _mid(ctx: Dictionary, i: int, j: int) -> int:
	var k := Vector2i(mini(i, j), maxi(i, j))
	if ctx.edge.has(k):
		return ctx.edge[k]
	var weld: PackedInt32Array = ctx.weld
	var wpos: Array = ctx.wpos
	var wa := weld[i]
	var wb := weld[j]
	var wk := Vector2i(mini(wa, wb), maxi(wa, wb))
	var opp: Array = ctx.wedge.get(wk, [])
	var p: Vector3
	if opp.size() == 2:
		p = (wpos[wa] + wpos[wb]) * 0.375 + (wpos[opp[0]] + wpos[opp[1]]) * 0.125
	else:
		p = (wpos[wa] + wpos[wb]) * 0.5
	var ni: int = ctx.V.size()
	ctx.V.append(p)
	if ctx.UVin != null:
		ctx.UV.append((ctx.UVin[i] + ctx.UVin[j]) * 0.5)
	if ctx.Cin != null:
		for c in 4:
			ctx.C.append((ctx.Cin[i * 4 + c] + ctx.Cin[j * 4 + c]) * 0.5)
	if ctx.Bin != null:
		var per: int = ctx.per
		var acc := {}
		for v in [i, j]:
			for q in per:
				var w: float = ctx.Win[v * per + q]
				if w > 0.0:
					var b: int = ctx.Bin[v * per + q]
					acc[b] = float(acc.get(b, 0.0)) + w * 0.5
		var keys := acc.keys()
		keys.sort_custom(func(x, y): return acc[x] > acc[y])
		var total := 0.0
		for q in mini(per, keys.size()):
			total += acc[keys[q]]
		for q in per:
			if q < keys.size():
				ctx.B.append(keys[q])
				ctx.W.append(acc[keys[q]] / maxf(total, 1e-6))
			else:
				ctx.B.append(0)
				ctx.W.append(0.0)
	ctx.edge[k] = ni
	return ni
