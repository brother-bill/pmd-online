# Dev tools: a wider hub, minimize, and a map preview stepper

Owner playtest 2026-11-21. Fleet job 6615, 2026-11-22.

## Screenshots: not captured in this job

The ticket asks for screenshots at 2560x1440 and 390x844 from a
`PMD_E2E_ASSETS=live` Playwright run. A fleet agent job cannot run
Playwright: the superproject's `config/fleet-e2e-guard.mjs` refuses at
config load (`FLEET_AGENT_JOB=1` is set here). So this folder has no
images, and none were faked. What was checked instead:

- `pnpm run e2e:build` builds clean (the AOT template compile, which
  `typecheck` does not cover), with no warnings from the changed components.
- Unit specs for each behavior (listed in the handoff).
- The e2e spec `e2e/tests/map-browser.spec.ts` gained a second test that
  covers the whole journey in a browser, including `toBeInViewport({ ratio: 1 })`
  on Return to where you were at the default viewport and at 390x844. CI runs
  it nightly.

## To capture them (operator's box or CI)

From `apps/pmd-online/`, after `pnpm run e2e:build`:

```bash
cd e2e && PMD_E2E_ASSETS=live npx playwright test map-browser --headed
```

Then, for the files this folder should hold:

| File | What |
|---|---|
| `hub-wide-2560x1440.png` | F3 hub at the default Wide preset |
| `hub-tab-2560x1440.png` | The hub minimized to its tab on the left edge |
| `banner-camp-2560x1440.png` | A camp preview with the stepper banner ("Base camps 3 of 31") |
| `banner-categories-2560x1440.png` | The banner's Category row folded out |
| `browser-return-2560x1440.png` | The map browser reopened on the current map, Return in the footer |
| `hub-390x844.png` | The hub on a phone held upright (full width) |
| `banner-390x844.png` | The banner at the top of the canvas strip |
| `browser-return-390x844.png` | The browser's footer Return, whole |
