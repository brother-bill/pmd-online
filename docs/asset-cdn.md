# Game Asset CDN (`assets.tahatime.com`)

All PMD-Online runtime assets — tilesets, sprites, portraits, particles, item
textures, menu art, audio — are served to players from a **Cloudflare R2
bucket** exposed through the custom domain `assets.tahatime.com`. The
production build loads from it (`assetBaseUrl` in
`src/environments/environment.prod.ts`), and it is the only build whose page
asks the CDN itself.

**The e2e build reads the CDN's files on its own origin** (2026-12-04, the
prerequisite for the CDN's origin guard in epic 77): `assetBaseUrl` is
`/assets-local`, as in the dev and community builds. A browser sends an
`Origin` header on every cross-origin `fetch` and XHR (Phaser loads
everything by XHR), and a page on `http://localhost:4201` is not
pmd-online.com, so the guard would refuse it. The suite's disk mirror
(`e2e/helpers/asset-mirror.ts`) answers `/assets-local/<key>` with the CDN's
`<key>`, fetched by Node with the page's `Origin`, `Referer` and cookies
dropped. `pnpm run e2e:serve` answers whatever the mirror does not (a live
test, `PMD_E2E_ASSETS=live`, a browser with no mirror, a capture script) the
same way, server-side (`scripts/lib/asset-proxy.mjs`). A page request to the
CDN host fails its test.

**The dev build does not** (owner, 2026-12-03; it did from 2026-07-05). It
loads from `/assets-local` on the dev server's own origin, which
`pnpm dev` (`scripts/dev.mjs`) serves from a folder on the machine:
`assets-local/` in this app (gitignored) or `PMD_ASSETS_DIR`. The folder is a
copy of the bucket, laid out the same way; contributors get one from the
maintainers (README.md, "Assets"). The community build reads the same path
([community-build.md](community-build.md)). Nobody running the repository
loads from the CDN unless they ask to with `?assets=` (below), and that is
being phased out: the CDN is meant for pmd-online.com alone.

The asset tree is produced outside this app by the asset tools,
**pmd-asset-tools** (a separate repository, not public yet), from the public
SpriteCollab and PMDODump repositories: [asset-pipeline.md](asset-pipeline.md).
The old `apps/pmd-online/local-assets/` setup (a dev-nginx location and a
docker bind mount) is retired; `assets-local/` is a different, current folder.

Attribution sidecars ship with the client under `/asset-attribution/` and are
linked from `/wiki#credits`. The [inventory and publishing procedure](asset-attribution.md)
also places a copy under the CDN's `meta/attribution/` during the operator's
asset upload. It records pinned artist credits and explicitly unresolved
audio/UI contributors; do not replace those records with links to upstream
`master` or assume a source-repo code license covers the art.

## Topology

```
browser ── https://assets.tahatime.com/…      (custom domain, prod path)
              │   the custom domain's zone (Cloudflare rules on that ZONE apply!)
              ▼
        R2 bucket                    ←── CORS policy lives HERE
              ▲
browser ── the bucket's public dev URL      (bypasses the zone —
                                             rate-limited, debug only)
```

- The custom domain belongs to the parent site's Cloudflare zone, so that
  zone's Transform Rules / Workers / Snippets run in front of the bucket —
  even though this "is" pmd-online infrastructure. When headers look wrong on
  `assets.tahatime.com` but right on the bucket's public dev URL, a
  zone-level rule is interfering.
- `pnpm validate:content` (CI gate) HEAD-checks the CDN: all 104 registry
  tilesets, every boss sprite, all item textures, and — since doc 30 §3 —
  the sheet registries: `icon/`, `objects/` and `beam/`'s `manifest.json`
  plus every image and atlas JSON those manifests list. Those three are
  fetched rather than scanned from source: they are read as data at runtime,
  so the manifest's own entries are the work list.

## Caching

singularity-infra's `terraform/assets-cdn.tf` sets the edge cache and the
`Cache-Control` header for `assets.tahatime.com`. The source of truth is the
README section "assets.tahatime.com: the edge cache" in singularity-infra's
`terraform/`. If this table disagrees with it, the README wins.

