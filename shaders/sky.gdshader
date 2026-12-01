shader_type sky;

uniform vec3 zenith : source_color = vec3(0.20, 0.42, 0.78);
uniform vec3 horizon : source_color = vec3(0.70, 0.80, 0.90);
uniform vec3 below : source_color = vec3(0.42, 0.46, 0.40);
uniform sampler2D cloud_noise : filter_linear_mipmap, repeat_enable;
uniform sampler2D cloud_detail : filter_linear_mipmap, repeat_enable;
uniform float coverage : hint_range(0.0, 1.0) = 0.42;
uniform float cloud_speed = 0.0035;
uniform float night = 0.0;
uniform float cloud_dark = 0.0;   // storm clouds
uniform vec3 sunset : source_color = vec3(1.0, 0.55, 0.3);
uniform float sunset_amount = 0.0;
// Photographed skies (Poly Haven "qwantani" day series). Two are blended by
// time of day; the sun light in the scene is aimed at the sun in the photo.
uniform sampler2D hdri_a : filter_linear, repeat_enable;
uniform sampler2D hdri_b : filter_linear, repeat_enable;
uniform float hdri_mix = 0.0;
uniform float hdri_on = 0.0;
uniform float hdri_exposure = 1.0;
uniform float overcast = 0.0;
uniform float hdri_ldr = 0.0;   // 1: 8-bit gamma-encoded sky divided by hdri_scale
uniform float hdri_scale = 6.0;   // rain/cloudy: flatten toward grey cloud

vec3 sample_hdri(sampler2D t, vec3 d) {
	vec2 uv = vec2(0.5 + atan(d.x, -d.z) / 6.2831853, acos(clamp(d.y, -1.0, 1.0)) / 3.14159265);
	vec3 c = texture(t, uv).rgb;
	if (hdri_ldr > 0.0) {
		c = pow(c, vec3(2.2)) * hdri_scale;
	}
	return c;
}

float cloud_density(vec2 uv) {
	float n = texture(cloud_noise, uv).r * 0.7 + texture(cloud_detail, uv * 3.1 + vec2(0.2, 0.7)).r * 0.3;
	return smoothstep(1.0 - coverage, 1.0 - coverage + 0.16, n);
}

void sky() {
	vec3 d = EYEDIR;
	float up = clamp(d.y, 0.0, 1.0);
	vec3 col = mix(horizon, zenith, pow(up, 0.5));
	if (hdri_on > 0.0) {
		// photographed sky as the base; clouds, weather and night go on top
		vec3 hd = d;
		hd.y = max(hd.y, 0.002);
		vec3 photo = mix(sample_hdri(hdri_a, normalize(hd)), sample_hdri(hdri_b, normalize(hd)), hdri_mix) * hdri_exposure;
		float lum = dot(photo, vec3(0.3, 0.59, 0.11));
		photo = mix(photo, vec3(lum * 0.55 + 0.05) * vec3(0.82, 0.86, 0.92), overcast);
#if CURRENT_RENDERER == RENDERER_COMPATIBILITY
		photo *= 1.3;
#endif
		col = photo;
	}
	// warm band near the horizon at dawn and dusk, strongest toward the sun
	float sd0 = max(dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(LIGHT0_DIRECTION.x, 0.0, LIGHT0_DIRECTION.z))), 0.0);
	col = mix(col, sunset, (1.0 - hdri_on * 0.85) * sunset_amount * (1.0 - smoothstep(0.0, 0.35, up)) * (0.35 + 0.65 * sd0));
	// night sky with stars
	if (night > 0.0) {
		col = mix(col, vec3(0.01, 0.016, 0.04) + vec3(0.02, 0.03, 0.06) * (1.0 - up), night);
		vec3 sp = floor(d * 380.0);
		float st = fract(sin(dot(sp, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
		col += vec3(step(0.9985, st)) * night * (0.6 + 0.4 * sin(TIME * 3.0 + st * 90.0)) * smoothstep(0.0, 0.1, up);
	}
	// slight warm haze toward the sun at the horizon
	float sd = max(dot(d, LIGHT0_DIRECTION), 0.0);
	col += LIGHT0_COLOR * (pow(sd, 6.0) * 0.12 * (1.0 - up));
	// sun disc and glow
	col += LIGHT0_COLOR * LIGHT0_ENERGY * (smoothstep(0.9993, 0.9997, sd) * 14.0 + pow(sd, 260.0) * 0.6) * (1.0 - cloud_dark * 0.8);

	if (!AT_CUBEMAP_PASS && d.y > 0.0) {
		vec2 uv = d.xz / (d.y + 0.12) * 0.22 + vec2(TIME * cloud_speed, TIME * cloud_speed * 0.35);
		float c = cloud_density(uv);
		// cheap self-shadowing: density a little toward the sun
		float toward = cloud_density(uv + LIGHT0_DIRECTION.xz * 0.025);
		float lit = clamp(1.0 - toward * 0.65 + c * 0.25, 0.0, 1.0);
		vec3 shadow_col = vec3(0.56, 0.62, 0.72);
		vec3 cc = mix(shadow_col, vec3(1.08, 1.05, 1.0), lit);
		cc = mix(cc, vec3(0.32, 0.34, 0.38), cloud_dark);
		cc = mix(cc, cc * sunset * 1.3, sunset_amount * 0.6);
		cc *= mix(1.0, 0.06, night);
		cc += LIGHT0_COLOR * pow(sd, 8.0) * 0.35 * (1.0 - c);
		// silver lining where thin cloud edges face the sun
		cc += LIGHT0_COLOR * pow(sd, 4.0) * (1.0 - smoothstep(0.0, 0.5, c)) * 0.8 * (1.0 - night);
		float fade = smoothstep(0.015, 0.16, d.y);
		// high wispy cirrus, drifting slower
		vec2 uv2 = d.xz / (d.y + 0.05) * 0.08 + vec2(TIME * cloud_speed * 0.4, 0.0);
		float ci = texture(cloud_detail, uv2 * vec2(1.0, 4.0)).r * texture(cloud_noise, uv2 * 0.7).r;
		ci = smoothstep(0.35, 0.7, ci) * 0.35 * (1.0 - cloud_dark);
		col = mix(col, mix(vec3(1.0), sunset * 1.2, sunset_amount) * mix(1.0, 0.05, night), ci * fade);
		col = mix(col, cc, c * fade * 0.96);
	}
	if (d.y < 0.0) {
		vec3 ground_col = hdri_on > 0.0 ? mix(col, below, 0.6) : horizon;
		col = mix(ground_col, below, smoothstep(0.0, -0.12, d.y));
	}
	COLOR = col;
}
