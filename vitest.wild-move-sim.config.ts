import { defineConfig } from 'vitest/config';
import base from './vitest.dir.config';

/**
 * `pnpm sim:wild-moves`: the wild-move variance table
 * (docs/audit/wild-move-variance.md §4 and §7) on the scoped-run config,
 * pointed at the one harness file instead of the specs. See
 * `src/testing/wild-move-sim/wild-moves.run.ts` for its environment. It is a
 * tool, not a test: nothing in the suite includes it. Its own folder, so
 * `sim:opening`'s `*.run.ts` glob never picks it up.
 */
export default defineConfig({
    ...base,
    test: {
        ...base.test,
        include: ['src/testing/wild-move-sim/*.run.ts'],
        maxWorkers: 1,
    },
});
