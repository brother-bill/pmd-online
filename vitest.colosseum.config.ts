import { defineConfig } from 'vitest/config';
import base from './vitest.dir.config';

/**
 * `pnpm sim:colosseum <command>`: the Colosseum odds harness (doc 64 §9.2)
 * on the scoped-run config, pointed at the one harness file instead of the
 * specs. The command and the shard come in through the environment; see
 * `scripts/colosseum-sim.mjs`. It is a tool, not a test: nothing in the
 * suite includes it.
 */
export default defineConfig({
    ...base,
    test: {
        ...base.test,
        include: ['src/testing/colosseum/*.run.ts'],
        // One file, one long test: a worker per shard is the orchestrator's job.
        maxWorkers: 1,
    },
});
