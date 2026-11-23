# Code comments and configs: no machine names (audit §1.2, action 9)

Comments and doc strings only. No code, config value or test changed, so
there is no behavior change. Lint and typecheck pass.

## Change

- **Machine names** (every line §1.2 lists): `e2e/helpers/fixtures.ts`,
  `e2e/helpers/turn-relay.ts` (the runner registration script's path and
  the host's LAN went with it), `e2e/network/topology.ts`,
  `e2e/tests/dojo-seal.spec.ts`, `e2e/tests/home-3d.spec.ts` (three),
  `e2e/network/README.md` ("singularity run" is now "CI run"),
  `scripts/e2e-serve.mjs` (two), `vitest.config.ts` (two) and
  `e2e/playwright.config.ts`. Each one names a role now: "the CI runner",
  "the 2-CPU CI runner", "a self-hosted CI runner", "a development box".
- **Fleet vocabulary, where an outside reader could not follow it:**
  - The internal job citations (`fleet/job-608`, `fleet job 6605` and the
    rest) are gone from `game-clock.ts`, `test-api.service.ts`,
    `phaser-gamepad-upstream.spec.ts`, two e2e specs, the title-capture
    and title-film files, and `boss-scene-framing.spec.ts`.
  - "the fleet box" is now "the development box" in the timing notes
    (vitest configs, e2e helpers, dungeon and chess specs).
  - "fleet jobs" is now "automated agent jobs".

## Behavior (decided)

- I left the code that imports `config/fleet-e2e-guard.mjs` alone, with its
  comment ("Fleet agent jobs leave e2e to CI") and the
  `FLEET_AGENT_JOB` check in `mp-two-clients.mjs`. They name real
  identifiers, and making the guard optional is action 15.
- I left superproject paths, CI run ids, `STATUS.md` and the verify skill
  alone. They belong to other audit actions, or §1.2 calls them fine to
  publish.
- `scripts/patch-notes/patch-notes.test.mjs`'s "fixed by the fleet" is test
  data for the internal-name filter, and stays.

## Verification

`pnpm run lint` and `pnpm run typecheck` pass. The unit suite was not run,
because only comments changed. A grep for `hub-eu-1`, `brobot-mc1`, `mc1`
and `fleet/job-` outside `docs/`, `CLAUDE.md`, `AGENTS.md` and the gitleaks
baseline finds nothing.
