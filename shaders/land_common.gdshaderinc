// Shared meadow colouring so the ground and the grass blades agree.
uniform sampler2D patch_noise : filter_linear_mipmap, repeat_enable;
uniform sampler2D detail_noise : filter_linear_mipmap, repeat_enable;

// Linear-space albedo palette; each realm sets its own (see WorldDefs).
uniform vec3 C_LUSH = vec3(0.070, 0.150, 0.022);
uniform vec3 C_MEADOW = vec3(0.150, 0.215, 0.045);
uniform vec3 C_STRAW = vec3(0.400, 0.315, 0.120);
uniform vec3 C_SOIL = vec3(0.090, 0.070, 0.040);
uniform vec3 C_ROCK = vec3(0.150, 0.145, 0.135);
uniform vec3 C_ALPINE = vec3(0.105, 0.125, 0.065);
uniform float dry_bias = 0.0;
uniform sampler2D cloud_tex : filter_linear_mipmap, repeat_enable;
uniform float cloud_cover = 0.4;
uniform float snowline = 9999.0;

// Shadows of the clouds drifting over the land (matches the sky's wind).
float cloud_shadow(vec2 xz) {
	vec2 uv = xz * 0.0011 + vec2(TIME * 0.0035, TIME * 0.0012) * 3.0;
	float n = texture(cloud_tex, uv).r;
	return smoothstep(1.0 - cloud_cover, 1.0 - cloud_cover + 0.2, n);
}

// Snow on high ground, sliding off steep faces.
float snow_cover(float h, float slope, vec2 xz) {
	float n = texture(detail_noise, xz * 0.01).r * 40.0;
	return smoothstep(snowline - 25.0, snowline + 25.0, h + n) * (1.0 - smoothstep(0.35, 0.6, slope));
}

// 0 lush .. 1 straw, large soft patches plus medium variation.
float meadow_dryness(vec2 xz) {
	float big = texture(patch_noise, xz * 0.0019).r;
	float mid = texture(patch_noise, xz * 0.011 + vec2(0.37, 0.61)).r;
	float small = texture(detail_noise, xz * 0.05).r;
	return clamp(smoothstep(0.40, 0.86, big * 0.62 + mid * 0.30 + small * 0.08) + dry_bias, 0.0, 1.0);
}

// Colour of the grass canopy as seen from a distance.
vec3 meadow_color(vec2 xz, float dry) {
	vec3 green = mix(C_LUSH, C_MEADOW, smoothstep(0.0, 0.55, dry));
	return mix(green, C_STRAW, smoothstep(0.5, 1.0, dry) * 0.85);
}

vec3 land_color(vec2 xz, float h, float slope, float cam_dist) {
	float dry = meadow_dryness(xz);
	vec3 canopy = meadow_color(xz, dry);
	// Near the camera the real grass blades cover the ground, so the ground
	// shows the shaded base of the sward; far away it shows the canopy.
	vec3 base = mix(canopy * 0.45, C_SOIL, 0.25);
	vec3 col = mix(base, canopy, smoothstep(18.0, 70.0, cam_dist));
	// fine breakup
	float d = texture(detail_noise, xz * 0.31).r;
	col *= mix(0.78, 1.12, d);
	// mountains: alpine grass then rock on steep/high ground
	float alt = smoothstep(55.0, 140.0, h);
	col = mix(col, C_ALPINE * mix(0.8, 1.2, d), alt * 0.8);
	float rock = clamp(smoothstep(0.28, 0.5, slope) + smoothstep(170.0, 300.0, h) * 0.8, 0.0, 1.0);
	float rd = texture(detail_noise, xz * 0.02 + vec2(0.5)).r;
	col = mix(col, C_ROCK * mix(0.75, 1.25, rd), rock);
	return col;
}
