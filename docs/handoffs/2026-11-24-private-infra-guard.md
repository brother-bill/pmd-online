# Handoff: no bucket names, profiles or upload commands in the public tree

## What landed

- **A unit guard, `src/private-infra.spec.ts`.** It reads every text file
  in the app (an fs walk that skips `node_modules`, `dist`, `.git` and the
  local-only trees `.gitignore` keeps out: caches, test reports, a box's
  asset copies) and fails, naming file and line, on an object-store URL,
  the CLI profile, the bucket name, a secret-manager reference, R2's S3 API
  host, the account variable, or the asset pipeline's upload, bucket-diff
  and credential scripts. A second test holds the pattern to a list of
  leaks it must catch and look-alikes it must pass (`ingest.sh`,
  `diff-cdn.sh`, the CDN's https URL). The spec itself is the one file not
  read, since it names every pattern.
- **Every publishing command became one line**: "Publishing is the
  operator's step, in the private asset-publishing runbook." In
  `docs/asset-pipeline.md` (step 4, and the bucket-listing diff in step 3,
  which needs the bucket's credentials), docs 30 and 42, the themed-house
  README, the Ampharos desk handoff, `scripts/gate-thumbs.ts`,
  `scripts/square_v5_atlas.py`, and the title capture and title film
  READMEs (five command blocks). What each block published, and under
  which CDN prefix, is kept in words.
- **`docs/art/themed-house-2474/upload.sh` is deleted.**
- **`derive-model-tiers` has no `upload` subcommand.** `parseArgs`,
  `uploadCommand`, `UploadArgs` and the `--live` flag are gone with their
  spec cases; `upload` and `--live` are now refused with the usage.
  Deriving into the default staging folder is unchanged. Doc 67's
  `models:tiers` bullet and the comments in `model-registry.ts` and
  `model-tiers.ts` no longer mention the subcommand.

## Behavior (decided)

- The brief expected 22 files; the guard found 12 on this branch, all
  inside the app, so nothing outside the brief's scope needed touching.
- The runbook is named in words only, with no path to another repository.
- Bare mentions of the pipeline's upload script in design docs 31, 42
  §9a and 43 (no path, no bucket) are history and pass the guard; they are
  left as they are.
- The archived handoff that quoted the profile name now says "CLI-profile
  mentions" instead.

## Verified

From `apps/pmd-online`: `pnpm run lint`, `pnpm run typecheck`,
`pnpm run test:dir src/private-infra.spec.ts` (also red on a planted
probe file, then green once it was removed),
`pnpm run test:dir scripts/derive-model-tiers.spec.ts`,
`pnpm run lint:spelling` and `pnpm run test`.
