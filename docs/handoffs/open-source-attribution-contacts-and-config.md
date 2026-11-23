# Open-source prep: attribution contacts and two config items

Epic 74, tree audit actions 12 and 16 (the superproject's
`guidelines/platform/open-source/pmd-online-tree-audit.md`, §1.3, §4 and §7).

## What changed

- **Attribution contacts (action 12).** `scripts/generate-asset-attribution.ts`
  reads only the name and id columns of SpriteCollab's `credit_names.txt`.
  It no longer copies the third column (an email, a social handle or a
  profile link per contributor). Each artist record is `{ "name" }` now.
- `public/asset-attribution/spritecollab.json` had its 574 `contact` fields
  (two snapshots) stripped in place. I did not run a network re-capture,
  so `observedOn`, the hashes and every asset row are unchanged. The
  rewrite used the generator's own writer: re-serializing the old file gave
  it back byte for byte before the strip. The file went from 4,803,069 to
  4,777,750 bytes. No email address is left under `public/`, `src/`,
  `scripts/` or `docs/`.
- `pnpm run generate:credits` was re-run, and `credits.generated.ts` has no
  diff, so the credits screen is unchanged (it only ever read `name`).
- `scripts/assets/attribution.spec.ts`: a new test checks that every artist
  record holds only `name` and that the file has no `"contact"` key.
  `docs/asset-attribution.md` says why.
- **Dev host (action 16).** In `angular.json`, `serve.options.allowedHosts`
  was `local1.pmd-online.com` plus `localhost`. It is now
  `.pmd-online.com` plus `localhost`.
- **ngsw and CDN (action 16).** `src/ngsw-config.spec.ts` has a new test:
  every absolute URL in `ngsw-config.json` must have the origin of
  `environment.prod.ts`'s `assetBaseUrl`. The existing films test reads
  that value too instead of a hard-coded host. I tested the check by
  changing one ngsw URL's host, and it failed.

## Behavior (decided)

- **Dev host: removed, not moved behind a local override.** A leading dot
  is the dev server's subdomain wildcard. `@angular/build` maps it to
  `*.pmd-online.com`, and Vite accepts it as-is. So the owner's
  `localN.pmd-online.com` tunnels still pass the host check, with nothing
  to set up, and no developer's machine name is committed. The project's
  public domain was already in the tree (`environment.prod.ts`). An env
  var or a gitignored file would have broken the owner's
  `pnpm run dev` until they set it up, and nobody could be asked during
  this run.
- I stripped the committed file rather than regenerating it. A
  re-capture would also move `observedOn` and the snapshot data to
  today's CDN. That would mix a privacy fix with a content change and
  need a fresh `verify:spritecollab-bytes`.

## Verification

- `attribution.spec.ts` (node runner): 5/5. `src/ngsw-config.spec.ts`
  (`test:dir`): 10/10.
- `pnpm run lint` and `pnpm run typecheck` (all five projects) passed.
- `pnpm run test` passed: 29,176 tests, 17 skipped, exit 0.
- No e2e spec was touched, so none was run.
