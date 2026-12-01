extends SceneTree
## Finds the sun (brightest region) in each sky HDRI and writes
## assets/sky/sky_suns.json: name -> [azimuth_rad, elevation_rad, peak].
func _init():
	var out := {}
	var d := DirAccess.open("res://assets/sky/1k")
	for f in d.get_files():
		if not f.ends_with(".hdr"):
			continue
		var img := Image.load_from_file("res://assets/sky/1k/" + f)
		img.resize(256, 128, Image.INTERPOLATE_BILINEAR)
		var best := -1.0
		var bx := 0
		var by := 0
		for y in 64:   # upper hemisphere only
			for x in 256:
				var c := img.get_pixel(x, y)
				var l := c.r * 0.3 + c.g * 0.59 + c.b * 0.11
				if l > best:
					best = l
					bx = x
					by = y
		var u := (bx + 0.5) / 256.0
		var v := (by + 0.5) / 128.0
		var az := (u - 0.5) * TAU
		var el := (0.5 - v) * PI
		out[f.get_basename()] = [az, el, best]
		print(f, " az=", rad_to_deg(az), " el=", rad_to_deg(el), " peak=", best)
	var fa := FileAccess.open("res://assets/sky/sky_suns.json", FileAccess.WRITE)
	fa.store_string(JSON.stringify(out, "\t"))
	quit()
