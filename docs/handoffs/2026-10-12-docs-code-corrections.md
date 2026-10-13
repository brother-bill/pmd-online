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

---

# 2026-10-13 — the truth pass (pre-beta scan)

Docs only, again; no code, spec or config changed. Each correction was
checked against `c98f2ff1` on 2026-10-13, and the file:line or PR it cites
is in the edited text.

## What changed

- **STATUS.md.**
  - The Key-directories item count now matches the Size line (723 entries,
    475 furniture/swatch). The old "526, of which 313 furniture" was the
    2026-09-21 registry.
  - The July "⚠ Redeploy api-time" is struck and closed. The contract
    carries `iq`/`shiny`/`gender`/`statBoosts` (`save-schema.ts:103-109`),
    and api-time has gone live many times since: the 2026-09-28 clock fix
    and the TURN credentials were both observed in production.
  - "Two-context MP e2e untested" now says exactly what is true.
    `zosma-party.spec.ts` (#532) is a two-player spec on the world relay
    and cuts the P2P link on purpose. The P2P party room has no two-player
    e2e.
  - The `home3dEnabled` citation moved from `:2367` to `:2379`.
- **Design README.**
  - The playtest round's "pmd-online has no CI" now names what runs. The
    pmd-online repo has no workflows. In singularity, the pointer-bump
    compat gate, `verify.yml`, `pr-checks.yml` (lint, typecheck, unit,
    content, e2e on a `ci`-labelled PR) and `build-sites.yml` (lint,
    unit, content and e2e gates before publishing the k3s image, each
    skippable as described) do the checking. Flux rolls the image out,
    then `sites-deployed.yml` verifies the public domains and records
    the deploy; `deploy-sites.yml` serves the older Pages hosting path.
  - The struck 2026-07-04 block's suite counts are now 837 / 38
    (`git ls-files` at `c98f2ff1`).
  - Rows 56 and 59 no longer flag their own stale bodies, because the
    bodies were fixed.
  - Row 46 opens with a status line.
  - M-E, M-G, M-H and M-J carry a checked marker each (see below).
- **Doc 56.**
  - The header is now a 2026-10-13 status, BUILT bar the art, with each
    section's PRs.
  - §1.1's "today the wall is the single row 0" now says the two-cell face
    and centred wall pieces are built (#685, #692).
  - §2 records the four styles in `home-style.config.ts` and which have
    art.
  - The 2026-10-06 audit numbers and the 2D/3D history are kept as written.
- **Doc 59.**
  - The provenance line no longer says "None of them is built yet". A
    Status block lists each decision's PR.
  - Every §3 decision ends with an *As built* note (#796, #797, #800, #808,
    #814, #826).
  - "Today …" sentences describing the pre-build code are now past tense.
  - §1's inventory is kept as the before-state, with a note on what moved.

## Behaviour (decided)

- **Doc 46 already had a README row.** The brief asked to "add" one, but
  row 46 exists, with a description and no status. A second row would
  duplicate it, so the status went at the front of the existing row:
  - The client half is built (`79674a32`, 2026-09-24) and is not
    flag-gated.
  - The server half is api-time A1 plus brobot B3.
  - Whether it works for players depends on brobot's production cutover.
    The charter's §6 makes that an operator step and could not confirm it
    on 2026-10-02, and this repo cannot see it either. That is stated
    rather than guessed.
- **Milestone markers.** Status is per what the code holds, and the
  markers are ✗/◐ in the style doc 21 §7 already uses:
  - **M-E ✗.** There is a token gate kind, but nothing grants tokens, no
    clear counts are kept, and there are no revisit variants or fragments.
  - **M-G ◐.** One visitor a day from a 26-species pool, offline-identical,
    with a greet/want/opinion persona each. Doc 20 §8's four kinds and
    token-carrying visitors are not built.
  - **M-H ◐.** RPS shipped. The free coin flip shipped and became the
    Daily Dig, and the casino has paid heads-or-tails. There is no pity
    counter.
  - **M-J ✗.** Acts 2–3 are unwritten: Act 1 is the only campaign, and
    the act2/act3 gate beats are inert.
  - M-A, M-C, M-D, M-I and M-K were not in the brief and are untouched.
- **History kept legible.** Following the 2026-10-12 pass, a corrected
  line keeps its old claim struck or quoted with a date, never silently
  replaced. The exception is doc 56's header and doc 59's provenance
  sentence, which are status lines. Their original wording is quoted in
  the new status text.
- **Doc 56 §1.3's "Still open after the redraw" list was not re-audited.**
  It is the 2026-10-06 audit's output, and doc 58's turnaround work (#757,
  #767) may have cleared some of the "(e) only" rows. Re-running
  `pnpm run audit:furniture-projection` needs the live CDN and commits a
  regenerated JSON, which is a code-side change. The header now dates that
  list instead.

## Out of scope, as the brief said

- Doc 15 A1-1's drift (cut dream lines, old choice id) belongs to the
  intro tickets.
- Doc 13's Bidoof ×4 against `dungeon-registry.ts:354`'s 2 belongs to the
  Lugia/Act 1 ticket.
- Doc 59's "Not in scope" findings are re-checked and still true on
  `c98f2ff1`. Nothing calls `isRemembered('post')` or
  `isRemembered('yard')`, and the four `loadPortraits` copies remain.
