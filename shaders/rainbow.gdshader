shader_type spatial;
render_mode unshaded, blend_add, depth_draw_never, cull_disabled, fog_disabled;

// A rainbow band painted across a flattened torus. The inner/outer radii of
// the torus map to violet..red; the bottom half is hidden below the horizon.
uniform float strength = 0.0;
varying vec3 lpos;

void vertex() {
	lpos = VERTEX;
}

void fragment() {
	float r = length(lpos.xz);           // 0.93 .. 1.0 across the band
	float t = clamp((r - 0.93) / 0.07, 0.0, 1.0);
	vec3 col = clamp(vec3(abs(t * 6.0 - 3.0) - 1.0, 2.0 - abs(t * 6.0 - 2.0), 2.0 - abs(t * 6.0 - 4.0)), 0.0, 1.0);
	float edge = smoothstep(0.0, 0.2, t) * smoothstep(1.0, 0.8, t);
	ALBEDO = col * edge * strength * 0.35;
}
