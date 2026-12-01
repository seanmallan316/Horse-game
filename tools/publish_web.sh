#!/bin/bash
# Exports the Web build and publishes it to GitHub Pages (gh-pages branch).
# Play it at: https://seanmallan316.github.io/horse-game/
set -e
cd "$(dirname "$0")/.."
mkdir -p build/web
godot --headless --path . --export-release "Web" build/web/index.html
STAGE=$(mktemp -d)
cp build/web/* "$STAGE"/
touch "$STAGE/.nojekyll"
cd "$STAGE"
git init -q -b gh-pages
git add -A
git -c user.name="Claude" -c user.email="noreply@anthropic.com" commit -q -m "Web build $(date -u +%Y-%m-%dT%H:%MZ)"
git push -f "https://github.com/seanmallan316/horse-game" gh-pages
echo "Published: https://seanmallan316.github.io/horse-game/"
