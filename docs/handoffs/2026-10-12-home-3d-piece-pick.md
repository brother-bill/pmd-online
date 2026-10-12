# Click a piece's picture in the 3D editor, with a hover highlight (fleet job 2750)

PR description for the branch `fleet/job-2750`.

## The bug

`home3dPickCell` met only the floor plane and then the wall plane, and
`Home3dPicker` never raycast the pieces. A click on the upper part of a tall
card or box aimed at the floor cell BEHIND it (or at the wall row), so Enter
then lifted nothing, or the wrong piece. An empty-handed hover did nothing:
`previewAt` returns early when the hands are empty.

## What changed

- **`Home3dPicker.pickPiece`** (`home-3d-pick.ts`) raycasts the room's
  standing pieces first, then falls back. It intersects every visible card,
  turnaround and box mesh, takes the nearest hit whose picture is drawn there,
  and returns that placement's **anchor cell** (`PlacedItem.x/y`) plus its
  `instanceId`. A miss, a see-through texel, or a piece the room no longer
  holds falls back to today's `home3dPickCell` floor or wall cell, with
  `instanceId: null`. `pick` (floor or wall only) is unchanged, and
  `home3dPickCell` stays three-free.
- **Alpha-tested gaps: SAMPLED, not bounds.** `home3dOpaqueAt` reads the
  material map's alpha at the hit's uv, through the texture's matrix, against
  the material's own `alphaTest` (0.5). That is the cut the GPU makes, so a
  click through the gap between a chair's legs reaches the floor. The mask is
  read once per texture with `home3dBoxPixels`, the box atlas's own reader,
  which handles both image textures and DataTextures in either row order. It
  is cached in a WeakMap keyed on the texture. A piece with no map (its tint,
  after the art failed) is hit on its card or box bounds, and so is one whose
  pixels cannot be read (no 2D canvas, a tainted image).
- **`Home3dRoom.standingPieces()`** maps instance id to mesh for cards,
  turnarounds and boxes, and is rebuilt after each `sync`. Floor and wall
  decals are left out because the cell pick already lands on them. Meshes
  also carry `userData.instanceId` now.
- **Routing** (`home-3d-input.ts`). `home3dHover` and `home3dTap` take a
  `Home3dPointerPick` (`aim => Home3dPick | null`) instead of a cell:
  - With empty hands, a tap calls `pick('piece')` and then `setCursor` with
    the anchor (or the floor cell inside the room). A hover calls
    `pick('piece')` and only reports the pointed piece. It does not move the
    cursor and does not touch the store.
  - With a piece in hand, a tap calls `pick('floor')` and then `placeAt`. A
    hover calls `pick('floor')` and then `previewAt`, and points at nothing.
    The held piece lands on the floor cell under the pointer, whatever card
    stands in front of it.
  - A new `pointerleave` on the canvas (mouse or pen) clears the pointed
    piece (`Home3dPointerIntents.leave`).
- **Selection highlight** (`Home3dViewComponent.highlighted`). It shows the
  view-local `pointedPiece` signal, else `editor.itemUnderCursor()`, and is
  `null` with a piece in hand or in walk mode. `Home3dScene.setHighlight` →
  `Home3dRoom.setHighlight` multiplies that piece's material colour by
  `HOME_3D.highlight.brighten` (1.8 in linear light, about 1.3x on screen),
  on top of the yard's light tint. Because it is a multiply, the picture's
  gaps stay gaps and no draw call is added. The highlight survives a re-sync
  and a rebuilt shell. Any change to the room clears the pointed piece until
  the pointer moves again. The e2e probe's `state()` now reports
  `highlighted`.
- Doc 56 §"Editing in 3D" describes the piece pick and the highlight.

## Behaviour (decided)

- **The "selection highlight from the previous ticket" was not on `main`.**
  No piece highlight existed in this tree or on any branch here. So this
  branch builds a small one: the brightened picture described above. It also
  lights the piece under the keyboard cursor when the hands are empty, so the
  highlight means "what Lift / a click would take" for every input, not only
  the mouse. If the previous ticket lands with its own look, keep its visual
  and feed it `highlighted` (pointed ?? under-cursor). The merge should be
  mechanical: one `setHighlight(instanceId | null)` seam.
- **The look is a brightness lift, not an outline.** The cursor's two-tone
  outline is still the WCAG 1.4.11 / 2.4.11 indicator. The highlight is an
  extra cue on top of it. A near-white picture brightens only a little,
  because the colour saturates.
- **The anchor can be shared.** A tap on a table whose anchor cell also holds
  a vase aims at that anchor, and `itemAt` then answers the vase (surface
  layer first), as the 2D editor would. Lift still refuses a table that is
  carrying something.
- A camera move with no pointer move does not re-pick. The highlight follows
  the next pointer move.

## Verification

From `apps/pmd-online/`:

- `pnpm run lint` passes, and so does `pnpm exec eslint --no-cache` over the
  touched files.
- `pnpm run typecheck` passes.
- `pnpm run test:dir src/app/features/home-3d` runs while iterating.
  - The pick spec checks two things at all six stage stops: a ray through a
    tall card's top returns its anchor (and the floor-only pick does not),
    and a ray through the card's transparent gap falls to the floor cell
    while a leg beside it still hits the card.
  - It also covers a bottom-row-first DataTexture, the nearest of two cards,
    an undrawn or removed piece, and a no-map piece hit on its bounds.
  - Mutation check: forcing `home3dOpaqueAt` to `true` fails the 7 gap
    cases, and skipping every mesh fails 14.
- Input matrix, for mouse and touch: an empty-handed tap on the picture over
  the cell behind aims at the anchor, and Enter then lifts that piece. A tap
  where no picture is drawn aims at the floor. With a piece in hand, a hover
  previews and a tap places on the floor cell under the picture. An
  empty-handed hover points at the piece without moving the cursor, and the
  floor or a `pointerleave` points at nothing. A held piece points at
  nothing. A finger never hovers.
- View spec: the highlight follows pointed ?? under-cursor, a leave or a room
  change drops back to the cursor's piece, a piece in hand gives `null` and
  previews through `pick` (never `pickPiece`), and walk mode lights nothing.
- `ng test` over the feature folder passed: 11 files, 234 tests. It was run
  as `pnpm run test --include='src/app/features/home-3d/**/*.spec.ts'`. The
  bare `ng test …` in the ticket's gate dies on this box: the spec program's
  AOT compile runs out of Node's default heap, and the parallel TS worker
  surfaces that as `The expression evaluated to a falsy value: (compilation)`.
  The base commit fails the same way. The `test` script's
  `--max-old-space-size=4096` is what makes it pass.
- The full `pnpm run test` passed: 817 files, 12,168 tests. It was needed
  because `shared/config/home-3d.config.ts` changed.
- No Playwright (ticket).
