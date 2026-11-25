# Themed tier-1 exteriors: compatibility and decision input

Architecture direction approved, 2026-10-15, #2020 / job #3307 preparation.
**The 16 hero-starter designs are the primary selection.** Other home and zone
designs are also allowed; they do not replace starter identity or partner-derived
initial ground. The separate 12-generation plain-house batch and its prepared
reference submission are approved. No additional finite themed generation budget,
accepted themed art, registered identifier, runtime implementation, publication or
deployment is recorded here. Parent #2020 still requires #2017 AND #2015; accepted
art, templates, methods and the canonical producer remain real prerequisites.
The original job’s dispatch/status/lease snapshot remains historical evidence.

[compatibility.json](compatibility.json) is the complete enumerated inventory;
[ownership.md](ownership.md) records the recovered chain and its leases.
[validate.py](validate.py) checks source hashes, coverage, geometry, counts,
reference hashes and repository links against the recorded historical source.
Run `python3 docs/art/themed-house-2020/validate.py --shared-root /path/to/singularity`
from any directory. The shared repository must contain the exact recorded source
commit; merely pointing at a current HEAD does not certify its integration.

The default reports current evidence drift separately while validating the original
inventory. Use `--report /tmp/themed-house-evidence.json` for copied JSON facts.
Before downstream source work, use **`--strict-current`**: any changed or missing
evidence path exits nonzero, including intentionally amended approval documents.
Review each source change and deliberately version the downstream baseline evidence
before integration; this script never refreshes hashes or treats drift as accepted.
`--current-app-root /path/to/isolated/tree` can compare another actual evidence tree
without touching this checkout. Counts, species/partner mappings and map coordinates
remain proved against historical committed bytes; every consumed map path also
participates in current drift/strict comparison, not only the original 20 anchors.
Current reference files, native
PNG dimensions, all frame examples, JSON and links are independently checked.

## Evidence and existing behavior

Requested PMD main `aeddfc9ab608e38d2e0e31a2862f19e155e4c37a` equals dispatch HEAD.
All inventoried anchors were read at that commit; no source drift exists between
these two points. This is dispatch evidence, not a claim about subsequent main.
The inventory records SHA-256 for each inspected anchor, including the shared
home contract. The original dispatch did not record its root SHA. Recovered exact
source commit `507999e523738ee909dee81b505a2a2273ba5079` has been verified against
that original home.ts SHA-256; it identifies those bytes, not a claim about today’s
root or native producer integration. Revalidate current drift before downstream
implementation; the historical 20 SHA-256 records remain unchanged.

The [starter configuration](../../../src/app/shared/config/home/starter-home.config.ts)
and [spec](../../../src/app/shared/config/home/starter-home.config.spec.ts) enumerate
16 starter lines (46 species including evolution stages and Pichu) and all 30
[partner candidates](../../../src/app/features/story/config/partner-registry.ts).
The [terrain registry](../../../src/app/shared/config/terrain-registry.ts) has
14 authored home zones and seven legacy camps, 21 selectable terrains total.
The inventory also explicitly lists every other registered zone: a registered
world background is not automatically an authored home ground.

Keep the following behavior:

- Tier 0 follows `starterHomeTheme(original hero species)`, including evolution.
  [HomeTerrainService](../../../src/app/features/home/services/home-terrain.service.ts)
  reads `cast().original.hero`, never the party leader. Missing/unreadable cast or
  a nonstarter hero gives the plain tent. Missing themed sheets fall back to it.
- Initial ground follows `starterTerrainFor(original partner species)`: own Rescue
  Team species row first, then own primary-type fallback, never ancestor-first.
  [HomeDeedsService](../../../src/app/features/home/services/home-deeds.service.ts)
  writes that ground only when absent, preserving the existing grant, save-generation,
  mutation-barrier and ownership guards. All 30 candidates resolve to one of the
  14 authored zones. Leader swaps select neither identity.
- Existing chosen ground is authoritative, including paid picks and legacy camps.
  No relocation, terrain migration, automatic regrant or new home producer.
  Missing partner, unknown species or an unsupported habitat grants no ground;
  the free deed picker remains available. `forest` is the existing display and
  invalid-value sanitizer default, not a replacement habitat grant. Luminous Spring
  is not the new-save default.
- Preserve the [house registry](../../../src/app/shared/config/home/house-registry.ts)
  tier clamps, structure choice, interior styles and placement. Tents cannot persist
  as tier-1 structures; dome/hut remain optional tier-2/3 choices with `awaitingArt`.
  Current missing dome/hut art draws no structure; do not describe the old comment
  promising a plain-house fallback as implemented behavior. No dome/hut redesign.

