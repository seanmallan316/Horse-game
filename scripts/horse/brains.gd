class_name Brains
## Small controller classes that fill Horse.cmd each physics tick.


## Human rider. Movement is relative to the camera; gait is chosen like a real
## rider: tap Spur to ask for more speed, Slow to ask for less, hold Spur to
## stay at the gallop.
class PlayerBrain:
	extends Node
	var camera: Node3D
	var gait := Horse.Gait.TROT
	var _spur_held := 0.0
	var _was_moving := false
	var touch_stick := Vector2.ZERO      # set by TouchControls
	var touch_gallop := false

	func think(h: Horse, delta: float) -> void:
		var v := Input.get_vector("move_left", "move_right", "move_forward", "move_back")
		if touch_stick.length() > v.length():
			v = touch_stick
		var mag := clampf(v.length(), 0.0, 1.0)
		var dir := Vector3.ZERO
		if mag > 0.15 and camera:
			var cb := camera.global_transform.basis
			if camera is CameraRig and (camera as CameraRig).mode > 0:
				# cinematic views steer as if from the chase camera
				var cr := camera as CameraRig
				cb = Basis(Vector3.UP, cr.yaw - CameraRig.MODE_YAW[cr.mode])
			var f := -cb.z
			f.y = 0.0
			f = f.normalized()
			var r := cb.x
			r.y = 0.0
			r = r.normalized()
			dir = (r * v.x - f * v.y).normalized()
		var moving := mag > 0.15
		var analog := Input.get_connected_joypads().size() > 0 and absf(Input.get_joy_axis(0, JOY_AXIS_LEFT_Y)) > 0.15 or touch_stick.length() > 0.15

		if Input.is_action_just_pressed("spur"):
			if gait == Horse.Gait.GALLOP and h.try_burst():
				pass
			gait = mini(gait + 1, Horse.Gait.GALLOP)
			if camera and camera.has_method("punch_fov"):
				camera.punch_fov(3.5)
		if Input.is_action_just_pressed("slow"):
			gait = maxi(gait - 1, Horse.Gait.WALK)
		_spur_held = _spur_held + delta if Input.is_action_pressed("spur") else 0.0
		if not moving and _was_moving:
			gait = mini(gait, Horse.Gait.TROT)
		_was_moving = moving

		var g := gait
		if analog:
			g = Horse.Gait.WALK if mag < 0.5 else (Horse.Gait.TROT if mag < 0.9 else Horse.Gait.CANTER)
			if Input.is_action_pressed("spur") or touch_gallop:
				g = Horse.Gait.GALLOP
		elif _spur_held > 0.35:
			g = Horse.Gait.GALLOP
			gait = Horse.Gait.GALLOP
		if not moving:
			g = Horse.Gait.STOP
		# backing up: pull straight back while slow
		var back := v.y > 0.6 and absf(v.x) < 0.4 and h.speed < 1.0 and Input.is_action_pressed("move_back") and not h.flying
		h.cmd.reverse = back
		if back:
			g = Horse.Gait.WALK
			dir = h.forward()
		h.cmd.dir = dir
		h.cmd.gait = g
		if Input.is_action_just_pressed("jump"):
			h.cmd.jump = true
		if Input.is_action_just_pressed("rear"):
			h.cmd.rear = true
		h.cmd.fly = Input.get_axis("descend", "ascend")


