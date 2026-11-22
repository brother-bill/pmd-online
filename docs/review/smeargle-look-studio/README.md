# Smeargle's look studio: before and after (2026-11-22)

**These are composites, not screenshots of the running game.** This change
was made in a fleet job, and Playwright refuses to run in one (the
superproject's `config/fleet-e2e-guard.mjs`; `FLEET_AGENT_JOB=1` was set),
so the 2560x1440 and 390x844 shots the ticket asks for could not be taken
here. Each image is drawn from the live CDN's own files at 5x, nearest
neighbor: square v5's `base.png`, every object sheet around the booth
(`guild-ampharos`, `counter-lampkeepers`, `dome-*`, `stall-*`) in foot-row
order, and Smeargle's `sprites/0235/0000/Idle-Anim.png` frame placed where
the layout stands him, sorted against those objects by his feet the way the
scene sorts him. There is no shadow, no light map and no evening grade. The
crop is world x 660..860, y 380..540.

| before (`main`) | after (this branch) |
|---|---|
| ![](booth-before-composite.png) | ![](booth-after-composite.png) |

- **Before**: Smeargle at (755,511) facing left, on the plaza in FRONT of
  the empty counter. The live contract names no spot for him, so the
  presence map carried his shipped-square spot across and nudged it to free
  ground.
- **After**: Smeargle at (760,479) facing down, BEHIND the counter. The
  counter (foot row 504) draws over his legs and the round house (foot row
  472) behind him (`SQUARE_V5_TOWNSFOLK_SPOTS`, held by
  `square-studio.spec.ts`).

What the composite cannot show, and what CI's e2e (`smeargle-studio.spec.ts`)
covers in a browser: the walk-up prompt "Smeargle's Look Studio" from the
plaza in front of the counter, his greeting in the story box, and the
player's own card opening with Edit look already open and focus on the
worn piece. That card is the one in `../player-card-polish/`
(`after-own-edit-1280x720.png`, and `after-own-390x844.png` for the band
sheet on a phone); the studio opens it, it does not change it.

To take the real shots, outside a fleet job: `pnpm run e2e:build`, then
from `e2e/`, `PMD_E2E_ASSETS=live npx playwright test smeargle-studio` with a
`page.screenshot` added after the card opens, at 2560x1440 and at 390x844
(touch emulated).
