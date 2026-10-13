# 2026-10-12 — docs that contradicted the code, and the infra scrub

Docs only; no code, spec or config changed. Every correction cites the
file:line or commit it was checked against on 2026-10-12.

## What changed

- **Raid gate.** #243's `BALANCE.raidMinLevel = 50` was reverted by the
  owner on 2026-09-22 (`ac97c4d8`). STATUS.md, doc 18 and the docs index
  described it as shipped for three weeks. They now say what the code and
  the in-game guide say: nothing stops an under-levelled team.
- **STATUS.md.** Recounted, closed the #232 gap, added Zosma and three.js to
  the architecture table, and summarised 2026-09-29 → 2026-10-12 by theme.
- **Docs index and built docs.** Rows 50–58 and their "plan only" headers
  now say what landed. Doc 58 gained as-built notes, and doc 53's two dead
  file citations were fixed.
- **Early and town docs** (03, 04, 06, 08, 09, 10, 11, 22, 23, 26, 32, 39,
  44). Each fix is a dated "(corrected 2026-10-12: …)" note, so the history
  still reads straight.
- **CLAUDE.md.** Production has set `worldUrl` since #557, and eight tests
  use `test.slow()`. The generated `AGENTS.md` was **not** edited by hand.
  Its header says the superproject's sync workflow regenerates it once this
  reaches main.
- **Infra scrub** (docs 49/50/52, audit 1406, `docs/asset-cdn.md`,
  `scripts/title-capture/README.md`, the 2026-09-15 and 2026-09-20 handoffs).
  This removed:
  - hub-eu-1's public IPs, the k3s internal IP and the links to the infra
    repository;
  - the R2 bucket name, the zone rule and the r2.dev URL;
  - the upload profile;
  - the owner's memory path, container and WSL internals, and the
    `GH_API_TOKEN` and `docker logs` notes.

## Behaviour (decided)

- **Owner decision text kept as written.** The 2026-09-28 raid decision
  names "the #243 entry gate" as the answer for now. It is quoted unchanged,
  with a correction beside it saying the gate was already gone.
- **Spec count is today's tree.** It is 819 tracked `*.spec.ts` files at
  `82bd3909`, not the 805 the brief quoted. Sixteen spec files landed later
  the same day.
- **`ghcr.io/brother-bill/pmd-world`** (doc 50) is a public image name, not
  infrastructure detail, so it is left in place.
- **Out of scope, left alone.** Other `r2-prod` mentions remain in doc 14,
  `docs/sprite-asset-authoring.md`, `docs/reference/world-map-art/README.md`
  and `scripts/title-film/README.md`. The brief scoped the scrub to
  `scripts/title-capture`, so they are a follow-up if wanted.

## Media under `docs/` that nothing names (for the owner)

All media under `docs/` adds up to 39.8 MB in 258 files, and most of it is
linked. This list is the files whose **filename appears in no text file in
the repository**. Pipeline inputs read by a script (`docs/art/wardrobe-src`,
read by `scripts/convert-wardrobe-art.ts`) are excluded.

**Not referenced at all (0.22 MB).** Captures of the 3D café, which was
removed in #719:
- `docs/handoffs/2026-09-25-cafe3d-front-day.png`
- `docs/handoffs/2026-09-25-cafe3d-front-night.png`
- `docs/handoffs/2026-09-25-cafe3d-side-day.png`
- `docs/handoffs/2026-09-25-cafe3d-side-night.png`

**Only the folder is named, by a README or a glob (~20 MB):**
- `docs/reference/restaurant-art/source/*.png`: 31 files, **15 MB**. The
  original imagegen sources. The README says only "`source/` preserves the
  originals", and the published sheets live on the CDN.
- `docs/handoffs/2026-10-06-town-lighting-*.jpg`: 13 files, 4.7 MB. Named
  by a glob in `2026-10-06-town-lighting.md`.
- `docs/art/home-editor-declutter-2026-10-07/*.png`: 6 files, 0.8 MB. The
  folder is named in doc 22.
- `docs/reference/world-map-art/source/revisions/backdrop-r{0,1,3,6}-*.png`:
  4 files, 0.2 MB. The folder is named in `PROMPTS.md`.

Nothing was deleted. Whether to move these out of the repository is the
owner's call.
