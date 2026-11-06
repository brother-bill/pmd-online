# The idle café (owner request 2026-11-06)

Recorded headlessly against the e2e build (`pnpm run e2e:build`, served by
`scripts/e2e-serve.mjs`) at 1280×720, town clock pinned to 13:00 through
`__pmdLighting.setHour`. The Open Kitchen layout, nobody cooking.

- `cafe-idle-2x.webm`: about a minute of the room at 2× speed. Guests walk in
  through the door and along the aisle to a free table, show their order
  bubble, eat (a plate on the table), make the odd remark ("So hungry...",
  "Yum!") and walk back out. Spinda walks from her post to the stoves, crates
  and sink behind the counter and back.
- `cafe-walk-in.png`: a pair on the aisle heading to a table, Spinda at her post.
- `cafe-spinda-at-stove.png`: Spinda at the stove, two guests seated, one remark.

Measured in the same run (`__pmdTestApi.cafeCrowd()`, every 3 s): 2–3 guests
by day (cap 4). Spinda's walk-up point matched her position at every sample.
After `setHour(23)` the room went 2, 2, then 0–1 (night cap 1).

## The street (Guild Grounds)

- `street-2x.webm`, `street-contact.jpg` (one frame every 3 s): the café front
  at the top, the walker placed on the lawn below it. Regulars step out of
  the café's right-hand door leaf (Spinda keeps the left) and stroll down
  between the stump table and the tree line, fading out above the Colosseum,
  or come up the lawn and fade into the door. The lane is checked against
  the map's colliders and the Colosseum's painting in `cafe-street.spec.ts`.
