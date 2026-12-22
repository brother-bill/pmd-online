# The Guild Roll's list: today, a grid, and one-line rows

The owner, 2026-12-22: the registered guilds list was "taking up way too much
space/height. lots of blank space. needs to be better spaced/perhaps a grid
list of squares", with a preview to confirm it.

Each sheet has three columns (today, **A** the grid, **B** one-line rows in two
columns) and three rows (one guild, three guilds, a full page of eight). Every
guild is made up; "Wandering Moonlight Crew" has the longest name the rules
allow (24 letters).

| Screen | Normal UI size | Largest UI size |
|---|---|---|
| Phone upright, 360×780 | [sheet](phone-upright-normal.png) | [sheet](phone-upright-largest.png) |
| Phone sideways, 780×360 | [sheet](phone-sideways-normal.png) | [sheet](phone-sideways-largest.png) |
| Desktop, 1920×1080 | [sheet](desktop-normal.png) | [sheet](desktop-largest.png) |

## Where the blank height came from

The guild's card button lays its parts out in a column. The name in it was
styled `flex: 1 1 10em`, meant as a width; in a column that is a height, so
every guild's name stood in a box ten times its letters' height.

## A full page of eight guilds

The height of the list, in CSS px, and how many guilds are wholly on screen
with the list's heading at the top.

| Screen | Today | A. Grid | B. Rows |
|---|---|---|---|
| Phone upright | 2032, 2 on screen | 595, all 8 | 189, all 8 |
| Phone sideways | 2440, none | 353, 4 | 219, all 8 |
| Desktop | 5461, 1 | 812, 4 | 500, all 8 |
| Phone upright, largest size | 4039, 1 | 2394, 1 | 746, 6 |
| Phone sideways, largest size | 4768, none | 1418, none | 429, 2 |
| Desktop, largest size | 10538, none | 3250, none | 968, 4 |

B is the shorter list. It pays for that with the names: on an upright phone
five of the eight are cut off, and at the largest size seven or eight of them
are on every screen. It also has no room for the words "Open to new players",
so a star stands for them, with a key under the list, and at the largest size an upright phone has room
for one column, not two. A cuts none of these
names and keeps the words on each guild.

On both, a name of 24 very wide letters (all W, or 24 kana) ends in an ellipsis
on its second line. It is whole in the button's accessible name and in the
heading of the card the tile opens.

## Taking them again

A is the code on this branch; B was only ever a stylesheet in
[`scripts/capture-guild-roll.cjs`](../../../scripts/capture-guild-roll.cjs),
whose header has the commands.
