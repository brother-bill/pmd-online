# An old build and a new one on the same party floors

Measured 2026-12-30, for the release of the party desync fix (#3806). Two real
Chromium pages in one party over WebRTC: one on the live build (superproject
commit `6570ae2`, this repository's `d678648f8`), one on `main` at `1842cc622`.
Both builds were made and served locally.

**They play together.** Five floors, then a sixth, once with the old build as
the floor host and once with the new one. On all twelve floors both pages built
the same map and held the same state hash at the same place in the host's
stream. The old build took every message that carried the new field `place`, and
ignored the field.

## What was played

Northwind Field at level 100, two Bulbasaur, one seed. Six rounds a floor
beside a wild Pokémon, each player using moves, throwing a Gravelerock and
waiting. A few steps on the arrow keys on floor 1. A third run, new build with
new build, is the control.

| Floor | How the party got there | Old hosts | New hosts | Control |
|---|---|---|---|---|
| 1 | Set out together | in step | in step | in step |
| 2 | Both took the stairs | in step, 3 moves refused | in step | in step |
| 3 | The old build took the stairs, the vote ran out | in step | in step | in step |
| 4 | The new build took the stairs, the vote ran out | in step | in step | in step |
| 5 | The new build fell down a Pitfall, the old one played on | in step | in step | in step |
| 6 | The old build fell down a Pitfall, the new one played on | old build stopped, in step again on arrival | the same | in step |

In the control, "old" and "new" are two pages of the new build.

## Resyncs

| | Old hosts | New hosts | Control |
|---|---|---|---|
| Desync on the new build | 0 | 0 | 0 |
| Desync on the old build | 1 | 1 | none played |
| State hash mismatch | 0 | 0 | 0 |
| Host's floor taken on arrival | 2 | 5 | 5 |
| Intents sent again, or given up on | 0 | 0 | 0 |

- **The one desync is the old build's own Pitfall bug**, the first cause #3806
  fixed. Its engine stops when it falls, so the next round that lands is a
  desync (`cause=desync round=7`). It stayed stopped for about ten seconds,
  until the vote took the party down, and was in step on the next floor. The
  new build beside it lost nothing. Only updating the old page cures it.
- **Taking the host's floor on arrival is the ordinary join.** A guest who lands
  after the host asks for the floor once. The control does the same.

## Refusals

- **No message was refused as unreadable, either way.** Every message each build
  sent in the two mixed runs was given to the other build's own `parse*`
  function: 512 floor events, 82 intents and 5 snapshots from the new build, 531
  events, 65 intents and 3 snapshots from the old one, and all presence.
- **Three moves were refused by the old build as host**, all on floor 2, with
  the reason `sheet`. The old build refuses a teammate's move when another body
  holds that teammate's tile on its board. `main` already resolves it
  (`e12840dad`). The new player was told the move was lost, and its PP was spent;
  throws and waits on that floor worked. Neither other run had one.

## Fields the other build does not know

| Sent by | Field | On | Messages | What the other build did |
|---|---|---|---|---|
| New | `place` | every floor event | 512 | took the event, ignored the field |
| New | `place` | every intent | 82 | took the intent, ignored the field |
| New | `place` | every snapshot | 5 | took the snapshot, ignored the field |
| New | `gd` (gender) | presence | 209 | took the presence, ignored the field |
| New | `tf` (town form of a held item) | presence | 209 | took the presence, ignored the field |
| Old | none | | | |

The new build reads an old build's missing `place` as "not said" and drops
nothing for it.

`place` was 0, the plain floor, in every message: no detour room was entered.
In a detour room the old build cannot tell the room from its floor, as before
the fix.

## How to run it again

Both halves are beside this file as text, each with its commands at the top:
`party-old-new-build-measure.spec.ts.txt` plays the floors and keeps what was
sent, and `party-old-new-build-parse.spec.ts.txt` gives it to the other build's
validators.

`e2e/tests/party-floors.spec.ts` keeps two of these moments in the suite, on one
build. Run against the old build, its Pitfall test fails on that same desync;
its other test, the host leaving, passes there too.

## Open items

- none (cured by updating) An old page that falls down a Pitfall in a party stops
  until the party lands. Nothing the new build sends can start it again.
- none (reported with this audit, no ticket yet) When a teammate's page closes in
  the middle of a floor, the game plays on after about four seconds and the panel
  drops them, but no line says they left.
