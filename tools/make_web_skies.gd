extends SceneTree
## Bakes the 1k HDR skies into small 8-bit WebP files for the web and phone
## builds. Values are divided by SCALE and gamma encoded; the sky shader
## undoes both (hdri_ldr). The sun itself clips, the shader draws its own disc.
const SCALE := 6.0
func _init():
	DirAccess.make_dir_recursive_absolute("res://assets/sky/web")
	var d := DirAccess.open("res://assets/sky/1k")
	for f in d.get_files():
		if not f.ends_with(".hdr"):
			continue
		var img := Image.load_from_file("res://assets/sky/1k/" + f)
		img.convert(Image.FORMAT_RGBF)
		var out := Image.create(img.get_width(), img.get_height(), false, Image.FORMAT_RGB8)
		var vals := PackedFloat32Array()
		for y in img.get_height():
			for x in img.get_width():
				var c := img.get_pixel(x, y)
				vals.append(maxf(c.r, maxf(c.g, c.b)))
				var e := Color(clampf(c.r / SCALE, 0, 1), clampf(c.g / SCALE, 0, 1), clampf(c.b / SCALE, 0, 1))
				out.set_pixel(x, y, Color(pow(e.r, 1.0 / 2.2), pow(e.g, 1.0 / 2.2), pow(e.b, 1.0 / 2.2)))
		vals.sort()
		print(f, " p50=", vals[vals.size() / 2], " p99=", vals[int(vals.size() * 0.99)])
		out.save_webp("res://assets/sky/web/" + f.get_basename() + ".webp", true, 0.92)
	quit()
