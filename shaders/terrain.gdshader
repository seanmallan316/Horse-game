shader_type spatial;
render_mode diffuse_burley, specular_schlick_ggx;

#include "res://shaders/land_common.gdshaderinc"
#include "res://shaders/bump.gdshaderinc"
#include "res://shaders/crystal_ground.gdshaderinc"

// Used by the single low-resolution far terrain mesh: it cuts a hole where the
// detailed near chunks are drawn and sits slightly lower to hide any seam.
uniform vec3 focus = vec3(0.0);
uniform float hole_radius = 0.0;
uniform float sink = 0.0;
uniform float wet = 0.0;   // ground soaked by rain 0..1

// Photographed ground (Poly Haven scans). Each realm picks its own set: the soil
// under the sward, the field seen from afar, the rock on slopes, and snow.
uniform sampler2D soil_tex : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D soil_nrm : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D field_tex : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D rock_tex : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D rock_nrm : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D snow_tex : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform float photo_on = 0.0;
uniform float soil_scale = 0.4;    // repeats per metre
uniform float field_scale = 0.06;
uniform float rock_scale = 0.16;

// Town streets: an R8 mask over the town grid says where the ground is paved.
uniform sampler2D town_mask : filter_linear, repeat_disable;
uniform vec4 town_rect = vec4(-300.0, -300.0, 600.0, 0.0);   // x0, z0, size, on
uniform sampler2D pave_tex : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D pave_nrm : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform vec3 pave_tint = vec3(1.0);
uniform float pave_scale = 0.5;   // repeats per metre (the scan covers 2 m)
uniform float pave_snow = 0.0;    // trodden snow lying on the cobbles
uniform float pave_sand = 0.0;    // drifted sand

varying vec3 wpos;
varying vec3 wnorm;

void vertex() {
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	wnorm = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
	if (hole_radius > 0.0) {
		float d = length(wpos.xz - focus.xz);
		VERTEX.y -= sink * (1.0 - smoothstep(hole_radius, hole_radius + 400.0, d));
	}
}

