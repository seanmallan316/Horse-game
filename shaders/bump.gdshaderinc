// Screen-space bump mapping: perturbs NORMAL by the gradient of a height value
// computed in the fragment shader (no tangents or normal maps needed).
vec3 bump_normal(vec3 n, vec3 vtx, float h, float strength) {
	vec3 dpdx = dFdx(vtx);
	vec3 dpdy = dFdy(vtx);
	vec3 r1 = cross(dpdy, n);
	vec3 r2 = cross(n, dpdx);
	float det = dot(dpdx, r1);
	vec3 grad = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
	return normalize(abs(det) * n - grad * strength);
}