| Keys | Edge | Browser (`Cache-Control`) |
|---|---|---|
| Hash- or date-named: `feature/hub-world/square-v5/atlas/square-v5-atlas-<hash>.png`, `video/title-intro-<date>.*`, `video/title-screen-<date>.*` | 1 year | `public, max-age=31536000, immutable` |
| Everything else, overwritten in place (`sprites/`, `portraits/`, `tilesets/`, `sound/`, `feature/`, `video/`'s fixed-name keys, `meta/`, …). Square v5's hashed contract and index (`square-v5.<hash>.json`, `atlas/square-v5-atlas.<hash>.json`) and its `manifest.json` are in this row too; see below for why they need no purge | 30 days | `public, max-age=3600, stale-while-revalidate=86400, stale-if-error=86400` |
| A `404` | about 60 s | none |
| Any other 4xx | not kept, revalidated on every request | none |

- **Replacing an existing key needs a purge** of the replaced URLs: the
  tahatime.com zone → Caching → Purge → Custom Purge by URL. Without one the
  edge serves the old bytes for up to 30 days. The operator's publishing
  step names each replaced object that still serves the old copy, and
  [the asset pipeline](asset-pipeline.md#an-upstream-update-step-by-step-operator)
  says the same. After a purge a
  browser keeps the old copy for up to an hour, then shows it once more
  while it revalidates.
- **A new key needs no purge**, but one requested before it was uploaded
  can answer `404` for up to about a minute, while the edge keeps that miss.
  Purge its URL (as above) to show it at once. A HEAD request (`curl -I`)
  skips the cache, so it never sees a kept `404`.
- **Never overwrite a hash- or date-named key.** No purge reaches a
  browser's year-long `immutable` copy. A prefix goes on the immutable list
  (`local.assets_cdn.immutable_paths`) only when every key under it gets a
  new name whenever its bytes change.
- To check a key, run `curl -sI <url>` twice. The second answer should say
  `cf-cache-status: HIT` and carry the `cache-control` from the table above.

### Square v5: hashed names, no purge (#7222)

The edge keeps one cached copy of a URL **per `Origin` header**, plus one for
no `Origin` (the bucket answers `Vary: Origin`). A purge of the bare URL
missed the copy the game is served, so the guild stairway's re-export of
`square-v5.json` and `atlas/square-v5-atlas.json` stayed invisible for a day
(2026-12-18/19). The owner's fix (2026-12-19, option A): these two files are
never overwritten again.

- **Published under content-hashed names.** `scripts/square_v5_atlas.py
  <export> --stage <staging>/feature/hub-world/square-v5` stages the export
  with the contract as `square-v5.<fnv>.json` (its fingerprint, the one the
  index's `meta.contract` carries) and the index as
  `atlas/square-v5-atlas.<fnv>.json`, and leaves the fixed names out. The
  base painting and the atlas png were already hash-named.
- **`manifest.json` names the current pair**, and it is the one key there
  that is overwritten. The game (`square-v5-manifest.ts`) asks for it with
  `?v=<minute>`, a query that changes every `BALANCE.squareV5ManifestFreshMs`,
  so no edge copy (whatever its `Origin`) and no browser copy is read for
  longer. An upload is live in the game within a minute, with no purge.
- **`cdn.upload` knows the shape** (`apps/fleet-runner/scripts/ops/
  cdn-upload.sh` in the superproject): the manifest goes up after every file
  it names, is replaced without `replace=true`, and never goes on a purge
  list; a hash-named key under `feature/hub-world/square-v5/` is never
  replaced, even with `replace=true`.
- **Old files stay.** `cdn.upload` never deletes, so a client holding the
  previous manifest (for up to a minute) still finds what it names. Deleting
  hashed files older than a week is safe and optional; nothing depends on it.
- **The fixed names are frozen** at their last upload. A build from before the
  manifest reads them, and so does any reader with no manifest to go by
  (`?square-v5-base=` reads a local export folder by the fixed names). Node
  scripts resolve the live pair with `scripts/lib/square-v5-live.mjs`.

**Which other folders should follow.** Every key that is overwritten in place
and read by the game has the same failure, and a purge of it has to reach
each `Origin`'s copy. In order of how often they are replaced:

1. `sprites/<id>/manifest.json` and the sheet PNG + atlas JSON pairs under
   `sprites/<id>/` (an upstream update replaces dozens at once; the
   Fezandipiti and Oricorio incidents, #1413 and job #8847).
2. `portraits/<id>/` (the same SpriteCollab updates).
3. The sheet registries `icon/`, `objects/` and `beam/`: their
   `manifest.json` and the sheets it lists.
4. The rest of `feature/hub-world/square-v5/`: `masks/`, `anims/` and the
   per-sheet PNGs the atlas replaces, read only when the atlas is stale. They
   are fixed names the contract gives, so hashing them is an exporter change.
5. `tilesets/<name>/dungeon-atlas.{png,json}`, replaced rarely.

The same pattern fits each: hashed names for what changes, one small pointer
read with a minute query, a pointer rule in `cdn-upload.sh`.


## Pointing the game somewhere else (`?assets=`)

The asset tools build the tree outside this app, so there is a window where
a sheet exists only on the machine that built it. The override closes it:
the game can be pointed at a local server and judged before anything is
published. The server is the asset tools' `serve-staging.sh`, on port 8788.
From a pmd-asset-tools checkout:

```bash
# Operator: the staged tree
pipeline/bin/ingest.sh icon objects beam    # pipeline/staging/ gets PNG + JSON + manifest
pipeline/bin/serve-staging.sh               # http://localhost:8788, CORS *

# Anyone: a community pack (community-build.md)
uv run --locked pipeline/bin/community-pack
PMD_STAGING_DIR=out/community-pack pipeline/bin/serve-staging.sh   # http://localhost:8788
```

Then, with the dev server running here (`pnpm run dev`), open the URL
below. The same parameter borrows the live CDN on a machine with no asset
folder, `?assets=https://assets.tahatime.com`, for as long as the CDN still
answers other origins. That borrow is the browser asking the CDN from
localhost, with an `Origin` header, so it ends when the origin guard lands
(epic 77); the asset folder (`assets-local/` or `PMD_ASSETS_DIR`) is the
path that keeps working. A staging server is unaffected: the override
replaces the whole base, so nothing falls back to the CDN.

```text
http://localhost:4201/?assets=http://localhost:8788
```

- `?assets=<base>` persists to **localStorage `pmd-asset-base`** and is read
  once at boot by `AssetService`
  ([`asset.service.ts`](../src/app/core/services/asset.service.ts),
  `resolveAssetBase`), the one URL joiner, so nothing escapes it.
  Persisting is the point: a reload, and the scene transitions that follow
  one, keep pointing at the local server.
- `?assets=` (empty value) clears it. So does the "Clear and reload" button the
  Dev tools hub (F3) shows in its header whenever an override is in force.
  It is stated there precisely *because* it survives the URL, and judging
  the wrong assets for an afternoon is the failure mode.
- **The dev server, or the developer flag, only.** Any other build (the
  production, e2e and community builds alike) honors the override only when
  the page is opened with `?dev` (or its alias `?debug`):
  `http://localhost:4201/?dev&assets=http://localhost:8788`. Without the
  flag it ignores the parameter *and* any stored value, checked before the
  storage read: the key can outlive the session that set it, on an origin a
  real player later visits, and a stale `localhost:8788` would mean a game
  with no art at all. `asset.service.spec.ts` pins that.
- The override changes the whole asset base, with no per-file fallback to
  the CDN, so the served folder must hold everything the scenes you visit
  load, not only the files you are judging.
- `serve-staging.sh` sends `Access-Control-Allow-Origin: *`, the same
  wildcard the bucket policy uses and for the same reason (below), so no
  per-origin setup is needed for the local server either.
- The scripts in this app that read the asset tree (audits, generators)
  take the same server through `ASSET_BASE_URL`, not through `?assets=`:
  [scripts/README.md](../scripts/README.md#pointing-scripts-at-a-local-asset-folder).

## CORS — how it works

CORS is handled **only** by the R2 bucket policy:
Cloudflare dashboard → R2 → the asset bucket → Settings → **CORS Policy**.

Policy (2026-07-05): Allowed Origins **`*`**, methods `GET`,`HEAD`, headers `*`.

**Why the wildcard, not an origin list:** the custom domain sits behind
Cloudflare's edge cache, and that cache does **not** vary by request `Origin`
(it ignores R2's `Vary: Origin`). With an origin list, R2 echoes the caller's
origin — so whichever origin fills the cache first gets its ACAO baked into
the cached object, and every *other* origin then receives the wrong header
until the cache expires. We hit exactly this: dev kept receiving
`ACAO: https://pmd-online.com` from objects cached by prod traffic. A literal
`*` is origin-independent, hence cache-safe — and correct for public,
credential-less game assets. **New dev/preview origins need no config at all.**

If per-origin CORS is ever truly required, the cache must stop being shared:
either a Cache Rule bypassing cache on `assets.tahatime.com` (loses the CDN
benefit) or Enterprise vary-by-origin. Don't put an origin list on this
bucket while the cache is on.

**After any CORS change: purge the zone cache** (the custom domain's zone →
Caching → Purge Everything), or stale objects keep serving the old headers for their
full TTL.

### Do NOT "fix" CORS with a Transform Rule

`access-control-allow-origin` accepts **one origin or `*`, never a list** —
a static header can't serve several origins, and browsers hard-fail on
comma-joined values. A forgotten zone-level Transform Rule that set a static
`access-control-allow-origin` on the asset host shadowed the bucket policy
for months:
it fired on every response (even ones with no `Origin` request header, which
no real CORS implementation does) and broke every non-apex origin — dev AND
`www.pmd-online.com` in prod. It was removed on 2026-07-05. If it (or a
Worker route / Snippet on `assets.tahatime.com/*`) ever reappears, delete it;
the bucket policy is the single source of truth.

## Files nothing asks for any more

`scripts/assets/unused-assets.json` lists the files on the host, and a few in
this repository, that lost their last user, each with its size and what used
it last. `pnpm run test` fails when a change leaves a model, an object sheet or
a map unused and unlisted, and when a listed file is used again.
`pnpm run audit:asset-refs` compares the list with the live manifests, and
`-- --write` updates it. Nothing deletes a file: that needs the owner's yes,
and the old homes' art waits for one in
[audit/unused-home-art.md](audit/unused-home-art.md), which also has the steps.

## Debugging checklist ("assets don't load")

```bash
# 1. Is the object there at all? (404 vs 200 — no CORS involved)
curl -s -o /dev/null -w "%{http_code}\n" -I https://assets.tahatime.com/particle/manifest.json

# 2. What does CORS say for YOUR origin?
curl -s -D- -o /dev/null -H "Origin: https://your-dev-origin.example" \
  https://assets.tahatime.com/particle/manifest.json | grep -i access-control
# Expect: access-control-allow-origin: * (the bucket's wildcard policy).
# An echoed/fixed origin or missing ACAO = stale cache or zone rule interference.

# 3. Same request against the bucket's public dev URL — bypasses the zone AND cache.
#    Right here + wrong on the custom domain = zone rule/Worker OR stale cache.
#    Disambiguate with the custom domain's cf-cache-status header:
#    HIT + missing/wrong ACAO = stale cache → purge; DYNAMIC/MISS = zone rule.
```

Notes:
- Phaser loads via XHR, so plain `<img>`-style "it renders in a new tab"
  proves nothing about CORS.
- `net::ERR_FAILED 200 (OK)` in the console means the object EXISTS (200) but
  CORS blocked the read — it's never a missing-file symptom.
- The canvas e2e suites (`dungeon-run`, `quiz`, the square's shared page) probe the CDN
  through `AssetService` and self-skip when unreachable; if they suddenly all
  skip, run the checklist above.
