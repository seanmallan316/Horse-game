#!/bin/bash
# Compiles every GDScript in the project headlessly and prints parse errors.
cd "$(dirname "$0")/.."
for f in $(find scripts -name "*.gd"); do
  out=$(timeout 60 godot --headless --path . --check-only --script "res://$f" 2>&1 | grep -E "SCRIPT ERROR|Parse Error|error\(" | grep -v "Failed to compile depended" | grep -vE "Identifier not found: (WorldGen|Game|Worlds|Horses|Races|Inventory|SaveData|Net|Lore|Audio)$")
  [ -n "$out" ] && echo "== $f" && echo "$out" | head -8
done
echo CHECK_DONE
