import {
    AttestationResponseSchema,
    PMD_REGISTRY_PUBLIC_KEY,
    verifyAttestation as verifyCanonicalAttestation,
    type AttestationCheck,
} from '@singularity/pmd-contracts';

/**
 * Validate unknown API/cache/peer envelopes, then delegate all cryptography,
 * signed-payload parsing and rejection ordering to the shared contract.
 * A verified roster may gate a match; it never grants save progression.
 */
export async function verifyAttestation(
    response: unknown,
    publicKey = PMD_REGISTRY_PUBLIC_KEY,
    now = new Date(),
): Promise<AttestationCheck> {
    // Preserve the contract's no-key precedence even for legacy cache objects.
    if (!publicKey) return { ok: false, reason: 'no-key' };
    const parsed = AttestationResponseSchema.safeParse(response);
    if (!parsed.success) return { ok: false, reason: 'malformed' };
    return verifyCanonicalAttestation(parsed.data, publicKey, now);
}

/** The two `environment` fields the register's key is chosen from. */
export interface RegistryKeyEnvironment {
    production: boolean;
    /** A local api-time's public half, for a dev build; '' = the published key. */
    registryPublicKey: string;
}

/**
 * The key this build verifies attestations under (ours and a Spar peer's).
 *
 * A production build (the shipped game, and the community build) always
 * takes `PMD_REGISTRY_PUBLIC_KEY`, whatever its environment file says: a
 * player must never be able to choose whose signature the register's seal is.
 * Any other build takes `environment.registryPublicKey` when one is set,
 * because a local api-time signs with its own key (an ephemeral one, unless
 * `PMD_REGISTRY_PRIVATE_KEY` is set there), which never matches the
 * published one. Empty falls back to the published key, and every committed
 * environment leaves it empty (`environment.spec.ts`).
 */
export function registryPublicKeyFor(env: RegistryKeyEnvironment): string {
    if (env.production) return PMD_REGISTRY_PUBLIC_KEY;
    return env.registryPublicKey || PMD_REGISTRY_PUBLIC_KEY;
}
