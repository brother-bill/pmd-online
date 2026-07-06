# Game Asset CDN (`assets.tahatime.com`)

All PMD-Online runtime assets — tilesets, sprites, portraits, particles, item
textures, menu art, audio — are served from a **Cloudflare R2 bucket**
(`pmd-online-images`, created 2025-05-10) exposed through the custom domain
`assets.tahatime.com`. **Both dev and prod load from this one CDN**
(`assetBaseUrl` in `src/environments/environment*.ts`), so dev always
exercises the exact serving path prod uses.

There is no local asset folder anymore. The old
`apps/pmd-online/local-assets/` setup is retired (its dev-nginx location and
docker bind mount are vestigial). Raw asset *sources* for regeneration live
outside the repo at `~/pokemon-assets` (SpriteCollab, PMDODump, generator
scripts).

## Topology

```
browser ── https://assets.tahatime.com/…      (custom domain, prod path)
              │   zone: tahatime.com (Cloudflare rules on that ZONE apply!)
              ▼
        R2 bucket pmd-online-images  ←── CORS policy lives HERE
              ▲
browser ── https://pub-97e6271….r2.dev/…      (public dev URL, bypasses the
                                               zone — rate-limited, debug only)
```

- The custom domain belongs to the **tahatime.com zone**, so tahatime.com
  Transform Rules / Workers / Snippets run in front of the bucket — even
  though this "is" pmd-online infrastructure. When headers look wrong on
  `assets.tahatime.com` but right on the `r2.dev` URL, a zone-level rule is
  interfering.
- `pnpm validate:content` (CI gate) HEAD-checks the CDN: all 104 registry
  tilesets, every boss sprite, all item textures.

## CORS — how it works

CORS is handled **only** by the R2 bucket policy:
Cloudflare dashboard → R2 → `pmd-online-images` → Settings → **CORS Policy**.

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

**After any CORS change: purge the zone cache** (tahatime.com zone → Caching
→ Purge Everything), or stale objects keep serving the old headers for their
full TTL.

### Do NOT "fix" CORS with a Transform Rule

`access-control-allow-origin` accepts **one origin or `*`, never a list** —
a static header can't serve several origins, and browsers hard-fail on
comma-joined values. A forgotten tahatime.com-zone Transform Rule
(`Set static: access-control-allow-origin = https://pmd-online.com` on
`http.host eq "assets.tahatime.com"`) shadowed the bucket policy for months:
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
curl -s -D- -o /dev/null -H "Origin: https://local1.pmd-online.com" \
  https://assets.tahatime.com/particle/manifest.json | grep -i access-control
# Expect: access-control-allow-origin echoing YOUR origin + vary: Origin.
# A DIFFERENT fixed origin (or a header with no Origin sent) = zone rule interference.

# 3. Same request against the r2.dev public URL — bypasses the zone AND cache.
#    Right here + wrong on the custom domain = zone rule/Worker OR stale cache.
#    Disambiguate with the custom domain's cf-cache-status header:
#    HIT + missing/wrong ACAO = stale cache → purge; DYNAMIC/MISS = zone rule.
```

Notes:
- Phaser loads via XHR, so plain `<img>`-style "it renders in a new tab"
  proves nothing about CORS.
- `net::ERR_FAILED 200 (OK)` in the console means the object EXISTS (200) but
  CORS blocked the read — it's never a missing-file symptom.
- The canvas e2e suites (`dungeon-run`, `quiz`, `status`) probe the CDN
  through `AssetService` and self-skip when unreachable; if they suddenly all
  skip, run the checklist above.
