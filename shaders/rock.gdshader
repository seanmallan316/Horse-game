shader_type spatial;
render_mode diffuse_burley, specular_schlick_ggx;

#include "res://shaders/bump.gdshaderinc"
uniform sampler2D detail_noise : filter_linear_mipmap, repeat_enable;

varying vec3 wpos;
varying vec3 wn;

void vertex() {
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	wn = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
}

void fragment() {
	// triplanar-ish breakup
	vec3 an = abs(wn);
	float nx = texture(detail_noise, wpos.yz * 0.6).r;
	float ny = texture(detail_noise, wpos.xz * 0.6).r;
	float nz = texture(detail_noise, wpos.xy * 0.6).r;
	float n = (nx * an.x + ny * an.y + nz * an.z) / (an.x + an.y + an.z);
	float fine = texture(detail_noise, wpos.xz * 3.7 + wpos.y * 2.1).r;
	vec3 base = COLOR.rgb * mix(0.65, 1.3, n) * mix(0.85, 1.1, fine);
	// mossy/lichen tops
	float moss = smoothstep(0.55, 0.9, wn.y) * smoothstep(0.45, 0.7, n);
	base = mix(base, vec3(0.12, 0.14, 0.06), moss * 0.6);
	// cracks and grain
	float crack = 1.0 - smoothstep(0.0, 0.04, abs(texture(detail_noise, wpos.xz * 0.9 + wpos.y * 0.7).r - 0.5));
	base *= 1.0 - crack * 0.45;
	NORMAL = bump_normal(NORMAL, VERTEX, n * 0.6 + fine * 0.4 - crack * 0.5, 0.08);
	ALBEDO = base;
	ROUGHNESS = mix(0.75, 0.95, fine);
	SPECULAR = 0.3;
}
