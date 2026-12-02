shader_type spatial;
render_mode diffuse_burley, specular_schlick_ggx;

// Town windows: dark glass that mirrors the sky by day; by night some rooms
// are lit (COLOR.r is a random value per pane, COLOR.g varies the warmth).
uniform float night = 0.0;
uniform vec3 lit_warm : source_color = vec3(1.0, 0.68, 0.34);
uniform vec3 lit_cool : source_color = vec3(1.0, 0.86, 0.62);

void fragment() {
	// a hint of a room behind the glass: darker low down, curtains at the sides
	float curtain = smoothstep(0.38, 0.5, abs(fract(UV.x * 1.7) - 0.5));
	vec3 room = mix(vec3(0.035, 0.04, 0.05), vec3(0.09, 0.07, 0.06), curtain * 0.6);
	ALBEDO = room;
	ROUGHNESS = 0.05;
	METALLIC = 0.25;
	SPECULAR = 0.75;
	float lit = step(0.42, COLOR.r) * smoothstep(0.1, 0.6, night);
	vec3 warm = mix(lit_warm, lit_cool, COLOR.g);
	EMISSION = warm * lit * (1.6 + COLOR.r * 1.2) * mix(0.75, 1.0, curtain);
}
