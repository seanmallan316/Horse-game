// Prismara's crystal touch, shared by terrain, grass and plants.
// crystal_mask.r = strength (1 at the hoof, falling off), .g = when touched.
global uniform sampler2D crystal_mask : filter_linear, repeat_disable;
global uniform vec4 crystal_rect;   // origin x, z, size x, z (metres)
global uniform float crystal_now;

// 0..1: how crystallised the ground is at world xz. Spreads outward from the
// hoofprint over ~1 s, holds, then thaws away.
float crystal_at(vec2 xz) {
	vec2 uv = (xz - crystal_rect.xy) / crystal_rect.zw;
	if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) {
		return 0.0;
	}
	vec2 m = texture(crystal_mask, uv).rg;
	float age = crystal_now - m.g;
	float reach = clamp(age / 0.9, 0.0, 1.0);
	float grown = smoothstep(1.0 - reach, 1.0 - reach + 0.12, m.r + 0.05);
	float thaw = 1.0 - smoothstep(30.0, 40.0, age);
	return grown * thaw * step(0.0, age);
}

// iridescent crystal colour for a surface point
vec3 crystal_color(vec3 wp, vec3 nrm_view, vec3 view, float t) {
	float fres = pow(1.0 - clamp(dot(nrm_view, view), 0.0, 1.0), 2.0);
	vec3 a = vec3(0.26, 0.4, 1.0);
	vec3 b = vec3(0.58, 0.32, 0.98);
	vec3 c = vec3(0.32, 0.95, 0.9);
	vec3 col = mix(a, b, 0.5 + 0.5 * sin(wp.x * 1.7 + wp.z * 1.3 + t * 0.5));
	return mix(col, c, fres * 0.8);
}