| Structure | Native source frame | Display | Yard footprint | Anchor / style |
|---|---|---|---|---|
| 16 starter tents | 120×120 | 80×80 | 3×2 cells | Existing bottom-center door / tent |
| Plain fallback `Tent.Flip` | 80×80 | 80×80 | 3×2 | Existing bottom-center door / tent |
| Tier-1 `house` | 112×112 | 112×112 | 5×3 | Canvas boundary (56,112), origin (0.5,1) / house |
| Dome | New source not accepted | 112×112 | 5×3 | Existing placement / dome |
| Hut | New source not accepted | 128×144 | 5×3 | Existing placement / hut |

Do not confuse the 120² tent source with its display size. Keep each terrain's
existing authored `Stations.house` point: all 21 coordinates and map paths are
recorded in the inventory. The footprint blocks walls rather than roof overhang.

## Approved primary architecture and estimates

The owner selected the 16 hero-starter designs as primary and allows additional
home/zone designs. Per-zone counts remain comparison estimates, not a substitute
selection or new paid allocation. The approved plain-house 12-call batch (two charged trials,10 remaining; no accepted art) is a
separate prerequisite; themed method/budget, candidate acceptance and registry
activation remain pending.

| Option | Designs | Paired day/night source sheets | Atlas frames |
|---|---:|---:|---:|
| Literal authored-home zone architecture (additional option) | 14 | 28 | 336 |
| Hero starter-line architecture (primary selected) | 16 | 32 | 384 |

Each design is two sheets × three door rows × four phases = 24 atlas frames.
These are authored deliverable counts, not generated-output or billing counts.
No grouped-zone estimate is offered: no complete accepted or proposed grouping
exists. A future grouping must name all 14 zones exactly once, explain each shared
architecture and exceptions, and state N designs / 2N sheets / 24N frames. A vague
forest/fire/water grouping cannot support a reduced budget.

For the zone option the exact proposed design-to-ground mapping is one design per
inventory `home_zones` row. For the starter option it is one per `starters` row,
following the original hero's evolution line, independently of partner and ground.
Every design must still sit correctly on every ground on which it can appear;
16 starter designs do not mean only 16 ground/house review cases.

Zone houses with hero trim retain **28 source sheets** only if a separately
accepted recoloring method can derive appearances. Fourteen zones × sixteen
hero themes = **224 appearance combinations**, before neutral/nonstarter cases.
A neutral hero on each zone adds 14 combinations (238 with neutral included).
Do not confuse these combinations with sheets or pretend trim is free. Fully
prebaked combinations would require their own scope and sheet/frame budget:
224 pairs = 448 sheets / 5376 frames before neutral cases.

**Recommend excluding runtime palette swaps pending a separately approved method.**
Current loading exposes no accepted trim-mask/palette contract. Before any such
method could be implemented, require accepted native 112² masks for each design
and every affected door row, explicit indexed trim regions and excluded window/door/
outline pixels; an accepted palette table per hero plus neutral, including day/night
RGB entries and phase interaction; identical alpha at every pixel before/after
application; stable structural/contact pixels and no bleed beyond masks; and the
same deterministic mask/palette operation in 2D and 3D, with parity evidence at
noon/dusk/night, all door states/phases and unchanged cameras. Hash the masks and
palette as accepted inputs. No shader or runtime swap is introduced here. If hero
identity requires visible tier-1 trim, it remains an unresolved art/method prerequisite
rather than a feature this document promises.

Legacy camps (`forest`, `cliff`, `cavestop`, `snow`, `canyon`, `spring`, `garden`)
remain in place. Proposed neutral handling is the accepted plain-house redraw,
falling back to `House_Normal.None` until available; they do not silently acquire
one of the 14 zone designs. Starter architecture can use its hero design on a
legacy ground only after explicit ground-contact acceptance there. Missing cast
or nonstarter hero uses neutral/plain architecture under the starter option;
under the zone option the existing authoritative zone can still select architecture,
with neutral trim. These neutral cases need explicit review but confer no extra art
allocation. Tier-0 missing cast stays the plain tent. Unsupported partner habitats,
including Frigid Cavern for Ice, remain authoring gaps, never a reason to move saves.
All 20 primary-type/sentinel fallback rows and authored/unsupported outcomes are
listed in JSON; own RT rows outside the authored set are refused too.

## Sheet contract and downstream acceptance prerequisites

