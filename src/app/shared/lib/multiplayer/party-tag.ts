import { hashString } from '@singularity/pmd-contracts';

/**
 * The party tag (doc 50 §7a.3): three hex digits every member of a party
 * computes from its share code, with no coordination. It rides WORLD presence
 * (`pt`, one of `WORLD_PRESENCE_KEYS`) so several parties visibly share Zosma.
 *
 * 12 bits of a hash, never the code: share codes are 32^6 ≈ 2^30, so about
 * 2^18 codes sit behind each tag and it cannot be walked back to a joinable
 * code. It is cosmetic — two parties can collide, and nothing reads it for
 * membership (your own party is known through `wid`, never through `pt`).
 */
export function partyTag(code: string): string {
    return ((hashString(`pmd-party-tag:${code}`) >>> 0) & 0xfff).toString(16).padStart(3, '0');
}
