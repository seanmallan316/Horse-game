shader_type spatial;
render_mode unshaded, cull_disabled, blend_add;

// Shimmering veil inside a realm gate. open = 1 when the way is clear.
uniform float open = 0.0;

float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p) {
	vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
	return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y);
}

void fragment() {
	vec2 uv = UV - 0.5;
	float r = length(uv * vec2(1.0, 0.7));
	float a = atan(uv.y, uv.x);
	float swirl = n(vec2(a * 3.0 + TIME * 0.6, r * 8.0 - TIME * 1.5)) * n(uv * 6.0 + TIME * 0.2);
	float edge = smoothstep(0.5, 0.2, r);
	vec3 col = mix(vec3(0.1, 0.12, 0.18), vec3(0.45, 0.75, 1.0), swirl) * edge;
	ALBEDO = col * mix(0.08, 1.2, open);
	ALPHA = edge;
}
