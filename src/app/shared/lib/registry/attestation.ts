import type { AttestationPayload, SignedAttestation } from './registry-types';

/**
 * Guild attestation verification (doc 28 §7).
 *
 * The register signs a small statement about a player — who they are and how
 * many sealed Pokémon they own — and the client caches it until it expires.
 * Over P2P the payload travels WITH its detached signature, and the receiving
 * peer verifies it against the contracts public key before believing a word
 * of it. That is the whole point: a peer's claim about its own roster is
 * worth nothing, a claim the guild signed is worth exactly as much as the
 * signature checks out.
 *
 * MP-1 still binds (doc 19): a verified attestation may GATE a match. It
 * never writes a roster entry, an unlock or an item into the local save.
 *
 * Pure and Angular-free — the caller passes the key and the SubtleCrypto
 * implementation, so this is testable with a throwaway key pair.
 */

/** ECDSA P-256 / SHA-256 — what the register signs with. */
const ALGORITHM = { name: 'ECDSA', namedCurve: 'P-256' } as const;
const SIGN_PARAMS = { name: 'ECDSA', hash: 'SHA-256' } as const;

/**
 * The register's public key, base64 SPKI.
 *
 * T7a publishes this from `@singularity/pmd-contracts`; until that lands
 * the constant is empty, and an empty key means every attestation fails
 * closed. That is the correct direction to fail: an unverifiable
 * attestation must never be treated as a verified one, and nothing in this
 * ticket's offline face depends on one existing.
 */
export const REGISTRY_PUBLIC_KEY_SPKI_B64 = '';

/**
 * Canonical bytes for signing/verification: JSON with keys in sorted order,
 * UTF-8. Both sides must agree byte-for-byte, and object key order in JS is
 * insertion order — which the network round-trip does not preserve.
 */
export function canonicalAttestationJson(payload: AttestationPayload): string {
    const sorted: Record<string, string | number> = {};
    for (const key of Object.keys(payload).sort()) sorted[key] = payload[key];
    return JSON.stringify(sorted);
}

function base64ToBytes(base64: string): Uint8Array {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
}

/** Import the register's SPKI public key; null when it's absent or malformed. */
export async function importAttestationKey(
    spkiBase64: string,
    subtle: SubtleCrypto,
): Promise<CryptoKey | null> {
    if (!spkiBase64) return null;
    try {
        return await subtle.importKey(
            'spki',
            base64ToBytes(spkiBase64) as unknown as ArrayBuffer,
            ALGORITHM,
            false,
            ['verify'],
        );
    } catch {
        return null;
    }
}

/**
 * Is the signature genuine? Never throws — a malformed payload, a bad
 * base64 blob or a missing key are all just "no".
 */
export async function verifyAttestationSignature(
    signed: SignedAttestation,
    key: CryptoKey | null,
    subtle: SubtleCrypto,
): Promise<boolean> {
    if (!key || !signed?.payload || typeof signed.sig !== 'string') return false;
    try {
        const bytes = new TextEncoder().encode(canonicalAttestationJson(signed.payload));
        return await subtle.verify(
            SIGN_PARAMS,
            key,
            base64ToBytes(signed.sig) as unknown as ArrayBuffer,
            bytes as unknown as ArrayBuffer,
        );
    } catch {
        return false;
    }
}

/** Within its validity window? An expired attestation is not a valid one. */
export function isAttestationFresh(payload: AttestationPayload, now = new Date()): boolean {
    const expires = Date.parse(payload?.expiresAt ?? '');
    if (Number.isNaN(expires)) return false;
    const issued = Date.parse(payload?.issuedAt ?? '');
    if (!Number.isNaN(issued) && now.getTime() < issued) return false;
    return now.getTime() < expires;
}

/** Structurally an attestation payload? Guards anything off the wire. */
export function isAttestationPayload(value: unknown): value is AttestationPayload {
    if (typeof value !== 'object' || value === null) return false;
    const p = value as Record<string, unknown>;
    return (
        typeof p['playerId'] === 'string' &&
        typeof p['registeredCount'] === 'number' &&
        typeof p['issuedAt'] === 'string' &&
        typeof p['expiresAt'] === 'string'
    );
}

/** Fresh AND correctly signed — the only state that counts as verified. */
export async function verifyAttestation(
    signed: SignedAttestation,
    key: CryptoKey | null,
    subtle: SubtleCrypto,
    now = new Date(),
): Promise<boolean> {
    if (!isAttestationPayload(signed?.payload)) return false;
    if (!isAttestationFresh(signed.payload, now)) return false;
    return verifyAttestationSignature(signed, key, subtle);
}
