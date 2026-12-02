# Credits

## 3D models (Creative Commons Attribution 4.0)
- **Rigged Mid Poly Horse** by antemeossa, https://sketchfab.com/3d-models/fea999c1d8d64eb4a9c2bb1fac1e7d83 (CC BY 4.0). Used with a custom coat shader and procedural animation.
- **Western Cowboy (Rigged)** by human being (stevedaman), https://sketchfab.com/3d-models/160bf043b71c458984c81c717b7483c9 (CC BY 4.0). Posed procedurally as the rider and NPCs.

Both were obtained through the Objaverse dataset (allenai/objaverse on Hugging Face), which preserves the original licences.

## Textures (CC0, Poly Haven, https://polyhaven.com)
Ground scans plus the town materials: cobblestone_floor_08 (streets), painted_plaster_wall, old_stone_wall,
old_sandstone_02, patterned_clay_plaster, planks_brown_10, clay_roof_tiles_02, roof_slates_02, snow_02.
Fetched with `tools/fetch_polyhaven.py`. All town buildings, trees and props are built procedurally in
`scripts/world/town_kit.gd` (original geometry, no third-party models).

## Audio
All sound effects and music were synthesized for this project by `tools/gen_audio.py`.

## Engine
Godot Engine 4.7 (MIT), Jolt Physics (MIT).
