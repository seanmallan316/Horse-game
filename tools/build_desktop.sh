#!/bin/bash
# Exports Windows and Linux builds into build/ (needs Godot 4.7.2 export templates).
cd "$(dirname "$0")/.."
mkdir -p build/windows build/linux
godot --headless --path . --export-release "Windows Desktop" build/windows/EquinoxRealms.exe
godot --headless --path . --export-release "Linux" build/linux/EquinoxRealms.x86_64
