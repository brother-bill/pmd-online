# Tier-1 house: generation and acceptance brief

Status: **UNAPPROVED — preparation only, 2026-10-15** (ticket 2449, house redraw 2015).
No house allocation, paid call, reference upload, art acceptance, manifest change,
CDN publication or deployment is authorized by this document. Ticket 2450 is held;
2451–2454 depend on it serially. No generation was performed during preparation.

## Fixed scope and geometry

Redraw only structure `id=house`, `minTier=1`, currently `House_Normal.None`.
This includes its use at higher tiers; it does not redraw the tent, dome, hut,
interior skins or furniture catalogue item `house_normal`.

Keep the **112×112 world-pixel display box**, **5×3 yard-cell footprint** and
**bottom-centre door anchor**. The anchor is the canvas boundary `(56,112)`
(origin `0.5,1`), not a new opaque pixel at y=112. Lock the doorway to that
centreline. Do not derive a new footprint from the roof's overhang. The registry
and `interior-set.ts` provide the current size and placement; the live manifest
extract in the reference pack confirms a native 112×112 existing frame.

Deliver two RGBA PNG sheets, authored at native resolution without resampling:

| Key / image / atlas stem | Sheet size | Frame size | Rows | Columns |
|---|---|---|---|---|
| `House_Normal_V2.None` | 448×336 | 112×112 | 3 | 4 |
| `House_Normal_V2.Night` | 448×336 | 112×112 | 3 | 4 |

For each stem, append `.png` for its image and `.json` for its atlas. The suffix
`Night` is proposed metadata for the new key, not a claim of existing runtime
night selection. Both rows and columns are zero-based:

| Row / `row_directions` label | Column 0 | Column 1 | Column 2 | Column 3 |
|---|---|---|---|---|
| 0 / `closed` | phase 0 | phase 1 | phase 2 | phase 3 |
| 1 / `ajar` | phase 0 | phase 1 | phase 2 | phase 3 |
| 2 / `open` | phase 0 | phase 1 | phase 2 | phase 3 |

Set `row_directions` explicitly to `['closed','ajar','open']` in BOTH entries.
The existing loader treats these as row labels when constructing animations;
they are door states, not compass facings. Daytime columns must be byte-identical
within each row. Night columns differ only within an approved window-opening
pixel mask. Door changes are restricted to a separately approved door mask.
Timing and automatic row/night selection are future integration work, not implied
by registering an atlas.

[Exact proposed manifest entries and all 24 atlas frames](references/proposed-sheets.json)
are documentation examples only. They use `rows=3`, `frames_per_row=4`,
`frame_width=112`, `frame_height=112`, `flip_hint=false`; no trimming or rotation.
For example, `sheetFrameName('House_Normal_V2.None',1,2)` is
`House_Normal_V2.None_001_002.png`, rectangle `(224,112,112,112)`;
`House_Normal_V2.Night_002_003.png` is `(336,224,112,112)`.

## Reference pack and art direction

[Reference inventory and provenance](references/README.md) lists the unchanged
accepted source images and their hashes. Use these, not unaccepted generation
candidates:

- [Current house](references/House_Normal.None.png): native shape, outline,
  materials, doorway and scale baseline. Its painted openings are a reference,
  not approval of a new night treatment.
- [Luminous Spring](references/luminous-spring-frame0.png) and
  [native spring home ground](references/home-ground-spring.png): palette,
  pixel density and ground contact. Preserve the existing ground; it is not
  part of the redraw.
