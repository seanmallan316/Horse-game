shader_type spatial;
render_mode blend_mix, depth_draw_always, cull_back, diffuse_burley, specular_schlick_ggx;

// Iridescent crystal shards (hooves, knees, wings and the crystals that grow
// from Prismara's hoofprints). Colour shifts teal -> blue -> violet with the
// viewing angle, light glows inside, edges catch white highlights.
// With `grow_mode` on, each MultiMesh instance grows out of the ground at
// INSTANCE_CUSTOM.x (seconds, crystal_now clock) and fades after `life`.

global uniform float crystal_now;
uniform vec3 deep : source_color = vec3(0.28, 0.32, 0.95);
uniform vec3 violet : source_color = vec3(0.62, 0.36, 0.98);
uniform vec3 teal : source_color = vec3(0.35, 0.95, 0.9);
uniform float glow = 0.6;
uniform float opacity = 0.72;
uniform float grow_mode = 0.0;
uniform float life = 40.0;

varying float v_alive;
varying vec3 v_local;
varying float v_id;

float hash(float n) { return fract(sin(n) * 43758.5453); }

void vertex() {
	v_local = VERTEX;
	v_id = float(INSTANCE_ID);
	v_alive = 1.0;
	if (grow_mode > 0.5) {
		float age = crystal_now - INSTANCE_CUSTOM.x;
		float g = clamp(age / max(INSTANCE_CUSTOM.y, 0.05), 0.0, 1.0);
		g = 1.0 - pow(1.0 - g, 3.0);                 // fast burst, eased settle
		float fade = 1.0 - smoothstep(life - 6.0, life, age);
		float s = g * fade * step(0.0, age);
		VERTEX *= vec3(mix(0.35, 1.0, s), s, mix(0.35, 1.0, s));
		v_alive = s;
	}
}

void fragment() {
	if (v_alive <= 0.001) {
		discard;
	}
	float fres = pow(1.0 - clamp(dot(NORMAL, VIEW), 0.0, 1.0), 2.2);
	float h = v_local.y * 1.7 + v_id * 0.37;
	vec3 base = mix(deep, violet, 0.5 + 0.5 * sin(h * 3.1));
	// teal toward the tips and edges, violet/blue at the roots (as in the art)
	base = mix(base, teal, clamp(fres * 0.55 + smoothstep(0.45, 1.0, v_local.y) * 0.35, 0.0, 1.0));
	// inner light: brighter toward the tip and in facet centres
	float tip = smoothstep(0.0, 1.0, v_local.y);
	ALBEDO = base * 0.55;
	EMISSION = base * glow * (0.35 + 0.65 * tip) + teal * fres * glow * 0.6;
	ROUGHNESS = 0.06;
	METALLIC = 0.15;
	SPECULAR = 0.9;
	RIM = 0.6;
	RIM_TINT = 0.2;
	ALPHA = clamp(opacity + fres * 0.25, 0.0, 1.0) * clamp(v_alive * 1.5, 0.0, 1.0);
}
