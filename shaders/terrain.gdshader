shader_type spatial;
render_mode diffuse_burley, specular_schlick_ggx;

#include "res://shaders/land_common.gdshaderinc"

// Used by the single low-resolution far terrain mesh: it cuts a hole where the
// detailed near chunks are drawn and sits slightly lower to hide any seam.
uniform vec3 focus = vec3(0.0);
uniform float hole_radius = 0.0;
uniform float sink = 0.0;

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
	ALBEDO = land_color(wpos.xz, wpos.y, slope, cam_dist);
	ROUGHNESS = 0.95;
	SPECULAR = 0.15;
}
