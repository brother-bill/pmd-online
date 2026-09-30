import type { TurnCredentials } from '@singularity/pmd-contracts';

/** A set shaped as api-time mints it (doc 52 §2.4): UDP and TCP on 3478, one hour. */
export const SAMPLE_TURN: TurnCredentials = {
    urls: ['turn:turn.pmd-online.com:3478?transport=udp', 'turn:turn.pmd-online.com:3478?transport=tcp'],
    username: '1790000000:user-42',
    credential: 'c2VjcmV0LWhtYWM=',
    ttlSeconds: 3600,
    expiresAt: 1_790_000_000,
};
