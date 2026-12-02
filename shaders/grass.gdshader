shader_type spatial;
render_mode cull_disabled, world_vertex_coords, diffuse_burley, specular_schlick_ggx;

#include "res://shaders/land_common.gdshaderinc"
#include "res://shaders/crystal_ground.gdshaderinc"

uniform sampler2D wind_noise : filter_linear_mipmap, repeat_enable;
uniform vec2 wind_dir = vec2(0.82, 0.57);
uniform float wind_strength = 1.0;
uniform vec3 player_pos = vec3(0.0, -1000.0, 0.0);
uniform float fade_start = 38.0;
uniform float fade_end = 58.0;
uniform float wet = 0.0;

varying float v_h;
varying vec3 v_col;
varying vec3 wpos_g;
varying float v_crys;

void vertex() {
	vec3 root = MODEL_MATRIX[3].xyz;
	float h = UV.y; // 0 at the root, 1 at the tip
	v_h = h;
	float dist = length(root - CAMERA_POSITION_WORLD);
	float shrink = 1.0 - smoothstep(fade_start, fade_end, dist);

	// rolling gusts across the meadow plus a gentle per-blade flutter
	vec2 wuv = root.xz * 0.012 - wind_dir * TIME * 0.075;
	float gust = texture(wind_noise, wuv).r;
	float flutter = sin(TIME * 2.6 + root.x * 0.41 + root.z * 0.29 + INSTANCE_CUSTOM.x * 6.283) * 0.10;
	float crys = crystal_at(root.xz);
	v_crys = crys;
	// crystal blades no longer bend in the wind
	float bend = (gust * 1.25 - 0.25 + flutter) * wind_strength * (1.0 - crys);
	vec3 offs = vec3(wind_dir.x, 0.0, wind_dir.y) * bend * h * h * 0.5;
	offs.y -= abs(bend) * h * h * 0.12;

	// the horse parts the grass
	vec2 d = root.xz - player_pos.xz;
	float pl = length(d);
	float push = (1.0 - smoothstep(0.5, 1.9, pl)) * (1.0 - smoothstep(1.5, 3.0, abs(root.y - player_pos.y)));
	offs.xz += (d / max(pl, 0.001)) * push * h * 0.55;
	offs.y -= push * h * 0.3;

	VERTEX = root + (VERTEX - root) * shrink + offs * shrink;
	wpos_g = root;

	float dry = clamp(meadow_dryness(root.xz) + (INSTANCE_CUSTOM.y - 0.5) * 0.35, 0.0, 1.0);
	vec3 canopy = meadow_color(root.xz, dry);
	vec3 tipc = mix(canopy * 1.1, C_STRAW, INSTANCE_CUSTOM.z * 0.3);
	vec3 basec = canopy * 0.32;
	v_col = mix(basec, tipc, smoothstep(0.0, 1.0, h)) * mix(0.85, 1.15, UV.x);
}

void fragment() {
	vec3 n = FRONT_FACING ? NORMAL : -NORMAL;
	vec3 up_view = (VIEW_MATRIX * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
	NORMAL = normalize(mix(n, up_view, 0.55));
	ALBEDO = v_col * mix(1.0, 0.75, wet) * mix(1.0, 0.62, cloud_shadow(wpos_g.xz));
#if CURRENT_RENDERER != RENDERER_COMPATIBILITY
	BACKLIGHT = v_col * 0.3;
#endif
	ROUGHNESS = mix(0.82, 0.35, wet);
	SPECULAR = mix(0.18, 0.5, wet);
	if (v_crys > 0.01) {
		vec3 cc = crystal_color(wpos_g, NORMAL, VIEW, crystal_now);
		ALBEDO = mix(ALBEDO, cc * 0.5, v_crys);
		EMISSION = cc * v_crys * (0.25 + 0.75 * v_h * v_h);
		ROUGHNESS = mix(ROUGHNESS, 0.06, v_crys);
		SPECULAR = mix(SPECULAR, 0.9, v_crys);
	}
	AO = mix(0.45, 1.0, v_h);
	AO_LIGHT_AFFECT = 0.4;
#if CURRENT_RENDERER == RENDERER_COMPATIBILITY
	NORMAL = up_view;
	SPECULAR = 0.0;
	// no bounce light or translucency here: lift the shaded base of the sward
	ALBEDO *= mix(1.7, 1.45, v_h);
	AO = mix(0.8, 1.0, v_h);
#endif
}