- [Doc 56 §1](../../design/56-home-look.md#1-projection): front-on vertical
  faces with overhead roof depth, top-left light, compatible Object palette
  and one-native-pixel outline (doc's target `#635A63`). No isometric diamond,
  vanishing point or visible side face. At most one native pixel of transparent
  padding below contact; no external pixel pools or painted ground halos.
- [2026-10-07 yard handoff](../../handoffs/2026-10-07-home-yard-outdoors.md),
  with copied noon, night and 3D evidence: the house stands on its door over
  the camp's own ground, including in the outdoor editor.

Day/night at a given door row must have identical alignment and alpha silhouette
(compare alpha values, not just bounding boxes). Roof, walls, feet and doorway
must not wobble across any frame. Keep the external silhouette fixed across door
states too; animate within the opening. Night must contain the accepted dark
palette and warm openings in the art itself. Flicker may alter only approved
window-opening pixels, with no spill into walls, roof, ground or alpha.

Review first at 112 world pixels in the actual game context, then with native
pixel inspection. Include 2D plot/yard at noon and night, and the unchanged 3D
Stage and Plan camera plus both peeks (doc 56 §4). The 2026-10-07 3D image
predates Stage and is ground/facade evidence only, not proof of current camera
acceptance. Check desktop and phone framing, door contact, occlusion and native
ground together. **Do not tilt the camera to accommodate the art.** This ticket
does not run browsers or modify the game to produce those later review captures.

## Pipeline evidence and availability

The worker could not read the host-only pipeline files. The operator has now
read `~/pokemon-assets/pipeline/pixellab/README.md` and `tents.py` directly;
[operator evidence](references/operator-preflight.json) records their hashes.
README measures one generation per `/map-objects` object, and `tents.py` uses
native 120×120 output. Its `gen` path is tent-specific and automatically retries
rate-limit errors up to 20 times. **Do not run it for this house**: the proposed
112×112 request needs a separate single-submit operator action with a durable
operation record, no automatic POST retries and reconciliation of an ambiguous
job before any replacement. Reading the script made no paid call.

Independently retrieved without authentication or paid calls:
[public OpenAPI](https://api.pixellab.ai/v2/openapi.json), saved verbatim in
[the reference pack](references/pixellab-openapi-20261015.json).
Local SHA-256: `11352d92a6ffe1ba653bf94c40bf1e0b9db51781e3d8f47b88f73ed49206575a`.
This differs from the supplied operator snapshot SHA-256
`11047809b29ee69e0695293e22855762a72ed962e237bb324b47e3fca0dc9518`;
the operator parsed both files and verified equal JSON values. The byte hashes
differ because of serialization, rather than a detected schema change. Relevant
advertised contracts:

| Endpoint under `https://api.pixellab.ai/v2` | Native/reference contract | Outputs per call |
|---|---|---|
| `POST /map-objects` | `image_size` each side 32–400; basic area ≤160000, inpainting ≤36864. `init_image`, `init_image_strength`, `color_image`, `background_image`, mask/oval/rectangle inpainting. 112² fits. | One object job/object ID; operator measures one candidate. |
| `POST /edit-image` | Base64 `image`, reference `image_size`, `description`, target `width`/`height` required; native output 16–400 per side, transparency and colour reference supported. | One edited image. |
| `POST /edit-image-pixen` | Source each side ≤256 and divisible by four; target area ≤256² and each side divisible by four. Explicit 112×112 source/target fits. `image`, text `description`, `width`, `height`, `seed`, `no_background`; no `color_image` or external style-reference field. | One edited image; public operation description states one generation. |
| `POST /edit-images-v2` | Text or reference method; 1–16 input schema, native output 32–512. At 112², documented limit is four text frames or three with reference. | Size/method dependent; do not assume 16 outputs at 112². |

These contracts prove advertised capability, not quality, alignment, palette
fidelity or billing. Async job polling uses `GET /v2/background-jobs/{job_id}`;
no POST or polling was exercised here. Response usage examples (including zero
or $0.02) are **not an authoritative tariff**. No credentials were read.

## Proposed method, conditional on approval

Prefer `/map-objects` for up to four independent daytime closed-door stills,
`image_size={width:112,height:112}` and transparent background. Use accepted
native references through its supported conditioning fields only after reference
submission is authorized; the existing 112² house can be an init reference and
native ground a background/style reference. Record exact parameters, seeds,
reference hashes, output count and charged usage for each approved call.
Do not execute the unverified tent script unchanged at 120².

Stop for still acceptance before making derivatives. Then propose `/edit-image-pixen`
with the accepted 112² image, explicit target width/height 112, and
`no_background=true`, one output per call. Its own public API description states
**one generation**. This is the priced recommendation; the earlier unpriced
`/edit-image` proposal is superseded. Do not send unsupported palette/style
fields or claim the provider guarantees alignment. Inspect every derivative
against the approved alpha, static pixels and opening masks; reject drift
rather than resampling, quantizing or silently repairing a failed result:

| Stage | Maximum generated outputs | Dependency |
|---|---:|---|
| Day closed still candidates | 4 | Separate allocation and method approval |
| Night closed base | 1 | Accepted day still |
| Day ajar/open; night ajar/open | 4 | Accepted corresponding day/night base |
| Night flicker phases 1–3 | 3 | Accepted night base and window mask |
| Total ceiling | **12** | Not twelve credits |

The ceiling is four map-object calls plus eight single-image edit calls, with
no reroll allowance. Fewer accepted candidates reduce spend. Night-base edits
must keep structure intact; door edits must change only the doorway. Assemble
24 cells from the accepted bases with direct native pixel copies: duplicate
each day row four times, transfer the three accepted window-phase pixel masks
onto each night door row, and apply only explicitly approved native pixel
corrections. The nine night phase/door combinations beyond phase 0 are not nine
additional paid outputs. Inspect every assembled combination. If transferring
pixels exposes a geometry/palette conflict, stop for a revised method rather
than generating extra frames.

If operator preflight cannot support native 112² or the chosen edit request,
return an alternative before the first paid call. If a paid result fails
acceptance, stop further submissions and return a revised method. Do not resize, quantize,
automatically retry/rerun a rejected method, or change geometry. Multi-image
editing is a documented alternative, not the priced or approved method here.

## Cost and stop controls

[budget.json](budget.json) is the machine-readable conditional ceiling.
The operator measured one generation per map-object candidate; the retained
public OpenAPI operation `/edit-image-pixen` explicitly states one generation
per edited image. The proposal therefore estimates **12 generations maximum**:
up to four day stills plus eight edits. This is a separate, **unapproved** house
allocation, with zero extra rerolls. No USD/credit conversion is needed for the
generation-unit proposal. This is not a guarantee of current account billing,
failed-call charging or provider quality.

Stage the authorization: first propose one native daytime still, expected one
generation, then inspect its raw result and actual charged usage before any
further submission. An accepted still is required before derivatives. Keep the
remaining proposal conditional on that result; stop on an unexplained charge
or rejected method. Record before/after account balances and the operation's
usage receipt; delayed balance updates require reconciliation, not another POST.
The first pilot is not authorized by this brief, and none has been submitted.

The public Pro editing tool has a different published cost (10 generations for
one frame up to 256 px); it is **not** the selected Pixen operation. Do not apply
that price to `/edit-image-pixen`, silently substitute Pro, or convert the API
page's provisional USD examples into subscription generations.

Furniture remains **136/250 spent, 114 reserved remaining**. Balance **829** is
recorded context only. Neither funds this house. The obsolete **976 estimate**
grants nothing. Preserve the five held furniture originals and paired Square
paintings unchanged. No asset from those holds enters this pack as a candidate.

Stop before any paid call while prices/allocation/method remain unapproved.
After authorization, stop on reaching either the approved output or monetary
ceiling, any unexplained charge, rejected geometry/palette/alignment, wrong
output size/count, missing reference support, service failure or ambiguous job
status. Reconcile the existing job and usage before any retry; never submit a
replacement automatically. A rejected candidate still consumes the authorized
ceiling if charged. Record rejection reasons and seek a revised allocation or
method instead of silently extending it.

## Separate checkpoints

1. **Generation authorization — NOT GRANTED.** Operator verifies README/script,
   the priced endpoint proposal and actual charge accounting, then owner approves the
   exact endpoint sequence, reference submission, output cap and separate house
   spending cap. This preparation ticket is not that approval.
2. **Still acceptance — NOT GRANTED.** Review native day candidate on accepted
   ground at actual scale and unchanged cameras. Record accepted file/hash;
   none accepted means stop, not automatic rerolls.
3. **Art acceptance — NOT GRANTED.** Review day/night bases and masks, all three
   door states and four phases, paired alpha equality, static structure pixels,
   opening-only flicker, ground contact and unchanged Stage/Plan/peeks. Record
   accepted sheet hashes and evidence; authorize corrections explicitly.
4. **Integration/publication — HELD.** Later leased work wires door/night states
   and submits accepted artifacts/manifest changes. Art acceptance alone does
   not authorize uploads, credentials, CDN metadata publication or deployment.

Docs-only review: validate examples, geometry, links and reference hashes. Game
lint, typecheck, unit and browser runs are not needed for this preparation under
the ticket's explicit exemption; final game integration/release gates remain.
