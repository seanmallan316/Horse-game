shader_type canvas_item;

// Full-screen finishing pass drawn over the 3D view (under the UI):
// radial speed blur with chromatic fringing, sun lens flare, vignette,
// subtle grain, wet-lens droplets in rain and a flash for lightning.

uniform sampler2D screen_tex : hint_screen_texture, filter_linear_mipmap;
uniform float speed_blur = 0.0;      // 0..1
uniform float vignette = 0.32;
uniform float grain = 0.025;
uniform vec2 sun_uv = vec2(-10.0);   // sun position on screen (0..1), off-screen when hidden
uniform float sun_vis = 0.0;
uniform vec3 sun_color : source_color = vec3(1.0, 0.85, 0.6);
uniform float flash = 0.0;           // lightning
uniform float wet = 0.0;             // raindrops on the lens
uniform float menu_blur = 0.0;       // background blur when a menu is open
uniform float aspect = 1.7778;

float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 45758.5453); }

vec3 sample_blur(vec2 uv, float amount) {
	vec2 c = vec2(0.5, 0.52);
	vec2 dir = uv - c;
	float edge = smoothstep(0.15, 0.75, length(dir * vec2(aspect, 1.0) / aspect));
	float k = amount * edge;
	vec3 acc = vec3(0.0);
	const int N = 8;
	for (int i = 0; i < N; i++) {
		float t = float(i) / float(N - 1);
		vec2 o = dir * k * 0.06 * t;
		acc.r += textureLod(screen_tex, uv - o * 1.15, 0.0).r;
		acc.g += textureLod(screen_tex, uv - o, 0.0).g;
		acc.b += textureLod(screen_tex, uv - o * 0.85, 0.0).b;
	}
	return acc / float(N);
}

void fragment() {
	vec2 uv = SCREEN_UV;
	// raindrops refracting on the lens
	if (wet > 0.0) {
		vec2 g = uv * vec2(aspect, 1.0) * 9.0;
		vec2 cell = floor(g);
		vec2 f = fract(g) - 0.5;
		float h = hash(cell);
		float life = fract(TIME * (0.15 + h * 0.2) + h);
		vec2 off = vec2(hash(cell + 3.1) - 0.5, hash(cell + 7.7) - 0.5) * 0.5;
		float drop = smoothstep(0.18, 0.0, length(f - off)) * step(0.55, h) * (1.0 - life);
		uv += (f - off) * drop * 0.05 * wet;
	}
	vec3 col;
	if (menu_blur > 0.0) {
		col = textureLod(screen_tex, uv, menu_blur * 3.5).rgb;
	} else if (speed_blur > 0.01) {
		col = sample_blur(uv, speed_blur);
	} else {
		col = textureLod(screen_tex, uv, 0.0).rgb;
	}
	// lens flare: glow, halo and ghosts along the line through the centre
	if (sun_vis > 0.0) {
		vec2 p = (uv - sun_uv) * vec2(aspect, 1.0);
		float d = length(p);
		float glow = exp(-d * 7.0) * 0.16 + exp(-d * 28.0) * 0.35;
		float halo = smoothstep(0.02, 0.0, abs(d - 0.32)) * 0.025;
		vec3 fl = sun_color * (glow + halo);
		vec2 axis = vec2(0.5) - sun_uv;
		for (int i = 1; i <= 4; i++) {
			vec2 gp = sun_uv + axis * (0.45 * float(i));
			float gd = length((uv - gp) * vec2(aspect, 1.0));
			float size = 0.03 + 0.025 * float(i % 3);
			fl += mix(vec3(0.5, 0.8, 1.0), vec3(1.0, 0.6, 0.4), float(i) / 4.0) * smoothstep(size, size * 0.4, gd) * 0.05;
		}
		// anamorphic streak
		fl += sun_color * exp(-abs(p.y) * 120.0) * exp(-abs(p.x) * 2.5) * 0.12;
		col += fl * sun_vis;
	}
	// vignette and grain
	vec2 v = (SCREEN_UV - 0.5) * vec2(aspect / 1.6, 1.0);
	col *= mix(1.0, smoothstep(0.95, 0.25, length(v)), vignette + speed_blur * 0.25);
	col += (hash(SCREEN_UV * 1000.0 + fract(TIME) * 37.0) - 0.5) * grain;
	col += vec3(0.75, 0.8, 1.0) * flash;
	COLOR = vec4(col, 1.0);
}
