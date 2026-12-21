# Mega Evolution look: previews

The owner asked for previews first (2026-12-21). The code is
`src/app/features/dungeon/lib/mega-look.ts`, behind
`BALANCE.megaLook.enabled`, which is `false`. Nothing here is drawn in the
game until that flag is turned on.

| File | What it shows |
|---|---|
| `charizard-y-burst.png` | The burst, about a third of the way into its 650 ms: a violet ring, a cyan ring and eight cyan rays fly out from the body. Here it plays over the lasting glow. |
| `charizard-y-glow.png` | The lasting glow on a Charizard that Mega Evolved into Mega Charizard Y. SpriteCollab has no Mega Charizard Y sprite, so the body is drawn as plain Charizard. |
| `blaziken-glow.png` | The same glow on Mega Blaziken, another Mega with no sprite of its own. |

All three are from the e2e build at 1280×720, in Tiny Woods B1F (run seed
7054), with full motion and the video preset headless Chromium's Auto chose
(a software renderer, so very likely the two-layer Low form). They were
taken with the flag turned on in a local build.

- **Who gets it:** the burst plays on every Mega Evolution: your own leader,
  or a teammate's ghost when their `megaEvolve` cue arrives. The glow stays
  on any body whose Mega has no art, as long as the Mega lasts. That can be
  the leader, a party ally that is Mega, or a teammate's ghost. Nineteen
  Megas have no art (`src/app/mega-sprite-sets.spec.ts`). A Mega that has
  its own sprite gets the burst and no glow.
- **How it differs from the other marks:** the shiny sparkle is gold ✦ stars
  that play once. The team shadow is a gold ellipse on the ground. The Mega
  glow is violet with a cyan rim, worn as an upright halo around the body.
  It is never on the ground and never a star. Its violet is at least 3:1
  against both golds, so it can be told apart without seeing hue. The log
  line and the HUD's MEGA tag say the same thing in words.
- **Reduced motion:** the glow holds still at its middle brightness. The
  burst becomes one ring that fades in and out without growing.
- **Phones on the Low preset:** the glow is drawn once, as one fill and one
  rim, and each frame only moves and fades it.
