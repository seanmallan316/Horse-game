shader_type spatial;
render_mode diffuse_burley, cull_disabled;
// Cut-away sides of the relief map: sediment layers like a museum terrain model.
// UV.y = depth below the surface (0 at the top edge), in map units.

varying vec3 lp;
varying float depth;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
	vec2 i = floor(p), f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

void vertex() {
	lp = VERTEX;
	depth = UV.y;
}

void fragment() {
	float along = lp.x + lp.z;
	float y = lp.y + (vnoise(vec2(along * 1.5, 0.0)) - 0.5) * 0.12;
	float band = fract(y * 9.0);
	float layer = floor(y * 9.0);
	vec3 a = vec3(0.36, 0.25, 0.16);
	vec3 b = vec3(0.24, 0.16, 0.10);
	vec3 c = vec3(0.47, 0.38, 0.27);
	float pick = fract(sin(layer * 12.9898) * 43758.5453);
	vec3 col = pick < 0.33 ? a : (pick < 0.66 ? b : c);
	col *= 0.85 + 0.15 * vnoise(vec2(along * 18.0, y * 40.0));
	col = mix(col, col * 0.7, smoothstep(0.9, 1.0, band));       // thin dark seams
	// topsoil and turf right under the surface
	col = mix(vec3(0.22, 0.16, 0.09), col, smoothstep(0.03, 0.09, depth));
	col = mix(vec3(0.30, 0.36, 0.16), col, smoothstep(0.0, 0.025, depth));
	ALBEDO = col;
	ROUGHNESS = 0.95;
	SPECULAR = 0.05;
}
