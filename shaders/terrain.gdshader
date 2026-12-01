shader_type spatial;
render_mode diffuse_burley, specular_schlick_ggx;

#include "res://shaders/land_common.gdshaderinc"
#include "res://shaders/bump.gdshaderinc"

// Used by the single low-resolution far terrain mesh: it cuts a hole where the
// detailed near chunks are drawn and sits slightly lower to hide any seam.
uniform vec3 focus = vec3(0.0);
uniform float hole_radius = 0.0;
uniform float sink = 0.0;
uniform float wet = 0.0;   // ground soaked by rain 0..1

varying vec3 wpos;
varying vec3 wnorm;

void vertex() {
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	wnorm = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
	if (hole_radius > 0.0) {
		float d = length(wpos.xz - focus.xz);
		VERTEX.y -= sink * (1.0 - smoothstep(hole_radius, hole_radius + 400.0, d));
	}
}

void fragment() {
	if (hole_radius > 0.0 && length(wpos.xz - focus.xz) < hole_radius) {
		discard;
	}
	float cam_dist = length(wpos - CAMERA_POSITION_WORLD);
	float slope = 1.0 - clamp(wnorm.y, 0.0, 1.0);
	vec3 col = land_color(wpos.xz, wpos.y, slope, cam_dist);
	float rough = 0.95;
	float snow = snow_cover(wpos.y, slope, wpos.xz);
	col = mix(col, vec3(0.85, 0.88, 0.93), snow);
	rough = mix(rough, 0.6, snow);
	col *= mix(1.0, 0.62, cloud_shadow(wpos.xz));
	// close up: soil grain, pebbles and clods
	if (cam_dist < 40.0) {
		float g1 = texture(detail_noise, wpos.xz * 1.3).r;
		float g2 = texture(detail_noise, wpos.xz * 3.6 + 0.3).r;
		float pebble = smoothstep(0.72, 0.8, g2);
		float hgt = g1 * 0.6 + g2 * 0.4 + pebble * 0.5;
		float k = (1.0 - smoothstep(8.0, 30.0, cam_dist)) * (1.0 - smoothstep(0.12, 0.25, slope));
		NORMAL = bump_normal(NORMAL, VERTEX, hgt, 0.06 * k);
		col = mix(col, col * vec3(1.25, 1.2, 1.1), pebble * 0.6 * k);
	}
	if (wet > 0.0) {
		// soaked soil darkens; puddles gather on flat ground
		float pn = texture(detail_noise, wpos.xz * 0.045).r * 0.7 + texture(patch_noise, wpos.xz * 0.02).r * 0.3;
		float puddle = smoothstep(0.62, 0.7, pn + wet * 0.12) * (1.0 - smoothstep(0.02, 0.06, slope)) * smoothstep(0.3, 0.8, wet);
		col *= mix(1.0, 0.68, wet);
		col = mix(col, col * 0.35 + vec3(0.02, 0.025, 0.03), puddle);
		rough = mix(mix(0.95, 0.55, wet), 0.03, puddle);
		NORMAL = mix(NORMAL, (VIEW_MATRIX * vec4(0.0, 1.0, 0.0, 0.0)).xyz, puddle);
	}
	ALBEDO = col;
	ROUGHNESS = rough;
	SPECULAR = mix(0.15, 0.6, wet);
}
