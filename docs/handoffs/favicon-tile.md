# Favicon: the Psyduck face on a teal tile with a gold rim

Owner decision 2026-11-25: keep the Psyduck favicon and make it the icon and
logo mark, as a face on a tile. This replaces ticket #4777 (no new icon is
drawn).

Base: `33f056cb8`.

## Art changed

| File | Was | Is |
|---|---|---|
| `scripts/assets/favicon-tile.png` | (new) | The 32×32 master tile: rounded rectangle radius 6 `#E8B84A`, inner one inset 1 px radius 5 `#26545C`, the face centered at `(2, 2)`, transparent outside the corners |
| `public/favicon-16x16.png`, `favicon-32x32.png`, `favicon-48x48.png`, `favicon.ico` | The bare face crop | Cut from the tile |
| `public/apple-touch-icon.png` (180), `android-chrome-192x192.png`, `android-chrome-512x512.png` | The bare face crop | Cut from the tile |
| `docs/favicon/before-16.png` | The original uncropped 16px icon | The bare face crop shipped until now |
| `docs/favicon/comparison-enlarged.png` | Uncropped vs crop at 16 | Before 16, after 16 and the tile at 32, enlarged |

`scripts/assets/favicon-source.png` is unchanged. `site.webmanifest` and
`index.html` are not edited (same file names).

The results, for the PR body:

| 16 | 32 | 512 |
|---|---|---|
| ![16px](../../public/favicon-16x16.png) | ![32px](../../public/favicon-32x32.png) | ![512px](../../public/android-chrome-512x512.png) |

Enlarged: ![before 16, after 16, after 32](../favicon/comparison-enlarged.png)

## What changed

| File | Change |
|---|---|
| `scripts/generate-favicons.sh` | Composes the tile (ImageMagick 6, `+antialias`, nearest-neighbor only), then cuts every size from it. |
| `THIRD_PARTY_NOTICES.md` | The tab icon row ("Third-party material in this repository") rewritten: what it is, where (the tile added), and its source: an image the owner made with an AI image tool, as the owner recalls (the tool and the date are not recorded), cropped and set on a tile by `scripts/generate-favicons.sh`, no third-party artist, depicting Psyduck, whose rights belong to Nintendo, Creatures and GAME FREAK. A one-line row in the "Generated art" table lists the image beside the operator's other AI output and points to it. "No license is established" is gone. |
| `NOTICE` | The in-repository list says what the tab icon is (an AI-made image of Psyduck, a Pokémon character) and names `scripts/assets/`. |
| `src/app/shared/lib/credits/credits.generated.ts` | `pnpm run generate:credits`. |
| `docs/favicon/README.md`, `docs/README.md` | The tile, where its image comes from, the per-size scaling table, how to regenerate (images included). |

## Behavior (decided)

- **Whole multiples of 32 (32, 192, 512)**: plain nearest-neighbor, every art
  pixel an exact 1, 6 or 16 px square.
- **16, 48 and 180: nearest-neighbor sample, rim and corners redrawn at the
  target size.** Plain nearest-neighbor put the 1 px rim unevenly: 1 px left
  and 2 px right at 48, and at 16 any pick keeps the rim on two sides only. So
  those sizes take the face and teal from a nearest-neighbor sample of the
  tile and draw an even rim (1, 2 and 6 px) with corner radii scaled from 6
  and 5, rounded down (3/2, 9/7, 33/28). Inside, art pixels are 1 or 2 px at
  48 and 5 or 6 at 180, which cannot be seen at 180 and is the price of a
  tile that fills the icon at 48. The alternatives were worse: a box filter
  at 16 blends the rim into a gold-teal smear and blurs the eyes. At 48 the
  other choice was the 32 tile on 8 px of empty margin, which is crisp but
  shows a third of the icon as nothing.
- **16 samples the top-left pixel of each 2×2 block** (`sample:offset=25`).
  Looked at both phases: this one keeps the eyes white with pupils and both
  nostrils; the other turns the eyes tan.
- **The face is the 28×28 crop as specified, and the trim keeps all of it**
  (it is opaque edge to edge). Centered at `(2, 2)` it fits wholly inside the
  teal (corner pixel `(2, 2)` is 4.95 px from the radius-5 arc's center). The
  face art inside the crop is not symmetric (3 teal pixels left, 4 right on
  row 16), which is the crop, not the scaling.
- **The full credit stays in "Third-party material in this repository".**
  The image is the owner's, but it is committed here and sits outside the GPL
  grant because it depicts a Pokémon, and `notice-packages.spec.ts` pins
  `public/favicon.ico` to that table. The "Generated art" table, where the
  notices list the operator's other AI output (PixelLab, the café facade),
  gets a one-line row worded like the café facade's, pointing to it.
- **Provenance check.** Before the owner's answer, the favicon's 33×42 figure
  was compared with the Psyduck sheets the game serves (Idle, Walk, Pose,
  Shoot and Hurt for form 0000, plus Nod, Pain and Wake for 0001, fetched
  from the CDN on 2026-11-25). It matches none of them: the best placement
  leaves ~58% of pixels different, and those frames are 24×40, smaller than
  the figure. That agrees with the owner's recollection.

## Verification

- `pnpm run lint`: pass (0 errors). `pnpm run typecheck`: pass.
- `pnpm run test:dir src/app/shared/lib/credits` (the notices specs,
  including `notice-packages.spec.ts`, which reads the favicon paths): 45 passed.
- `pnpm run test:dir scripts`: 105 pass, 1 fail, which predates this change:
  `package-dir.spec.ts` flags four `capture-*.cjs` scripts not touched here,
  and fails the same way with this change stashed.
- `bash scripts/generate-favicons.sh` reruns clean. The 16, 48 and 180 rims
  were checked pixel by pixel, and every size was looked at enlarged.
- No e2e spec reads the favicon. No e2e run.
- After the credit correction (the image is the owner's AI-made picture, not
  SpriteCollab art): `generate:credits` rerun, the notices specs pass again
  (45), and `pnpm run lint` (spelling included) and `pnpm run typecheck` pass.

## Notes for the next agent

- `docs/asset-attribution.md` still lists the favicon under "Not generated"
  ("a sprite crop"). The owner now recalls an AI image tool, so that line is
  out of date. It was left alone because the correction was scoped to the
  notices, `NOTICE`, the favicon README and this note.
