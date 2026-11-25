# 3D camp chunk: headroom under the 175 KB ceiling

The operator's urgent ticket of 2026-11-25: free at least 2 KB from the
3D camp's lazy chunk so tonight's landings (#1873's shrub layout, #4865's
placed fires, #4858's atmosphere) fit under `CAMP_3D.maxGzipBytes`
(175 KB, 179,200 B). Nothing in `camp-3d-props.ts` or
`camp-3d-scene.spec.ts` was touched, as the operator asked.

## Measured

Both figures come from each chunk spec's own bundle script, run on `main`
(557e619b0) in a temporary worktree and on this branch:

| chunk | `main` | branch | change | cap | headroom |
|---|---|---|---|---|---|
| camp (`camp-3d-chunk.spec.ts`) | 178,982 B | 176,037 B | −2,945 B | 179,200 B (175 KB) | 3,163 B |
| room (`home-3d-chunk.spec.ts`) | 176,126 B | 174,067 B | −2,059 B | 176,128 B (172 KB) | 2,061 B |

The camp's cap stays at 175 KB, and the spec's two-way rounding still
holds (176,037 B is above the 170 KB step).

## What changed

- **The hover outline left the camp chunk.** `ObjectOutline` and its
  hull and ring shaders moved from `shared/lib/three/object-outline.ts`
  into a new file, `object-outline-rings.ts`. `object-outline.ts` keeps
  only the marks (`isOutlineMesh`, `OUTLINE_MESH`, `OUTLINE_NORMAL`, the
  options type). The split is needed because esbuild puts a whole FILE in
  one chunk. I checked this with a real code-split build: while
  `camp-3d-props.ts` imported `isOutlineMesh` from the old file, the class
  sat in a chunk the camp view loads statically, even though the spec's
  tree-shaken measure no longer counted it.
- **The camp builds the outline from the yard editor's chunk.**
  `camp-3d-editor.ts` re-exports `ObjectOutline`, and
  `Camp3dScene.outlineLayer` builds it the first time something is ringed.
  The camp already asks for that chunk right after its first drawn frame.
- **The dig target, the watering and the emote particles went the same
  way** (`Camp3dDigOutline`, `Camp3dWater`, `EmoteParticles`, about
  0.8 KB). `Camp3dScene.walkEffectsLayer` builds them as soon as the chunk
  is here, so they stand from then on, as they did from the constructor
  before.
- **The room's outline is lazy too.** `Home3dSceneOptions.loadOutline`
  (the view passes `import('…/object-outline-rings')`) is asked for once,
  at the room's first draw. A failed load is asked again at the next new
  hover, not once per frame. A scene built without the loader (every
  scene spec) rings nothing and never starts a real `import()`.
- **Specs.** Both chunk specs now check that `object-outline-rings.ts` is
  absent. The camp spec also checks for `camp-3d-effects.ts` and
  `home-3d-emote-particles.ts`, and for two of the ring shader's own words
  in the output. The room spec treats the outline import as a chunk of its
  own, the same as the probe and `material-grade`. Budget comments:
  `CAMP_3D.maxGzipBytes` and `HOME_3D.maxGzipBytes`.

## Next heaviest code the first frame never runs (camp chunk)

Estimated by leaving the module out of the spec's measure:

- `home-3d-editor-surface.ts` (Decorate's cursor, highlight and name-chip
  rules): ~0.9 KB. The view's own signals read it in step, so moving it
  is not a cheap win.
- `home-3d-input.ts` (the pointer verbs): ~0.9 KB. The first pointer move
  needs it, and the view calls it in step.
- `camp-3d-light-column.ts` (the Spring's light column): ~0.4 KB. Every
  exit's shaft builds on it, so the first frame does need it.

The garden (~1.8 KB) and the furniture lights (~1.7 KB) are bigger, but a
camp that has beds or lamps draws them on its first frame.

## Behavior (decided)

- **The outline and the effects ride the editor's chunk, not chunks of
  their own.** The camp asks for the editor's chunk right after its first
  drawn frame, long before a walk can reach a prompt, so the first ring
  shows with no pop. The scene spec I may not edit also hands that chunk
  in already loaded, so its outline and effect tests run unchanged. A
  chunk of their own would have needed a loader that this spec cannot
  override.
- **A ring or effect asked for before the chunk lands waits for it.** In
  that window (the first few hundred ms, or longer on a cold, slow link)
  the walk-up chip still shows, and focus is never only the ring. An emote
  that started in that window plays out what is left of it. A failed load
  is asked again the next time something wants a ring or an effect.

## Verification

- `pnpm run lint`: passed (exit 0).
- `pnpm run typecheck`: passed.
- `pnpm run test:dir src/app/features/home/view-3d src/app/shared/lib/three`:
  112 files, 2,320 tests, all green after the room spec fix.
- `pnpm run test` (full suite, once): 1,672 files passed, exit 0.
- `pnpm exec eslint --no-cache` over `shared/lib/three`, `features/home/view-3d`
  and both config files (exported types in `shared/` changed): clean.
- No e2e spec was added or changed.
