import { defineConfig } from 'vitest/config';
import base from './vitest.dir.config';

/**
 * `pnpm run fixtures:zone-pixels [name]`: the zone pixel generator
 * (`src/testing/zone-pixels/README.md`). It runs the `*.derive.ts` files on
 * the scoped-run config, so a deriver reads a painting with the same modules,
 * aliases and Phaser stand-in the specs had when they read it themselves.
 * `ZONE_PIXELS=write` writes the fixtures; without it (the `:check` script)
 * each one has to equal the committed file. It is a tool, not a test: nothing
 * in the unit suite includes it, and it needs the paintings (`zone-art.ts`),
 * which the suite never reads.
 */
export default defineConfig({
    ...base,
    test: {
        ...base.test,
        include: ['src/testing/zone-pixels/*.derive.ts'],
        // A deriver decodes paintings and mounts renderers over them; minutes, not seconds.
        testTimeout: 10 * 60_000,
        hookTimeout: 10 * 60_000,
    },
});
