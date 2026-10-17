# Pokemon Mystery Dungeon (the game face)

`pokemon-mystery-dungeon/pokemon-mystery-dungeon.otf`: “Pokemon Mystery Dungeon” by
cheezonpeaz41 (2011), built with FontStruct. One change: a `"` glyph added from its own apostrophe (`CHANGES.txt`). Licensed under Creative Commons
Attribution-ShareAlike 3.0 (http://creativecommons.org/licenses/by-sa/3.0/). Homepage:
https://fontstruct.com/fontstructions/show/524357. The archive's own `license.txt` and
`readme.txt` ship beside it, as its readme requires.

Units/em 2000; hhea ascent 1125, descent -125, line gap 0, so its line box is 0.625 em
(the value `UI_FONT_LINE_HEIGHT` pins). 81 glyphs: ASCII letters and digits with most
punctuation, but no `%`, `/`, `;`, `&` and no accented letters. Those fall back to
Pixel Operator through the CSS font stack (`styles.scss`). The CSS family alias stays
`Pokemon-MD` for Angular and Phaser.

# Pixel Operator

Regular face by Jayvee Enaguas (HarvettFox96), version 2018.10.04-1,
© 2009–2018. CC0 1.0 Universal; the unmodified upstream legal text is
`LICENSE.txt`. Source: https://www.dafont.com/pixel-operator.font
(download: https://dl.dafont.com/dl/?f=pixel_operator).

`PixelOperator.ttf` SHA-256:
`8d805274eaf227855147153182a96a86ff395ddbc7d2d378095af8831b764a3e`.
Only the regular face is shipped. The internal CSS family alias remains
`Pokemon-MD` for existing Angular and Phaser consumers.

The file is unmodified. Units/em: 1600; hhea and OS/2 typo ascent 1300,
descent -300, line gap 72; USE_TYPO_METRICS is set. Its normal line box is
1.045 em. CSS size-adjust of 8/9 preserves the previous font’s cap height
and makes the effective line box 0.9288888889 em. Spanish Latin characters are covered; Japanese and emoji use
fallback faces. See `src/testing/ui-font-metrics.ts` and the UI scale specs
for actual cmap coverage and advance widths.
