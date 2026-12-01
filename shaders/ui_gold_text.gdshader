shader_type canvas_item;
// Gilded lettering: a metal gradient top to bottom, fine brushed streaks and a
// glint that sweeps across now and then. Dark pixels (shadows, outlines) keep
// their own colour, so only the letters are gilded.

uniform float text_height = 64.0;
uniform float text_width = 600.0;
uniform vec3 top_col : source_color = vec3(1.0, 0.95, 0.78);
uniform vec3 mid_col : source_color = vec3(0.93, 0.72, 0.36);
uniform vec3 low_col : source_color = vec3(0.55, 0.33, 0.12);
uniform float glint_speed = 0.22;
uniform float glint_offset = 0.0;

varying vec2 lp;

void vertex() {
	lp = VERTEX;
}

void fragment() {
	vec4 t = texture(TEXTURE, UV) * COLOR;
	float lum = dot(COLOR.rgb, vec3(0.3, 0.59, 0.11));
	float y = clamp(lp.y / max(text_height, 1.0), 0.0, 1.0);
	vec3 g = y < 0.5 ? mix(top_col, mid_col, y * 2.0) : mix(mid_col, low_col, (y - 0.5) * 2.0);
	// bright horizon line through the letters, like polished metal
	g += vec3(0.25, 0.2, 0.1) * exp(-pow((y - 0.52) * 9.0, 2.0));
	g *= 0.92 + 0.08 * sin(lp.x * 0.9 + lp.y * 0.3);
	float x = lp.x / max(text_width, 1.0);
	float phase = mod(TIME * glint_speed + glint_offset, 1.6) - 0.3;
	g += vec3(1.0, 0.95, 0.85) * exp(-pow((x - y * 0.25 - phase) * 14.0, 2.0)) * 0.9;
	vec3 rgb = mix(t.rgb, g * lum, step(0.45, lum));
	COLOR = vec4(rgb, t.a);
}
