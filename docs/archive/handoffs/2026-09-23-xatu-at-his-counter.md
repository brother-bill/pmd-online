# Xatu stands at his counter (owner, 2026-09-23)

> "Xatu stands in the wrong spot: he needs to move up and to the right, above
> the carpet, where the other station keepers stand at their stations."

![Before and after, e2e build, hub zoom 4](2026-09-23-xatu-at-his-counter.png)

| | x | y | where |
|---|---|---|---|
| before | 628 | 512 | on the sand in front of the counter, 25 px west of its center |
| after | 653 | 476 | on the carpet, behind the counter, on its center line |

## How the spot was picked

Measured off `feature/hub-world/5327.png` at 8× with a 10 px world grid,
against the keepers already standing at their painted counters:

| keeper | counter x | counter top y | keeper (x, y) | above the top edge |
|---|---|---|---|---|
| Persian (`bank`) | 625–680 | 264 | 653, 259 | 5 px |
| Chansey (`team`) | 745–801 | 264 | 773, 260 | 4 px |
| Kecleon (`shop`/`tmshop`) | 270–320 | 240 | 280/304, 237 | 3 px |
| **Xatu (`appraisal`)** | 626–680 | 480 | **653, 476** | 4 px |

Xatu's carpet runs x 633–673, y 456–480, so x 653 is the middle of both the
carpet and the counter. Facing is unchanged: every station keeper idles `down`
(`DistrictScene`, `driver.setIdle('down')`).

## The one requirement that changed

The ticket asked for "reachable from all eight approach octants". Behind his
counter that cannot hold, for the same reason it does not hold for Persian,
Chansey, Kangaskhan or the Kecleons: the spot is inside the obstacle layer,
and the building sits behind him. The owner's placement came first, so Xatu
joins the reach spec's `acrossACounter` set:

- he is approached from SW, S, SE and E, and the nearest standable point is
  29 px away, inside the 56 px walk-up radius, for every roster body size;
- he loses `swappable`, which the spec checks in both directions (a keeper
  inside the collider layer must not be swappable);
- the nearest other station is the bulletin board, 158 px away, well over
  the 64 px rule.

`public/maps/square.json` is untouched, so the obstacle fixture was not
re-emitted.
