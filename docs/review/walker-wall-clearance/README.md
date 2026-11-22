# Walker wall clearance: screenshots still to take

The brief asked for screenshots at 2560x1440 and 390x844 from the e2e build
on the live CDN. This job could not take them: a fleet agent job cannot run
Playwright at all (`config/fleet-e2e-guard.mjs` refuses at config load,
`FLEET_AGENT_JOB=1`).

`e2e/tests/walker-wall-clearance.spec.ts` writes them when it runs (CI's
nightly, or the operator's shell):

- `<terrain>-doorstep.png` for Forest, Garden and Spring: the walker leaning
  on the house's front from the porch, the door's prompt up.
- `room-ArrowUp.png`, `room-ArrowUp-ArrowLeft.png`, `room-ArrowUp-ArrowRight.png`:
  the walker against the room's back wall and in each back corner.

To add them here, from `apps/pmd-online/`:

```bash
pnpm run e2e:build
cd e2e && PMD_E2E_ASSETS=live npx playwright test walker-wall-clearance
```

Then copy the PNGs from `e2e/test-results/` into this folder. The phone
viewport (390x844) needs a run with the viewport set to that size.
