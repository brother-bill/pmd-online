# PMD Online documentation

What each folder under `docs/` is, and how far to trust it. For the project
as a whole, start with [`STATUS.md`](../STATUS.md); for how to build and
test, [`CLAUDE.md`](../CLAUDE.md).

## Folders

| Folder | What it is |
|---|---|
| [`design/`](design/README.md) | **The numbered design documents** (01–35, 38–75; there is no 36 or 37; four files share the number 61, and the index lists each; 18, 47 and 48 are in the private records, under `records/archive/design/`), and the index that gives each one's status. These are the current design, but not all of it was decided by the owner: **read each document's provenance line first** (the `_Provenance:_` or status line at the top). A document written by a fleet job as a proposal is not a decision, and the index lists which ones those are. The story documents also open with a **Status (2026-11-03)** line saying which sections are current; the story direction the owner set that day is in the index's 2026-11-03 note, and its spine is [doc 68, the four-act spine](design/68-four-act-spine.md) (Act 2 approved 2026-11-03; Acts 3 and 4 are drafts in docs 70 and 71). |
| [`reference/`](reference/) | Source material the game or its tooling reads: the zone paintings' and the Explorers of Sky backgrounds' pipelines and manifests (the paintings themselves are third-party art and live only on the asset CDN), the café and world-map art sources, the gate's thumbnails waiting on their upload. The asset pipeline itself is the separate pmd-asset-tools repository. Each subfolder has its own README. |
| [`art/`](art/) | Art audits, redraw batches and their data: furniture projection audits, perspective redraws (the JSON the specs read; the captures are in the records), wardrobe source icons, and the art orders in [`art/orders/`](art/orders/) that the credits cite as provenance. |
| [`faq/`](faq/README.md) | The Explorers of Sky community guides the data generators read. **The guides themselves are not in the repository**; the README says which they are and how to re-run a generator with your own copy. |
| [`patch-notes/`](patch-notes/) | Release notes, one file per release, named `<date>+<commit>.md`; every one so far was backfilled from the git history. `scripts/patch-notes/` checks them (`pnpm run validate:patch-notes`) and publishes them as tags and GitHub Releases. |
| [`wiki-comments/`](wiki-comments/README.md) | The wiki's player comments, exported on 2026-12-09 when the comment section was retired for the Discord #feedback forum (`scripts/export-wiki-comments.mjs`). |
| [`implementation/`](implementation/) | Implementation notes for a feature that does not have a design document of its own, the secondary-terrain measuring run, and the generated 3D audits in [`implementation/3d-look/`](implementation/3d-look/) (furniture fit, model scale, model materials) that their specs hold current. |
| [`favicon/`](favicon/README.md) | How the favicon tile is built and regenerated. |

## Design records are kept privately

Working records are not part of this repository: the handoffs left at the
end of each ticket, the archive, review and PR captures, point-in-time
audits, and the screenshots taken while making art. The maintainers keep
them privately, with their folder layout unchanged: `handoffs/`, `archive/`,
`review/`, `audit/` and `captures/`.

- A path written `records/<folder>/...` in a comment, a script or a document
  names a file there. It was `docs/<folder>/...` before the move
  (2026-11-26); a capture was `docs/art/...` or `docs/design/...`, and is
  now under `records/captures/` with the rest of its path kept.
- The capture and probe scripts write their stills there by default, through
  one helper, [`scripts/lib/records-dir.cjs`](../scripts/lib/records-dir.cjs):
  `PMD_RECORDS_DIR` when it is set, the maintainers' records folder when the
  checkout sits in their workspace, and the gitignored `tmp/records/`
  anywhere else.
- Nothing the build or the tests read is in the records. What a spec reads
  stayed here (`implementation/3d-look/`, `art/orders/`, the perspective
  redraw's JSON).
- The two party-connectivity probes, `audit/probe-party-connect.mjs` and
  `audit/probe-signaling-relays.mjs` (`pnpm run probe:signaling`), are tools
  rather than records and are still in this repository.

## Single documents

| File | What it is |
|---|---|
| [`debug-tools.md`](debug-tools.md) | How to open the developer tools locally: the `?debug` and `?dev` flags, the F3 menu, and the sprite viewer (any species, any animation). |
| [`asset-cdn.md`](asset-cdn.md) | The runtime asset CDN: its topology, pointing the game at another asset origin, CORS, and a debugging checklist for assets that do not load. |
| [`asset-pipeline.md`](asset-pipeline.md) | Producing the asset tree with the asset tools (pmd-asset-tools): the upstream pins, the community pack, the operator's staging, and keeping this app's tables in sync. |
| [`community-build.md`](community-build.md) | The community build from a clone to play, on a local asset pack (the maintainers' or your own), and what such a build lacks and why. |
| [`asset-attribution.md`](asset-attribution.md) | The shipped attribution records and their known gaps. |
| [`sprite-asset-authoring.md`](sprite-asset-authoring.md) | How to author floors, walls, objects and decorations. |
| [`pokemon-accessories.md`](pokemon-accessories.md) | Pokémon accessories and saved appearances. |
| [`ui-accessibility.md`](ui-accessibility.md) | UI accessibility guidelines: the rules the game's own UI holds (the phone floors for touch targets and text in a dialog), where each lives in code, and what tests it. |
| [`launch-readiness.md`](launch-readiness.md) | What a first visit downloads from the site and the CDN, what reaches the origin, api-time and R2 per visitor, the single points that make the site unusable, and the Cloudflare changes written out for the owner (2026-12-01). |

The scripts that generate, validate and measure the content these documents
describe are indexed in [`scripts/README.md`](../scripts/README.md).
