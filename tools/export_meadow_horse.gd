extends SceneTree
## Exports the game's horse (HD scan on the shared rig, with the baked gait clips) as a
## glTF for Meadowbrook Equestrian (facility/). Blender post-processing:
## facility/blender/prep_real_horse.py
##
##   godot --headless --path . -s tools/export_meadow_horse.gd -- OUT.gltf

var rig
var frames := 0

func _initialize() -> void:
	rig = load("res://scripts/horse/horse_rig.gd").new()
	root.add_child(rig)

func _process(_d: float) -> bool:
	frames += 1
	if frames < 3:
		return false
	var out: String = OS.get_cmdline_user_args()[0]
	var model: Node3D = rig.model
	# plain materials (the custom shaders don't export) and drop the runtime helpers
	for mi in model.find_children("*", "MeshInstance3D", true, false):
		(mi as MeshInstance3D).material_override = null
	for n in model.find_children("*", "", true, false):
		if n is AnimationTree or n.get_class() == "SkeletonModifier3D" or n is SkeletonModifier3D:
			n.get_parent().remove_child(n)
	var ap: AnimationPlayer = rig.anim_player
	print("ANIMS ", ap.get_animation_list())
	rig.remove_child(model)
	var holder := Node3D.new()
	holder.add_child(model)
	model.owner = null
	_own(model, holder)
	var doc := GLTFDocument.new()
	var st := GLTFState.new()
	var err := doc.append_from_scene(holder, st)
	var err2 := doc.write_to_filesystem(st, out)
	print("EXPORT ", out, " ", err, " ", err2)
	return true

func _own(n: Node, o: Node) -> void:
	for c in n.get_children():
		c.owner = o
		_own(c, o)
