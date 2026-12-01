shader_type spatial;
render_mode diffuse_burley, specular_schlick_ggx, cull_disabled;

// Mane and tail: strand-like streaks with anisotropic-ish highlights.
uniform vec3 hair_color : source_color = vec3(0.025, 0.018, 0.014);
uniform vec3 glow_color : source_color = vec3(0.0);
uniform float glow = 0.0;

varying vec3 rp;

float h1(float x) { return fract(sin(x * 127.1) * 43758.5453); }

void vertex() {
	rp = CUSTOM0.xyz;
}

void fragment() {
	float strands = h1(floor(rp.x * 260.0 + rp.z * 140.0));
	vec3 c = hair_color * mix(0.65, 1.35, strands);
	ALBEDO = c;
	ROUGHNESS = 0.42;
	SPECULAR = 0.6;
	ANISOTROPY = 0.6;
	RIM = 0.3;
	RIM_TINT = 0.4;
	EMISSION = glow_color * glow * (0.6 + 0.4 * sin(TIME * 2.0 + rp.y * 8.0));
}
