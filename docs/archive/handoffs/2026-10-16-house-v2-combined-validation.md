# House_Normal_V2: combined validation and visual handoff (2026-10-16)

**Status: INCOMPLETE.** The capture harness is ready and the final-tree
validation is recorded below. The Luminous Spring captures have NOT been
taken, and the operator's bucket receipts are not in the repository. Do
not close #2015/#2450 on this document alone. This worker was not allowed
to run Playwright or a browser, so every image row below is empty. Nothing
here stands in for a screenshot.

The code under test is #978 (contract and authored night), #980 (3D
facade), #981 (plot and 2D yard pane) and #982/#983, which touch the same
plot scene. See `house-visual-authored-night.md` for what each one does.

## Art acceptance

- **Owner acceptance:** `docs/art/house-redraw-2015/accepted/acceptance.json`,
  `"status": "OWNER_ACCEPTED_2026-10-15"`. The owner adopted the
  recommended 15-state authored-night set (`review-authored-night.html`)
  for #2015/#2450. It was committed in #971 (`89068a64e`).
- **Geometry:** both sheets are 448×336. The rows are `closed / ajar / open`
  and the columns are 4 night-flicker phases, in 112×112 cells.
  `house-visual.spec.ts` pins this against the committed files.

### Exactly the art added

The art itself was added by #971. This handoff adds none.

| file (`docs/art/house-redraw-2015/accepted/`) | sha256 |
|---|---|
| `House_Normal_V2.None.png` | `51437ee0a3b721bafe7ea75ec159ffac65d229f90907d43222eb2fb531d9fabb` |
| `House_Normal_V2.None.json` | `651058d7be3607f9f3664c9d394bc1619ed76373bda017119038dff5d2c7af12` |
| `House_Normal_V2.Night.png` | `789c8eb5967653fd75851b19bb5c7139bcc24297bd9138a03a125906117088b7` |
| `House_Normal_V2.Night.json` | `b402d0502246c1385e52bb6de5206818e5b1245c3e491a5a7b53f1d65719a007` |
| `acceptance.json` | `9fa7db4c91afbbcc750ee9a0e256a6edf979d9201dc88c6428b082ed21d773cb` |
| `provenance-and-cell-proof.json` | `0754c6aea69b5dc0d361042bbdb74c1db15e3e9b3045a19f94addde726daaff9` |

2026-10-17: `provenance-and-cell-proof.json` had its 25 absolute home paths rewritten to `~/` before the
history scrub; nothing else changed. New SHA-256: `c873b4d64edc5c5480737c4ee9684535dba062b5f01ea6b27fd32d3b52605fc9`.

On the CDN: the four keys `objects/House_Normal_V2.None.{png,json}` and
`objects/House_Normal_V2.Night.{png,json}`, plus the two `objects/manifest.json`
entries in `acceptance.json` › `manifestEntries`. Nothing else.

## Publication

- **Receipts: ABSENT.** The upload is the operator's step.
  `acceptance.json` still says `"publication": "pending operator upload"`.
  The operator's upload receipts (bucket, keys, object versions/etags,
  who, when) belong here, and the child stays open until they are.
- **Read-back (observation, not a receipt).** On 2026-10-16 at 06:20 UTC,
  anonymous GETs against `https://assets.tahatime.com` returned this:

  | object | HTTP | sha256 of body | matches accepted |
  |---|---|---|---|
  | `objects/House_Normal_V2.None.png` | 200 | `51437ee0…fabb` | yes |
  | `objects/House_Normal_V2.None.json` | 200 | `651058d7…af12` | yes |
  | `objects/House_Normal_V2.Night.png` | 200 | `789c8eb5…88b7` (etag `ef3c2b81c953d10e97b41d24e8277be0`, Last-Modified 01:50:59 GMT) | yes |
  | `objects/House_Normal_V2.Night.json` | 200 | `b402d050…a007` | yes |
  | `objects/manifest.json` | 200 | `c6f267db7d3dfeafe3bab95c2884568345e0d651cdfc5fb399fece43a9277a1a` (etag `2dcd80a8526b3aab68da1851cb85b8cb`, Last-Modified 01:51:02 GMT) | — |

  Both V2 manifest entries are field-for-field identical to
  `acceptance.json`'s, and `House_Normal.None` is still listed beside them.
  So the CDN appears to carry the accepted bytes. Whoever reconciles the
  receipts should check them against this read-back.
  `validate:content` (below) also passed its object-sheet registry check
  (401 object sheets, image and atlas each) against the live CDN.

