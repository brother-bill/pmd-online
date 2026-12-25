# Your Guild's corner in the hall

Doc 102 §4, idea 1. The Guild's banner hangs on the post beside the Guild
Roll, with four guildmates' lead Pokémon on the floor below it. Walking up to
one opens their player card, with Visit home when their home is open to you.
Every name is made up.

| Screen | The corner | A guildmate's card |
|---|---|---|
| Desktop, 1440×810 | [picture](desktop-corner.png) | [picture](desktop-card.png) |
| Phone upright, 390×844 | [picture](phone-upright-corner.png) | [picture](phone-upright-card.png) |
| Phone sideways, 844×390 | [picture](phone-sideways-corner.png) | [picture](phone-sideways-card.png) |

## The banner: three versions

[All three on the same wall](banner-versions.png), at real size.

| Version | Every emblem and every color | Verdict |
|---|---|---|
| **B: linen cloth on the left post** | [sheet](banners-linen-cloth.png), and [all 144 color pairs](banners-linen-cloth-colors.png) | **Used.** Nothing covers it, every color reads on the linen, and it stays clear of the window and the clock |
| A: dyed cloth on the right post | [sheet](banners-dyed-cloth.png) | The leaves cover a corner of the emblem, and the bush the foot of the cloth |
| C: wooden sign on the brick | [sheet](banners-wooden-sign.png) | A sign, not a banner, and it crowds the Guild Roll's board |

The version in use is 33×49 pixels with its cords and shadow, where the
first banner was 64×64. It is drawn in the hall's own way: the same pixel
size, brown lines, the coarse palette, light from the upper left and a shadow
on the wall.

A player can make 13,824 emblems (8 shapes, 12 symbols, 12 × 12 colors), too
many for one picture. Each sheet shows all 96 shape and symbol pairs once, and
every color once as the first color and once as the second.

## What read badly, and what fixed it

| What | Fix |
|---|---|
| Sun and Compass were the same cross in the emblem's small art | The banner has its own twelve symbols: the sun has rays, the compass a dial and a needle |
| Flame and Drop were nearly the same bead | The flame has tongues |
| Wing was a blob, Paw fell apart, Bolt was a splinter, Beacon a bell | Redrawn: feathers, four toes, a full bolt, a lantern with a flame |
| A dark symbol on a dark shape (Crimson, Violet, Navy or Slate) was lost | Its outline turns light wherever a dark one would not reach 3:1 |

`scripts/capture-guild-corner.cjs` and `scripts/guild-banner-sheets.ts` take
these again. Which guildmate stands on which spot changes with the game day.
