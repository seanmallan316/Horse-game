#!/bin/bash
# Renders an animation strip of the horse: tools/lab.sh <anim> <frames> <out.jpg> [look] [view]
cd "$(dirname "$0")/.."
ANIM=$1; N=$2; OUT=$3; LOOK=${4:-0}; VIEW=${5:-side}; EXTRA=$6
source /opt/lavapipe/use-lavapipe.sh
T=/tmp/claude-0/-home-user-kingdomkart/30f66f5d-a27c-52af-8ed5-c8c5d45a9e02/scratchpad/labtmp; mkdir -p "$T"; rm -f "$T"/f_*.png
timeout 200 xvfb-run -a -s "-screen 0 640x400x24" godot --path . --resolution 640x400 res://scenes/dev/horse_lab.tscn -- --anim=$ANIM --n=$N --out=$T/f --look=$LOOK --view=$VIEW $EXTRA > $T/log.txt 2>&1
grep -E "SCRIPT ERROR" -A4 $T/log.txt | head -20
n=$N; cols=$(( n < 4 ? n : 4 ))
ins=""; for f in $T/f_*.png; do ins="$ins -i $f"; done
ffmpeg -v error -y $ins -filter_complex "xstack=inputs=$n:grid=${cols}x$(( (n + cols - 1) / cols ))" "$OUT" 2>/dev/null || cp $T/f_00.png "$OUT"
