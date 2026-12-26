# The chat's channel button without its chevron

Doc 84 §3.1. The button that names the channel in use stood beside the fold
arrow with a chevron of its own. It is its name alone now, in one of two looks.
Every name and line is made up, and the connections are staged.

| Screen | Before, A and B side by side |
|---|---|
| Computer, 1440×810 | [picture](desktop.jpg) |
| Phone upright, 390×844 | [picture](phone-upright.jpg) |
| Phone sideways, 844×390 | [picture](phone-sideways.jpg) |

- **A, plain:** the same navy button as the ones beside it.
- **B, orange:** the HUD's own orange, `--dhud-belly`, as the edge, and the
  same orange darkened as the fill. It is one commit, so dropping it leaves A.

B's contrast (WCAG 2.2 AA). `ui-colours.config.spec.ts` holds each pair:

| Pair | Ratio | Needed |
|---|---|---|
| White words on the fill, at rest | 4.72:1 | 4.5:1 |
| White words, hovered / pressed | 5.90:1 / 7.39:1 | 4.5:1 |
| Orange edge on the panel, light end / dark end | 4.12:1 / 5.86:1 | 3:1 |
| Gold focus ring on the fill, at rest | 3.41:1 | 3:1 |
