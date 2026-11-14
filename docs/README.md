# PMD Online documentation

What each folder under `docs/` is, and how far to trust it. For the project
as a whole, start with [`STATUS.md`](../STATUS.md); for how to build and
test, [`CLAUDE.md`](../CLAUDE.md).

## Folders

| Folder | What it is |
|---|---|
| [`design/`](design/README.md) | **The numbered design documents** (01–35, 38–74; there is no 36 or 37; four files share the number 61, and the index lists each), and the index that gives each one's status. These are the current design, but not all of it was decided by the owner: **read each document's provenance line first** (the `_Provenance:_` or status line at the top). A document written by a fleet job as a proposal is not a decision, and the index lists which ones those are. The story documents also open with a **Status (2026-11-03)** line saying which sections are current; the story direction the owner set that day is in the index's 2026-11-03 note, and its spine is [doc 68, the four-act spine](design/68-four-act-spine.md) (Act 2 approved 2026-11-03; Acts 3 and 4 are drafts in docs 70 and 71). |
| [`handoffs/`](handoffs/) | **Historical.** Working notes left by fleet jobs (automated agent runs) at the end of a ticket: what was changed, how it was checked, screenshots and captures. They are named by date or ticket number and were true when written. Do not build from one without checking it against the code. |
| [`audit/`](audit/) | **Historical.** Point-in-time audits by fleet jobs (gates, P2P plumbing, co-op, accessibility, signaling probes), with the measurements they took. Like the handoffs, each one records what was true on its date. |
| [`reference/`](reference/) | Source material the game or its tooling reads: Phaser 3 reference frames, zone paintings and their manifests, the Explorers of Sky background import, the café and world-map art sources, and the asset-pipeline changes kept in this repository. Each subfolder has its own README. |
| [`art/`](art/) | Art audits, redraw batches and their evidence: furniture projection audits, perspective redraws, wardrobe source icons, renderer comparisons. |
| [`faq/`](faq/README.md) | The Explorers of Sky community guides the data generators read. **The guides themselves are not in the repository**; the README says which they are and how to re-run a generator with your own copy. |
| [`patch-notes/`](patch-notes/) | Release notes, one file per release, named `<date>+<commit>.md`; every one so far was backfilled from the git history. `scripts/patch-notes/` checks them (`pnpm run validate:patch-notes`) and publishes them as tags and GitHub Releases. |
| [`implementation/`](implementation/) | Implementation notes for a feature that does not have a design document of its own. |
| [`favicon/`](favicon/README.md) | How the favicon is cropped and regenerated. |

## Single documents

| File | What it is |
|---|---|
| [`debug-tools.md`](debug-tools.md) | How to open the developer tools locally: the `?debug` and `?dev` flags, the F3 menu, and the sprite viewer (any species, any animation). |
| [`asset-cdn.md`](asset-cdn.md) | The runtime asset CDN: its topology, pointing the game at another asset origin, CORS, and a debugging checklist for assets that do not load. |
| [`asset-pipeline.md`](asset-pipeline.md) | The runbook for updating the CDN from upstream sprite and tileset sources. |
| [`asset-attribution.md`](asset-attribution.md) | The shipped attribution records and their known gaps. |
| [`sprite-asset-authoring.md`](sprite-asset-authoring.md) | How to author floors, walls, objects and decorations. |
| [`pokemon-accessories.md`](pokemon-accessories.md) | Pokémon accessories and saved appearances. |
| [`ui-accessibility.md`](ui-accessibility.md) | UI accessibility guidelines: the rules the game's own UI holds (the phone floors for touch targets and text in a dialog), where each lives in code, and what tests it. |

The scripts that generate, validate and measure the content these documents
describe are indexed in [`scripts/README.md`](../scripts/README.md).
