shader_type spatial;
render_mode cull_disabled, diffuse_burley, specular_schlick_ggx;

// Photogrammetry vegetation (Poly Haven) with wind. COLOR.a = sway weight
// (0 at the base, 1 at the top), baked when the mesh is loaded.
uniform sampler2D albedo_tex : source_color, filter_linear_mipmap, repeat_enable;
uniform sampler2D normal_tex : hint_normal, filter_linear_mipmap, repeat_enable;
uniform sampler2D arm_tex : hint_default_white, filter_linear_mipmap, repeat_enable;
uniform sampler2D alpha_tex : hint_default_white, filter_linear_mipmap, repeat_enable;
uniform bool use_alpha = false;
uniform float alpha_cut = 0.5;
uniform sampler2D wind_noise : filter_linear_mipmap, repeat_enable;
uniform vec2 wind_dir = vec2(0.82, 0.57);
uniform float wind_strength = 1.0;
uniform float sway = 0.12;
uniform float fade_end = 0.0;    // > 0: shrink away before this distance
uniform vec3 tint = vec3(1.0);
uniform float wet = 0.0;
#include "res://shaders/crystal_ground.gdshaderinc"
varying float v_crys;
varying vec3 v_root;

void vertex() {
	vec3 root = (MODEL_MATRIX * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
	v_root = root;
	v_crys = crystal_at(root.xz);
	float w = COLOR.a * (1.0 - v_crys);
	float gust = texture(wind_noise, root.xz * 0.012 - wind_dir * TIME * 0.075).r;
	float flutter = sin(TIME * 2.2 + root.x * 0.5 + root.z * 0.37 + VERTEX.x * 3.0) * 0.25;
	vec3 wdir_local = (inverse(MODEL_MATRIX) * vec4(wind_dir.x, 0.0, wind_dir.y, 0.0)).xyz;
	VERTEX += wdir_local * (gust * 1.2 - 0.2 + flutter) * wind_strength * sway * w;
	if (fade_end > 0.0) {
		float d = length(root - CAMERA_POSITION_WORLD);
		VERTEX *= 1.0 - smoothstep(fade_end * 0.75, fade_end, d);
	}
}

void fragment() {
	vec4 a = texture(albedo_tex, UV);
	if (use_alpha && texture(alpha_tex, UV).r < alpha_cut) {
		discard;
	}
	vec3 arm = texture(arm_tex, UV).rgb;
	ALBEDO = a.rgb * tint * mix(1.0, 0.75, wet);
	vec3 up_view = (VIEW_MATRIX * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
#if CURRENT_RENDERER == RENDERER_COMPATIBILITY
	// no translucency here, so light thin leaves like the canopy they form
	NORMAL = normalize(mix(FRONT_FACING ? NORMAL : -NORMAL, up_view, 0.8));
#else
	NORMAL_MAP = texture(normal_tex, UV).rgb;
	if (!FRONT_FACING) {
		NORMAL = -NORMAL;
	}
	NORMAL = normalize(mix(NORMAL, up_view, 0.25 * COLOR.a));
#endif
	AO = arm.r;
	AO_LIGHT_AFFECT = 0.3;
	ROUGHNESS = mix(arm.g, 0.3, wet);
	SPECULAR = 0.35;
	if (v_crys > 0.01) {
		vec3 cc = crystal_color(v_root + vec3(UV, 0.0), NORMAL, VIEW, crystal_now);
		ALBEDO = mix(ALBEDO, cc * 0.5, v_crys);
		EMISSION = cc * v_crys * 0.45;
		ROUGHNESS = mix(ROUGHNESS, 0.06, v_crys);
		SPECULAR = mix(SPECULAR, 0.9, v_crys);
	}
#if CURRENT_RENDERER != RENDERER_COMPATIBILITY
	BACKLIGHT = a.rgb * 0.35;
#endif
}
