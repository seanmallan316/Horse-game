shader_type spatial;
render_mode diffuse_burley, specular_schlick_ggx, cull_back;
// Top of the 3D relief map: parchment washed with the realm's colours, hand-inked
// contour lines (every 4th one heavier), blue-grey ink for water, paper grain.
// UV.x = true ground height in metres, COLOR.rgb = colour wash, COLOR.a = water.

uniform float contour_step = 40.0;
uniform vec3 ink : source_color = vec3(0.24, 0.14, 0.06);
uniform vec3 paper : source_color = vec3(0.82, 0.72, 0.53);
uniform vec3 water_ink : source_color = vec3(0.30, 0.45, 0.52);

varying float hgt;
varying vec3 wash;
varying float water;
varying vec3 lp;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
	vec2 i = floor(p), f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

void vertex() {
	hgt = UV.x;
	wash = COLOR.rgb;
	water = COLOR.a;
	lp = VERTEX;
}

void fragment() {
	vec2 q = lp.xz;
	// paper with grain, fibres and faint foxing stains
	float grain = vnoise(q * 90.0) * 0.5 + vnoise(q * 31.0) * 0.5;
	float stain = smoothstep(0.62, 0.85, vnoise(q * 1.3 + 4.0) * 0.6 + vnoise(q * 3.7) * 0.4);
	vec3 col = paper * (0.9 + 0.1 * grain);
	col *= 1.0 - stain * 0.12;
	// watercolour wash of the land, pooling a little darker in low ground
	float wl = dot(wash, vec3(0.3, 0.59, 0.11));
	col = mix(col, mix(vec3(wl), wash, 0.75) * 0.95, 0.38 + 0.12 * vnoise(q * 6.0));
	// contour lines, anti-aliased in screen space
	float c = hgt / contour_step;
	float w = max(fwidth(c), 1e-4);
	float d = abs(fract(c - 0.5) - 0.5) / w;
	float idx = floor(c + 0.5);
	bool major = mod(idx, 4.0) < 0.5;
	float line = 1.0 - clamp(d - (major ? 0.9 : 0.35), 0.0, 1.0);
	line *= 0.8 + 0.2 * vnoise(q * 60.0);          // a pen, not a laser
	col = mix(col, ink, line * (major ? 0.75 : 0.32) * (1.0 - water));
	// water: inked blue with fine ripple hatching
	float ripple = 0.5 + 0.5 * sin((q.x * 0.7 + q.y) * 140.0 + vnoise(q * 20.0) * 3.0);
	vec3 wcol = mix(water_ink, paper, 0.25) * (0.88 + 0.12 * ripple);
	col = mix(col, wcol, water);
	ALBEDO = col;
	ROUGHNESS = mix(0.92, 0.45, water);
	SPECULAR = mix(0.12, 0.4, water);
}
