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
