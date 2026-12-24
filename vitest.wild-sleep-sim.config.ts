import { defineConfig } from 'vitest/config';
import base from './vitest.dir.config';

/**
 * `pnpm sim:wild-sleep`: what sleeping wild Pokémon do to a run (doc 02 §5.2) on the scoped-run config, pointed at the one
 * harness file instead of the specs. See
 * `src/testing/wild-sleep-sim/wild-sleep.run.ts` for its environment. It is a
 * tool, not a test: nothing in the suite includes it.
 */
export default defineConfig({
    ...base,
    test: {
        ...base.test,
        include: ['src/testing/wild-sleep-sim/*.run.ts'],
        maxWorkers: 1,
    },
});