Carry forward the exact #2449 sheet contract from the
[plain-house brief](../house-redraw-2015/brief.md), its
[24-frame example](../house-redraw-2015/references/proposed-sheets.json),
[reference inventory](../house-redraw-2015/references/README.md) and
[budget](../house-redraw-2015/budget.json). The geometry/acceptance rules are fixed
planning inputs; **no new plain or themed artwork is accepted** by those docs.

For each accepted design: two native **448×336 RGBA** sheets; **112×112** frames;
`rows=3`, `frames_per_row=4`, `frame_width=frame_height=112`;
`row_directions=['closed','ajar','open']`; `flip_hint=false`; no rotation or trimming.
Four day columns are byte-identical within a door row. Four night columns flicker
only inside the approved window-opening mask; door changes stay inside a separate
approved door mask. Day/night alpha values match pixel-for-pixel at each row/phase;
outer silhouette, feet, roof, wall and door alignment/contact remain stable across
all frames. No painted ground halos or external pixel pools. At most one native
pixel of transparent padding below contact. Anchor remains (56,112).
`sheetFrameName(key,row,col)` must map all cells, e.g. row 1 / col 2 has rectangle
(224,112,112,112), name `<key>_001_002.png`.

Preserve doc 56's front-on vertical faces, overhead roof depth, top-left light,
outline/palette and existing [Stage/Plan/peek cameras](../../design/56-home-look.md#4-3d-view).
No isometric diamond, visible side face, vanishing point or camera adjustment to
hide a defect. Review native pixels and actual display scale, all used grounds,
2D plot and yard plus 3D Stage, Plan and both peeks at noon/dusk/23:00; include phone
and desktop, occlusion and door contact. Existing accepted reference PNGs remain
references, not themed candidates. The validator rechecks all ten #2449 reference
hashes, including the existing house hash
`a1835d9874ede93764965d5d7eddee5cea6d349076834a67bf4682d42279f192`.

Before downstream source work, require, per selected design:

1. Owner architecture selection is complete. Separate themed method, reference-submission
   and finite budget authorization remain required. The approved twelve-generation **plain-house** trial
   and furniture allocation (136/250 spent, 114 reserved; balance 829 context only)
   confer **zero themed-art budget**. Do not scale a generation price from frame counts.
2. Explicit accepted still, then accepted complete day/night/door/phase contact sheets,
   opening masks, ground/camera evidence and acceptance record identifying exact bytes.
   Preserve originals, prompts, seeds, endpoint/version, output IDs, usage/charges and
   rejections. Missing acceptance is a hold; a successful generation is not acceptance.
3. SHA-256 and byte size for every accepted PNG, atlas JSON, mask and optional palette;
   native geometry/channel and alpha/static-pixel validation across every frame.
   No themed hashes exist yet; no placeholders may be interpreted as accepted hashes.
4. Separately authorized publication under NEW proposed keys only, never overwrite
   existing keys. Suggested stems `House_Zone_<slug>_V1.None/.Night` or
   `House_Hero_<theme>_V1.None/.Night` remain proposals. Require exact manifest entries,
   atlas image/rectangle/frame-name agreement, all 12 loaded frames per sheet and
   matching dimensions/row labels. Operator ingest/diff/upload receipts and bucket
   `head-object` PNG/JSON/hash verification are required; CDN GET is not publication proof.
5. #2015 accepted visual helper/lighting/2D/3D integration and lifecycle prerequisites
   must be available, with agreed complete legacy fallback. Suppress legacy window
   seeds and doorPool only for an accepted, manifest-valid, loaded night pair.
   New daytime-only art uses ordinary surface grading without old opening coordinates;
   missing replacement day uses a complete legacy definition. Preserve reduced motion,
   failed/stale loads, cleanup, y-sort and existing enter/return recovery.

No manifest, registry, asset or source file is edited by this preparation.

## Data contract and one authoritative producer

Recommend a shared pure appearance resolver whose inputs are the already authoritative
chosen ground, tier/structure choice and original hero species. For tier 0 it uses
`starterHomeTheme`; for tier 1+ it applies only the approved primary starter architecture
and accepted trim policy to `house`. Keep dome/hut choices and styles intact. Read
original partner only in the existing initial ground-grant flow; never recompute
chosen ground from partner or current leader when resolving appearance.

Proposed compact allow-listed identifiers (not activated):

- Zone architecture: `h1zNNhNN`, eight ASCII characters. Zone code 01–14 follows the
  inventory's explicit `zone_codes`; hero code 01–16 follows `hero_codes`, 00 means
  neutral. Without accepted trim, emit 00 only. Example Safari + neutral: `h1z01h00`;
  Beau Plains + Bulbasaur, only if trim accepted: `h1z02h01`.
- Starter architecture: `h1sNN`, five characters, code 01–16 from the same hero table;
  original Charmander line is `h1s02`. Missing/nonstarter hero or neutral/legacy zone
  fallback can use existing `house`. Never reuse assigned codes for new meanings.
- These are house appearance identifiers, not sheet paths. Decode through an exact
  registry allow-list; no arbitrary path interpolation. Existing `tent_*`, `house`,
  `dome` and `hut` remain valid. Maximum proposed length 8 is within **≤32**.

Canonical `libs/pmd-shared/pmd-contracts/src/home.ts` at the inspected checkout defines
`HomeStructureSchema = z.string().min(1).max(32)` and optional `PmdHomeSchema.house`.
That shape can carry this proposal without a wire field. The existing
[HomeService.buildMine](../../../src/app/features/home/services/home.service.ts) is the
producer: currently it publishes `houseForTier(sanitizeHouseId(home.house),tier).id`
and returns null at tier 0. It does not currently resolve hero appearance. The local
[visitor sanitizer](../../../src/app/shared/lib/home-snapshot/home-snapshot.ts) accepts only
registered house IDs. Future accepted integration must resolve the host appearance
at that existing producer and preserve it through the canonical export/import,
parser and rendering paths. Visitors use the host's resolved id, never their own hero.
Local rendering must use the same pure resolver rather than a second home producer.
No schema migration or persisted duplicate identity is proposed.

Old clients map an unrecognized id through `sanitizeHouseId` to `house`; at tier 0
`houseForTier` returns the plain tent, at tier 1+ the plain house. New clients must
also degrade unknown ids and missing/malformed art safely. No tier-0 publication
is proposed. Test host/visitor and old/new-client round trips when implemented.

The bounded canonical shape is evidence, not proof of the deployed server or
unrecovered ticket completion. If selection requires a different representation,
return this precise prerequisite to existing **#2287/#2425/#2272/#911**: verify the
canonical `house` representation and all durable/P2P host export/import validators
preserve the resolved ≤32-character allow-listed identifier with legacy defaulting,
then wire the single existing `buildMine` producer and common resolver consistently.
If those shells mandate another representation, obtain their accepted contract
before themed source dispatch. No new wire field, shader, save schema or second
producer belongs in this docs child. Their detailed briefs/leases were not provided;
do not invent them or assign overlapping ownership.

## Handoff and unresolved prerequisites

The full downstream design is above: preserve identity and ground; use the approved primary starter architecture;
accept native paired art/masks; record hashes and publication evidence; extend the
existing shared resolver/identifier path; reuse #2015 visual integration across 2D/3D;
then validate the exact combined tree and visual evidence through the existing chain.
[ownership.md](ownership.md) maps each existing responsibility and hold. This child
claims only completed preparation, never the individual completion of #2017, #2015
or #2449–#2454 from their statuses.

Unresolved: themed method and separate finite allocation;
all themed still/sheet/mask acceptance and hashes; optional trim method (recommend
exclude); neutral/legacy-ground art review; bucket/atlas/manifest receipts; accepted
plain-house implementation prerequisites; canonical end-to-end identifier verification
by the existing contract owners; combined full checks and visual captures. #2473/#2474
retain their art/source prerequisites; the architecture-choice hold is answered.
These are downstream prerequisites, not a reason to block this preparation
or to request an art purchase now. No generation, upload, reference submission, editing,
adoption, publication, deployment or money was performed by this documentation work.

Docs-only verification: JSON/coverage/counts, repository links, source and retained
reference hashes, and `git diff --check`. Game lint/typecheck/unit runs are intentionally
omitted under the brief's docs-only exemption. E2E/browser execution is left to the
authorized final validation environment/CI. Full batch/release validation remains
pending; deploy skip flags remain false and the owner deployment hold remains in force.

## Approval and goods safety boundary

The owner also approved the exact 18-path local tutorial recovery proposal. That
separate local-code authorization must preserve durable receipts, interrupted
recovery and serialization: no duplicated goods and no lost owned or owed items.
It does not change this inventory, authorize production database operations, or
prove recovery source implemented. The same goods-safety invariant applies to
future house integration: appearance must not regrant, delete or move ownership,
placement, inventory, furniture or progression. Do not use an art choice as a save
migration or a second home producer.
