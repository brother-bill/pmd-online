# Game Asset CDN (`assets.tahatime.com`)

All PMD-Online runtime assets — tilesets, sprites, portraits, particles, item
textures, menu art, audio — are served from a **Cloudflare R2 bucket**
exposed through the custom domain `assets.tahatime.com`. **Both dev and prod load from this one CDN**
(`assetBaseUrl` in `src/environments/environment*.ts`), so dev always
exercises the exact serving path prod uses.

There is no local asset folder anymore. The old
`apps/pmd-online/local-assets/` setup is retired (its dev-nginx location and
docker bind mount are vestigial). Raw asset *sources* for regeneration live
outside the repo at `~/pokemon-assets` (SpriteCollab, PMDODump, generator
scripts).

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
| Everything else, overwritten in place (`sprites/`, `portraits/`, `tilesets/`, `sound/`, `feature/` including the square-v5 `square-v5-atlas.json` index, `video/`'s fixed-name keys, `meta/`, …) | 30 days | `public, max-age=3600, stale-while-revalidate=86400, stale-if-error=86400` |
| Any 4xx | not kept, revalidated on every request | none |

- **Replacing an existing key needs a purge** of the replaced URLs: the
  tahatime.com zone → Caching → Purge → Custom Purge by URL. Without one the
  edge serves the old bytes for up to 30 days. `cdn.upload` names each
  replaced object that still serves the old copy, and step 5 of
  [the asset pipeline](asset-pipeline.md) says the same. After a purge a
  browser keeps the old copy for up to an hour, then shows it once more
  while it revalidates.
- **A new key needs no purge**, because a miss is never cached.
- **Never overwrite a hash- or date-named key.** No purge reaches a
  browser's year-long `immutable` copy. A prefix goes on the immutable list
  (`local.assets_cdn.immutable_paths`) only when every key under it gets a
  new name whenever its bytes change.
- To check a key, run `curl -sI <url>` twice. The second answer should say
  `cf-cache-status: HIT` and carry the `cache-control` from the table above.

## Pointing the game somewhere else (`?assets=`)

Assets are generated outside the repo and uploaded by hand, so there is a
window where a sheet exists only on the generator's machine. The override
closes it — the game can be pointed at a staging server and judged before
anything is published:

```bash
cd ~/pokemon-assets
pipeline/bin/ingest.sh icon objects beam   # staging/ gets PNG + JSON + manifest
pipeline/bin/serve-staging.sh              # http://localhost:8788, CORS *
# then, in the game:
#   http://localhost:4201/?assets=http://localhost:8788
```

- `?assets=<base>` persists to **localStorage `pmd-asset-base`** and is read
  once at boot by `AssetService` — the one URL joiner, so nothing escapes it.
  Persisting is the point: a reload, and the scene transitions that follow
  one, keep pointing at the staging server.
- `?assets=` (empty value) clears it. So does the "clear & reload" link the
  F3 debug menu shows in its header whenever an override is in force — it is
  stated there precisely *because* it survives the URL, and judging the wrong
  assets for an afternoon is the failure mode.
- **Dev builds and `?debug` only.** A production build without `?debug`
  ignores the parameter *and* any stored value, checked before the storage
  read: the key can outlive the session that set it, on an origin a real
  player later visits, and a stale `localhost:8788` would mean a game with no
  art at all. `asset.service.spec.ts` pins that.
- `serve-staging.sh` sends `Access-Control-Allow-Origin: *`, the same
  wildcard the bucket policy uses and for the same reason (below), so no
  per-origin setup is needed for the staging server either.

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
