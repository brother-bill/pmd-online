import type { HttpClient } from '@angular/common/http';
import { LayoutSeedResponseSchema, pmdSeeds } from '@singularity/pmd-contracts';
import { pmdRoute } from '../../../shared/lib/http/pmd-route';
import { GENERATOR_VERSION } from '../lib/dungeon-generator/generator-version';

/** How one `GET /pmd/seeds/layout` ended, before `LayoutSeedService` reads it. */
export type LayoutSeedReply =
    | { readonly kind: 'salted'; readonly layoutSeed: number }
    | { readonly kind: 'retired' }
    | { readonly kind: 'unanswered'; readonly timedOut: boolean };

/**
 * `GET /pmd/seeds/layout` for one public seed (unsigned), under this build's
 * generator version, bounded by `timeoutMs`.
 *
 * Its own chunk, loaded by `LayoutSeedService` on its first question: the
 * route definition and its schema are not part of the title screen's boot
 * closure (`scripts/boot-js.mjs`).
 */
export async function fetchLayoutSeed(http: HttpClient, seed: number, timeoutMs: number): Promise<LayoutSeedReply> {
    const answer = await pmdRoute(
        pmdSeeds.pmdGetLayoutSeed,
        { query: { generator: String(GENERATOR_VERSION), seed: String(seed) } },
        { http, schema: LayoutSeedResponseSchema, timeoutMs },
    );
    if (answer.ok) {
        // An answer for another generator or another seed is not this
        // run's: a proxy's stale copy, or a server that misread the ask.
        const { generator, seed: echoed, layoutSeed } = answer.data;
        return generator === GENERATOR_VERSION && echoed === seed ? { kind: 'salted', layoutSeed } : { kind: 'unanswered', timedOut: false };
    }
    if (answer.status === 410) return { kind: 'retired' };
    return { kind: 'unanswered', timedOut: answer.refusal === 'timeout' };
}
