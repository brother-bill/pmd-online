# #3112: the game fills the window on desktop

PR evidence for "Desktop: the game fills the window (no gray side bars)".
The e2e build was driven headlessly through `__pmdTestApi` on 2026-10-29.

- `before-after-*.jpg`: the square, before on the left and after on the right.
  - 2560x1305 and 1920x947 are maximized browser windows. They had 120 and
    118 px gray side bars and now have none. The game is 2118 and 2190 wide.
  - 2560x1440, 1920x1080 and the 390x844 phone are unchanged.
- `after-scenes.jpg`, at 2560x1305: the Guild Grounds, the plot (its own
  in-canvas letterbox bands, which are correct), the house interior, the
  title screen, Tiny Woods B1F, and the square after a live resize to
  1920x947.
