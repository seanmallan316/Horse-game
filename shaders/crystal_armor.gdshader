shader_type spatial;
render_mode blend_mix, depth_draw_opaque, cull_back, diffuse_burley, specular_schlick_ggx;

// Prismara's crystal parts (modelled in Blender: tools/blender/build_prismara.py):
// scale plates, hoof crowns, gems and the crystal-blade wing feathers.
// UV  = (radial: 0 core .. 1 rim, along: 0 base .. 1 tip)
// UV2 = (random id, kind: 0 plate, 1 hoof crystal, 2 gem, 3 feather)
// Thin-film style iridescence sweeps blue -> violet -> teal with the viewing
// angle; light glows in each crystal's core and along feather tips.

uniform vec3 deep : source_color = vec3(0.16, 0.2, 0.78);
uniform vec3 violet : source_color = vec3(0.52, 0.26, 0.92);
uniform vec3 teal : source_color = vec3(0.2, 0.82, 0.86);
uniform vec3 glow_col : source_color = vec3(0.45, 0.7, 1.0);
uniform float glow = 1.0;
uniform float sparkle = 1.0;

varying vec2 v_uv;
varying vec2 v_id;

vec3 palette(float ph) {
	// smooth loop deep -> violet -> teal -> deep
	float a = fract(ph) * 3.0;
	if (a < 1.0) return mix(deep, violet, smoothstep(0.0, 1.0, a));
	if (a < 2.0) return mix(violet, teal, smoothstep(0.0, 1.0, a - 1.0));
	return mix(teal, deep, smoothstep(0.0, 1.0, a - 2.0));
}

float hash(vec3 p) {
	p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
	p *= 17.0;
	return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

void vertex() {
	// glTF stores V flipped relative to Blender
	v_uv = vec2(UV.x, 1.0 - UV.y);
	v_id = vec2(UV2.x, 1.0 - UV2.y);
}

void fragment() {
	float kind = floor(v_id.y + 0.5);
	float ndv = clamp(dot(NORMAL, VIEW), 0.0, 1.0);
	float fres = pow(1.0 - ndv, 2.0);
	float ph = v_id.x * 0.45 + fres * 0.9 + (1.0 - ndv) * 0.25;
	vec3 base;
	float em;
	if (kind > 2.5) {
		// feathers: violet roots, blue body, teal tips; edges catch light
		ph = 0.05 + v_uv.y * 0.62 + fres * 0.35 + v_id.x * 0.12;
		base = palette(ph);
		em = 0.25 + 0.75 * smoothstep(0.55, 1.0, v_uv.y) + v_uv.x * 0.25;
	} else if (kind > 1.5) {
		base = mix(teal, vec3(0.75, 0.85, 1.0), 0.25 + fres * 0.4);
		em = 1.4;
	} else if (kind > 0.5) {
		ph = 0.55 + v_uv.y * 0.5 + fres * 0.4 + v_id.x * 0.2;
		base = palette(ph);
		em = 0.35 + 0.9 * v_uv.y;
	} else {
		// blue-violet glass; teal only where the facets turn from the eye
		base = palette(0.08 + v_id.x * 0.28 + fres * 0.55);
		em = 0.12 + 0.22 * pow(1.0 - v_uv.x, 3.0);
	}
	// glints: tiny facets flashing as the view moves
	vec3 wp = (INV_VIEW_MATRIX * vec4(VERTEX, 1.0)).xyz;
	float g = hash(floor(wp * 90.0) + floor(VIEW * 3.0));
	float glint = step(0.985, g) * sparkle * (0.5 + fres);
	ALBEDO = base * 0.42;
	METALLIC = 0.35;
	ROUGHNESS = 0.07;
	SPECULAR = 0.85;
	CLEARCOAT = 1.0;
	CLEARCOAT_ROUGHNESS = 0.03;
	RIM = 0.5;
	RIM_TINT = 0.4;
	EMISSION = (base * em * 0.55 + glow_col * fres * 0.25) * glow + vec3(glint);
}
