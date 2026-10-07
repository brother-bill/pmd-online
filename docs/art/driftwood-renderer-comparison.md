# Driftwood renderer comparison

Operator capture on 2026-10-07, using renderer source `15c169371c0b286b8ab4b3a7935ebcef0bd624f8` and the live `Table_Driftwood_Deep.None` and `Turn8_driftwood_table` textures. Four WebGL panels use the real `Home3dRoom`, `home3dPiece`, `home3dFurnitureArt`, `PmdAssetTextures` and orbit placement. This is a controlled renderer fixture, not a gameplay screenshot.

Both kinds use the same 8×6 room, placement (3,3), camera position and pivot. Camera polar is 0.85 radians, azimuth 0, distance 3.5 and pivot (0,0.35,0.5). Each row compares one placement rotation. The `view3d: 'box'` override exists only in the operator fixture; the registry remains a turnaround.

![Rotation 0 and 1: retained box compared with turnaround](driftwood-renderer-comparison.png)

The original PixelLab view/elevation metadata is unknown. The owner wants a more isometric look in 3D; future generation batches must choose and record a new camera setting without inventing provenance for this pilot.
