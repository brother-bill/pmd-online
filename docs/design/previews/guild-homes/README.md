# The home of the week

Doc 102 §4, idea 6. The Guild's banner in the hall says whose home it is this
week. Walking up to it opens the Guild's card, with Visit home and, below it,
the other guildmates' homes that are open to you. Every name is made up, and
so is the server's answer: its route is not built yet.

| Screen | The banner | The Guild's card |
|---|---|---|
| Desktop, 1440×810 | [picture](desktop-corner.png) | [picture](desktop-card.png) |
| Phone upright, 390×844 | [picture](phone-upright-corner.png) | [picture](phone-upright-card.png) |
| Phone sideways, 844×390 | [picture](phone-sideways-corner.png) | [picture](phone-sideways-card.png) |

The cards are scrolled to the new part. Bo's home is open to friends only, so
it is in the list for a friend and never takes a week.

`node scripts/capture-guild-corner.cjs --homes` takes these again, over a
built e2e app. The banner at that home's gate is in [guild-gate](../guild-gate/README.md).
