#!/bin/bash
# Runs the game headless-rendered and saves one screenshot.
# tools/shot.sh out.png [frames] [extra args...]  e.g. --demo=gallop --cam=side
cd "$(dirname "$0")/.."
OUT=$1; FR=${2:-120}; shift 2
EXTRA="$@"
source /opt/lavapipe/use-lavapipe.sh
LOG=/tmp/claude-0/-home-user-kingdomkart/30f66f5d-a27c-52af-8ed5-c8c5d45a9e02/scratchpad/shot_log.txt
timeout 1500 xvfb-run -a -s "-screen 0 1280x720x24" godot --path . --resolution 1280x720 -- --shot=$OUT --frames=$FR $EXTRA > $LOG 2>&1
grep -E "SCRIPT ERROR|ERROR:|SHOT" -A3 $LOG | grep -vE "ALSA|audio_driver|status < 0|init_output|All audio|dummy driver" | head -40
