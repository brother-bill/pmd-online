# Forest camp 3D models: Tripo pilot (2026-11-02)

A style test for the 3D camp model slots (#3340), not wired into the game yet.
Four pieces, each made from its own 2D sprite:

| model | slot | from sprite | footprint |
|---|---|---|---|
| `models/house_house.glb` | `house_house` | `docs/art/house-redraw-2015/accepted/House_Normal_V2.None.png` (closed door cell) | 5x3 cells |
| `models/stump_table.glb` | yard `stump_table` | `objects/Stump_Table.None.png` | 3x3 cells |
| `models/well.glb` | yard `well` | `objects/Well_Stone.None.png` | 2x2 cells |
| `models/barrel.glb` | yard `barrel` | `objects/Barrel_Wood.None.png` | 1x1 cell |

## Look at them

From this folder: `python3 -m http.server 8791`, then open http://localhost:8791/.
Drag to orbit, wheel to zoom. The camera starts at the camp camera's pitch, and the
scale is the game's (one yard cell = 0.5 units). "Pixelated render" draws at a third
of the resolution with nearest filtering, closest to how the pixel-art camp will look.
The page loads three.js 0.185.1 (the app's version) from unpkg.

## How they were made

1. The sprite, cropped and upscaled 8-10x with nearest neighbour.
2. Tripo `image_to_image` (seedream_v5): "redraw as a clean stylized 3D game asset,
   three-quarter view, keep the exact design and colours". Results in `reference/`.
3. Tripo `image_to_3d` from that image: v3.1, no PBR, face limits house 8000,
   stump table and well 5000, barrel 4000, seed 1102.
4. A yaw baked into the GLB root so the front faces +Z (the camera): house -50 deg,
   well 180 deg.

Feeding the pixel sprite straight to `image_to_3d` (tried first, P1 low-poly model)
copies the pixel grid: a hollow wire house, a stair-stepped stump, a noise barrel.
The redraw step is what makes it work.

Credits: about 480 of 5010 for the pilot, including the failed first attempt.
A full set would cost about 35 per piece.

## Not done yet

- Attribution rows (`public/asset-attribution/manual.json`, kind `model`) and the CDN
  upload land with the slot work (#3334 loader, #3340 slots).
- Texture size and Draco compression are untuned (0.6-0.8 MB per model).
