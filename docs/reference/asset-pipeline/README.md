# Asset-pipeline changes kept in this repo

The asset pipeline lives outside this repository, at `~/pokemon-assets/pipeline/`
on the operator's machine (`docs/asset-pipeline.md`). A fix for it is kept
here until the operator copies it across, like `../restaurant-art/pipeline/*.patch`.

## `repo_relative.py`: the CDN stamp without the operator's home path

`assets.tahatime.com/meta/versions.lock.json` serves `"root"` as the absolute
path of the operator's pipeline checkout, and that path names a home folder.
The game's own copy (`public/asset-attribution/versions.lock.json`) has
written `root` as `"."` since 2026-10-12, through `scripts/assets/repo-relative.ts`.
`repo_relative.py` is that function ported to Python. It is applied to the
copy that gets uploaded, so the next upload drops the path.

Fed the live stamp of 2026-10-13, it writes output byte-identical to the
committed `public/asset-attribution/versions.lock.json`. The tests run with
`python3 -m unittest discover -s docs/reference/asset-pipeline` and need no
dependencies.

### Installing it (operator)

1. Copy `repo_relative.py` to `~/pokemon-assets/pipeline/bin/`.
2. In `pipeline/bin/snapshot.py`, find the write of
   `staging/meta/versions.lock.json` and pass the stamp through the function
   first:

   ```python
   from repo_relative import repo_relative_stamp, dumps
   # …
   (STAGING / "meta" / "versions.lock.json").write_text(dumps(repo_relative_stamp(stamp)))
   ```

   Only the **staging** copy changes. `pipeline/versions.lock.json`, the
   local baseline that runbook step 0 copies into `pipeline/reports/`, keeps
   its absolute `root`, because pipeline scripts on that machine may resolve
   paths through it. This change was written without access to `snapshot.py`,
   so check that no other code reads `root` from the staged copy.
3. Check the result before uploading:
   `grep -n '"root"' pipeline/staging/meta/versions.lock.json` should print `"root": "."`.

A raised `ValueError: Absolute path outside the stamp root at $.…` means a
new field in the stamp carries a path from outside the checkout. Fix that
field. Do not loosen the check.

### Fixing the live file without waiting for an upload

The served stamp can be corrected now, without regenerating any assets:

```bash
cd ~/pokemon-assets
python3 pipeline/bin/repo_relative.py < pipeline/versions.lock.json > /tmp/versions.lock.json
# upload /tmp/versions.lock.json to the bucket as meta/versions.lock.json,
# then purge that URL from the zone's cache
```

This is a write to the production bucket, so it happens only on the owner's go-ahead.

## Source font wiring prepared under the recovery lease

`credits-generated.patch` is the generator's exact output for the final
Pixel Operator notices, preserving current main's newer provenance.
`wiki-font-reference.patch` updates the wiki's source citation. Both pass
`git apply --check` from the app root. The worker's lease incorrectly names
`shared/config/credits.generated.ts` instead of the actual
`shared/lib/credits/credits.generated.ts`, and does not include the wiki.
Apply these in a lane owning those files before combined validation:

```bash
git apply docs/reference/asset-pipeline/credits-generated.patch
git apply docs/reference/asset-pipeline/wiki-font-reference.patch
pnpm run validate:credits
```

No external pipeline/live write is needed for these two local source patches.
If notices change in the combined batch, regenerate credits instead of
applying stale output.
