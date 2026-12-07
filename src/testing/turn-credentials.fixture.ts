import type { TurnCredentials } from '@singularity/pmd-contracts';

/** A set shaped as api-time mints it (doc 52 §2.4): UDP and TCP on 3478, one hour. */
export const SAMPLE_TURN: TurnCredentials = {
    urls: ['turn:turn.pmd-online.com:3478?transport=udp', 'turn:turn.pmd-online.com:3478?transport=tcp'],
    username: '1790000000:user-42',
    credential: 'c2VjcmV0LWhtYWM=',
    ttlSeconds: 3600,
    expiresAt: 1_790_000_000,
};

/**
 * A `TurnCredentialsService` with no relay: every join gets `null` at once
 * and nothing is fetched. For party specs whose subject is not TURN. Since
 * guests ask for a set at a join too (owner 2026-12-06), the real service
 * would leave a fetch out on the spec's `HttpTestingController` that nobody
 * answers, and a join on the fake clock would wait for it for ever. TURN's
 * own behavior is `turn-credentials.service.spec.ts` and
 * `party-session-turn.spec.ts`, over the real one.
 */
export const NO_TURN = {
    current: async (): Promise<TurnCredentials | null> => null,
    prefetch: (): void => undefined,
    watch: (): (() => void) => () => undefined,
};
