import { defineConfig } from 'vitest/config';
import base from './vitest.dir.config';

/**
 * `pnpm sim:partner`: the partner-AI table (#5608) on the
 * scoped-run config, pointed at the one harness file instead of the specs.
 * See `src/testing/partner-sim/partner-sim.run.ts` for its environment. It is
 * a tool, not a test: nothing in the suite includes it.
 */
export default defineConfig({
    ...base,
    test: {
        ...base.test,
        include: ['src/testing/partner-sim/*.run.ts'],
        maxWorkers: 1,
    },
});
