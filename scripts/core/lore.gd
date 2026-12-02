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
	"bloom_heart_city": [
		["The First Ride", "Before the gates, there was one land and one sky. A rider could cross it all between dawn and dusk, if the horse beneath them was fast enough. Only one ever was."],
		["Hoofbeats", "The herders say the wind here is the echo of a gallop that never stopped. Put your ear to the grass at dusk. You will hear it too."],
		["The Keepers", "We raced for joy, and the land was glad of it. Then we raced for crowns, and something in the sky grew cold."],
		["Shepherd's Prayer", "Bright one, light-footed one, you who carried the morning across the mountains: come home to the circle where you were foaled."],
		["Carved Alone", "It broke the way ice breaks on a river, all at once and singing. Pieces fell where riders would one day look for them. Pieces still glimmer."],
	],
	"snowville": [
		["Frostwatch Tablet", "The snow here falls from a cold that is older than winter. Children find stones in the drifts that shine at night, and put them on their windowsills."],
		["The Drowned Stair", "Steps lead into the water and keep going. At the bottom, they say, is a hoofprint of glass the size of a cartwheel."],
		["Keep Inscription", "Pinegate held the second gate. When the light left, the gate went dark, and our horses stood facing the east for three days."],
		["Frost Verse", "Where she stepped, frost flowered in shapes like veins of light. Look at your own horse in the cold. Look closely."],
		["The Lonely Stone", "Four lands, four times three. Gather what was scattered and the circle will remember its song."],
	],
	"dry_sandy_town": [
		["Forum Fragment", "The canyon people raced at noon, when the stone burned. They believed speed was a prayer and the winner's horse heard the answer."],
		["Echo Mesa", "Shout from the top of the mesa and wait. Sometimes the echo comes back as hoofbeats, galloping on air."],
		["Ember Gate", "This gate was the last to close. The final rider through it was alone. Her horse had no shadow, and the sun shone through its flanks."],
		["Ashen Columns", "Aurelith. We may write the name now; there is no one left to forbid it. Aurelith, who did not need the ground."],
		["Sand Song", "When the wind blows across the dunes at night, it sounds like hooves on glass. The market keepers leave out water, just in case."],
	],
	"rainy_hills": [
		["Abbey Stone", "It rains here because the sky is still crying for the horse it lost. That is what the monks wrote. The rainbows, they said, are her smiling back."],
		["The Mossy Arch", "Under this arch a rider once sheltered from the storm beside a horse made of light. The rain did not touch either of them."],
		["Rainwell", "Drop a glimmer in the well and the water rings like a bell. Nobody has dared to try it twice."],
		["Thornhill Verse", "Win the hills and win the lanes, and something with feathered wings of crystal will come down to see who you are."],
		["The Last Stone", "When every shard sings and every road is raced, go back to where it began, to the Quiet Circle. Stand in the quiet. Wait for the wind."],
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
	var goal := Worlds.goal_text(realm)
	match WorldDefs.canonical(realm):
		"bloom_heart_city":
			if not SaveData.state.intro_seen:
				lines = ["Welcome to Bloom Heart City, rider! Bramble has been waiting for someone to run with.",
					"Ride anywhere you like: the streets, the squares, the green hills outside town.",
					"The banners mark where races start. Win 2 races here and the gate to Snowville will open!",
					"Feed and groom your horses at the stable. A horse that trusts you will show you its colours."]
			elif not Worlds.goal_done(realm):
				lines = [goal, "Try the Blossom Ring Race around the ring road. It's the fastest way to win a race!",
					"The old stones out in the hills? My grandmother read them. Never told me what they said."]
			else:
				lines = ["You did it! The gate to Snowville is glowing. Bring a warm blanket for your horse."]
		"snowville":
			lines = ["Brrr! Welcome to Snowville. Watch your hooves on the frozen pond!",
				goal,
				"People find shining stones out in the snow. Call them glimmers. Keep them, if you find any."]
		"dry_sandy_town":
			lines = ["Welcome to Dry Sandy Town! Drink at the oasis, and stay out of the midday sun.",
				goal,
				"Ever notice the horses here won't graze near the old gate? Something walked through it once that frightened them."]
		"rainy_hills":
			lines = ["Welcome to Rainy Hills! Don't mind the puddles. After the rain, look for the rainbow.",
				goal,
				"They say a horse with wings of crystal feathers watches the hills. She only comes to the very best riders."]
	if shards >= 9 and not SaveData.state.crystal.awakened:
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


## How brightly the Quiet Circle's stones glow (0..1), one step per shard.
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
