# Camp 3D chunk back under its 175 KB cap: the yard editor's layer is its own chunk

`camp-3d-chunk.spec.ts` failed on `main` at bdc10e5a7: "expected 179206 to be
less than or equal to 179200". `CAMP_3D.maxGzipBytes` is already the spec's
hard 175 KB cap. The camp's 3D lazy chunk now measures **174,082 B** gzip,
**5,118 B under the cap**. The cap is unchanged and no feature was removed.

## Which merge grew it

Nothing big did. Each first-parent commit on `main` since 2026-11-21 12:00 was
measured with the spec's own bundle script (esbuild, the same plugin, gzip
level 9). The chunk was already at 178,976 B at the start of that window, and
it crept along the cap after that. These are the steps over 100 B:

| commit | gzip B | step | what |
|---|---|---|---|
| 56b8295dc | 178,976 | | start of the window |
| 6ec115f30 (#1669) | 179,091 | +115 | yard editor: a click lands on the ghost's cell |
| 7014a3cc6 | 178,552 | -539 | paid back |
| c55af85ba | 178,328 | -245 | |
| 9b496f315 (#1696) | 179,085 | **+757** | the piece in hand stands as its model (`home-3d-cursor.ts`, `camp-3d-editor.ts`, `camp-3d-props.ts`) |
| fe728a3ef (#1701) | 179,190 | +105 | yard sizes: the 3D camp's flat yard grows to 15×15 |
| 9df9b7747 (#1734) | 179,196 | +11 | the road home's shade |
| 7b285c4cc (#1745) | 179,206 | +10 | **over the cap by 6 B** (bdc10e5a7 measures the same) |
| 804ad5bd2 (#1750) | 179,188 | -18 | back under by 12 B, with no headroom |

Of the candidates in the brief, #1701 (yard sizes, +105 B) and #1734 (+11 B)
added to it. #1712 (Done bar) and #1727 (watered sparkle in 3D) did not: 0 B
and -1 B. The zone lamps and particles (#1735, #1746, #1747) are not in the
chunk at all: the camp does not import them, and all three measure 0 B. The
6 B that broke the cap came from #1745's 10 B on top of all of that.

## What moved

The yard editor's layer is `camp-3d-editor.ts`, which carries the room's
`Home3dCursor` and `Home3dOccluders` (see-through). The walk never draws it,
and only Decorate (or the docked editor's door) uses it. It is now a dynamic
import from `Camp3dScene`, the same pattern as the post chain:

- `Camp3dScene.loadEditor()` is the seam (`import('./camp-3d-editor')`), and
  `editorChunk` holds the module once it lands. The scene imports the editor's
  types only.
- The camp asks for the chunk **after its first drawn frame**, so Decorate
  usually finds it already there. It also asks at the editor's first call if
  that comes sooner: the docked editor calls `setCursor` before `start`.
- A cursor or highlight asked for before the chunk lands is kept
  (`editorAsked`). When the chunk lands it is applied, and the camera fits the
  yard. Until then every pick (`pick`, `pickFree`, `pickPiece`,
  `cellToClient`, `yardToCanvas`) is null, as it already was with no yard.
- A failed load leaves the camp drawing straight, and the next ask tries
  again. A chunk that lands after `dispose` builds nothing.

What left the measured chunk (16.5 KB raw): `camp-3d-editor.ts`,
`home-3d-cursor.ts` and `home-3d-see-through.ts`. `home-3d-pick.ts` and
`home-3d-layout.ts` stay, because the props use them.

## Specs

- `camp-3d-chunk.spec.ts` now also fails if `camp-3d-editor.ts`,
  `home-3d-cursor.ts` or `home-3d-see-through.ts` comes back into the chunk.
  Its header says why.
- `camp-3d-scene.spec.ts`'s headless scene hands in the editor chunk already
  loaded (`editorChunk`), so the existing editor specs stay synchronous. Two
  new specs cover the lazy path:
  - nothing is fetched before the first frame, and exactly one fetch after it;
  - what was asked meanwhile is applied when the chunk lands;
  - a failed load is retried on the next ask;
  - a chunk that lands after `dispose` builds nothing.
- `CAMP_3D.maxGzipBytes`'s comment records 174,082 B.

## Behavior (decided)

- The cap stays at 175 KB, as the spec requires: the measure is 2 B above the
  170 KB step. **A change that shrinks this chunk by 3 B or more turns the
  spec's "stale 5 KB step" check red** until `CAMP_3D.maxGzipBytes` is
  lowered to `170 * 1024`. That is the spec's both-ways rule working, not a
  regression, but it is close.
- The editor chunk is prefetched on every camp visit, a visitor's too, after
  first paint. The scene cannot tell an owner from a visitor, and a few KB
  after first paint costs less than a cursor that turns up late after
  Decorate.

## For job #6688 (denser grass, #4614)

The chunk has **5,118 B gzip** left under the 175 KB cap. The grass can use
that, and it also moves the measure away from the 170 KB step's edge.

## Verification

- `pnpm run lint`: exit 0. The warnings it prints are older ones, in style
  files this change does not touch.
- typecheck: all five projects pass (`tsc --noEmit --incremental`). The
  script's 4 GiB heap ran out on this cold worktree (exit 134), so the same
  five commands were run with `NODE_OPTIONS=--max-old-space-size=6144`.
- `pnpm run test`: 1,616 files, 28,483 passed, 17 skipped.
- Playwright was not run, because a fleet job cannot run it. A production
  `ng build` was not run either. The split uses the same dynamic-import
  pattern the post chain already ships with.
