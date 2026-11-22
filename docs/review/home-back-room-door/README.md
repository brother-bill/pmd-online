# Back room door: screenshots still to take

The brief asked for screenshots at 2560x1440 and 390x844 from the e2e build
on the live CDN. This job could not take them. Playwright refused at config
load: "e2e refused: this fleet runner predates the named-spec allowance
(FLEET_E2E_STATE_DIR is unset), so e2e is left to CI here"
(`config/fleet-e2e-guard.mjs`).

`e2e/tests/home-back-room.spec.ts` takes them when it runs (CI's nightly, a
`ci`-labeled PR, or the operator's shell). Its second test attaches six
captures, three at each size:

- `main-room-2d-<size>.png`: the main room in 2D, with the back room's door
  on the back wall, three cells in from the right corner.
- `main-room-3d-<size>.png`: the same room in 3D walk mode, with the walker
  one cell below the door's step.
- `back-room-3d-<size>.png`: the back room in 3D after walking up into the
  door, with the walker on the back room's own door.

To add them here, from `apps/pmd-online/`:

```bash
pnpm run e2e:build
cd e2e && PMD_E2E_ASSETS=live PMD_REVIEW_DIR=../docs/review/home-back-room-door npx playwright test home-back-room
```