## Capture harness: `scripts/capture-house-v2.cjs`

It follows `capture-home-yard.cjs` (the 2026-10-07 yard handoff): a node
script against a BUILT e2e app, not a Playwright spec.

**Run it in the authorized validation environment, twice:**

```bash
# from libs/pmd-shared/pmd-capture once in a fresh checkout: pnpm run build
# BEFORE: the reference build, the tree just before #978 (legacy painting)
# pmd-online is a submodule: build it inside a SECOND monorepo checkout/worktree
# (it needs the workspace's node_modules and libs), with the submodule detached there
git -C <other checkout>/apps/pmd-online checkout --detach a62ba3d6a8443b0217ff41a138a6c83882ef5f73
(cd <other checkout>/apps/pmd-online && pnpm run e2e:build)
npx http-server <other checkout>/dist/apps/pmd-online-e2e/browser -p 4374 --silent --proxy 'http://localhost:4374?' &
node scripts/capture-house-v2.cjs http://localhost:4374 docs/handoffs/house-v2/before \
    --build-commit a62ba3d6a8443b0217ff41a138a6c83882ef5f73 --expect legacy

# AFTER: the final combined tree (this branch's commit)
pnpm run e2e:build
npx http-server ../../dist/apps/pmd-online-e2e/browser -p 4375 --silent --proxy 'http://localhost:4375?' &
node scripts/capture-house-v2.cjs http://localhost:4375 docs/handoffs/house-v2/after \
    --build-commit "$(git rev-parse HEAD)" --expect v2
```

The script itself always runs from the final tree. Every hook it calls
(`setHomeTier`, `pickTerrain`, `openPlot`, `openPlotHouse`, `homeEditor`,
`homeInteract().swallowed`, `home3dOverlay`, `home3d.state().camera`,
`sceneSprites`, `__pmdLighting.setHour`) and the `e` interact binding also
exist at `a62ba3d6a`. I checked that with `git show`, not by running it.

**What it holds fixed:**

