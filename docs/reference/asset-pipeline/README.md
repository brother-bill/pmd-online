# Asset-pipeline changes kept in this repo

The asset pipeline lives outside this repository, at `~/pokemon-assets/pipeline/`
on the operator's machine (`docs/asset-pipeline.md`). The approved provenance
stamp normalization is installed there; this directory preserves the helper
and its installation procedure.

## `repo_relative.py`: the CDN stamp without the operator's home path

The 2026-10-13 scan found an absolute operator path in the served stamp.
The operator installed the `ingest.sh` staging filter and corrected
`assets.tahatime.com/meta/versions.lock.json`; a read-only check on 2026-10-14
confirmed `"root": "."`. The local pipeline baseline remains unchanged.
The game's own copy (`public/asset-attribution/versions.lock.json`) has
written `root` as `"."` since 2026-10-12, through `scripts/assets/repo-relative.ts`.
`repo_relative.py` is that function ported to Python. It is applied to the
staging copy that gets uploaded, so subsequent ingests preserve the normalized
public root. This installation and the live correction are complete.

Fed the live stamp of 2026-10-13, it writes output byte-identical to the
committed `public/asset-attribution/versions.lock.json`. The tests run with
`python3 -m unittest discover -s docs/reference/asset-pipeline` and need no
dependencies.

### Completed installation (operator reference)

1. Copy `repo_relative.py` to `~/pokemon-assets/pipeline/bin/`.
2. In `pipeline/bin/ingest.sh`, replace the provenance-stamp copy under
   `# Stamp provenance into staging (uploaded to CDN under meta/)` with:

   ```bash
   python3 "$PIPELINE/bin/repo_relative.py" \
       < "$PIPELINE/versions.lock.json" > "$STAGING/meta/versions.lock.json"
   ```

   This is the real publication point: `snapshot.py` writes the local
   baseline; `ingest.sh` copies that baseline into the upload staging tree.
   Only the **staging** copy changes. `pipeline/versions.lock.json`, the
   local baseline that runbook step 0 copies into `pipeline/reports/`, keeps
   its absolute `root`, because pipeline scripts may resolve paths through it.
3. Check the result before uploading:
   `grep -n '"root"' pipeline/staging/meta/versions.lock.json` should print `"root": "."`.

A raised `ValueError: Absolute path outside the stamp root at $.…` means a
new field in the stamp carries a path from outside the checkout. Fix that
field. Do not loosen the check.

### Historical one-off live correction (completed)

The served stamp has been corrected. This recipe remains as operator
reference for a future approved maintenance window:

```bash
cd ~/pokemon-assets
python3 pipeline/bin/repo_relative.py < pipeline/versions.lock.json > /tmp/versions.lock.json
# upload /tmp/versions.lock.json to the bucket as meta/versions.lock.json,
# then purge that URL from the zone's cache
```

Production bucket writes remain subject to the owner's deployment/publication
hold. No repeat write is part of this completed correction.

## Source font wiring

The real generated credits and wiki source citation now use Pixel Operator.
The authoritative generated source is
`src/app/shared/lib/credits/credits.generated.ts`; ownership lanes must name
that path, not `src/app/shared/config/credits.generated.ts`.
Regenerate credits with `pnpm run generate:credits` whenever notices change;
`pnpm run validate:credits` checks that the rendered data matches its sources.
No external pipeline write is needed for this font wiring.
