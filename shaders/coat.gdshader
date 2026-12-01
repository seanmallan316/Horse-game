shader_type spatial;
render_mode diffuse_burley, specular_schlick_ggx;

// Horse coat with procedural markings. Patterns are evaluated on the rest-pose
// position stored in CUSTOM0 (metres, horse frame: +Y up, -Z toward the head), so
// they stay painted on the body while it moves.
//
// pattern: 0 solid, 1 appaloosa, 2 pinto (tobiano), 3 dapple, 4 roan, 5 dun
//          (dorsal stripe + leg bars), 6 tribal paint, 7 crystal veins,
//          8 ember (living flame), 9 frost, 10 starfield, 11 storm stripes

uniform sampler2D detail_tex : source_color, filter_linear_mipmap;
uniform vec3 base : source_color = vec3(0.36, 0.16, 0.07);
uniform vec3 points : source_color = vec3(0.03, 0.022, 0.018);
uniform vec3 pattern_color : source_color = vec3(0.95, 0.93, 0.9);
uniform vec3 glow_color : source_color = vec3(1.0, 0.5, 0.1);
uniform int pattern = 0;
uniform float pattern_scale = 1.0;
uniform float pattern_amount : hint_range(0.0, 1.0) = 1.0;
uniform vec4 socks = vec4(0.0); // sock height (m) for LF, RF, LH, RH
uniform float blaze = 0.0;
uniform float glow = 0.0;       // emission strength, grows with bond evolution
uniform float seed = 0.0;
uniform float gloss = 0.5;
uniform vec3 head_pos = vec3(0.0, 1.9, -1.2);
uniform vec3 nose_pos = vec3(0.0, 1.4, -1.5);

varying vec3 rp;

float hash31(vec3 p) {
	p = fract(p * 0.1031 + seed * 0.013);
	p += dot(p, p.zyx + 31.32);
	return fract((p.x + p.y) * p.z);
}

