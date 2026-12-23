# The lookalike items' own icons (doc 06 §3.12)

_Drawn by painnodanna, a player, for the "Add in lookalike items from
Explorers" thread in the game's Discord: the idea of subtly different
sprites on 2026-12-15, nine PNGs posted on 2026-12-16. The owner's answer in
the thread (2026-12-16): more detail in the sprites was not planned for the
first pass, but contributed images would be added. Staged on 2026-12-19 by
fleet job 10505 (epic #85)._

## What it adds

Nine 16×16 item sprites, staged here under `cdn/` in the CDN's own layout.
The keys are the `lookalike.icon` rows of
`src/app/shared/config/item-registry.ts`. Each one is drawn first in
`itemIconChain` (the bag, the shops, the trade and storage dialogs, the
wiki) and on the dungeon floor (`floorItemArt`), with the counterpart's
sprite, the row's `texture`, behind it. So the bag and the floor show the
disguise until the upload, and for good if a file fails to load.

| Posted file | Item | Key (under `cdn/`) | Counterpart sprite (`texture`) |
|---|---|---|---|
| `oren.png` | Oren Berry | `item/Berry_Oren.None.png` | `Berry_Oran.None` |
| `Reviser.png` | Reviser Seed | `item/Seed_Reviser.None.png` | `Seed_Yellow.None` |
| `Via.png` | Via Seed | `item/Seed_Via.None.png` | `Seed_DarkBlue.None` |
| `Gone.png` | Gone Pebble | `item/Rock_Gone.None.png` | `Rock_Gray.None` |
| `Gravely.png` | Gravelyrock | `item/Rock_Gravely.None.png` | `Rock_Brown.None` |
| `Dough.png` | Dough Seed | `item/Seed_Dough.None.png` | `Seed_DarkBlue.None` |
| `Mix.png` | Mix Elixir | `item/Medicine_Mix.None.png` | `Medicine_Purple.None` |
| `Wonder.png` | Wander Gummi | `item/Gummi_Wander.None.png` | `Gummi_Gold_2.None` |
| `Slip.png` | Slip Seed | `item/Seed_Slip.None.png` | `Seed_DarkBlue.None` |

The other four lookalikes (Dropeye Seed, No-Slip Cap, Y-Ray Specs, Gaggle
Specs) and the Plain Seed were not drawn, and keep the sprite they wear.

## How they were staged

The posted files are committed as painnodanna posted them, unmodified, under
`posted/`. `node scripts/lookalike-art/stage-icons.mjs docs/art/lookalikes/posted`
writes the nine files under `cdn/`; with `--check` it fails when a staged
file differs from what the posted ones give. Every item sprite the game draws is 16×16 at 1×
(`BALANCE.floorItemArtPx`), and the posted sprites are about 12 px, so the
script:

1. trims each sprite to its visible pixels, with no resampling;
2. places that box on a transparent 16×16 canvas, centered where the
   counterpart sprite's own pixels sit (read from the CDN), so a lookalike
   lies on a tile exactly where the real item does;
3. refuses a sprite wider or taller than 16 px, or one with no transparent
   background, rather than shrink it or cut it out.

Every posted sprite turned out to be exactly as big as its counterpart's
pixels (12×12, the two pebbles 12×9, the Mix Elixir 10×16), so each sits
pixel for pixel over the item it imitates.

## Upload and credit

The keys are on `PENDING_UPLOAD` (`scripts/assets/asset-refs.ts`) until the
owner uploads `cdn/` to the CDN as it is laid out here. After the upload,
`pnpm run audit:asset-refs` reports them answering 200; take them off the
list and run `pnpm run audit:asset-refs -- --write`.

painnodanna is credited in `THIRD_PARTY_NOTICES.md` (Art, audio, fonts and
game text), which Settings → Credits shows, and per file, with each file's
sha256, in `public/asset-attribution/manual.json`.
