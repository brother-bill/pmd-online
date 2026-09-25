# NEXT-STEPS — Phaser 4 upgrade (doc 47 P4-2…P4-6), fleet job #1313

Delete this file before opening the PR.

## Environment (not in git)

- `node_modules/phaser` is a REAL DIRECTORY holding phaser 4.2.1 from the npm
  tarball (`npm pack phaser@4.2.1`), with `node_modules/phaser/node_modules/eventemitter3`
  symlinked to `/workspace/node_modules/.pnpm/eventemitter3@5.0.4/...`. The shared
  pnpm store was NOT touched; the lockfile is the operator's (ticket P4-6).
- `../pmd-online-v3` is a `git worktree` of origin/main on phaser 3.90.0 (for the
  bundle delta / A-B). Remove it before finishing: `git worktree remove ../pmd-online-v3 --force`.
- The e2e build must be rebuilt (`pnpm run e2e:build`) after any src change
  before Playwright or the parity capture; serve with
  `npx http-server ../../dist/apps/pmd-online-e2e/browser -p 4201 --silent --proxy 'http://localhost:4201?'`.

## Done

1. **P4-2 (the gate) — PASSED, committed.** `renderer.render` wrap in
   `device-pixel-canvas.ts`; world text `vertexRoundMode = 'fullAuto'` plus a
   corner-snapping Transformer (`canvas-text.ts`, v3's corner-shift so a label
   off its raster zoom keeps its size); `world-text-probe` reads the Transformer
   quad. `ui-scale-probe.spec.ts` R22: DPR 1/1.25/1.5/2 all 1.0000 texel/device px,
   offset 0 (negative control with `safeAuto` fails at DPR 1, offset 0.333).
2. First P4-1 capture (`/tmp/p4v4`, before the corner-snapper and darkness fix):
   square-z4 0.002 % / 0.001 %; square-z2@dpr1 OVER (grid 0.4943 — fixed by the
   corner-snapper, NOT yet re-captured); dungeon-fog-dark 40 % (darkness RT —
   fixed, not re-captured); title/main-menu differ because the painting pick
   (`Math.random` in preloader) shifted: Phaser 4 draws a different number of
   `Math.random` (UUIDs) at boot — harness artifact, not a render change.
3. P4-4 partly: accessory atlas → `textures.createCanvas`; title shine →
   `enableFilters().filters.internal.addMask(face)` (shine still NOT visible at
   frame 77 on v4 either — investigate); darkness layer `rt.render()` after each
   eraser move + at end (buffered draws hold objects BY REFERENCE); type fixes.
4. P4-3 partly: `camera-jitter-model.ts` re-derived for v4 (`roundSprites` option,
   header rewritten); `measure:camera-jitter` has a "Phaser 4 roundPixels, no
   grid" row: 0/0 reversals steady, 7 vs screen-pixel grid's 14 at ±10 % clock.

## Left

- **P4-3:** `camera-pixel-grid.ts` is WRONG on v4 as written: v4's
  `Camera#preRender` bakes scroll into `camera.matrix`, so snapping `scrollX`
  after `base()` does not move this frame's render. Either retire the grid
  (model says v4 native is better) or re-translate `matrix`/`matrixCombined`
  after the snap. Update its spec + `camera-jitter-model.spec.ts`. The speech
  bubble's `snapBubbleAnchor` floors because v3 floored sprite x
  (MultiPipeline.batchSprite:375) — v4 does NOT floor sprites, so the bubble
  should pass through (see speech-bubble.ts header item 4).
- **P4-4:** weather TileSprite (`displayTexture` is null in WebGL on v4) +
  test-api reads (`test-api.service.ts` ~163-175, ~2757-2813); dungeon-rain@dpr2
  was 17 % over; `setTintFill` (none found in src). Look at café (1 %),
  north-walk (0.16 %, expected: no scroll floor), lakeside@dpr1 (0.28 %) diffs.
- **P4-5:** `src/testing/phaser*.ts` to v4 shape (TintModes, filters,
  vertexRoundMode); retire `patchPhaserGamepadPlugin` if upstream fixed it,
  keeping its spec as a guard on the real prototype.
- **P4-6:** full `pnpm run test` (4 goldens), `tsc` ×2 (both clean now), eslint,
  `validate:story-keys`; Playwright: ui-scale-probe, fishing-3d, restaurant,
  dungeon-run, landing-round-trip; re-capture P4-1 and diff; PR body table.
- Bundle (production build, measured): initial total 59.01 kB both; Phaser chunk
  delta not yet tabulated — `/tmp/p4-dist-v3` vs `/tmp/p4-dist-v4` (doc 47 §4.2
  `p4-sizes.mjs`).
