extends Node
## Lore (autoload): the hidden story, told only in fragments.
##
## Nothing in the game states the goal. Lore stones, wrangler dialogue and the
## slowly brightening stones of the Quiet Circle let the player piece it together:
## a horse of living crystal once ran between the realms, it shattered, and its
## shards are still out there. When every realm is complete the Quiet Circle
## wakes, and whoever stands in it meets Aurelith.

signal lore_read(realm: String, index: int, text: String)
signal shard_found(realm: String, total: int)
signal circle_awakened
signal crystal_horse_claimed(h: Dictionary)

const STONES := {
	"verdant_steppe": [
		["The First Ride", "Before the gates, there was one land and one sky. A rider could cross it all between dawn and dusk, if the horse beneath them was fast enough. Only one ever was."],
		["Hoofbeats", "The herders say the wind here is the echo of a gallop that never stopped. Put your ear to the grass at dusk. You will hear it too."],
		["The Keepers", "We raced for joy, and the land was glad of it. Then we raced for crowns, and something in the sky grew cold."],
		["Shepherd's Prayer", "Bright one, light-footed one, you who carried the morning across the mountains: come home to the circle where you were foaled."],
		["Carved Alone", "It broke the way ice breaks on a river, all at once and singing. Pieces fell where riders would one day look for them. Pieces still glimmer."],
	],
	"pine_highlands": [
		["Riverwatch Tablet", "The rivers of the highlands run from a cold that is older than the snow. Fishermen pull up stones that shine at night and throw them back, afraid."],
		["The Drowned Stair", "Steps lead into the water and keep going. At the bottom, they say, is a hoofprint of glass the size of a cartwheel."],
		["Keep Inscription", "Pinegate held the second gate. When the light left, the gate went dark, and our horses stood facing the east for three days."],
		["Frost Verse", "Where she stepped, frost flowered in shapes like veins of light. Look at your own horse in the cold. Look closely."],
		["The Lonely Stone", "Three realms, three times three. Gather what was scattered and the circle will remember its song."],
	],
	"ember_canyons": [
		["Forum Fragment", "The canyon people raced at noon, when the stone burned. They believed speed was a prayer and the winner's horse heard the answer."],
		["Echo Mesa", "Shout from the top of the mesa and wait. Sometimes the echo comes back as hoofbeats, galloping on air."],
		["Ember Gate", "This gate was the last to close. The final rider through it was alone. Her horse had no shadow, and the sun shone through its flanks."],
		["Ashen Columns", "Aurelith. We may write the name now; there is no one left to forbid it. Aurelith, who did not need the ground."],
		["The Last Stone", "When every shard sings and every road is raced, go back to where it began. Stand in the quiet. Wait for the wind."],
	],
}

## Wrangler dialogue: first matching condition wins. Hints sharpen as the player progresses.
func wrangler_lines(realm: String) -> Array:
	var r := SaveData.realm(realm)
	var shards := Worlds.total_shards()
	var lines := []
	if SaveData.state.crystal.owned:
		return ["...So the old stories were true. Ride her well. The sky is yours now."]
	if SaveData.state.crystal.awakened:
		return ["Do you feel that? The air over the old circle has gone still. You should go and look."]
	match realm:
		"verdant_steppe":
			if not SaveData.state.intro_seen:
				lines = ["Welcome to the Steppe, rider. Bramble there has been waiting for someone to run with.",
					"Ride where you like. Race if you dare: the banners mark where riders gather.",
					"Feed and groom your horses at the stable. A horse that trusts you will show you its colours."]
			elif not r.key:
				lines = ["The old stones scattered around the ruins? My grandmother read them. Never told me what they said.",
					"Three stones read, and the gate in the east is said to answer. Superstition, probably."]
			elif Worlds.wins_in(realm) < Worlds.GATE_WINS:
				lines = ["You carry the old key-mark now. Win a couple of races and the gate might take you seriously."]
			else:
				lines = ["The gate beyond the eastern hills is humming. I haven't heard that since I was a girl."]
		"pine_highlands":
			lines = ["Cold up here, but the rivers are honest. Ride the shallows; the deep pools take horses.",
				"People find shining stones in the ruins. Call them glimmers. Keep them, if you find any. They seem to like being together."]
		"ember_canyons":
			lines = ["Out here we race at noon. The heat sorts the riders from the passengers.",
				"Ever notice the horses here won't graze near the old gate? Something walked through it once that frightened them."]
	if shards >= 6 and not SaveData.state.crystal.awakened:
		lines.append("You've found a lot of those glimmers. When I hold one, it feels like it's pulling west, toward the Quiet Circle.")
	elif shards >= 3:
		lines.append("Those glimmers you carry hum when you ride hard. Strange things.")
	return lines


func read_stone(realm: String, index: int) -> Dictionary:
	var r := SaveData.realm(realm)
	var entry: Array = STONES[realm][index]
	var first: bool = not (index in r.lore)
	if first:
		r.lore.append(index)
		Worlds.on_lore_read(realm)
		lore_read.emit(realm, index, entry[1])
	return {"title": entry[0], "text": entry[1], "first": first, "key_formed": r.key and r.lore.size() == Worlds.KEY_LORE and first}


func take_shard(realm: String, index: int) -> bool:
	var r := SaveData.realm(realm)
	if index in r.fragments:
		return false
	r.fragments.append(index)
	shard_found.emit(realm, Worlds.total_shards())
	check_awakening()
	return true


## How brightly the Quiet Circle's stones glow (0..1): one ninth per shard.
func circle_glow() -> float:
	var total := WorldDefs.all().size() * Worlds.SHARDS_PER_REALM
	return clampf(float(Worlds.total_shards()) / total, 0.0, 1.0)


func check_awakening() -> void:
	if SaveData.state.crystal.awakened:
		return
	if Worlds.all_complete():
		SaveData.state.crystal.awakened = true
		circle_awakened.emit()


## Called when the player stands in the awakened circle.
func claim_crystal_horse() -> Dictionary:
	if not SaveData.state.crystal.awakened or SaveData.state.crystal.owned:
		return {}
	SaveData.state.crystal.owned = true
	var h := HorseCatalog.instance_of(HorseCatalog.crystal_horse(), SaveData.new_uid())
	h.affinity = 100.0
	h.evolution = 3
	Horses.add_horse(h, "circle")
	crystal_horse_claimed.emit(h)
	# with Aurelith every realm opens: she does not need gates
	for id in Worlds.realm_ids():
		Worlds.unlock(id)
	return h
