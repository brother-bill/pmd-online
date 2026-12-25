import { defineConfig } from 'vitest/config';
import base from './vitest.dir.config';

/**
 * `pnpm sim:partner`, the partner-AI table (#5608), and `pnpm
 * sim:team-of-three`, physical against special partners, on the scoped-run
 * config, pointed at their harness files instead of the specs. Each script
 * names its own file; see `partner-sim.run.ts` and `team-of-three.run.ts`
 * under `src/testing/partner-sim/` for their environment. They are tools, not
 * tests: nothing in the suite includes them.
 */
export default defineConfig({
    ...base,
    test: {
        ...base.test,
        include: ['src/testing/partner-sim/*.run.ts'],
        maxWorkers: 1,
    },
});
