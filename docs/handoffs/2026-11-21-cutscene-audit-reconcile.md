# pmd-online: cutscene staging audit reconciled with what landed (2026-11-21)

`docs/audit/2026-11-20-cutscene-staging.md` still listed the walk to the
gate (CS-1), Two seats (CS-3), the old well (CS-4), the grief talk (CS-6) and
Hold it for me (CS-7) as `dialogue-only` or `tint-only`. All five are staged
on `main`, and so are the other five filed scenes (CS-2, CS-5, CS-8, CS-9,
CS-10). This change is the audit only. No scene needed staging, so no code,
strings or specs changed.

## Per scene (the brief's five)

| scene | ticket | verdict today | landed in | how it was confirmed |
|---|---|---|---|---|
| `act4.walk`, the walk to the gate | CS-1 | staged already | #1613 | `playWalk`: the pair spawned and walking, the town spawned along the road turning and emoting, Whiscash at the well, the camera following, a fade into the gate. `act4-walk-cutscene.spec.ts` |
| `act4.two-seats`, Two seats | CS-3 | staged already | #1616 | `playTwoSeats`: Tyranitar on the stone, the pair below, Starly flying in and off, sparkles on the map's hand-over, a "…" emote, pans to the stone and the gate. `act4-stone-hill-cutscene.spec.ts` |
| `act2.old-well`, the old well | CS-4 | staged already | #1614 | `playOldWell`: the Partner on the rim, the hero beside it and walking onto the rim on `sit`, turns, a pan to the well. `square-old-well.spec.ts` |
| `act3.grief-talk`, the grief talk | CS-6 | staged already | #1612 | `playGriefTalk`: a fade to the hill, the pair sitting with their backs to the camera, the Partner's turn, a glyph per answer. `grief-talk-cutscene.spec.ts` |
| `act4.hold-it`, Hold it for me | CS-7 | staged already | #1616 | `playHoldIt`: a fade to the hill, the pair sitting, the Partner turning to the hero on the ask, a ♪, a fade back. `act4-stone-hill-cutscene.spec.ts` ("A4-1c … staged") |

Those four specs were run here: 62 tests passed.

## What changed in the audit

- A reconciliation note under the title, and a new section "Reconciled
  2026-11-21: the ten filed scenes" (the bar, a ticket → PR → spec table,
  and the Hold it note).
- The count: today's table (dialogue-only 15, tint-only 2, light 49, staged
  37 of 120) above the audit's table, which is kept.
- The ranked list keeps its order. Ten verdicts are struck through with
  today's verdict beside them, and "filed" says done, with the PRs.
- The ten rows in "The table": their staging, off-stage, verdict and filed
  columns now describe the code.
- The filed-tickets table says all ten landed, and "Re-measuring" says the
  file was reconciled once, for those ten.

## Behavior (decided)

- **The staged bar read with one allowance.** The worst oath, the grief talk
  and Hold it have nobody walking: people standing or sitting. Their whole
  speaking cast is spawned and turns or emotes on cue, with its own camera,
  so they count as `staged`. The section says that on the original wording
  they would be `light`, and gives the square's numbers that way (17
  staged, 8 light).
- **The Trade Post intro is `light`, not `staged`.** Pelipper was already
  on stage at his counter. CS-10 asked for a pan, an sfx and one emote,
  and that is what shipped.
- **Line counts were not re-measured.** They stay the 2026-11-20 figures.
  The one scene whose text changed, A2-4b (#1605, four narrator lines cut,
  ten crowd lines moved into overhead bubbles), says so in its row.
- **Reconciled the other five filed scenes too**, because the count could
  not be made true with only the brief's five changed.

## Idea tickets

The brief names #4512, #4514, #4515, #4517 and #4518 as duplicates of
CS-1, CS-3, CS-4, CS-6 and CS-7, in that order. All five scenes were already
staged, so all five tickets can be closed.

## Not verified here

- No e2e. Nothing in the app changed.
