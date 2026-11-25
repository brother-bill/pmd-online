# Asset docs: the asset tools as built, and the community build

Replaces ticket #4762, whose command names came from a plan that was never
built (`pmd-assets serve` and the like). The asset pipeline now lives in a
separate repository, pmd-asset-tools (not public yet, named and not
linked). The command facts came from the ticket; that repository cannot be
read from this checkout.

## What changed

- `docs/asset-pipeline.md`: rewritten top half. Setup is `upstream.py
  fetch` / `status` / `bump <name> <commit>`; then the two paths, the
  community pack (`uv run --locked pipeline/bin/community-pack`) and the
  operator's staging (`ingest.sh`, `serve-staging.sh`, `diff-cdn.sh`); a
  table of the six environment variables; the category map without script
  file names; an upstream update step by step. Every `~/pokemon-assets` and
  `~/singularity` path is gone, and so are the source-repo `git pull` steps
  and the Cloudflare purge directions. Publishing is named as the operator's
  private step and not described (the Explorers of Sky section's publishing
  checklist was cut to that too).
- `docs/sprite-asset-authoring.md`: the prerequisites are the asset-tools
  commands. The `cd ~/pokemon-assets` / `--help` block, the
  `~/pokemon-assets/...` rows and the export path are gone. The worked
  example now publishes through the operator instead of a described upload,
  and its gate is `pnpm run lint` / `typecheck` / `test`. Two stale facts
  corrected: `chair_wood` is already a `prop` row, and `emit:objects-manifest`
  honors `ASSET_BASE_URL`.
- `docs/asset-cdn.md`: the `?assets=` section uses `serve-staging.sh` on
  :8788 for both staging and a community pack, and states the gate as the
  code has it (`resolveAssetBase`: the dev server, or `?dev` / `?debug` in
  any other build, community included). The intro no longer names a home
  path, and the purge bullet points at the new runbook section.
- `docs/community-build.md` (new): from a clone to play on a pack you built
  yourself, a table of what such a build lacks and why, and what the e2e
  spec does and does not prove.
- `scripts/README.md`: the local-folder example serves a pack with
  `serve-staging.sh` instead of the unbuilt `pmd-assets serve`. A new
  section lists the pmd-asset-tools commands by name.
- `docs/README.md`: an index row for `community-build.md`.

## Behavior (decided)

- No script in this app's `scripts/` moved out (git history shows none
  deleted for the pipeline), so "rows for scripts that moved" became one
  section listing the pmd-asset-tools commands that the old docs described
  as operator scripts.
- The community walk-through puts the pack into `assets-local/` and builds,
  because that is what `angular.json`'s `community` configuration copies.
  Serving the pack on :8788 with `?dev&assets=` is the second way, to try a
  new pack without rebuilding.
- The doc says plainly that a clone of pmd-online alone does not build yet
  (its `package.json` calls `../../scripts/` and it compiles the monorepo's
  `@singularity/*` libraries), rather than promising a standalone build.
- `asset-cdn.md`'s topology, CORS and debugging sections still name the
  storage product and the zone. They predate this ticket, are not about
  publishing, and were outside the section the ticket asked for, so they
  were left as they are.

## Not verified

- What the game draws when the town square, zone or district paintings, the
  café art, the generated `objects/` and `item/` art or the non-wordmark
  `feature/ui/` images are missing. The table says "Not verified" for each.
  `community-build.spec.ts` serves the CDN's files at `/assets-local`, so
  no test plays a pack built from the upstreams alone.
- Whether pmd-asset-tools carries any of the project's own art (the PixelLab
  objects and icons) into a community pack. The doc assumes it does not,
  since that art is in neither upstream.
- The default category list of `community-pack` with no arguments, the name
  of the pipeline's usage audit (the old docs called it `audit-usage.py`),
  where `ingest.sh objects` reads custom object art from, and whether the
  older art-cleanup helpers (cropper, pixelizer, prompt templates) are in
  pmd-asset-tools. The docs point at pmd-asset-tools' README for each.

## Checks

From `apps/pmd-online/`: `pnpm run lint` (exit 0), `pnpm run
lint:spelling` (clean, rerun after this note), the public-tree guard
`src/private-infra.spec.ts` (2 passed), and a link check that resolves every
relative link and anchor in the six edited Markdown files (0 bad; the check
reported both planted bad links in a probe file). No code changed, so no
typecheck or unit run.
