shader_type canvas_item;
// Ornate panel: tooled leather (or parchment) with a double gold inlay,
// saddle stitching, filigree corners and a slow light sweep across the gold.
// `reveal` animates the inlay drawing itself around the frame when opened.

uniform vec2 rect_size = vec2(400.0, 300.0);
uniform float parchment = 0.0;   // 0 leather, 1 parchment
uniform float reveal = 1.0;
uniform float alpha = 0.94;
uniform float corner = 1.0;      // filigree on/off
uniform float glow = 0.0;        // extra gold glow (highlighted card)
uniform vec3 accent = vec3(0.96, 0.78, 0.42);

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
	vec2 i = floor(p), f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
	float v = 0.0, a = 0.5;
	for (int i = 0; i < 5; i++) { v += vnoise(p) * a; p *= 2.03; a *= 0.5; }
	return v;
}

// perimeter coordinate 0..1 going clockwise from the top-left corner
float perim(vec2 px, vec2 s) {
	vec2 c = px - s * 0.5;
	float a = atan(c.y / s.y, c.x / s.x);
	return fract(a / 6.2831853 + 0.625);
}

void fragment() {
	vec2 s = rect_size;
	vec2 px = UV * s;
	float d = min(min(px.x, px.y), min(s.x - px.x, s.y - px.y));   // distance to the edge in px

	// --- base material
	float g = fbm(px * 0.045) * 0.6 + fbm(px * 0.33) * 0.4;
	float pores = smoothstep(0.62, 0.9, vnoise(px * 0.9));
	vec3 leather = mix(vec3(0.055, 0.036, 0.024), vec3(0.15, 0.095, 0.055), g);
	leather *= 1.0 - pores * 0.25;
	// creases
	float crease = smoothstep(0.02, 0.0, abs(fbm(px * 0.012 + 3.0) - 0.5)) * 0.25;
	leather *= 1.0 - crease;
	vec3 parch = mix(vec3(0.70, 0.60, 0.43), vec3(0.93, 0.86, 0.68), g);
	parch *= 1.0 - smoothstep(0.55, 0.85, fbm(px * 0.02 + 7.0)) * 0.22;   // stains
	vec3 col = mix(leather, parch, parchment);
	// light from the top, darker toward the edges
	vec2 q = UV - vec2(0.5, 0.35);
	col *= mix(1.12, 0.62, smoothstep(0.15, 0.85, length(q * vec2(0.9, 1.3))));
	// pressed (tooled) margin band
	float band = smoothstep(10.0, 13.0, d) * (1.0 - smoothstep(22.0, 25.0, d));
	col *= 1.0 - band * 0.18;

	// --- gold inlay, drawn around the frame as `reveal` goes 0 -> 1
	float pc = perim(px, s);
	float shown = step(abs(pc - 0.5) * 2.0, reveal * 1.02);
	float line1 = 1.0 - smoothstep(0.6, 1.6, abs(d - 7.5));
	float line2 = (1.0 - smoothstep(0.3, 1.0, abs(d - 12.0))) * 0.7;
	// saddle stitching just inside
	float along = (px.x + px.y) * (step(abs(px.x - s.x * 0.5) / s.x, abs(px.y - s.y * 0.5) / s.y) > 0.5 ? 0.0 : 1.0);
	float edge_coord = (min(px.x, s.x - px.x) < min(px.y, s.y - px.y)) ? px.y : px.x;
	float stitch = (1.0 - smoothstep(0.5, 1.3, abs(d - 18.5))) * step(0.45, fract(edge_coord / 9.0)) * (1.0 - parchment * 0.4);
	float gold = (line1 + line2) * shown;

	// --- filigree corners
	float fil = 0.0;
	if (corner > 0.5) {
		vec2 cp = min(px, s - px);            // fold every corner onto the top-left
		vec2 o = cp - vec2(7.5, 7.5);
		float r = length(o);
		float ang = atan(o.y, o.x);
		// scroll curls
		fil += (1.0 - smoothstep(0.6, 1.5, abs(r - 22.0))) * step(0.0, o.x) * step(0.0, o.y);
		fil += (1.0 - smoothstep(0.6, 1.4, abs(length(cp - vec2(30.0, 13.0)) - 6.0))) * step(cp.y, 15.0);
		fil += (1.0 - smoothstep(0.6, 1.4, abs(length(cp - vec2(13.0, 30.0)) - 6.0))) * step(cp.x, 15.0);
		// diamond stud
		float dm = abs(cp.x - 17.0) + abs(cp.y - 17.0);
		fil += 1.0 - smoothstep(4.0, 5.5, dm);
		// leaf spray along each edge
		float leaf_x = (1.0 - smoothstep(0.5, 1.2, abs(cp.y - 12.0 - sin(cp.x * 0.25) * 2.5))) * step(30.0, cp.x) * step(cp.x, 70.0) * (1.0 - smoothstep(55.0, 70.0, cp.x));
		float leaf_y = (1.0 - smoothstep(0.5, 1.2, abs(cp.x - 12.0 - sin(cp.y * 0.25) * 2.5))) * step(30.0, cp.y) * step(cp.y, 70.0) * (1.0 - smoothstep(55.0, 70.0, cp.y));
		fil += (leaf_x + leaf_y) * 0.8;
		fil = clamp(fil, 0.0, 1.0) * smoothstep(0.0, 0.25, reveal);
	}
	gold = clamp(gold + fil, 0.0, 1.0);

	// brushed gold with a light sweep travelling across the frame
	float sweep = exp(-pow(((px.x + px.y * 0.6) / (s.x + s.y * 0.6)) * 3.0 - mod(TIME * 0.35, 4.0) + 0.5, 2.0) * 18.0);
	vec3 gold_col = accent * (0.75 + 0.35 * vnoise(px * vec2(0.5, 4.0)));
	gold_col += vec3(1.0, 0.92, 0.7) * sweep * 0.9;
	gold_col *= mix(1.0, 0.55, parchment);   // inked, not gilded, on parchment
	col = mix(col, gold_col, gold);
	col = mix(col, mix(vec3(0.72, 0.56, 0.32), vec3(0.32, 0.2, 0.1), parchment), stitch * 0.85);
	// soft outer glow for highlighted panels
	col += accent * glow * (1.0 - smoothstep(0.0, 14.0, d)) * 0.6;

	// rounded, slightly ragged outer edge
	float rag = parchment * (vnoise(px * 0.25) - 0.5) * 3.0;
	float cr = 10.0;
	vec2 qq = abs(px - s * 0.5) - (s * 0.5 - vec2(cr));
	float sd = length(max(qq, 0.0)) + min(max(qq.x, qq.y), 0.0) - cr + rag;
	float a = 1.0 - smoothstep(-1.0, 0.5, sd);
	// dark rim
	col *= mix(0.45, 1.0, smoothstep(0.0, 3.0, d + rag));
	COLOR = vec4(col, a * alpha);
}
