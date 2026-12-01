shader_type spatial;
render_mode blend_mix, diffuse_burley, specular_schlick_ggx, cull_back;

// The legendary crystal steed: glassy body that refracts the world behind it,
// faceted highlights, and light pulsing through internal veins.
uniform vec3 tint : source_color = vec3(0.62, 0.86, 1.0);
uniform vec3 core : source_color = vec3(0.75, 0.55, 1.0);
uniform sampler2D screen_tex : hint_screen_texture, filter_linear_mipmap;

varying vec3 rp;

float hash31(vec3 p) {
	p = fract(p * 0.1031);
	p += dot(p, p.zyx + 31.32);
	return fract((p.x + p.y) * p.z);
}

vec2 worley(vec3 p) {
	vec3 i = floor(p);
	vec3 f = fract(p);
	float d1 = 8.0;
	float d2 = 8.0;
	for (int z = -1; z <= 1; z++)
	for (int y = -1; y <= 1; y++)
	for (int x = -1; x <= 1; x++) {
		vec3 o = vec3(float(x), float(y), float(z));
		vec3 h = vec3(hash31(i + o), hash31(i + o + 17.1), hash31(i + o + 31.7));
		float d = length(o + h - f);
		if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
	}
	return vec2(d1, d2);
}

void vertex() {
	rp = CUSTOM0.xyz;
}

void fragment() {
	vec2 w = worley(rp * 4.5);
	float facet = w.x;
	float edge = 1.0 - smoothstep(0.0, 0.06, w.y - w.x);
	// faceted normal: bend the surface normal per crystal cell
	vec3 jitter = vec3(hash31(floor(rp * 4.5)) - 0.5, hash31(floor(rp * 4.5) + 3.1) - 0.5, hash31(floor(rp * 4.5) + 7.7) - 0.5);
	vec3 n = normalize(NORMAL + jitter * 0.55);
	NORMAL = n;
	float fres = pow(1.0 - clamp(dot(n, VIEW), 0.0, 1.0), 3.0);
	vec2 refr = SCREEN_UV + n.xy * 0.035;
	vec3 behind = texture(screen_tex, refr).rgb;
	float pulse = 0.5 + 0.5 * sin(TIME * 1.7 - rp.z * 4.0 + rp.y * 2.0);
	ALBEDO = mix(behind * tint, tint, 0.25 + fres * 0.5);
	ALPHA = clamp(0.55 + fres * 0.45, 0.0, 1.0);
	ROUGHNESS = 0.03;
	METALLIC = 0.2;
	SPECULAR = 0.9;
	EMISSION = tint * fres * 0.6 + core * edge * (0.6 + pulse * 1.6) + tint * (1.0 - facet) * 0.08;
}
