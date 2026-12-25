import { defineConfig } from 'vitest/config';
import base from './vitest.dir.config';

/**
 * `pnpm sim:pit`: how deep teams get in the Pit with and without rest floors
 * (doc 97), with and without mini bosses (doc 103), and with which bag (doc
 * 104), on the scoped-run config, pointed at the one harness file instead of
 * the specs. See `src/testing/pit-sim/pit-depth.run.ts` for its
 * environment. It is a tool, not a test: nothing in the suite includes it.
 */
export default defineConfig({
    ...base,
    test: {
        ...base.test,
        include: ['src/testing/pit-sim/*.run.ts'],
        maxWorkers: 1,
    },
});