float vnoise(vec3 p) {
	vec3 i = floor(p);
	vec3 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(mix(hash31(i), hash31(i + vec3(1, 0, 0)), f.x),
				   mix(hash31(i + vec3(0, 1, 0)), hash31(i + vec3(1, 1, 0)), f.x), f.y),
			   mix(mix(hash31(i + vec3(0, 0, 1)), hash31(i + vec3(1, 0, 1)), f.x),
				   mix(hash31(i + vec3(0, 1, 1)), hash31(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}

float fbm(vec3 p) {
	float s = 0.0;
	float a = 0.5;
	for (int i = 0; i < 4; i++) {
		s += a * vnoise(p);
		p *= 2.03;
		a *= 0.5;
	}
	return s;
}

// x = distance to nearest cell point, y = distance to second nearest
vec2 worley(vec3 p) {
	vec3 i = floor(p);
	vec3 f = fract(p);
	float d1 = 8.0;
	float d2 = 8.0;
	for (int z = -1; z <= 1; z++)
	for (int y = -1; y <= 1; y++)
	for (int x = -1; x <= 1; x++) {
		vec3 o = vec3(float(x), float(y), float(z));
		vec3 h = vec3(hash31(i + o), hash31(i + o + 17.1), hash31(i + o + 31.7));
		float d = length(o + h - f);
		if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
	}
	return vec2(d1, d2);
}

void vertex() {
	rp = CUSTOM0.xyz;
}

void fragment() {
	vec3 p = rp;
	vec3 tex = texture(detail_tex, UV).rgb;
	float lum = dot(tex, vec3(0.299, 0.587, 0.114));

	// body regions
	float leg = 1.0 - smoothstep(0.42, 0.62, p.y);            // lower legs
	float under = 1.0 - smoothstep(0.85, 1.05, p.y);          // belly line
	vec3 hn = nose_pos - head_pos;
	float th = clamp(dot(p - head_pos, hn) / dot(hn, hn), 0.0, 1.2);
	float muzzle = smoothstep(0.75, 1.05, th) * (1.0 - smoothstep(0.25, 0.4, length(p - mix(head_pos, nose_pos, th))));

	vec3 col = base;
	// subtle painted shading from the original texture (ignore its dark legs)
	col *= mix(clamp(lum / 0.17, 0.75, 1.2), 1.0, leg);
	// slight sun-bleached topline and darker belly
	col *= mix(1.0, 0.82, under) * (1.0 + 0.06 * smoothstep(1.3, 1.6, p.y));
	// dark points: lower legs, muzzle
	col = mix(col, points, max(leg, muzzle * 0.8));

	vec3 emit = vec3(0.0);
	float ps = pattern_scale;

	if (pattern == 1) {
		// appaloosa: leopard spots strongest over the hindquarters
		float blanket = smoothstep(-0.2, 0.45, p.z) * smoothstep(0.7, 1.1, p.y);
		vec2 w = worley(p * 9.0 * ps);
		float spot = 1.0 - smoothstep(0.18, 0.3, w.x);
		col = mix(col, pattern_color, blanket * 0.95 * pattern_amount);
		col = mix(col, base * 0.5, spot * blanket * pattern_amount);
		col = mix(col, base * 0.6, spot * (1.0 - blanket) * 0.4 * pattern_amount);
	} else if (pattern == 2) {
		// tobiano: big clean-edged white patches crossing the back
		float n = fbm(p * 1.6 * ps + 3.0) + (1.0 - p.y / 1.7) * 0.25 - abs(p.z) * 0.05;
		float patch = smoothstep(0.55, 0.58, n);
		col = mix(col, pattern_color, patch * pattern_amount);
	} else if (pattern == 3) {
		// dapple grey: light rings with darker centres
		vec2 w = worley(p * 7.0 * ps);
		float ring = smoothstep(0.05, 0.25, w.y - w.x);
		col = mix(col, pattern_color, (1.0 - ring) * 0.55 * pattern_amount);
		col = mix(col, col * 1.25, ring * 0.2);
	} else if (pattern == 4) {
		// roan: white hairs interspersed, head and legs stay solid
		float speck = step(0.55, vnoise(p * 180.0));
		float body = (1.0 - leg) * (1.0 - smoothstep(0.55, 0.9, th) * step(p.y, head_pos.y + 0.3));
		col = mix(col, pattern_color, speck * 0.55 * body * pattern_amount);
	} else if (pattern == 5) {
		// dun: dorsal stripe and primitive leg barring
		float stripe = (1.0 - smoothstep(0.03, 0.06, abs(p.x))) * smoothstep(1.35, 1.55, p.y);
		float bars = smoothstep(0.4, 0.6, sin(p.y * 55.0 * ps)) * smoothstep(0.35, 0.5, p.y) * (1.0 - smoothstep(0.75, 0.95, p.y));
		col = mix(col, points, max(stripe, bars * 0.8) * pattern_amount);
	} else if (pattern == 6) {
		// tribal paint: rings on the legs, a circle on the hip, zigzag on the neck
		float rings = step(0.75, fract(p.y * 9.0 * ps)) * smoothstep(0.55, 0.65, p.y) * (1.0 - smoothstep(0.9, 1.0, p.y));
		vec3 hip = vec3(sign(p.x) * 0.22, 1.25, 0.55);
		float circ = abs(length(p.yz - hip.yz) - 0.17) < 0.03 ? 1.0 : 0.0;
		circ *= step(0.15, abs(p.x));
		float zig = abs(fract(p.z * 6.0 * ps) - 0.5) * 0.18 + 1.5 - p.y;
		float neck = (1.0 - smoothstep(0.0, 0.025, abs(zig))) * smoothstep(-0.2, -0.6, p.z);
		float hand = 1.0 - smoothstep(0.06, 0.08, length(p.yz - vec2(1.15, -0.35)));
		hand *= step(0.15, abs(p.x));
		col = mix(col, pattern_color, max(max(rings, circ), max(neck, hand)) * pattern_amount);
		emit += pattern_color * max(max(rings, circ), neck) * glow * 0.6;
	} else if (pattern == 7) {
		// crystal veins: luminous cell edges
		vec2 w = worley(p * 5.0 * ps);
		float vein = 1.0 - smoothstep(0.0, 0.05, w.y - w.x);
		col = mix(col, pattern_color, vein * pattern_amount);
		emit += glow_color * vein * (0.4 + glow * 3.0) * (0.75 + 0.25 * sin(TIME * 2.0 + p.z * 6.0));
	} else if (pattern == 8) {
		// ember: flames licking up from the hooves
		float f = fbm(vec3(p.x * 4.0, p.y * 3.0 - TIME * 0.9, p.z * 4.0) * ps);
		float flame = smoothstep(0.0, 0.25, f - p.y * 0.55 + 0.15);
		col = mix(col, pattern_color, flame * pattern_amount);
		emit += glow_color * flame * (0.6 + glow * 3.0);
	} else if (pattern == 9) {
		// frost: crystalline rime spreading over the legs and chest
		vec2 w = worley(p * 14.0 * ps);
		float rime = smoothstep(0.0, 0.08, w.y - w.x) * (1.0 - smoothstep(0.6, 1.2, p.y + fbm(p * 3.0) * 0.5));
		col = mix(col, pattern_color, (1.0 - rime) * (1.0 - smoothstep(0.4, 1.1, p.y)) * pattern_amount);
		emit += glow_color * (1.0 - rime) * (1.0 - smoothstep(0.3, 0.9, p.y)) * glow * 1.5;
	} else if (pattern == 10) {
		// starfield: night-sky coat with twinkling motes
		float star = step(0.985, vnoise(p * 90.0 * ps));
		float tw = 0.5 + 0.5 * sin(TIME * 3.0 + hash31(floor(p * 90.0)) * 40.0);
		col = mix(col, pattern_color, star);
		emit += glow_color * star * tw * (0.5 + glow * 3.0);
	} else if (pattern == 11) {
		// storm: bold diagonal stripes like windswept cloud
		float s = sin((p.z * 7.0 + p.y * 4.0 + fbm(p * 2.0) * 3.0) * ps);
		float band = smoothstep(0.55, 0.75, s);
		col = mix(col, pattern_color, band * pattern_amount * (1.0 - leg * 0.5));
		emit += glow_color * band * glow;
	}

	// socks and blaze (white markings)
	float sock = 0.0;
	if (p.z < 0.0) {
		sock = p.x > 0.0 ? step(p.y, socks.x) : step(p.y, socks.y);
	} else {
		sock = p.x > 0.0 ? step(p.y, socks.z) : step(p.y, socks.w);
	}
	float blz = 0.0;
	if (blaze > 0.0) {
		float side = abs(p.x);
		blz = (1.0 - smoothstep(0.025 * blaze, 0.045 * blaze, side)) * smoothstep(0.05, 0.25, th) * (1.0 - smoothstep(0.92, 1.0, th));
		blz *= 1.0 - smoothstep(0.13, 0.2, length(p - mix(head_pos, nose_pos, th)));
	}
	col = mix(col, vec3(0.92, 0.9, 0.86), max(sock, blz));

	ALBEDO = col;
	EMISSION = emit;
	ROUGHNESS = mix(0.72, 0.38, gloss);
	SPECULAR = 0.55;
	RIM = 0.25;
	RIM_TINT = 0.6;
}
