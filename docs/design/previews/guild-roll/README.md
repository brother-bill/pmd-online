# The Guild Roll as it shipped

The owner's pick of 2026-12-22, "the grid of squares", with every line of a
tile at one height whether or not the guild is open to new players, and the
page arrows in the dialog's footer. Each sheet shows one guild, three guilds,
and a full page of eight scrolled to its end. Every guild is made up.

| Screen | Normal UI size | Largest UI size |
|---|---|---|
| Phone upright, 360×780 | [sheet](phone-upright-normal.png) | [sheet](phone-upright-largest.png) |
| Phone sideways, 780×360 | [sheet](phone-sideways-normal.png) | [sheet](phone-sideways-largest.png) |
| Desktop, 1920×1080 | [sheet](desktop-normal.png) | [sheet](desktop-largest.png) |

The blank height the owner reported was one line of CSS: the guild's card
button lays its parts out in a column, and the name in it was styled
`flex: 1 1 10em`, meant as a width. In a column that is a height.

A roll of one page draws no pager. The pager is the shared one
(`docs/design/29-retro-lists.md`, "One pager, in the footer where there is
room"). `scripts/capture-guild-roll.cjs` takes these again.
