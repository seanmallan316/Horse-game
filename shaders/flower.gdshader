shader_type spatial;
render_mode cull_disabled, world_vertex_coords, diffuse_burley;

// Wildflowers: stem (COLOR.a = 0) and petals (COLOR.a = 1) tinted per instance.
uniform sampler2D wind_noise : filter_linear_mipmap, repeat_enable;
uniform vec2 wind_dir = vec2(0.82, 0.57);
uniform float wind_strength = 1.0;
uniform float fade_end = 40.0;

varying vec3 v_col;
varying float v_petal;

void vertex() {
	vec3 root = MODEL_MATRIX[3].xyz;
	float h = clamp(UV.y, 0.0, 1.0);
	float dist = length(root - CAMERA_POSITION_WORLD);
	float shrink = 1.0 - smoothstep(fade_end * 0.7, fade_end, dist);
	float gust = texture(wind_noise, root.xz * 0.012 - wind_dir * TIME * 0.075).r;
	float bend = (gust * 1.2 - 0.2 + sin(TIME * 3.1 + root.x + root.z) * 0.12) * wind_strength;
	vec3 offs = vec3(wind_dir.x, 0.0, wind_dir.y) * bend * h * h * 0.18;
	VERTEX = root + (VERTEX - root) * shrink + offs * shrink;
	v_petal = step(0.5, UV.x);
	v_col = mix(vec3(0.05, 0.12, 0.02), INSTANCE_CUSTOM.rgb, v_petal) * mix(0.8, 1.15, UV.x);
}

void fragment() {
	vec3 n = FRONT_FACING ? NORMAL : -NORMAL;
	NORMAL = normalize(mix(n, (VIEW_MATRIX * vec4(0.0, 1.0, 0.0, 0.0)).xyz, 0.5));
	ALBEDO = v_col;
	BACKLIGHT = v_col * 0.5 * v_petal;
	ROUGHNESS = 0.7;
	SPECULAR = 0.2;
}