void fragment() {
	if (hole_radius > 0.0 && length(wpos.xz - focus.xz) < hole_radius) {
		discard;
	}
	float cam_dist = length(wpos - CAMERA_POSITION_WORLD);
	float slope = 1.0 - clamp(wnorm.y, 0.0, 1.0);
	vec3 col = land_color(wpos.xz, wpos.y, slope, cam_dist);
	float rough = 0.95;
	float snow = snow_cover(wpos.y, slope, wpos.xz);
	col = mix(col, vec3(0.85, 0.88, 0.93), snow);
	rough = mix(rough, 0.6, snow);
	col *= mix(1.0, 0.62, cloud_shadow(wpos.xz));
	// close up: soil grain, pebbles and clods
	if (cam_dist < 40.0) {
		float g1 = texture(detail_noise, wpos.xz * 1.3).r;
		float g2 = texture(detail_noise, wpos.xz * 3.6 + 0.3).r;
		float pebble = smoothstep(0.72, 0.8, g2);
		float hgt = g1 * 0.6 + g2 * 0.4 + pebble * 0.5;
		float k = (1.0 - smoothstep(8.0, 30.0, cam_dist)) * (1.0 - smoothstep(0.12, 0.25, slope));
		NORMAL = bump_normal(NORMAL, VERTEX, hgt, 0.06 * k);
		col = mix(col, col * vec3(1.25, 1.2, 1.1), pebble * 0.6 * k);
	}
	if (wet > 0.0) {
		// soaked soil darkens; puddles gather on flat ground
		float pn = texture(detail_noise, wpos.xz * 0.045).r * 0.7 + texture(patch_noise, wpos.xz * 0.02).r * 0.3;
		float puddle = smoothstep(0.62, 0.7, pn + wet * 0.12) * (1.0 - smoothstep(0.02, 0.06, slope)) * smoothstep(0.3, 0.8, wet);
		col *= mix(1.0, 0.68, wet);
		col = mix(col, col * 0.35 + vec3(0.02, 0.025, 0.03), puddle);
		rough = mix(mix(0.95, 0.55, wet), 0.03, puddle);
		NORMAL = mix(NORMAL, (VIEW_MATRIX * vec4(0.0, 1.0, 0.0, 0.0)).xyz, puddle);
	}
	if (photo_on > 0.0) {
		// photo detail rides on the realm's palette: divide each scan by its own
		// average colour so the large-scale tint stays art-directed
		vec2 suv = wpos.xz * soil_scale;
		vec3 soil = texture(soil_tex, suv).rgb;
		vec3 soil_avg = textureLod(soil_tex, vec2(0.5), 12.0).rgb + 0.001;
		// field: two rotated scales break up tiling
		vec2 fuv = wpos.xz * field_scale;
		vec2 fuv2 = mat2(vec2(0.8, 0.6), vec2(-0.6, 0.8)) * wpos.xz * field_scale * 0.31;
		vec3 field = texture(field_tex, fuv).rgb * texture(field_tex, fuv2).rgb * 2.0;
		vec3 field_avg = textureLod(field_tex, vec2(0.5), 12.0).rgb;
		field_avg = field_avg * field_avg * 2.0 + 0.001;
		float near = 1.0 - smoothstep(25.0, 90.0, cam_dist);
		vec3 det = mix(field / field_avg, soil / soil_avg, near * 0.75);
		// rock on slopes: projected from the two sides so cliffs aren't smeared
		float rockw = clamp(smoothstep(0.24, 0.45, slope) + smoothstep(170.0, 300.0, wpos.y) * 0.7, 0.0, 1.0) * (1.0 - snow);
		vec3 rdet = vec3(1.0);
		vec3 rn_ws = vec3(0.0);
		if (rockw > 0.01) {
			vec2 bw = abs(wnorm.xz) + 0.001;
			bw /= bw.x + bw.y;
			vec3 ra = texture(rock_tex, wpos.zy * rock_scale).rgb;
			vec3 rb = texture(rock_tex, wpos.xy * rock_scale + 0.37).rgb;
			vec3 r_avg = textureLod(rock_tex, vec2(0.5), 12.0).rgb + 0.001;
			rdet = (ra * bw.x + rb * bw.y) / r_avg;
#if CURRENT_RENDERER != RENDERER_COMPATIBILITY
			vec3 na = texture(rock_nrm, wpos.zy * rock_scale).rgb * 2.0 - 1.0;
			vec3 nb = texture(rock_nrm, wpos.xy * rock_scale + 0.37).rgb * 2.0 - 1.0;
			rn_ws = vec3(0.0, na.y, na.x) * bw.x * sign(wnorm.x) + vec3(nb.x, nb.y, 0.0) * bw.y;
#endif
		}
		det = mix(det, rdet, rockw);
		det = mix(det, texture(snow_tex, wpos.xz * 0.25).rgb / (textureLod(snow_tex, vec2(0.5), 12.0).rgb + 0.001), snow);
		// mostly the scans' light and shade; only a little of their own hue
		float dl = dot(det, vec3(0.3, 0.59, 0.11));
		det = mix(vec3(dl), det, mix(0.3, 0.7, rockw));
		col *= clamp(det, vec3(0.0), vec3(2.2));
#if CURRENT_RENDERER != RENDERER_COMPATIBILITY
		// world-space normal detail: soil close up, rock on slopes
		vec3 wn = wnorm;
		if (near > 0.01) {
			vec3 sn = texture(soil_nrm, suv).rgb * 2.0 - 1.0;
			wn += vec3(sn.x, 0.0, -sn.y) * 0.9 * near * (1.0 - rockw);
		}
		wn += rn_ws * 0.8 * rockw;
		NORMAL = normalize(mix(NORMAL, (VIEW_MATRIX * vec4(normalize(wn), 0.0)).xyz, 0.85));
#endif
		rough = mix(rough, 0.82, rockw);
	}
	float spec_pave = 0.0;
	if (town_rect.w > 0.0) {
		vec2 tuv = (wpos.xz - town_rect.xy) / town_rect.z;
		if (tuv.x > 0.0 && tuv.y > 0.0 && tuv.x < 1.0 && tuv.y < 1.0) {
			float m = texture(town_mask, tuv).r;
			float en = texture(detail_noise, wpos.xz * 0.21).r;
			float pv = smoothstep(0.3, 0.7, m + (en - 0.5) * 0.45);
			if (pv > 0.001) {
				vec2 puv = wpos.xz * pave_scale;
				vec3 pc = texture(pave_tex, puv).rgb * pave_tint;
				// worn, slightly uneven colour from stone to stone
				pc *= mix(0.85, 1.12, texture(patch_noise, wpos.xz * 0.035).r);
				float sn = pave_snow * smoothstep(0.35, 0.75, texture(patch_noise, wpos.xz * 0.05).r * 0.8 + texture(detail_noise, wpos.xz * 0.45).r * 0.5);
				float sd = pave_sand * smoothstep(0.3, 0.8, texture(patch_noise, wpos.xz * 0.06).r * 0.8 + texture(detail_noise, wpos.xz * 0.5).r * 0.4);
				pc = mix(pc, vec3(0.82, 0.85, 0.9), clamp(sn + pave_snow * 0.25, 0.0, 1.0));
				pc = mix(pc, C_STRAW * 1.4, sd);
				pc *= mix(1.0, 0.62, cloud_shadow(wpos.xz));
				float pr = mix(0.78, 0.62, sn);
				if (wet > 0.0) {
					// rain makes the cobbles dark and shiny
					pc *= mix(1.0, 0.55, wet);
					pr = mix(pr, 0.18, wet);
				}
				col = mix(col, pc, pv);
				rough = mix(rough, pr, pv);
				spec_pave = pv;
#if CURRENT_RENDERER != RENDERER_COMPATIBILITY
				vec3 pn = texture(pave_nrm, puv).rgb * 2.0 - 1.0;
				vec3 pw = normalize(vec3(pn.x, 1.0, -pn.y) * vec3(1.2, 1.0, 1.2));
				NORMAL = normalize(mix(NORMAL, (VIEW_MATRIX * vec4(pw, 0.0)).xyz, pv * (1.0 - sn * 0.7)));
#endif
			}
		}
	}
#if CURRENT_RENDERER == RENDERER_COMPATIBILITY
	col *= mix(1.6, 1.0, smoothstep(15.0, 70.0, cam_dist));
#endif
	float spec = mix(mix(0.15, 0.35, spec_pave), 0.6, wet);
	float crys = cam_dist < 90.0 ? crystal_at(wpos.xz) : 0.0;
	if (crys > 0.01) {
		// faceted crystal crust: cells with bright seams and an inner glow
		vec2 cxz = wpos.xz * 3.2;
		vec2 ci = floor(cxz);
		vec2 cf = fract(cxz);
		float d1 = 8.0;
		float d2 = 8.0;
		for (int y = -1; y <= 1; y++) {
			for (int x = -1; x <= 1; x++) {
				vec2 o = vec2(float(x), float(y));
				vec2 h = fract(sin(vec2(dot(ci + o, vec2(127.1, 311.7)), dot(ci + o, vec2(269.5, 183.3)))) * 43758.5453);
				float d = length(o + h - cf);
				if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
			}
		}
		float seam = 1.0 - smoothstep(0.0, 0.06, d2 - d1);
		vec3 cc = crystal_color(wpos, NORMAL, VIEW, crystal_now);
		col = mix(col, cc * mix(0.45, 0.8, seam), crys);
		EMISSION = cc * crys * (0.18 + seam * 0.6 + 0.25 * (1.0 - d1));
		rough = mix(rough, mix(0.05, 0.25, seam), crys);
		spec = mix(spec, 0.9, crys);
		NORMAL = normalize(NORMAL + (VIEW_MATRIX * vec4(vec3(cf.x - 0.5, 0.0, cf.y - 0.5) * 0.35, 0.0)).xyz * crys);
	}
	ALBEDO = col;
	ROUGHNESS = rough;
	SPECULAR = spec;
}
