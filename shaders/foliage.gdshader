shader_type spatial;
render_mode diffuse_burley, specular_schlick_ggx;

// Shrubs and tree crowns. Vertex colour carries tint (rgb) and sway weight (a).
#include "res://shaders/bump.gdshaderinc"
uniform sampler2D detail_noise : filter_linear_mipmap, repeat_enable;
uniform float sway = 0.06;

varying vec3 wpos;

void vertex() {
	vec3 root = MODEL_MATRIX[3].xyz;
	float w = COLOR.a;
	float t = TIME * 1.3 + root.x * 0.13 + root.z * 0.17;
	VERTEX.x += sin(t) * sway * w;
	VERTEX.z += cos(t * 0.8) * sway * 0.6 * w;
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	float n = texture(detail_noise, wpos.xz * 1.7 + wpos.y * 0.9).r;
	float n2 = texture(detail_noise, wpos.xy * 2.9).r;
	vec3 c = COLOR.rgb * mix(0.55, 1.25, n * 0.6 + n2 * 0.4);
	// clumps of leaves: bumpy relief and darker gaps between them
	float leaves = texture(detail_noise, wpos.xz * 6.0 + wpos.y * 4.0).r * 0.6 + texture(detail_noise, wpos.xy * 9.0).r * 0.4;
	NORMAL = bump_normal(NORMAL, VERTEX, leaves, 0.12);
	c *= mix(0.6, 1.1, smoothstep(0.3, 0.7, leaves));
	ALBEDO = c;
	BACKLIGHT = c * 0.35;
	ROUGHNESS = 0.85;
	SPECULAR = 0.25;
}
