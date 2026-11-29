# Story backdrops: the published set

The fifteen story paintings `STORY_BACKDROPS` names
(`src/app/features/story/scenes/story-backdrops.ts`), as the CDN serves them
or is to serve them.
Fourteen were made with PixelLab on 2026-11-03 (eleven) and 2026-11-04 (four,
art pass 2), 320×180 each (doc 68 §3.2). The operator published those and
`sky-of-wells` under `feature/story/` on 2026-11-18. Every one answered 200
that day, and the files here were downloaded from the CDN then.
`sky-of-wells` left the set on 2026-11-29 when the summit stopped drawing it
(`summit-staging.ts`); the CDN still serves it.

`vast-ice-summit.png`, the summit of Vast Ice Mountain (A3-7d, A3-7e), is
the owner's pick of 2026-11-29, committed here as picked (320×180, RGB). It
is **pending upload**: its key is on `PENDING_UPLOAD`
(`scripts/assets/asset-refs.ts`), and until the CDN answers 200 the game draws
the Observatory in its place (`STORY_BACKDROP_STAND_INS`), so the audit below
reports it as a miss until the owner uploads this file to
`feature/story/vast-ice-summit.png`.

- [`upload-allowlist.json`](upload-allowlist.json) has one row per file: CDN
  key, bytes, sha256 and native size.
- [`staging/feature/story/`](staging/feature/story/) holds the native PNGs,
  byte for byte as served. They are here to measure: the anchor spec reads
  their pixels.

Three checks hold the set together:

| Check | Holds | Runs |
|---|---|---|
| `features/story/scenes/story-backdrops.spec.ts` | `STORY_BACKDROPS` equal to the allowlist, and every committed PNG equal to its row (bytes, sha256, 320×180) | the unit suite |
| `features/town/scenes/hub-world/story-backdrop-anchors.spec.ts` | every point a beat pins an actor or a prop at lands on floor-colored pixels of the committed PNG (a swimmer on its water, a flier anywhere in frame), above the story box | the unit suite |
| `pnpm run audit:story-backdrops` (`-- --sha` to hash each download) | the CDN serving every allowlisted key at its size (and its sha256) | by hand, after an upload; exits 1 on a miss |

A new painting therefore needs all three: its row in `STORY_BACKDROPS`, its
row here and its PNG here, and its upload before the audit passes. The
loader still treats a missing painting as plain black (a failed load is the
one fallback), so without the audit a missing upload is silent in the game.
