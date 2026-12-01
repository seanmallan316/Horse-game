shader_type spatial;
render_mode diffuse_burley, specular_schlick_ggx, cull_disabled;

// Mane and tail: strand-like streaks with anisotropic-ish highlights.
uniform vec3 hair_color : source_color = vec3(0.025, 0.018, 0.014);
uniform vec3 glow_color : source_color = vec3(0.0);
uniform float glow = 0.0;
uniform float wet = 0.0;

varying vec3 rp;

float h1(float x) { return fract(sin(x * 127.1) * 43758.5453); }

void vertex() {
	rp = CUSTOM0.xyz;
}

void fragment() {
	// coarse strands: brightness varies strand to strand, with a bump that
	// makes each strand catch the light separately
	float sid = rp.x * 320.0 + rp.z * 170.0;
	float strands = h1(floor(sid));
	float edge = abs(fract(sid) - 0.5) * 2.0;
	vec3 c = hair_color * mix(0.55, 1.45, strands) * mix(1.0, 0.75, edge);
	float hgt = strands * 0.6 + (1.0 - edge) * 0.4;
	vec3 dpdx = dFdx(VERTEX);
	vec3 dpdy = dFdy(VERTEX);
	vec3 r1 = cross(dpdy, NORMAL);
	vec3 r2 = cross(NORMAL, dpdx);
	float det = dot(dpdx, r1);
	vec3 grad = sign(det) * (dFdx(hgt) * r1 + dFdy(hgt) * r2);
	float fade = 1.0 - clamp(length(fwidth(rp)) * 200.0, 0.0, 1.0);
	NORMAL = normalize(NORMAL - grad * 0.002 * fade);
	ALBEDO = c * mix(1.0, 0.7, wet);
	ROUGHNESS = mix(0.58, 0.3, wet);
	SPECULAR = 0.35;
	RIM = 0.4;
	RIM_TINT = 0.7;
	EMISSION = glow_color * glow * (0.6 + 0.4 * sin(TIME * 2.0 + rp.y * 8.0));
}