## Race opponent: follows the course, manages stamina, avoids rocks and other
## horses (NavigationServer RVO avoidance), jumps small obstacles.
class RaceAIBrain:
	extends Node
	var waypoints: PackedVector3Array = PackedVector3Array()
	var index := 0
	var skill := 0.9           # 0.75 rookie .. 1.0 champion
	var aggression := 0.5
	var rubber := 1.0          # set by the race manager to keep packs close
	var finished := false
	var agent: NavigationAgent3D
	var _safe := Vector3.ZERO
	var _think_t := 0.0
	var _wobble := randf() * 10.0

	func setup(h: Horse) -> void:
		agent = NavigationAgent3D.new()
		agent.avoidance_enabled = true
		agent.radius = 1.0
		agent.height = 2.0
		agent.neighbor_distance = 12.0
		agent.max_neighbors = 8
		agent.time_horizon_agents = 1.2
		agent.max_speed = 20.0
		h.add_child(agent)
		agent.velocity_computed.connect(func(v: Vector3): _safe = v)

	func think(h: Horse, delta: float) -> void:
		if finished or waypoints.is_empty():
			h.cmd.gait = Horse.Gait.STOP if finished else Horse.Gait.WALK
			h.cmd.dir = h.forward() if finished else Vector3.ZERO
			return
		var p := h.global_position
		var target := waypoints[mini(index, waypoints.size() - 1)]
		var to := target - p
		to.y = 0.0
		# look ahead to the next waypoint to cut corners like a rider would
		if index + 1 < waypoints.size() and to.length() < 30.0:
			var nxt := waypoints[index + 1] - p
			nxt.y = 0.0
			to = to.normalized().lerp(nxt.normalized(), clampf(1.0 - to.length() / 30.0, 0.0, 0.6) * skill)
		var dir := to.normalized()
		# avoid rocks and trees in front
		var jump := false
		for o in WorldGen.nearby_obstacles(p):
			var op: Vector3 = o[0]
			var rel := op - p
			rel.y = 0.0
			var ahead := rel.dot(dir)
			if ahead < 0.5 or ahead > 9.0:
				continue
			var side := rel - dir * ahead
			var clear: float = o[1] + 1.4
			if side.length() < clear:
				var low: bool = float(o[2]) - p.y < float(h.stats.get("jump", 1.2)) * 0.8
				if low and ahead < 4.5 and h.speed > 5.0:
					jump = true
				else:
					var away := -side.normalized() if side.length() > 0.01 else dir.cross(Vector3.UP)
					dir = (dir + away * (1.0 - side.length() / clear) * 1.5).normalized()
		# RVO avoidance with other horses
		if agent:
			agent.set_velocity(dir * maxf(h.speed, 3.0))
			if _safe.length() > 0.5:
				dir = dir.lerp(_safe.normalized(), 0.6).normalized()
		_wobble += delta
		dir = dir.rotated(Vector3.UP, sin(_wobble * 0.7) * 0.04 * (1.0 - skill))
		h.cmd.dir = dir
		# pace: gallop when there's stamina for it, otherwise canter to recover
		var st_frac: float = h.stamina / maxf(h.stats.stamina, 1.0)
		var remaining := waypoints.size() - index
		var g := Horse.Gait.GALLOP
		if st_frac < 0.25 + (1.0 - aggression) * 0.2 and remaining > 2:
			g = Horse.Gait.CANTER
		h.cmd.gait = g
		h.cmd.jump = jump
		# final stretch: spend what's left
		if remaining <= 2 and st_frac > 0.3 and randf() < 0.02 * aggression + 0.005:
			h.try_burst()
		# skill and rubber banding scale the top speed via a temporary buff
		var mult := skill * rubber
		if absf(float(h.buffs.get("ai", [1.0])[0]) - mult) > 0.01:
			h.buffs["ai"] = [mult, 9999.0]
			h.stats.speed = HorseCatalog.stats_of(h.data).speed * mult

	func advance() -> void:
		index += 1


## Mirrors a horse controlled on another machine (multiplayer).
class RemoteBrain:
	extends Node
	var target := {}
	func think(h: Horse, delta: float) -> void:
		if target.is_empty():
			return
		h.apply_snapshot(target, 1.0 - exp(-12.0 * delta))
		# dead-reckon between packets
		target.p += Vector3(-sin(target.h), 0.0, -cos(target.h)) * float(target.s) * delta
