# The swing that hangs in Giratina's arena: the art order (2026-12-16)

_For #6904 and doc 70 §14 item 11 (`docs/design/70-act-3-playout.md`, the
inverted graypatch: "hanging props on nothing (kite, teapot, swing,
lantern, the door)"). Since 2026-12-14 Giratina's fight is turned and
inverted, and the paper lantern and the door of dusk hang in the walls'
dark (`lib/boss/inverted-arena.ts`, its row in
`config/inverted-arena.config.ts`). The kite and the teapot come from the
objects pack and are #6904's other block. The swing is the one thing with
no art anywhere. This is the order for the operator, who draws with
PixelLab on the pipeline box (`~/pokemon-assets/pipeline/pixellab/`) and
publishes to the CDN. No code names `objects/Swing_Rope.None.png` yet, so
nothing waits on a 404._

## The piece

| | |
|---|---|
| CDN key | `objects/Swing_Rope.None.png`. Keep the name: block `swing` loads it under that key. |
| Sheet | One frame, single row, with its atlas JSON (`objects/Swing_Rope.None.json`) beside it, as every `objects/` sheet has. |
| Size | About **24 px wide and 36 to 40 px tall**, transparent background. 24 wide is the pack's width (the lantern, the kite and the teapot are all 24); the height is the ropes. |
| Style refs | `objects/Lantern_Paper.None.png` (24×33, one frame) and `objects/Door_Dusk.None.png` (`STORY_PROPS.doorDusk`), which it hangs beside in the arena; `objects/Toys_Kite.None.png` (24×33) and `objects/Extra_Teapot.None.png` (24×21), which will hang there too. Same outline weight, same light from the top left, same pixel density. |
| Manifest | A row in `objects/manifest.json`, merged onto the live manifest, as the story props of 2026-11 were (doc 68's upload notes, `docs/design/68-four-act-spine.md`). |

## What is in it

- **One swing on nothing.** A plain wooden plank seat on two ropes. No
  frame, no branch, no tree, no post, no ground under it and no shadow on
  any ground: in the arena it hangs in the dark from a point in the air.
- **The ropes meet at the top edge's horizontal center.** The two ropes
  run up from the seat's ends and come together at (12, 0), the middle of
  the top row of pixels, in a narrow V. That point is where it hangs from:
  the arena draws every prop from its top-center (`setOrigin(0.5, 0)` in
  `inverted-arena.ts`) and sways it ±`BALANCE.invertedArena.swayDegrees`
  (6°) around that point, over `swayPeriodMs` (5.2 s). Ropes that ended
  anywhere else would swing from empty air beside their own knot.
- **The seat at the bottom**, about 18 to 22 px wide and 3 to 4 px thick,
  seen slightly from above so its top face shows, level, nobody on it.
  The rope can loop around each end of the plank. The swing hangs still
  in the drawing: the arena supplies the sway.
- **Painted in true colors.** A warm, worn wood seat and pale hemp rope,
  as a swing would be in daylight. Do not paint it inverted: the arena's
  camera ColorMatrix `negative()` turns the whole fight negative at run
  time, the swing with it, so true colors on the sheet come out as the
  Distortion World's wrong colors on screen, matching the lantern and the
  door.
- **Nothing else.** No characters, no Pokémon, no text, no ground shadow,
  no motion lines.

### The prompt (PixelLab)

Use the lantern and the kite as the style images.

> Pixel art object sprite, Pokémon Mystery Dungeon style, transparent
> background. A single empty rope swing: a worn wooden plank seat hanging
> from two hemp ropes that rise and meet at one point at the top center.
> No frame, no tree, no branch, no ground. Soft light from the top left,
> dark outline, a small object for a top-down game.

Negative: tree, branch, frame, posts, ground, shadow, grass, characters,
people, Pokémon, text, letters, a second swing, chains.

## The check before it ships

- The top row's opaque pixels are the ropes' knot, centered on column 12
  (of 24). Nothing else touches the top edge.
- Every other edge is transparent, with no stray pixels in the corners.
- Read it beside the lantern and the door at 1× and at the arena's 1.5×
  scale (`scale` in `inverted-arena.config.ts`), and once inverted
  (`magick Swing_Rope.None.png -channel RGB -negate swing-negative.png`):
  inverted, it still reads as a swing, the ropes as much as the seat.
- To see it in the game before the upload, stage it as doc 68 stages the
  story props (`overlay_cdn.py` over a staging folder, the dev server with
  `?assets=http://localhost:8790`). It is not drawn in the arena until
  block `swing` lands, so this shows the file is served, not how it hangs.

## After it ships

1. **The operator uploads it.** The sheet and its atlas JSON go to
   `objects/` on the CDN, and then the merged `objects/manifest.json`,
   once `pipeline/bin/manifest-guard.py` says the merge drops nothing
   (`application/json`, a 300 s cache, and a purge of the manifest only:
   the other paths are new). Then confirm both answer 200:

   ```bash
   curl -sI https://assets.tahatime.com/objects/Swing_Rope.None.png | head -1
   curl -s https://assets.tahatime.com/objects/manifest.json | grep -c '"Swing_Rope.None"'
   ```

2. **Block `swing` wires it** (#6904's third child). It adds a `swing` art
   to `InvertedArenaPropArt` and a row to `world-abyss`'s props in
   `inverted-arena.config.ts`, loads the key in `inverted-arena.ts`'s
   `PROP_ART`, and runs `pnpm run audit:asset-refs -- --write` so
   `scripts/assets/cdn-keys.json` holds `objects/Swing_Rope.None.png` before
   the code names it (`asset-refs.spec.ts` fails a key the list does not
   hold). The config's header and doc 70 §14.1 then stop saying the swing
   has no art.
3. **Credits.** Story props carry no per-file row in
   `docs/asset-attribution.md` today, and this one adds none by default.
   If the operator's provenance needs one (a PixelLab generation that
   should be on record, say), it goes in the operator-made art table there,
   naming this file.
