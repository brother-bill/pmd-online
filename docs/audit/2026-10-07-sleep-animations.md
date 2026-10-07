# Sleep-pose audit — species with no sleep art

Generated 2026-10-07 by `pnpm run audit:sleep-anims` (`scripts/audit-sleep-animations.ts`) against https://assets.tahatime.com.
Re-run it after a sprite upload and commit the result over this file.

A sleeping Pokémon (Sleep, Napping or Nightmare) holds the first of these its sheet has, looping:
`Sleep` → `EventSleep` → `Laying` → its ordinary `Idle` (the last resort).
The sleep badge over its head is drawn either way. The rule lives in
`PMDAnimationDriver.setAsleep` and `SLEEP_POSE_ANIMATIONS` (`sprite-animation-sets.ts`).

## Summary

- Manifests read: 981 (dex 1–1025 with a sprite, plus the Substitute `0000`).
- Coats the game can field: 2023. Of those, **32** (16 species) have no sleep pose and stand in Idle.
- Coats saved by the EventSleep / Laying fallback: 0.
- Every Sleep sheet's facings: 2 with 0, 3271 with 1. The pose is drawn in the one facing the sheet has; waking turns the body back the way it faced.

## Fielded coats with no sleep pose (art to plan)

"Wild spawn" is whether the SPECIES is in any dungeon's wild table today (a mega coat shows only on
an ally holding its stone, or a leader that mega-evolved). The rest still reach a dungeon as
recruits' evolutions, mission clients, bosses or teammates.

| Dex | Species | Coat (variant id) | Wild spawn | Shows while asleep | Note |
| --- | --- | --- | --- | --- | --- |
| 0080 | Slowbro | Mega (`0002`) | yes | Idle |  |
| 0080 | Slowbro | Mega_Shiny (`0002/0001`) | yes | Idle |  |
| 0254 | Sceptile | Mega (`0001`) | yes | Idle |  |
| 0254 | Sceptile | Mega_Shiny (`0001/0001`) | yes | Idle |  |
| 0319 | Sharpedo | Mega (`0001`) | yes | Idle |  |
| 0319 | Sharpedo | Mega_Shiny (`0001/0001`) | yes | Idle |  |
| 0358 | Chimecho | Mega (`0001`) | yes | Idle |  |
| 0358 | Chimecho | Mega_Shiny (`0001/0001`) | yes | Idle |  |
| 0618 | Stunfisk | base (`0000`) | yes | Idle |  |
| 0618 | Stunfisk | Shiny (`0000/0001`) | yes | Idle |  |
| 0683 | Aromatisse | base (`0000`) | yes | Idle |  |
| 0683 | Aromatisse | Shiny (`0000/0001`) | yes | Idle |  |
| 0701 | Hawlucha | Mega (`0001`) | yes | Idle |  |
| 0701 | Hawlucha | Mega_Shiny (`0001/0001`) | yes | Idle |  |
| 0733 | Toucannon | base (`0000`) | yes | Idle |  |
| 0733 | Toucannon | Shiny (`0000/0001`) | yes | Idle |  |
| 0865 | Sirfetch’d | base (`0000`) | yes | Idle |  |
| 0865 | Sirfetch’d | Shiny (`0000/0001`) | yes | Idle |  |
| 0874 | Stonjourner | base (`0000`) | yes | Idle |  |
| 0874 | Stonjourner | Shiny (`0000/0001`) | yes | Idle |  |
| 0879 | Copperajah | base (`0000`) | yes | Idle |  |
| 0879 | Copperajah | Shiny (`0000/0001`) | yes | Idle |  |
| 0883 | Arctovish | base (`0000`) | yes | Idle |  |
| 0883 | Arctovish | Shiny (`0000/0001`) | yes | Idle |  |
| 0929 | Dolliv | base (`0000`) | yes | Idle |  |
| 0929 | Dolliv | Shiny (`0000/0001`) | yes | Idle |  |
| 0945 | Grafaiai | base (`0000`) | yes | Idle |  |
| 0945 | Grafaiai | Shiny (`0000/0001`) | yes | Idle |  |
| 1003 | Ting-Lu | base (`0000`) | no | Idle |  |
| 1003 | Ting-Lu | Shiny (`0000/0001`) | no | Idle |  |
| 1020 | Gouging Fire | base (`0000`) | yes | Idle |  |
| 1020 | Gouging Fire | Shiny (`0000/0001`) | yes | Idle |  |

## Saved by the fallback (EventSleep / Laying)

_None._

## Forms the game never draws in a dungeon today

Female coats and other forms are not picked by `pickSpriteVariant`, so these never show; listed for
completeness, in case a form is ever fielded.

| Dex | Species | Coat (variant id) | Wild spawn | Shows while asleep | Note |
| --- | --- | --- | --- | --- | --- |
| 0000 | Substitute (stand-in) | Turban (`0012`) | no | Idle |  |
| 0006 | Charizard | Gigantamax (`0003`) | yes | Idle |  |
| 0006 | Charizard | Gigantamax_Shiny (`0003/0001`) | yes | Idle |  |
| 0080 | Slowbro | Mega_Altcolor (`0004`) | yes | Idle |  |
| 0110 | Weezing | Galar (`0001`) | yes | Idle | Sleep listed with no directions |
| 0110 | Weezing | Galar_Shiny (`0001/0001`) | yes | Idle | Sleep listed with no directions |
| 0234 | Stantler | Alternate (`0002`) | yes | Idle |  |
| 0234 | Stantler | Alternate_Shiny (`0002/0001`) | yes | Idle |  |
| 0358 | Chimecho | Mega_Altcolor (`0003`) | yes | Idle |  |
| 0358 | Chimecho | Mega_Altcolor_Shiny (`0003/0001`) | yes | Idle |  |
| 0668 | Pyroar | Female (`0000/0000/0002`) | yes | Idle |  |
| 0668 | Pyroar | Shiny_Female (`0000/0001/0002`) | yes | Idle |  |
| 0830 | Eldegoss | Alternate_Shiny (`0001/0001`) | yes | Idle |  |
| 0869 | Alcremie | Gigantamax (`0063`) | yes | Idle |  |
| 0869 | Alcremie | Gigantamax_Shiny (`0063/0001`) | yes | Idle |  |
| 0890 | Eternatus | Eternamax (`0001`) | no | Idle |  |
