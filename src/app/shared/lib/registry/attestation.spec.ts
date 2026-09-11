import {
    canonicalAttestationJson,
    importAttestationKey,
    isAttestationFresh,
    isAttestationPayload,
    verifyAttestation,
    verifyAttestationSignature,
} from './attestation';
import type { AttestationPayload } from './registry-types';

const subtle = globalThis.crypto.subtle;
const NOW = new Date('2026-09-10T12:00:00.000Z');

function bytesToBase64(bytes: ArrayBuffer): string {
    const view = new Uint8Array(bytes);
    let binary = '';
    for (const byte of view) binary += String.fromCharCode(byte);
    return btoa(binary);
}

const payload = (overrides: Partial<AttestationPayload> = {}): AttestationPayload => ({
    playerId: 'player-42',
    registeredCount: 137,
    issuedAt: '2026-09-10T11:00:00.000Z',
    expiresAt: '2026-09-10T23:00:00.000Z',
    ...overrides,
});

/** A throwaway guild key pair — the register's real one ships with T7a. */
async function guildKeys() {
    const pair = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
        'sign',
        'verify',
    ]);
    const spki = bytesToBase64(await subtle.exportKey('spki', pair.publicKey));
    return { pair, spki };
}

async function sign(key: CryptoKey, value: AttestationPayload): Promise<string> {
    const bytes = new TextEncoder().encode(canonicalAttestationJson(value));
    return bytesToBase64(
        await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, bytes as unknown as ArrayBuffer),
    );
}

describe('guild attestation (doc 28 §7)', () => {
    it('accepts a genuine, unexpired attestation', async () => {
        const { pair, spki } = await guildKeys();
        const body = payload();
        const signed = { payload: body, sig: await sign(pair.privateKey, body) };
        const key = await importAttestationKey(spki, subtle);

        expect(await verifyAttestation(signed, key, subtle, NOW)).toBe(true);
    });

    it('rejects a tampered payload — the count is what a lobby would trust', async () => {
        const { pair, spki } = await guildKeys();
        const body = payload();
        const sig = await sign(pair.privateKey, body);
        const key = await importAttestationKey(spki, subtle);

        const forged = { payload: payload({ registeredCount: 9999 }), sig };
        expect(await verifyAttestation(forged, key, subtle, NOW)).toBe(false);
        // …and so is a different player claiming this signature
        const stolen = { payload: payload({ playerId: 'someone-else' }), sig };
        expect(await verifyAttestation(stolen, key, subtle, NOW)).toBe(false);
    });

    it("rejects a signature made by somebody else's key", async () => {
        const { pair } = await guildKeys();
        const impostor = await guildKeys();
        const body = payload();
        const signed = { payload: body, sig: await sign(impostor.pair.privateKey, body) };
        const guildKey = await importAttestationKey(
            bytesToBase64(await subtle.exportKey('spki', pair.publicKey)),
            subtle,
        );

        expect(await verifyAttestation(signed, guildKey, subtle, NOW)).toBe(false);
    });

    it('rejects an expired attestation even though the signature is genuine', async () => {
        const { pair, spki } = await guildKeys();
        const body = payload({ expiresAt: '2026-09-10T11:30:00.000Z' });
        const signed = { payload: body, sig: await sign(pair.privateKey, body) };
        const key = await importAttestationKey(spki, subtle);

        expect(await verifyAttestationSignature(signed, key, subtle)).toBe(true);
        expect(await verifyAttestation(signed, key, subtle, NOW)).toBe(false);
        expect(isAttestationFresh(body, NOW)).toBe(false);
    });

    it('rejects one that is not valid yet, and one with no window at all', () => {
        expect(isAttestationFresh(payload({ issuedAt: '2026-09-11T00:00:00.000Z' }), NOW)).toBe(
            false,
        );
        expect(isAttestationFresh(payload({ expiresAt: 'not-a-date' }), NOW)).toBe(false);
    });

    it('fails closed with no key — an unverifiable claim is never a verified one', async () => {
        const { pair } = await guildKeys();
        const body = payload();
        const signed = { payload: body, sig: await sign(pair.privateKey, body) };

        // This is the state the app ships in until T7a publishes the key
        expect(await importAttestationKey('', subtle)).toBeNull();
        expect(await verifyAttestation(signed, null, subtle, NOW)).toBe(false);
        expect(await importAttestationKey('not-base64-spki', subtle)).toBeNull();
    });

    it('survives junk off the wire without throwing', async () => {
        const { spki } = await guildKeys();
        const key = await importAttestationKey(spki, subtle);
        expect(isAttestationPayload(null)).toBe(false);
        expect(isAttestationPayload({ playerId: 'x' })).toBe(false);
        expect(isAttestationPayload(payload())).toBe(true);
        await expect(
            verifyAttestation(
                { payload: payload(), sig: '!!!not base64!!!' },
                key,
                subtle,
                NOW,
            ),
        ).resolves.toBe(false);
    });

    it('canonicalises key order so a re-serialised payload still verifies', async () => {
        const { pair, spki } = await guildKeys();
        const body = payload();
        const sig = await sign(pair.privateKey, body);
        const key = await importAttestationKey(spki, subtle);

        // What a peer hands us has been through JSON — key order is not
        // preserved by anything, so the canonical form must not depend on it.
        const reordered = JSON.parse(
            JSON.stringify({
                expiresAt: body.expiresAt,
                registeredCount: body.registeredCount,
                issuedAt: body.issuedAt,
                playerId: body.playerId,
            }),
        ) as AttestationPayload;
        expect(canonicalAttestationJson(reordered)).toBe(canonicalAttestationJson(body));
        expect(await verifyAttestation({ payload: reordered, sig }, key, subtle, NOW)).toBe(true);
    });
});
