#!/bin/bash
# Compiles every GDScript in the project headlessly. Last line: CHECK_OK or CHECK_FAILED <n>.
cd "$(dirname "$0")/.."
fails=0
for f in $(find scripts -name "*.gd"); do
  out=$(timeout 60 godot --headless --path . --check-only --script "res://$f" 2>&1 | grep -E "SCRIPT ERROR|Parse Error|error\(" | grep -v "Failed to compile depended" | grep -vE "Identifier not found: (WorldGen|Game|Worlds|Horses|Races|Inventory|SaveData|Net|Lore|Audio)$")
  if [ -n "$out" ]; then echo "== $f"; echo "$out" | head -8; fails=$((fails+1)); fi
done
if [ $fails -eq 0 ]; then echo CHECK_OK; else echo "CHECK_FAILED $fails"; fi
