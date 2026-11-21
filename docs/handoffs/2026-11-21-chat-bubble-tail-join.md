# pmd-online: the chat bubble's tail joins the frame as one outline (2026-11-21)

Owner, 2026-11-21: "the chat bubbles have the old arrow issue where the edge
of the top arrow line is appearing and the arrow doesn't flow with the
container that well because of that."

## What was wrong, and what did NOT regress

The brief assumed the 2026-10-04 fix (#581, `0f308341c`, "draw bubble and
tail as one pixel silhouette") had regressed. It had not. `git log -L` on
`drawBubbleSilhouette` shows two commits only: #581, and #646 (`a086642a2`),
which put the silhouette on a grid of `unit` world px for phones and slid the
box sideways. Neither brought back a stroke across the tail. Nothing else
draws a chat tail:

- every overhead bubble in the game (chat, Quick Chat, emote glyphs and
  portraits, NPC chatter, camp residents, café customers, the Colosseum
  crowd, the dungeon) goes through `createSpeechBubble`. `emote-stage.ts`
  and `overhead-stack.ts` draw nothing of their own;
- the nine-slice `frame` branch (doc 31 §7, the one place left that still
  draws a triangle and two lines) has no caller: no scene passes `frame`;
- the 3D views (camp, home room) show chat as a DOM `.chat-chip` with no
  tail at all, so they have no join to fix.

The render path was checked as well. Phaser 4.2.1's `FillRect` passes the
rect's corners through the matrix with no rounding, the game runs
`pixelArt: true` (so `antialiasGL` is off) and no camera has filters. An
emulation of the GPU's pixel-center rule at 3, 3.75, 4.5, 6 and 2 device px
per world px, with the container at a fractional world position, reproduced
the world silhouette exactly. So the mouth was open at every scale.

What the owner saw is the join itself. The four-neighbor rule opened the
box's bottom row as wide as the tail's top row (6 frame px), so the tail's
first two wall pixels sat INSIDE the opening, under fill, one row below the
border's cut ends. Those two pixels read as the ends of a line across the top
of the arrow (`shipped-join-crop.png`, from the café capture of 2026-11-14),
and the walls touched the border only at a corner.

## The change

`speech-bubble.ts`, `drawBubbleSilhouette`: the box's bottom row now opens
only over the tail's own fill (4 frame px, the `mouth` term). The border runs
on to the pixel above each wall and turns straight down into it, and the
fill runs from the box into the tail with no pixel of the tail's outline
facing it from below. One line of logic plus its comment. Box, padding, tail
size, extent, anchors and every metric are unchanged.

## Before and after

`docs/archive/pr-media/chat-bubble-tail-join/`:

- `join-before-after.png`: top row before, bottom row after, at 1x, 1.25x,
  1.5x and 2x DPR over the districts' zoom 3, and a 390×844 phone (zoom 4,
  frame unit 2, 2 device px per world px). Emulated from the bubble's own rect
  commands by the pixel-center rule, with a fractional anchor, magnified 4×.
  A fleet job cannot launch a browser (`config/fleet-e2e-guard.mjs`), so
  these are not browser screenshots.
- `shipped-join-crop.png`: the join as it shipped, cropped from a real
  browser capture (`cafe-doneness/day1-tickets-and-bubbles.png`).

## Regression specs (`speech-bubble.spec.ts`, the last describe)

Both read the Graphics commands the bubble actually issues, for zooms 1, 3, 4
and 5 (one line and three lines), a phone (unit 2 or more), a box slid as far
as it goes both ways, and a portrait reaction:

1. **The mouth.** The box's bottom row's light columns equal the tail's top
   row's light columns (no dark border over the tail's fill, no light pixel
   over a wall), the border pixel sits directly above each wall, the border
   is unbroken from each rounded corner to the mouth, no light pixel is
   exposed, and the tip is centered on the anchor. With the `mouth` term set
   to 0 (the shipped join) this fails: "the mouth: expected [-3..2] to deeply
   equal [-2..1]".
2. **Every DPR.** At 3 and 4 zoom times render scales 1, 1.25, 1.5 and 2, and
   the phone, with the container off the grid, every device pixel in the
   band around the join shows exactly the world pixel under its center:
   no doubled line, gap or seam, whichever rectangle is drawn last.

No e2e test was added. The brief offered one, but a fleet job cannot run
Playwright, and spec 2 asserts the same pixel fact from the commands the
renderer is handed. `__pmdTestApi.chatBubbles()` is unchanged. A mouth
readout there would only repeat the constants the spec already checks.

## Behavior (decided)

- **The join turns at a right angle.** The brief asks for one continuous
  outline with no gap at the two joins. Read literally, the border meets
  each wall along an edge, not at a corner. The tail now leaves the box with
  a small square shoulder each side, where before it stepped diagonally
  from the border's end (compare the two rows of `join-before-after.png`).
  If the owner prefers the diagonal start, the alternative that still hides
  the line ends is a tail one frame px wider (halves 4, 3, 2, 1), which
  makes it taller as well. That changes `extent()` and every anchor above it,
  so it was not done here.
- **The nine-slice branch is left as it is.** It is unreachable until the
  MenuBorder art is uploaded, and its tail cannot be drawn correctly without
  knowing that art's border thickness.

## Verification

- `pnpm run test:dir src/app/shared/lib/canvas-text/`: 6 files, 217 tests
  passed.
- `pnpm run test` (full): 1566 files passed, exit 0. `pnpm run lint`,
  `pnpm run typecheck` and `pnpm run lint:spelling`: clean.
- e2e not run (fleet job).