| | |
|---|---|
| reference build | `a62ba3d6a8443b0217ff41a138a6c83882ef5f73` (#976, parent of #978) |
| final build | the commit this handoff lands in (`--build-commit`); the provenance also hashes the served `index.html` and every script bundle, and reads `/version.json` |
| viewport | 1280×960, `deviceScaleFactor` 1, `reducedMotion: 'no-preference'` (the provenance records the media query the page actually sees) |
| browser | Playwright 1.60.0 chromium, `--use-angle=swiftshader` (version recorded) |
| time override | `__pmdLighting.setHour(12)` and `setHour(23)`, New York civil hour (`TownLightingService`, dev/`debugHooks` only) |
| save | a fresh, non-persistent context: `bootToHub` with the default starter (Docile Charmander), `setHomeTier(1)`, `pickTerrain('spring')`, the 2026-10-07 pieces (pot 1,1 / sign 4,4 / hedge 1,3 in the yard; chair_wood 2,2 in the cabin) |
| isolation | `/api/**` answered 404 inside the context. Writes go through `__pmdTestApi` only. No source hook, shared test setup, guard or production state is touched |
| house tier | 1 (cabin, `house` → `House_Normal_V2.None`, legacy `House_Normal.None`) |
| 3D camera | the view's opening camera. It is opened afresh for each hour and never moved; `home3d.state().camera` is recorded for both and compared (`verdict.cameraUnchanged`) |

**What it writes** (prefix `before-` / `after-`, plus `-preview` under
`--art accepted`):

- `plot-noon.png`, `plot-night.png`: the outdoor plot, the walker on the
  porch (where coming out of the house puts it, so both builds frame the
  same), DOM hidden.
- `2d-yard-noon.png`, `2d-yard-night.png`: the editor's yard pane.
- `3d-yard-noon.png`, `3d-yard-night.png`: the 3D dialog.
- `door-return-{noon,night}-open.png` / `-shut.png`: the plot revealed with
  the door staged open, then after the swing shut.
- `flicker-night-col{0..3}.png`: the house's on-screen rect at 23:00, taken
  once the census shows each closed-row column.
- `night-phases-contact-sheet.png`, at native resolution (468×468: 4 px
  gutters, 50% gray under transparent texels). Rows 1–3 are the accepted
  night sheet's 12 cells, straight from the committed PNG. Row 4 is the
  four in-game 23:00 crops, resampled to 112². The resample factor is
  `verdict.contactSheetNative`. When it is not an integer, row 4 is
  indicative only.
- `provenance.json`: everything above, plus the sha256 of every PNG written,
  the accepted hashes, the CDN read-back of the four keys and the manifest
  entries, the fixture's placement verdicts, `plotBase()`, page errors, and
  four frame-by-frame door traces (in/out at noon and 23:00) and a 4 s
  flicker trace. These come from a rAF recorder in the page, so a 240 ms
  swing is seen frame by frame.

**Verdicts it computes (`provenance.verdict`):** `drewV2` (the plot drew the
day and night V2 textures), `doorRows` per trace (expected `[0,1,2]` going
in, `[2,1,0]` coming out, for V2; empty for legacy), `flickerColumnsSeen`
(expected `[0,1,2,3]`), `nightTwinsMatch` (the night sprite was on the
day's row and column in every sampled frame), `cameraUnchanged`, and
`pageErrors`. `--expect v2` exits 2 if the plot did not draw the pair, so a
legacy set can never pass as "after".

**Not run here.** I checked the script with `node --check`. I ran its
offline half (contact-sheet composition, hashing, trace compression) on a
dummy crop outside the repo. The browser half has never run. Expect the
first run in the validation environment to need fixes. Fix them in the
script, not in the app or its test hooks.

`--art accepted` serves the committed sheets and manifest entries inside the
context. It is a pre-publication preview only, and it is labeled so in
every file name and in the provenance. The CDN now answers with the
accepted bytes (above), so the real "after" run uses the default `--art cdn`.

## Visual evidence: PENDING

Existing forest screenshots (2026-10-07) show the style precedent. They do
not stand in for this comparison.

| view (Luminous Spring, tier 1) | before 12:00 | after 12:00 | before 23:00 | after 23:00 |
|---|---|---|---|---|
| outdoor plot | — | — | — | — |
| 2D yard pane | — | — | — | — |
| 3D yard (opening camera) | — | — | — | — |

| evidence | status |
|---|---|
| door entry trace, noon / 23:00 | not captured |
| door return reveal (open) + shut, noon / 23:00 | not captured |
| flicker trace + per-column crops, 23:00 | not captured |
| native-resolution night contact sheet | not captured |
| provenance.json (before / after) | not produced |
| deployment browser checks | not run (validation environment / CI) |

## Final-tree validation (2026-10-16)

**Tree:** pmd-online `4793a72f2c33e6c519e5ba8b7c91d0303ff6b613` (main,
including #971, #976–#983), plus this handoff's commit. This handoff's
commit adds only `scripts/capture-house-v2.cjs` and this document. The
script is `.cjs` under `scripts/`, which `eslint.config.mjs` ignores and no
tsconfig includes, so no check below reads either file. I ran every check
on the working tree with both files already in place. Fleet box: 4-CPU
cgroup, 8 GiB cgroup memory limit.

Libraries were built first: `turbo run build` for `@singularity/contracts`,
`pmd-contracts` and `pmd-capture`. The worktree's `dist/` was missing and
`check:libraries` refused to run.

| order | command | result |
|---|---|---|
| 1 | `NODE_OPTIONS=--max-old-space-size=6144 pnpm run typecheck` (incremental): `tsconfig.app.json`, `tsconfig.spec.json`, `tsconfig.editor.json`, **`e2e/tsconfig.json`**, `scripts/tsconfig.json`, plus the three library-freshness checks | exit 0, 3m01s |
| 2 | `pnpm exec eslint . --no-cache` + `node --test eslint-rules/*.test.mjs` (UNCACHED: the combined tree changed shared exported types in `house-registry.ts`, `house-visual.ts`, `lighting.types.ts`) | exit 0, 0 problems; rule tests 25/25, 1m39s |
| 3 | `pnpm run test` (full Angular unit suite, `ng test`, 3 workers, limited by cpu) | exit 0: **971 files, 14,937 tests passed**, 81s |
| 4 | `pnpm run validate:content` (dungeon registry, item assets, story keys, market items, evolution edges) | exit 0: 104 dungeons; 214 item textures and 250 furniture props on the CDN; sheet registries complete (109 icon, 401 object, 25 bg, 15 beam); 4724 story keys (0 warnings); 667 trade rules; 483 evolution edges |
| 5 | `pnpm run validate:story-keys` | exit 0: 4724 keys, 0 warnings |

Fallback and lifecycle specs inside run 3 were also run by name for a
count: `pnpm run test:dir` on `house-visual.spec.ts`,
`house-visual-controller.spec.ts`, `home-3d-house.spec.ts`,
`town-lighting-authored-night.spec.ts`, `plot-lighting.spec.ts`,
`starter-home.config.spec.ts` and `home-3d-overlay.service.spec.ts` gave
7 files, 115 tests, all passed. They cover legacy fallback, a day-only
night failure, a missing cell, a door swing settling on
shutdown/destroy/dispose, reduced motion, and dropping a 3D load after
dispose.

`combat-replay.golden.spec.ts` is inside run 3 and green.

**Not run:** the e2e suite (`cd e2e && npx playwright test`) and every
browser capture. This worker was not allowed to. They belong to the final
validation environment/CI.

**Invalidation.** These results stop holding after any change to `src/`,
`e2e/`, `public/i18n/`, `eslint-rules/`, the lockfile, a tsconfig, or a
library under `libs/` this app consumes. Edits to this document or to
`scripts/capture-house-v2.cjs` leave them valid. If one of those other
changes lands, re-run 1→5 once, at the next combined boundary, not per
child.

## Release

- **Deployment hold retained.** Nothing here deploys, publishes or edits
  shared CDN metadata. No deploy or manifest write follows from this
  handoff. Normal release gates stay on.
- The e2e specs still `skipWithoutAssets('objects/House_Normal.None.png')`.
  That stays correct: the legacy key is still in the manifest.

## To close this child

1. The operator attaches the bucket publication receipts under
   "Publication" and sets `acceptance.json`'s `publication` (a docs-only
   edit, which does not invalidate the validation above).
2. The validation environment runs the harness for `before` and `after`,
   commits the PNGs and both `provenance.json` files under
   `docs/handoffs/house-v2/`, fills the tables above from them, and checks
   the verdicts: `drewV2` true (after) and false (before), door rows
   `[0,1,2]` / `[2,1,0]`, flicker columns `[0,1,2,3]`, `nightTwinsMatch`,
   `cameraUnchanged`, no page errors.
3. The e2e suite and the deployment browser checks run green on the same
   commit.
