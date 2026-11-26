# Perspective redraw candidate review — 2026-10-13

The approved operator batch is generated and staged: **110 generations of the
250 cap**, account balance **965 → 855**. Nine requests returned 192 front
candidates and 24 directional images. The game needs four directions for
Driftwood and two for each stump; the fitted candidate set contains 142
fronts and three strips, with raw outputs retained.

The labeled review sheet (`records/captures/art/perspective-redraw-2026-10/review.png`) shows the first geometry-passing
options for each piece, or failing options when none pass. The full call
sheets are in the records (`records/captures/art/perspective-redraw-2026-10/contact-sheets/`). [shortlist.json](shortlist.json)
names each proposed file; [the scores](candidates/scores.json) explain every
pass and failure. This is a geometry shortlist, not acceptance at the stage
camera. No live key was uploaded or registry row flipped.

| Result | Pieces |
|---|---|
| Passing after targeted reroll | crate; extra_crates |
| Passing fronts | plank_table; winter_present; kitchen_microwave; tech_speaker; mailbox; garden_beehive; cottage_birdhouse; cafe_coffee_machine; extra_rug_rolled; logs_small; bath_sink; extra_fireplace_small; extra_dresser_small |
| Baseline-passing turnarounds | driftwood_table; stump_table_indoors; stump_table |
| Held | dining_table; desk_study; aquarium; trophy_shelf |

The dining-table reroll still drapes the runner across the front; it has no
usable box cut. The other three held pieces are riders that already read
acceptably in the original audit: their new candidates do not fill the
required box width or have no usable cut. They receive no more paid rerolls
in this run. Failed candidates remain visible for review and provenance.

## What changed in the work order

The original 74 estimate assumed four logical calls. The API returns 16
candidates for the large grid, so the requested 40 required three requests.
Each turnaround object produces eight directions, then the game uses the
subset above. The baseline planning ceiling became 175 with 75 reserved
for targeted rerolls; actual aggregate use including two rerolls was 110.
The first small call cost 15, below its 40-generation stop threshold.

The model did not preserve the requested 12/12 crate-reroll slots. The
assignment was made from the actual sheet. Fitting trims transparent margins,
preserves aspect ratio with nearest-neighbor resizing for fronts, then
centers and bottom-aligns. Turnarounds are trimmed and padded without resizing;
one requested 96px object returned 97px frames, whose opaque content fits the
96px export. Original frames and normalization records remain alongside it.

The driftwood download initially returned 403; the pipeline user-agent header
fixed retrieval from the existing object. No paid replacement request was made.

[The generation ledger](generation-ledger.json) records object IDs, the
account-wide cost, held pieces and PNG hashes. Front and turnaround jobs
overlapped, so the script logs' balance-window deltas are not individual-call
costs. [operator-manifest.json](operator-manifest.json) records the exact front
prompts and references; raw turnaround responses record their settings.

## Source verification

Lint, app/spec typechecks and the full unit suite passed with the scorer:
841 files, 12,448 tests, no unhandled errors. The scorer's ten tests also
passed separately. All 68 browser cases passed for the runtime changes that
this branch inherits from #845 and #848 (62 in the full run and six relay
cases after restoring the scratch checkout's dependency link). Candidate
images are review artifacts; actual 3D acceptance captures and wiring follow
selection.


## Stage-camera acceptance and wiring — 2026-10-14

**17 pieces accepted; five held.** The original 18 geometry picks were placed
in the real tier-2 house and inspected at Stage (pitch 1.0 rad), Plan
(0.6 rad), and each yaw stop (0 and ±0.35 rad): 108 before captures and
108 candidate captures. The before artifact was the verified #845/#848
build at c56e0f11; the registry, stage renderer, camera and draw inputs are
identical between that revision and the d9dfa0c93 implementation base.
One isolated e2e build supplied the candidates. Browser routes fulfilled
only staged object PNGs/atlases and their merged manifest; no CDN write
occurred during acceptance.

The stage review rejected `winter_present` despite its geometry pass.
The measured cut was 17.5 px in 18 px art, leaving only 0.5 px of front;
it flattened the bow and gift into a floor tile. Its six rejected renders
are in [acceptance/rejected](acceptance/rejected). The original live gift
remains, alongside dining_table, desk_study, aquarium and trophy_shelf.
Its registry row was restored after review, so its final source uses the
before capture rather than the rejected candidate. No second build was run
for that restoration. No more art was generated: the original 110/250 ledger
is unchanged.

The other 17 show continuous box fronts without exposed back-panel wings,
front-on cards, and fitted turnaround bases at all stops. Accepted box cuts
are checked against exact candidate pixels in the box-cut fixture. Three
turnarounds preserve existing footprints: Driftwood keeps its 2D front and
box cut and uses S/E/N/W for turned views; both stumps keep one rotation and
use frame 0 in 3D. Furniture IDs, sets, interaction verbs and saved placement
footprints remain unchanged. Seven fronts become four-way boxes; seven
remain cards, and three use turnaround strips.

Before/after comparison sheets (`records/captures/art/perspective-redraw-2026-10/acceptance/comparison-01.png`) continue in
part 2 (`records/captures/art/perspective-redraw-2026-10/acceptance/comparison-02.png`) and part 3 (`records/captures/art/perspective-redraw-2026-10/acceptance/comparison-03.png`).
The winter candidate is labeled rejected. The accepted raw captures are in
[acceptance/after](acceptance/after); baseline captures are in
[acceptance/before](acceptance/before).

[publication.json](acceptance/publication.json) records the original live
manifest SHA, merged staging SHA, new entries and all staged file hashes.
Publish only these 17 new PNGs and 17 atlas JSON files, followed by the
merged objects manifest. Re-fetch and compare the baseline SHA before
publishing: merge concurrent entries if it changed. Existing CDN keys stay
available for rollback. Publication and final deployment verification remain
operator work; this branch does not claim the new keys are already live.
