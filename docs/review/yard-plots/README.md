# Base camp yard plots: review captures (#4606)

**The captures are not here yet.** They were meant to land in this folder
in the same change as the test that takes them. That change was a fleet
job, and Playwright refuses to run in one (the superproject's
`config/fleet-e2e-guard.mjs`), so nothing could be captured there.

The test is `e2e/tests/home-3d.spec.ts`, "the 7×7 default yard takes a 2×2
well with a walkable ring; Persian sells the 9×9 behind its outline; the 3D
camp keeps every piece where it stood". It attaches six PNGs and, with
`PMD_REVIEW_DIR` set, writes them to that folder too:

| file | what |
|---|---|
| `yard-plots-camp-before-2560x1440.png` | the Forest camp in 3D, 7×7 yard, the well and a pot |
| `yard-plots-camp-before-390x844.png` | the same, phone held upright |
| `yard-plots-preview-2560x1440.png` | Persian's counter, the Ring yard row and its outline preview, before buying |
| `yard-plots-preview-390x844.png` | the same, scrolled to the preview |
| `yard-plots-camp-after-2560x1440.png` | the camp in 3D after the buy, 9×9 yard, both pieces where they stood |
| `yard-plots-camp-after-390x844.png` | the same, phone held upright |

## How to take them (operator, outside a fleet job)

From `apps/pmd-online/`:

```bash
pnpm run e2e:build
cd e2e
PMD_E2E_ASSETS=live PMD_REVIEW_DIR=../docs/review/yard-plots \
  npx playwright test home-3d.spec.ts -g "7×7 default yard"
```

Then commit the six PNGs here. `PMD_E2E_ASSETS=live` reads the real CDN
instead of the disk mirror.

A `ci`-labeled PR run will not provide them on its own. CI uploads the
`playwright-report-pmd-online` artifact only when the suite FAILS, and then
it holds only the failed tests' evidence (`build-sites-site.yml`,
"Collect the failure evidence"). A green run's attachments are never
uploaded.
