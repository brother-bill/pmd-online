# The square's flower beds: the pale fringe, and beds on the fence — 2026-10-13

PR body for `fleet/job-2840`.

Owner, 2026-10-13: "why do the flowers in the hub world plaza look so much
worse than the animated ones in the north area? weird white line blur
artifacts at the edges of a lot of flowers. also the red flowers by purple
kecleon shop are placed over a fence and doesn't look right at all, could
also remove the yellow one too."

## The fringe: every dusk twin was sampled LINEAR

`lighting-textures.ts` installed every baked lighting texture with
`texture.setFilter(0)`, under a comment reading "FilterMode.NEAREST". In
Phaser 4.2.1, `FilterMode.LINEAR` is **0** and `NEAREST` is **1**. The game
runs `pixelArt: true`, so every other texture samples NEAREST. The dusk
twins were the exception, and they were bilinear.

At the 3x camera a bilinear twin has a soft edge about one screen pixel
wide. The square's night grade draws that twin over the day sprite with an
additive cross-fade, so the soft edge is ADDED to whatever lies beneath it.
The result is a pale rim round every bed while `duskMix > 0` (from about
17:00 until dawn). The same filter blurred the whole painting at night: its
own dusk twin went through the same path. The flowers were where it showed
most, because they are small, busy art on a flat ground. It is also the
"pale sprite fringe" that got Persian's two beds removed earlier.

- `TEXTURE_FILTER` (`lighting-textures.ts`) spells out both numbers.
  `install` now takes a filter:
  - **NEAREST** for the twins of pixel art (the dusk grade, window masks);
  - **LINEAR** for the soft glow and cast-shadow gradients, which is what
    they have always shipped with, so they look exactly as before.
- `lighting-textures.spec.ts` reads `phaser/src/textures/const.js` and holds
  both numbers to Phaser's own enum. It no longer pins `setFilter(0)`.

This was the cause. Placement was ruled out: every ambient prop already
sits on integer coordinates at scale 1, and the camera zoom is a whole 3.

## The square's beds now light like the north's

The north's beds come from the very same sheets (`mountMapDecorations`) and
register as `kind: 'actor'` (composed tint). The square's registered as
`'surface'`, so they took the painting's dusk grade: teal leaves and gray
petals at night. `createAmbientProps` now registers its props as actors too.
Side effect: six fewer dusk-twin bakes in the square (one per sheet). The
river and the painting stay surfaces.

## Beds moved or removed (`hub-ambient-props.ts`)

Each bed was audited against the painting (`feature/hub-world/5327.png`,
1:1 with world pixels), with its art's real footprint boxed.

| Bed | Was | Now | Why |
|---|---|---|---|
| Yellow `Flowers_Town_1`, south of the TM counter | (294,272) | removed | on the painted fence (owner) |
| Red `Flowers_Town_2`, south-east of the TM counter | (333,267) | removed | on the painted fence (owner) |
| `Flowers_Town_4`, Kangaskhan's storage | (354,484) | (372,488) | it covered the stall's right pillar beside her, i.e. sat on the counter; now on the paving to the counter's right |
| `Flowers_Town_3` → `Flowers_Town_5`, Chansey's register | (815,260) | (823,266) | it sat on the east house's doorstep, over the head of the path south from the door. The grass between that path and the tree is 17px wide, so the 24px bed became the 13px one |

The other five are on open ground and did not move: (240,245) grass west of
the stall, (245,208) the verge by the tree, (554,368) and (506,356) the
paving by the board, (120,368) the river bank. `square-night.spec.ts` now
asserts that all four cut spots stay empty. The "doesn't empty the square"
floor in `hub-ambient-props.spec.ts` went from 10 props to 9.

## Captures

Taken from the e2e build with `__pmdLighting.setHour` at 12, 17.5, 19.5 and
23 (left to right), using the camera at its own 3x zoom:

- `2026-10-13-square-flowers-before-3x.png`, top to bottom: the TM-counter
  beds on the fence, the bulletin-board bed, Kangaskhan's bed on her
  counter. From 17.5 on, note the soft pale rim and the blurred painting.
- `2026-10-13-square-flowers-after-3x.png`, top to bottom: the fence with
  both beds gone, the board bed, Kangaskhan's bed on the paving, Chansey's
  bed on the grass, and a Guild Grounds bed for comparison. Hard pixel
  edges at every hour, and the square's beds grade like the north's.
- `2026-10-13-square-flowers-edge-23h.png`: 8x close-ups at 23:00. Top,
  before: Kangaskhan's bed with its halo and the blurred counter. Bottom,
  after: the river-bank bed.

The 1x captures were not kept. At camera zoom 1 a texel maps to about one
screen pixel, so LINEAR and NEAREST barely differ there. Also, the
before-probe framed the wrong spot at that zoom.

## Verification

- `pnpm run lint`, `pnpm run typecheck`, `pnpm run test` (full unit suite).
- `animated-props.spec.ts` (e2e) was NOT run here, because fleet jobs refuse
  Playwright (`config/fleet-e2e-guard.mjs`) and CI runs it. It visits the
  plot house's bed, not the square, and asserts frames and texture keys.
  Nothing here changes those. The flower atlases, their animation and their
  texture keys are untouched.
