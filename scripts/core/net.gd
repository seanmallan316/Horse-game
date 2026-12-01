extends Node
## Net (autoload, the NetworkManager): lobbies and multiplayer racing.
##
## Uses Godot's high-level multiplayer API over ENet. One player hosts (also
## plays), up to 11 more join by IP or by LAN discovery. Each rider simulates its
## own horse (client authority, low latency feel) and streams 20 Hz snapshots;
## other riders' horses are smoothed and dead-reckoned between packets
## (Brains.RemoteBrain). The host picks the race and starts it for everyone; each
## machine judges checkpoints from the synced positions, so standings agree
## without waiting on the host.

signal lobby_changed
signal status(text: String)
signal hosts_found_changed

const PORT := 24565
const DISCOVERY_PORT := 24566
const MAX_PLAYERS := 12
const SEND_HZ := 20.0

var player_name := "Rider"
var peers := {}            # peer id -> {name, look, realm, ready}
var remote_horses := {}    # peer id -> Horse
var found_hosts := {}      # ip -> {name, players, seen}
var _send_t := 0.0
var _beacon_t := 0.0
var _udp_out: PacketPeerUDP
var _udp_in: PacketPeerUDP


func _ready() -> void:
	multiplayer.peer_connected.connect(_on_peer_connected)
	multiplayer.peer_disconnected.connect(_on_peer_disconnected)
	multiplayer.connected_to_server.connect(func(): status.emit("Connected."); _register_self())
	multiplayer.connection_failed.connect(func(): status.emit("Could not connect."); leave())
	multiplayer.server_disconnected.connect(func(): status.emit("Host left."); leave())


func online() -> bool:
	return multiplayer.multiplayer_peer != null and not (multiplayer.multiplayer_peer is OfflineMultiplayerPeer) \
		and multiplayer.multiplayer_peer.get_connection_status() == MultiplayerPeer.CONNECTION_CONNECTED


func is_host() -> bool:
	return online() and multiplayer.is_server()


func host() -> Error:
	var peer := ENetMultiplayerPeer.new()
	var err := peer.create_server(PORT, MAX_PLAYERS - 1)
	if err != OK:
		status.emit("Could not host on port %d." % PORT)
		return err
	multiplayer.multiplayer_peer = peer
	peers.clear()
	peers[1] = _my_info()
	_udp_out = PacketPeerUDP.new()
	_udp_out.set_broadcast_enabled(true)
	_udp_out.set_dest_address("255.255.255.255", DISCOVERY_PORT)
	status.emit("Hosting. Friends on your network will see this lobby.")
	lobby_changed.emit()
	return OK


func join(ip: String) -> Error:
	var peer := ENetMultiplayerPeer.new()
	var err := peer.create_client(ip, PORT)
	if err != OK:
		status.emit("Could not reach %s." % ip)
		return err
	multiplayer.multiplayer_peer = peer
	status.emit("Joining %s ..." % ip)
	return OK


func leave() -> void:
	for id in remote_horses.keys():
		if is_instance_valid(remote_horses[id]):
			remote_horses[id].queue_free()
	remote_horses.clear()
	peers.clear()
	if multiplayer.multiplayer_peer:
		multiplayer.multiplayer_peer.close()
	multiplayer.multiplayer_peer = OfflineMultiplayerPeer.new()
	_udp_out = null
	lobby_changed.emit()


## Listen for hosts announcing themselves on the local network.
func start_discovery() -> void:
	if _udp_in:
		return
	_udp_in = PacketPeerUDP.new()
	if _udp_in.bind(DISCOVERY_PORT) != OK:
		_udp_in = null


func stop_discovery() -> void:
	if _udp_in:
		_udp_in.close()
		_udp_in = null


func _my_info() -> Dictionary:
	var h := Horses.active()
	return {"name": player_name, "look": HorseCatalog.look_of(h), "horse": h.name, "realm": Worlds.current, "ready": false}


func _register_self() -> void:
	register.rpc_id(1, _my_info())


@rpc("any_peer", "reliable")
func register(info: Dictionary) -> void:
	if not multiplayer.is_server():
		return
	peers[multiplayer.get_remote_sender_id()] = info
	sync_peers.rpc(peers)


@rpc("authority", "reliable", "call_local")
func sync_peers(p: Dictionary) -> void:
	peers = p
	lobby_changed.emit()


func _on_peer_connected(_id: int) -> void:
	if multiplayer.is_server():
		sync_peers.rpc(peers)


func _on_peer_disconnected(id: int) -> void:
	peers.erase(id)
	if remote_horses.has(id):
		if is_instance_valid(remote_horses[id]):
			remote_horses[id].queue_free()
		remote_horses.erase(id)
	if multiplayer.is_server():
		sync_peers.rpc(peers)
	lobby_changed.emit()


@rpc("any_peer", "unreliable_ordered")
func snapshot(s: Dictionary) -> void:
	var id := multiplayer.get_remote_sender_id()
	if not peers.has(id) or Game.player == null:
		return
	if peers[id].get("realm", "") != Worlds.current:
		return
	if not remote_horses.has(id) or not is_instance_valid(remote_horses[id]):
		var info: Dictionary = peers[id]
		var brain := Brains.RemoteBrain.new()
		var h := {"uid": "net%d" % id, "name": info.get("horse", "Horse"), "template": "remote", "trait": "",
			"look": info.get("look", {}), "stats": {"speed": 14.0, "accel": 5.0, "stamina": 100.0, "jump": 1.3, "handling": 1.0},
			"affinity": 0.0, "evolution": 0}
		var horse := Game.spawn_horse(h, s.p, s.h, brain, true)
		horse.is_remote = true
		horse.set_meta("peer_name", info.get("name", "Rider"))
		remote_horses[id] = horse
	var rb: Brains.RemoteBrain = remote_horses[id].brain
	rb.target = s


## Host only: start a race for every connected rider in the same realm.
func host_start_race(race_id: String) -> void:
	if not is_host():
		return
	begin_race.rpc(race_id)


@rpc("authority", "reliable", "call_local")
func begin_race(race_id: String) -> void:
	var race: Dictionary = {}
	for r in Races.races_for(Worlds.current):
		if r.id == race_id:
			race = r
	if race.is_empty():
		return
	var extra := []
	for id in remote_horses.keys():
		if is_instance_valid(remote_horses[id]):
			extra.append({"horse": remote_horses[id], "name": peers.get(id, {}).get("name", "Rider"), "peer": id})
	Races.multiplayer_race = true
	Game.begin_race(race, extra)


func _process(delta: float) -> void:
	if not online() or Game.player == null:
		_poll_discovery(delta)
		return
	_send_t += delta
	if _send_t >= 1.0 / SEND_HZ:
		_send_t = 0.0
		snapshot.rpc(Game.player.snapshot())
	if multiplayer.is_server() and _udp_out:
		_beacon_t -= delta
		if _beacon_t <= 0.0:
			_beacon_t = 1.0
			var msg := JSON.stringify({"game": "equinox", "name": player_name, "players": peers.size()})
			_udp_out.put_packet(msg.to_utf8_buffer())


func _poll_discovery(_delta: float) -> void:
	if _udp_in == null:
		return
	while _udp_in.get_available_packet_count() > 0:
		var pkt := _udp_in.get_packet().get_string_from_utf8()
		var ip := _udp_in.get_packet_ip()
		var d = JSON.parse_string(pkt)
		if typeof(d) == TYPE_DICTIONARY and d.get("game", "") == "equinox":
			found_hosts[ip] = {"name": d.name, "players": d.players, "seen": Time.get_ticks_msec()}
			hosts_found_changed.emit()
