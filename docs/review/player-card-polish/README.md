# Player card polish: before and after (2026-11-21)

Taken from the e2e build in Chromium, live CDN (`PMD_E2E_ASSETS=live`).
"Before" is `main` at 39a529b72 (#1648); "after" is this branch. The peer
card is `zosma-party`'s "A clicks B's ghost" test, which plays player A, with
api-time's card for B stubbed as that spec does. The own card is opened from
Tab → Team → Your card, with the rows clicked by mouse.

| | before | after |
|---|---|---|
| A peer's card, 1280x720 | ![](before-peer-1280x720.png) | ![](after-peer-1280x720.png) |
| Your own card, 1280x720 | ![](before-own-1280x720.png) | ![](after-own-1280x720.png) |
| Edit look, 1280x720 | ![](before-own-edit-1280x720.png) | ![](after-own-edit-1280x720.png) |
| Your own card, portrait phone 390x844 (band sheet) | ![](before-own-390x844.png) | ![](after-own-390x844.png) |

What to look for:

- **Opaque.** Before, "[E] Milotic" and B's name tag read through the card's
  text, and on the phone the chat widget showed through the sheet. After,
  the card is the navy HUD panel, and the walk-up prompt is hidden while a
  card is up.
- **The figure is the hero.** It is drawn nearest-neighbour at a whole-number
  scale of at least 3x, on a stage with a pedestal. It bobs one sprite pixel,
  which a still screenshot cannot show, and stays still under Reduce motion.
- **Records are icon tiles**, and Add friend is the primary button.
- **Focus.** Before, the own card opened from the menu with focus nowhere
  (the after shot has the ring on Edit look). Opening a card by clicking a
  character in the world still leaves focus with the game.

There is no phone shot of a PEER's card: `zosma-party`'s two players are
desktop contexts. The phone sheet is the same component, as the own-card shot
shows.
