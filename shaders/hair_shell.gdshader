shader_type spatial;
render_mode cull_disabled, world_vertex_coords, diffuse_burley, specular_schlick_ggx;

// One shell of a layered mane/tail: pushed out along the normal, and only the
// strands that are long enough to reach this layer survive, so the hair gets
// real volume and ragged, see-through ends.
uniform vec3 hair_color : source_color = vec3(0.025, 0.018, 0.014);
uniform vec3 glow_color : source_color = vec3(0.0);
uniform float glow = 0.0;
uniform float wet = 0.0;
uniform float shell = 0.5;       // 0 inner .. 1 outer
uniform float shell_len = 0.035; // metres of extra thickness at the outer shell
uniform vec3 stream = vec3(0.0);  // world-space wind/speed drag on the hair

varying vec3 rp;

float h1(float x) { return fract(sin(x * 127.1) * 43758.5453); }

void vertex() {
	rp = CUSTOM0.xyz;
	VERTEX += NORMAL * shell * shell_len * (1.0 - wet * 0.6);
	// outer strands stream back and flutter with speed and wind
	float flutter = sin(TIME * 13.0 + rp.y * 22.0 + rp.z * 9.0) * 0.35 + 0.65;
	VERTEX += stream * shell * shell * flutter;
}

void fragment() {
	float sid = rp.x * 900.0 + rp.z * 520.0 + floor(rp.y * 30.0) * 0.37;
	float strand = h1(floor(sid));
	float across = abs(fract(sid) - 0.5) * 2.0;
	// strands thin toward their tips and many stop before the outer shells
	if (strand < shell * 0.85 + 0.08 || across > 1.0 - shell * 0.55) {
		discard;
	}
	vec3 c = hair_color * mix(0.5, 1.5, h1(floor(sid) + 9.1)) * mix(0.55, 1.15, shell);
	ALBEDO = c * mix(1.0, 0.7, wet);
	ROUGHNESS = mix(0.55, 0.3, wet);
	SPECULAR = 0.35;
	RIM = 0.4;
	RIM_TINT = 0.7;
	BACKLIGHT = c * 0.6;
	EMISSION = glow_color * glow * (0.6 + 0.4 * sin(TIME * 2.0 + rp.y * 8.0));
}
