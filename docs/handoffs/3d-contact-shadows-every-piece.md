# 3D room and camp: a contact shadow under every standing piece

Fleet job 6985, parent #4819 (doc 79 §4 ranks 2 and 3, fix order 2). The
design record, the numbers and the captures are in
`docs/design/79-3d-look.md` §10 and `docs/review/3d-look/contact/`.

## What changed

- `shared/lib/three/contact-shadows.ts`: a second blob shape, `'footprint'`,
  for standing pieces (a superellipse whose dark core follows a square base);
  `contactBlobOver` (the quad is `reach` 1.4 times the drawn footprint, so
  the foot line sits in the blob's dark part); `contactFootprintOf` (a
  model's visible bounds as a footprint); `contactFootprintFlat` (a flat
  upright thing's footprint); `contactShadowAtFoot`. Config:
  `HOME_3D.contactShadow.footprint` and `flatDepthShare`, and
  `HOME_3D.shadowAlpha` 0.25 → 0.4. `modelShare` is gone.
- `home-3d-layout.ts`: every object row lays a footprint (placeholders too),
  a card's being its picture across and its footprint deep. A piece on a
  host's top lays one on the top (`Home3dContactShadow.y`). Floor and rug
  rows still lay none (#4720).
- `home3dModelBlob` returns the model's whole visible base and its holder's
  height, and no longer a 0.75 share.
- `Home3dRoom.layShadows`: every piece over its footprint, plus the yard
  shell's house (its model's bounds, or its facade's line) and slot sign.
  The editor's ghost (`Home3dCursor`) lays the same rule.
- `Camp3dProps.footprints` / `layBlobs`: the yard's pieces, the house, the
  road sign, Sudowoodo's stand and each pickup, by its model once one
  stands. They are laid again whenever any model lands or a placeholder
  stands back.
- **Paying for it**: both lazy chunks crossed their caps (the camp's 175 KB
  is a hard ceiling). Each view's whole `__pmdTestApi` probe moved into its
  probe chunk (`installCampProbe` in `camp-3d-probe.ts`, `installRoomProbe`
  in `home-3d-probe.ts`), loaded only where the test API is on. The room's
  `Home3dScene.actorClearance` and `modelSupports` went with it. Each probe
  declares the members it reads (`CampProbeView`, `RoomProbeView`) rather
  than importing the view's type, which would have made a type cycle.
  Result: room 176,126 → 176,122 B, camp 178,982 → 178,758 B. No cap was
  raised.
- `scripts/probe-3d-look.cjs`: `PROBE_BENCH` benches the camp too.
- `camp3d.walkerClearance()` answers at once again. It had been a promise
  since it moved behind the probe's dynamic import (job 6825), and
  `walker-wall-clearance.spec.ts` reads it synchronously inside a
  `waitForFunction` (`walkerClearance()?.house`), so its forest test never
  got past arrival. Found by running that spec here. It passes now.

## Behavior (decided)

- **Surface pieces get a blob on their host's top.** The ticket says "every
  standing piece". For a picture on a picture table it lies on the table's
  guessed top line (`surfaceTopFraction`), under the item's feet, a flat
  thing's depth deep.
- **Placeholder rows get one in 3D.** The 2D room leaves a placeholder's
  labeled rectangle without one (`castsShadow`), but in 3D it stands like
  any other piece. The 2D rule is unchanged.
- **The house, the road sign, the stall and the pickups count as standing
  pieces** in the camp, and the house and sign in the yard shell. A facade's
  footprint reaches back from its line.
- **Tuning**: reach 1.4, core 0.6, exponent 3, peak 0.4. The crate (a model
  filling its cell) grounds least, 2–3% (doc 79 §10). Raising reach or the
  peak would ground it more and darken round the chest and the house as
  much. I left it.
- **The probes appear once their chunk lands**, a moment after the view's
  first frame. Every e2e caller already polls `camp3d?.state()` /
  `home3d?.state()` first. The view specs wait for it
  (`vi.waitFor(() => expect(api['camp3d']).toBeDefined())`).

## Verified

From `apps/pmd-online/`:

- `pnpm run test:dir src/app/shared/lib/three`: 27 files passed.
- `pnpm run test:dir src/app/features/home/view-3d`: 85 files passed.
- `pnpm run lint`: 0 errors. Import cycles are back at the 111 ceiling.
- `pnpm run typecheck`: clean.
- `pnpm run test`: 1672 files, 31,476 tests passed, 17 skipped.
- Captures: `scripts/probe-3d-look.cjs` (`PROBE_PLAN=shipped`, camp and
  room, High and Low), before (`main` at fc3c7e09f) and after builds on this
  box. See doc 79 §10.
- Bench, Low and Medium, camp and room, before and after alternated twice
  on this box (`docs/review/3d-look/contact/bench.json`): room Low 44.5 →
  43.4 fps, Medium 26.9 → 26.3, draw calls unchanged (22, 25). The camp
  measured 5.7 → 6.8 at Low and 1.7 → 1.7 at Medium, lost in the host's
  load (about 14). No change measured beyond run-to-run swing. The room's
  Low stays above Auto's 38 fps (doc 67 §9.1). Medium was below it before
  and after under SwiftShader.
- e2e, the fleet's named-spec allowance, on
  `node ../../scripts/fleet-e2e-bundle.mjs pmd-online`:
  `tests/camp-3d-default.spec.ts` passed. `tests/walker-wall-clearance.spec.ts`
  failed its forest test on the synchronous `walkerClearance` read above,
  then passed 4/4 after the fix. Both read the lazy probes.
- `pnpm run lint:spelling` after this note.

## Not done / for a follow-up

- Medium, Ultra and the software row were not captured. There is no tier
  gate in the blob code; Ultra needs a GPU box.
- The environment: this checkout's superproject has
  `pmd-contracts` under `libs/pmd-shared/`, while the app's tsconfig paths
  point at `libs/pmd-contracts/src`. `test:dir` needed a local symlink to
  run, removed again before typecheck. That is environment, not this
  change.
