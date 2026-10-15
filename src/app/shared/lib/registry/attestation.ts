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
