import { webcrypto } from 'node:crypto';
import type { BrowserContext, Route } from '@playwright/test';
import {
    AttestationPayloadSchema,
    attestationBytes,
    canonicalHash,
    mirrorOf,
    toBase64,
    type AttestationPayload,
    type AttestationResponse,
    type RegisterMirrorSource,
} from '@singularity/pmd-contracts';

/**
 * The Guild Register's signer, for the two-peer dojo e2e (doc 62 §9 lane 7).
 *
 * The key pair is generated HERE, per run, and never written anywhere: the
 * public half goes to each client through `__pmdTestApi.useRegistryKey`
 * (`RegistryService.useTestAttestationKey`, refused outside
 * `environment.debugHooks`), and `routeAttestation` answers the client's
 * `POST /api/pmd/registry/attestation { holderKey }` with a payload signed by
 * the private half — exactly the bytes api-time would sign
 * (`attestationBytes`), with the device key the client sent as `holder` and
 * a row per filed Pokémon whose `mirrorHash` is `mirrorOf` over the save,
 * as a landed `PUT /pmd/save` would have left it.
 * No production key is read, and none is committed.
 */

/** A Pokémon as the client's save holds it (`__pmdTestApi.saveLeader`): what its row is signed over. */
export interface LeaderRow extends RegisterMirrorSource {
    id: string;
    species: string;
    dexNo: number;
    shiny?: boolean;
}

export interface RegisterAccount {
    user: number;
    teamName: string;
    /**
     * The rows the register has filed for this account, read when the
     * request lands: the save's leader once it is filed, nothing before
     * (an unregistered fighter, doc 62 §7).
     */
    rows: () => Promise<LeaderRow[]>;
}

export interface RegistrySigner {
    /** base64 of the raw 32-byte Ed25519 public key. */
    readonly publicKey: string;
    sign(payload: AttestationPayload): Promise<AttestationResponse>;
    /** Answer this context's attestation POSTs for `account`. */
    routeAttestation(context: BrowserContext, account: RegisterAccount): Promise<void>;
}

const HOUR_MS = 3_600_000;

export async function registrySigner(): Promise<RegistrySigner> {
    const pair = await webcrypto.subtle.generateKey('Ed25519', false, ['sign', 'verify']) as webcrypto.CryptoKeyPair;
    const publicKey = toBase64(new Uint8Array(await webcrypto.subtle.exportKey('raw', pair.publicKey)));

    const sign = async (payload: AttestationPayload): Promise<AttestationResponse> => {
        const bytes = attestationBytes(AttestationPayloadSchema.parse(payload));
        const sig = new Uint8Array(await webcrypto.subtle.sign('Ed25519', pair.privateKey, bytes));
        return { payload: toBase64(bytes), sig: toBase64(sig) };
    };

    const answer = async (route: Route, account: RegisterAccount): Promise<void> => {
        const request = route.request();
        if (request.method() !== 'POST') return route.fallback();
        const { holderKey } = request.postDataJSON() as { holderKey: string };
        const rows = await account.rows();
        const now = Date.now();
        const response = await sign({
            user: account.user,
            teamName: account.teamName,
            rankTier: 1,
            issuedAt: new Date(now - HOUR_MS).toISOString(),
            expiresAt: new Date(now + 23 * HOUR_MS).toISOString(),
            pokemon: await Promise.all(rows.map(async row => ({
                id: row.id,
                species: row.species,
                dexNo: row.dexNo,
                shiny: row.shiny ?? false,
                mirrorHash: await canonicalHash(mirrorOf(row)),
                level: row.level,
                moves: [...row.moves],
            }))),
            holder: { alg: 'Ed25519', key: holderKey },
        });
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(response) });
    };

    return {
        publicKey,
        sign,
        async routeAttestation(context, account) {
            await context.route('**/api/pmd/registry/attestation', route => answer(route, account));
        },
    };
}
