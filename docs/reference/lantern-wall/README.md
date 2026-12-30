# The lantern wall on the Landing

## The crescent moon (2026-12-27), waiting on the owner's look and then the upload

The owner turned the ring below down on 2026-12-22 ("doesn't look like a moon
at all. Something more like a ramadan moon, and lanterns hanging off its
crescent?"), said the crescent as drawn is right on 2026-12-27, and moved the
wall out of the square: it stands on the Landing's west shore, at the water's
edge. It is held out of the release until it looks right there. The code
draws `feature/lantern-wall/crescent.png` once that sheet is on the CDN
([`upload-allowlist.json`](upload-allowlist.json)); until then a wall drawn in
code stands on the same spot, lit the same way.

- [The pictures](../../design/previews/lantern-moon/README.md).
- `scripts/lantern-wall/build-crescent.cjs` draws the sheet pixel by pixel, in
  colors read off the Landing's own painting: no black lines, the pier's
  timber, the rocks' stone, the sand's yellows for the gold. Under the moon,
  as a piece of its own, is the ground it stands on: grass worn short and the
  shadow the stone throws.
- `scripts/capture-lantern-wall.cjs` shoots it in the game, and checks the
  prompt and the panel by key, click, tap and pad.
- The code is `src/app/features/town/scenes/district/landing-lantern-wall*.ts`:
  the place, the two looks, the drawing and its light, and when it stands. The
  night it is lit in is `landing-night.ts` and `landing-lights.ts` there.

The rest of this page is the record of the ring, which no code draws now.

# The moon ring (2026-12-22), turned down

The owner, 2026-12-22: "the lantern wall is really ugly looking in the hub,
the lanterns dont even lightup that well, and it just looks really bad." Three
looks were previewed in the real square (a tiled rack, garlands between posts,
a moon ring), and the owner picked the ring: "a moon ring is nice", with one
fix. The first drawing ran off its canvas, so it "abruptly flattens" at the
left and right by the grass edge.

**Status: turned down, never uploaded.** Its sheet stays here as
[`moon.png`](staging/feature/lantern-wall/moon.png).

## The pictures

Every one is a capture of the running game: the first wall on the left, the
moon ring on the right.

- [By day](previews/day.png), [at dusk](previews/dusk.png) (17:36) and
  [at night](previews/night.png), at the square's normal zoom.
- [Close up](previews/close.png), by day over night.
- [The walk-up label](previews/label.png), clear over the star.
- [The sway](previews/sway.png), about one swing, as an animated PNG (a
  browser plays it).

## What it is

- **A full circle.** 44 px across, every pixel whose center lies between two
  radii. Its edge runs 8 px straight at the left, right, top and bottom
  alike, and the outline is whole. `build-sheet.cjs` refuses to write a ring
  whose sides run flatter than its top.
- **Ground beside it.** The ring starts 3 px in from where the sand does.
- **The same walkable space.** Both feet stand inside the first wall's
  collider, which has not changed (`square-v5-reach.spec.ts`).
- **Five lanterns**, two over three, in the shape of the shipped
  `Lantern_Paper.None`. The player's own is first, with a blue ribbon tied
  under it. A blank lantern is white, and the list's first blank one takes
  the last hook when it would not fit. No words on any of them; the panel
  lists every lantern.

## The light and the sway

The square's night is a light map multiplied over everything under it. The
first wall's glow was drawn under that map and gave the map no light, so the
night turned it into gray-blue discs. Here a lantern is three things: the
paper changes to a lit drawing with a bright core and a warm edge, a soft halo
is added over the night, and it is a light in the map, so the ring, the
ground and anyone standing there are lit. The candles come on one after
another early in the evening and breathe slightly.

Each lantern's paper sways one whole pixel either side of its hook, on a slow
swing. Turning the sprite by a few degrees instead was tried, and tore it.
Under reduced motion the lanterns neither sway nor flicker. The numbers are
`BALANCE.lanternWall`.

## Making it again

`scripts/lantern-wall/build-sheet.cjs` draws the sheet pixel by pixel. The three
looks' frames were PixelLab's; this ring is drawn by hand after the one picked.
