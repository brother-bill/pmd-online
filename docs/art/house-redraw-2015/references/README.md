# House reference pack — 2026-10-15

> **The images and PixelLab's API description are not in this repository
> (2026-11-25, epic 74).** The PMDO house, the Explorers frame, the camp
> painting and the yard captures are other people's art or show it, and the
> OpenAPI file is PixelLab's document. The three CDN files are still served at
> the addresses below; the yard captures and the OpenAPI copy are in the git
> history. The JSON files stay, and `checksums.json` keeps every row as the
> record of what the pack held.

Existing accepted references only. No new house candidate has been generated or
accepted. These files are unchanged source bytes, not resampled reference boards.
[checksums.json](checksums.json) records byte counts, SHA-256 and PNG dimensions
for source images, schema, manifest extract and proposed examples. It intentionally
does not hash itself or this inventory.

Repository baseline inspected: `00be0bec595529fbe754fafbf450ea826de14a42`.

| Local file | Provenance / role |
|---|---|
| `House_Normal.None.png` (removed) | Read-only GET `https://assets.tahatime.com/objects/House_Normal.None.png` on 2026-10-15; existing accepted house, 112×112 indexed PNG. Reference only; proposed deliverables must be RGBA. |
| [current-house-manifest.json](current-house-manifest.json) | House entry extracted from read-only GET `https://assets.tahatime.com/objects/manifest.json` on 2026-10-15, with manifest version and source URL retained. Geometry agrees with repository fixture. |
| `luminous-spring-frame0.png` (removed) | Exact copy of the CDN's `feature/zone/eos/p14p01a-png-878/frame0.png`; accepted Explorers Luminous Spring, 600×600. Fixture `zone-manifest.json` identifies source `P14P01A`, Project Pokémon album 878. Palette and native ground reference. |
| `home-ground-spring.png` (removed) | Read-only GET `https://assets.tahatime.com/feature/district/spring.png` on 2026-10-15; current spring camp painting selected by `terrain-registry.ts`. Native home ground, distinct from the original background. |
| `yard-2d-noon.png` (removed) | Exact copy of `records/handoffs/2026-10-07-home-yard-after-2d-yard-noon.png`. Accepted yard ground/contact context, not a proposed redraw. |
| `yard-2d-night.png` (removed) | Exact copy of `records/handoffs/2026-10-07-home-yard-after-2d-yard-night.png`. Existing lighting context, not approval of the future baked night palette. |
| `yard-3d.png` (removed) | Exact copy of `records/handoffs/2026-10-07-home-yard-after-3d-yard.png`. Outdoor facade context; predates the current Stage camera. |
| `pixellab-openapi-20261015.json` (removed) | Verbatim unauthenticated GET `https://api.pixellab.ai/v2/openapi.json` on 2026-10-15. Public contract evidence only. SHA-256 `11352d92a6ffe1ba653bf94c40bf1e0b9db51781e3d8f47b88f73ed49206575a`. |
| [proposed-sheets.json](proposed-sheets.json) | Locally authored documentation: exact proposed two manifest entries and two Phaser atlas examples, all 24 rectangles. No generated art, PNG sheet or live manifest update. |

The brief links [doc 56 §1](../../../design/56-home-look.md#1-projection) and
the 2026-10-07 handoff (`records/archive/handoffs/2026-10-07-home-yard-outdoors.md`).
The worker originally lacked the local script, README and operator schema bytes.
The operator has since read the script and README and compared both retained
schemas: their parsed JSON is identical despite differing byte hashes. See
[operator preflight evidence](operator-preflight.json) for source hashes,
the tent script's unsafe automatic-retry behavior, the selected Pixen edit
price and the subsequently owner-approved 12-generation plain-house batch.
The operator-preflight approval amendment is separate from its unchanged original
read-only source/charge facts. No generation or reference submission
occurred during either read-only review.
