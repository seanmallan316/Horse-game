shader_type spatial;
render_mode diffuse_burley, specular_schlick_ggx, cull_disabled;

// River surface. COLOR.a carries the channel mask; outside the channel we discard.
uniform sampler2D detail_noise : filter_linear_mipmap, repeat_enable;
uniform sampler2D DEPTH_TEXTURE : hint_depth_texture, filter_linear;
uniform vec3 shallow : source_color = vec3(0.25, 0.42, 0.40);
uniform vec3 deep : source_color = vec3(0.04, 0.12, 0.16);

varying vec3 wpos;

void vertex() {
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	if (COLOR.a < 0.35) discard;
	vec2 flow = vec2(TIME * 0.05, TIME * 0.03);
	float n1 = texture(detail_noise, wpos.xz * 0.15 + flow).r;
	float n2 = texture(detail_noise, wpos.xz * 0.23 - flow * 1.3).r;
	vec3 nrm = normalize(vec3((n1 - 0.5) * 0.35, 1.0, (n2 - 0.5) * 0.35));
	NORMAL = normalize((VIEW_MATRIX * vec4(nrm, 0.0)).xyz);
	float scene_depth = texture(DEPTH_TEXTURE, SCREEN_UV).r;
	vec4 ndc = vec4(SCREEN_UV * 2.0 - 1.0, scene_depth, 1.0);
	vec4 view = INV_PROJECTION_MATRIX * ndc;
	float floor_dist = -view.z / view.w;
	float depth = clamp((floor_dist + VERTEX.z) * 0.35, 0.0, 1.0);
	vec3 col = mix(shallow, deep, depth);
	// foam where the water thins against the banks, plus drifting streaks
	float shore = 1.0 - smoothstep(0.0, 0.28, depth);
	float streak = smoothstep(0.62, 0.8, texture(detail_noise, wpos.xz * vec2(0.4, 0.12) + flow * 3.0).r);
	float foam = clamp(shore * (0.6 + 0.4 * n1) + streak * 0.25 * (1.0 - depth), 0.0, 1.0);
	col = mix(col, vec3(0.85, 0.9, 0.92), foam * 0.8);
	ALBEDO = col;
	ALPHA = mix(0.55, 0.92, depth) + foam * 0.3;
	ROUGHNESS = mix(0.04, 0.5, foam);
	METALLIC = 0.0;
	SPECULAR = 0.6;
}
