import { defineConfig } from 'vitest/config';

/**
 * The order-dependency probe — not used by `pnpm run test`.
 *
 *   pnpm exec ng test --watch=false --runner-config vitest-order-probe.config.ts
 *   PROBE_ORDER=reverse  …same…        # or PROBE_ORDER=seed:7 for a shuffle
 *
 * `@angular/build:unit-test` runs vitest with `isolate: false` and bundles
 * specs over shared chunks, so a module-level singleton is ONE object for
 * every spec file in a worker — and which files share a worker depends on
 * the host's core count and on the spec FILE COUNT. A suite can therefore go
 * red because somebody added an unrelated spec file. This config puts every
 * file in ONE worker in an order you choose, which is the reproduction: if a
 * spec only passes in some orders, it is reading state a previous file left
 * behind.
 *
 * Vitest's own `VITEST_MAX_THREADS`/`_FORKS` env vars do NOT reach this
 * builder — they look like they work and change nothing, which is why the
 * serialisation is done here.
 *
 * A green run in several orders is the evidence; it is not a proof, because
 * a pair that only breaks in one direction can hide in an untried order. Add
 * seeds until you believe it.
 */

function idOf(file: unknown): string {
    if (typeof file === 'string') return file;
    const record = file as { moduleId?: string; filepath?: string };
    return record.moduleId ?? record.filepath ?? String(file);
}

/** Seeded shuffle, so a red order can be replayed exactly. */
function mulberry32(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

class ProbeSequencer {
    async shard<T>(files: T[]): Promise<T[]> {
        return files;
    }

    async sort<T>(files: T[]): Promise<T[]> {
        const mode = process.env['PROBE_ORDER'] ?? 'alpha';
        // Printed because a missing or misspelled --runner-config path is
        // accepted in silence: without this line a probe run that configured
        // nothing looks exactly like one that worked.
        console.error(`[order-probe] ${files.length} spec files, one worker, order=${mode}`);

        const sorted = [...files].sort((a, b) => idOf(a).localeCompare(idOf(b)));
        if (mode === 'reverse') return sorted.reverse();
        if (mode.startsWith('seed:')) {
            const rng = mulberry32(Number(mode.slice(5)) || 1);
            for (let i = sorted.length - 1; i > 0; i--) {
                const j = Math.floor(rng() * (i + 1));
                [sorted[i], sorted[j]] = [sorted[j], sorted[i]];
            }
        }
        return sorted;
    }
}

export default defineConfig({
    test: {
        fileParallelism: false,
        sequence: { sequencer: ProbeSequencer as never },
    },
});
