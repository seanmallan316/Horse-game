extends Node
## Inventory (autoload): carrots, hay, chests, tokens and currency ("crowns").

signal changed

const ITEMS := {
	"carrot": {"name": "Carrot", "desc": "A crunchy treat. +6 bond, +20 max stamina for 90 s."},
	"hay": {"name": "Hay Bundle", "desc": "Sweet meadow hay. +4 bond, stamina recovers 50% faster for 3 min."},
	"chest_common": {"name": "Horse Chest", "desc": "Something is moving inside. Open it at a stable."},
	"evolution_token": {"name": "Pattern Charm", "desc": "Deepens a horse's markings by one evolution."},
}


func count(item: String) -> int:
	return int(SaveData.state.inventory.get(item, 0))


func add(item: String, n: int = 1) -> void:
	SaveData.state.inventory[item] = count(item) + n
	changed.emit()


func take(item: String, n: int = 1) -> bool:
	if count(item) < n:
		return false
	SaveData.state.inventory[item] = count(item) - n
	changed.emit()
	return true


func crowns() -> int:
	return int(SaveData.state.currency)


func add_crowns(n: int) -> void:
	SaveData.state.currency = crowns() + n
	changed.emit()


func spend(n: int) -> bool:
	if crowns() < n:
		return false
	SaveData.state.currency = crowns() - n
	changed.emit()
	return true
