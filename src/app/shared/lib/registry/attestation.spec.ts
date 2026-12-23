import {
    PMD_REGISTRY_PUBLIC_KEY,
    attestationBytes,
    toBase64,
    type AttestationPayload,
} from '@singularity/pmd-contracts';
import { registryPublicKeyFor, verifyAttestation } from './attestation';

const NOW = new Date('2026-10-14T12:00:00Z');
const payload = (overrides: Partial<AttestationPayload> = {}): AttestationPayload => ({
    user: 42,
    teamName: 'Rescue Team',
    rankTier: 1,
    issuedAt: '2026-10-14T11:00:00Z',
    expiresAt: '2026-10-15T11:00:00Z',
    pokemon: [{
        id: 'server-id', species: 'Pikachu', dexNo: 25, shiny: true,
        mirrorHash: 'mirror-hash', level: 12, moves: ['Thunder Shock'],
    }],
    ...overrides,
});

async function signer() {
    const pair = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']);
    const publicKey = toBase64(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)));
    const signBytes = async (bytes: Uint8Array<ArrayBuffer>) => ({
        payload: toBase64(bytes),
        sig: toBase64(new Uint8Array(await crypto.subtle.sign('Ed25519', pair.privateKey, bytes))),
    });
    return { publicKey, signBytes, sign: (body: AttestationPayload) => signBytes(attestationBytes(body)) };
}

describe('canonical roster attestation adapter', () => {
    it('returns the verified individual roster from the real base64 response shape', async () => {
        const key = await signer();
        const body = payload();
        const response = await key.sign(body);
        expect(typeof response.payload).toBe('string');
        expect(await verifyAttestation(response, key.publicKey, NOW)).toEqual({ ok: true, payload: body });
    });

    it('verifies exact received bytes without reserialising them', async () => {
        const key = await signer();
        const body = payload();
        const bytes = new TextEncoder().encode(JSON.stringify(body, null, 2));
        expect(await verifyAttestation(await key.signBytes(bytes), key.publicKey, NOW))
            .toEqual({ ok: true, payload: body });
    });

    it('rejects roster and identity tampering, including expired forgery, before expiry', async () => {
        const key = await signer();
        const response = await key.sign(payload());
        for (const body of [
            payload({ user: 99 }),
            payload({ pokemon: [{ ...payload().pokemon[0], level: 100 }] }),
            payload({ expiresAt: '2020-01-01T00:00:00Z' }),
        ]) {
            expect(await verifyAttestation({ ...response, payload: toBase64(attestationBytes(body)) }, key.publicKey, NOW))
                .toEqual({ ok: false, reason: 'bad-signature' });
        }
    });

    it('rejects a wrong key and a tampered signature', async () => {
        const key = await signer();
        const other = await signer();
        const response = await key.sign(payload());
        expect(await verifyAttestation(response, other.publicKey, NOW)).toEqual({ ok: false, reason: 'bad-signature' });
        expect(await verifyAttestation({ ...response, sig: toBase64(new Uint8Array(64)) }, key.publicKey, NOW))
            .toEqual({ ok: false, reason: 'bad-signature' });
    });

    it.each(['2026-10-14T12:00:00Z', '2020-01-01T00:00:00Z', 'invalid'])('rejects genuine expiry %s', async expiresAt => {
        const key = await signer();
        expect(await verifyAttestation(await key.sign(payload({ expiresAt })), key.publicKey, NOW))
            .toEqual({ ok: false, reason: 'expired' });
    });

    it('keeps the canonical issuedAt semantics rather than imposing a legacy window', async () => {
        const key = await signer();
        const body = payload({ issuedAt: '2026-10-15T00:00:00Z' });
        expect(await verifyAttestation(await key.sign(body), key.publicKey, NOW)).toEqual({ ok: true, payload: body });
    });

    it('reports no-key before malformed, and rejects legacy or invalid decoded payloads', async () => {
        const key = await signer();
        expect(await verifyAttestation(null, '', NOW)).toEqual({ ok: false, reason: 'no-key' });
        for (const response of [null, { payload: payload(), sig: 'x' }, { payload: '!', sig: '!' },
            await key.signBytes(new TextEncoder().encode(JSON.stringify({ playerId: '42', registeredCount: 999 }))),
            await key.signBytes(new TextEncoder().encode(JSON.stringify({ ...payload(), pokemon: [{ ...payload().pokemon[0], moves: Array<string>(5).fill('Tackle') }] }))),
        ]) {
            expect(await verifyAttestation(response, key.publicKey, NOW)).toEqual({ ok: false, reason: 'malformed' });
        }
    });
});

describe('registryPublicKeyFor', () => {
    const local = `${'B'.repeat(43)}=`;

    it('a production build verifies under the published key, whatever its environment names', () => {
        expect(registryPublicKeyFor({ production: true, registryPublicKey: '' })).toBe(PMD_REGISTRY_PUBLIC_KEY);
        expect(registryPublicKeyFor({ production: true, registryPublicKey: local })).toBe(PMD_REGISTRY_PUBLIC_KEY);
    });

    it('a dev build verifies under a local api-time\'s key when it names one', () => {
        expect(registryPublicKeyFor({ production: false, registryPublicKey: local })).toBe(local);
    });

    it('a dev build that names none falls back to the published key', () => {
        expect(registryPublicKeyFor({ production: false, registryPublicKey: '' })).toBe(PMD_REGISTRY_PUBLIC_KEY);
    });

    it('a seal signed by a local key verifies only under the key the dev build named', async () => {
        const key = await signer();
        const response = await key.sign(payload());
        const devKey = registryPublicKeyFor({ production: false, registryPublicKey: key.publicKey });
        expect(await verifyAttestation(response, devKey, NOW)).toEqual({ ok: true, payload: payload() });
        const shipped = registryPublicKeyFor({ production: true, registryPublicKey: key.publicKey });
        expect((await verifyAttestation(response, shipped, NOW)).ok).toBe(false);
    });
});
