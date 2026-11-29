# Story backdrops: the published set

The fourteen story paintings `STORY_BACKDROPS` names
(`src/app/features/story/scenes/story-backdrops.ts`), as the CDN serves them.
They were made with PixelLab on 2026-11-03 (eleven) and 2026-11-04 (four,
art pass 2), 320×180 each (doc 68 §3.2). The operator published all fifteen
under `feature/story/` on 2026-11-18. Every one answered 200 that day, and
the files here were downloaded from the CDN then. The fifteenth,
`sky-of-wells`, left the set on 2026-11-29 when the summit stopped drawing
it (`summit-staging.ts`); the CDN still serves it.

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
