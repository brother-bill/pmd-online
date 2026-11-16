import { setImmediate as realImmediate } from 'node:timers';
import { signal } from '@angular/core';
import { attestationBytes, canonicalHash, mirrorOf, toBase64 } from '@singularity/pmd-contracts';
import type { AttestationPayload, AttestationResponse, AttestedPokemon } from '@singularity/pmd-contracts';
import type { PmdRosterEntry } from '../app/core/services/database/database.service';
import type { SealMaterial, SealRefusal } from '../app/shared/lib/registry/registry-types';
import { attRef, declDigest, proofBytes } from '../app/features/multiplayer/lib/dojo-seal';
import type { SealDeclaration, SparSeal } from '../app/features/multiplayer/lib/dojo-seal';

/**
 * The Dojo seat seal's outside world, for specs that drive a real
 * `DojoSessionService` (doc 62 §10.5): one ephemeral key standing in for the
 * registry's, and per player a device key, a save leader and the attestation
 * the server last signed for it. Real WebCrypto throughout — nothing here
 * fakes a verdict, so a spec proves the seal the lobby actually checks.
 *
 * Production keys never appear: the server key is generated per spec file
 * and handed to the service as `RegistryService.attestationPublicKey()`.
 */

export interface SealServer {
    publicKey: string;
    sign(body: AttestationPayload): Promise<AttestationResponse>;
}

export async function sealServer(): Promise<SealServer> {
    const pair = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']);
    const publicKey = toBase64(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)));
    return {
        publicKey,
        async sign(body) {
            const bytes = attestationBytes(body);
            const sig = await crypto.subtle.sign('Ed25519', pair.privateKey, bytes);
            return { payload: toBase64(bytes), sig: toBase64(new Uint8Array(sig)) };
        },
    };
}

/** A registered leader, the shape `SaveService.getLeader` returns. */
export function sealLeader(id: string, overrides: Partial<PmdRosterEntry> = {}): PmdRosterEntry {
    return {
        id,
        species: 'pikachu',
        dexNo: 25,
        level: 12,
        xp: 340,
        moves: ['thunder-shock', 'growl'],
        heldItem: null,
        iq: 5,
        partySlot: 0,
        registered: true,
        ...overrides,
    } as PmdRosterEntry;
}

/**
 * One player: their save's leader (mutate `leader` to level up, evolve or
 * swap), the leader as the server last synced it (`sync()` is a save push
 * landing), and what `RegistryService.sealMaterial` would answer.
 */
export class SealAccount {
    /** The save, read NOW by the lobby's self-check. */
    leader: PmdRosterEntry;
    /** Set to make `sealMaterial` refuse, as a signed-out or keyless client's does. */
    refusal: SealRefusal | null = null;
    /** Signed an hour ago, good for the next 23 — whatever clock the spec runs on. */
    issuedAt = new Date(Date.now() - 3_600_000).toISOString();
    expiresAt = new Date(Date.now() + 23 * 3_600_000).toISOString();
    /** Rows the server signs beyond the leader's (another owned Pokémon). */
    extraRows: AttestedPokemon[] = [];
    private synced: PmdRosterEntry;
    private device: Promise<CryptoKeyPair & { publicKey64: string }> | null = null;
    private signed: { key: string; response: Promise<AttestationResponse> } | null = null;

    constructor(
        private readonly server: SealServer,
        readonly user: number,
        leader: PmdRosterEntry,
    ) {
        this.leader = leader;
        this.synced = structuredClone(leader);
    }

    /** `RegistryService.attestationPayload`: moves whenever a fresher attestation lands. */
    readonly attestationPayload = signal<object | null>(null);

    /** A save push landed: the server's row follows the save again, and a new attestation is published. */
    sync(): void {
        this.synced = structuredClone(this.leader);
        this.attestationPayload.set({});
    }

    /** `SaveService.getLeader`, a fresh copy every read. */
    readonly getLeader = async (): Promise<PmdRosterEntry> => structuredClone(this.leader);

    /** `RegistryService.sealMaterial`. */
    readonly sealMaterial = async (): Promise<SealMaterial> => {
        if (this.refusal) return { ok: false, reason: this.refusal };
        const device = await this.deviceKey();
        const payload = await this.payload(device.publicKey64);
        const response = await this.response(payload);
        return {
            ok: true,
            response,
            payload,
            devicePublicKey: device.publicKey64,
            sign: async bytes =>
                new Uint8Array(await crypto.subtle.sign('Ed25519', device.privateKey, bytes)),
        };
    };

    /**
     * The seal this player's client would send as `peer` over nonce `n` —
     * for a spec that plays a peer by hand rather than running its lobby.
     */
    async sealOver(peer: string, n: string): Promise<SparSeal> {
        const material = await this.sealMaterial();
        if (!material.ok) throw new Error(`no seal material: ${material.reason}`);
        const decl: SealDeclaration = {
            pokemonId: this.leader.id,
            species: this.leader.species,
            dexNo: this.leader.dexNo,
            shiny: this.leader.shiny === true,
            mirror: mirrorOf(this.leader),
        };
        const ref = await attRef(material.response.payload);
        const proof = await material.sign(proofBytes({ peer, n, att: ref, decl: await declDigest(decl) }));
        return { n, attRef: ref, att: material.response, decl, proof: toBase64(proof) };
    }

    private async payload(holderKey: string): Promise<AttestationPayload> {
        const mirror = mirrorOf(this.synced);
        const row: AttestedPokemon = {
            id: this.synced.id,
            species: this.synced.species,
            dexNo: this.synced.dexNo,
            shiny: this.synced.shiny === true,
            mirrorHash: await canonicalHash(mirror),
            level: mirror.level,
            moves: [...mirror.moves],
        };
        return {
            user: this.user,
            teamName: `Team ${this.user}`,
            rankTier: 1,
            issuedAt: this.issuedAt,
            expiresAt: this.expiresAt,
            pokemon: this.synced.registered === true ? [row, ...this.extraRows] : [...this.extraRows],
            holder: { alg: 'Ed25519', key: holderKey },
        };
    }

    /** One signature per distinct payload, so an unchanged attestation keeps its attRef. */
    private response(payload: AttestationPayload): Promise<AttestationResponse> {
        const key = JSON.stringify(payload);
        if (this.signed?.key !== key) this.signed = { key, response: this.server.sign(payload) };
        return this.signed.response;
    }

    private deviceKey(): Promise<CryptoKeyPair & { publicKey64: string }> {
        this.device ??= (async () => {
            const pair = await crypto.subtle.generateKey('Ed25519', false, ['sign', 'verify']);
            const raw = await crypto.subtle.exportKey('raw', pair.publicKey);
            return { ...pair, publicKey64: toBase64(new Uint8Array(raw)) };
        })();
        return this.device;
    }
}

/**
 * Real WebCrypto settles on Node's thread pool, which fake timers do not
 * drive. This counts the operations in flight so a spec can wait for them
 * to finish — never for a wall-clock interval. Install once per file.
 */
export function trackSubtleCrypto(): { inFlight(): number; started(): number; restore(): void } {
    const subtle = globalThis.crypto.subtle as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
    const names = ['digest', 'sign', 'verify', 'importKey', 'exportKey', 'generateKey'] as const;
    const originals = new Map<string, PropertyDescriptor | undefined>();
    let inFlight = 0;
    let started = 0;
    for (const name of names) {
        originals.set(name, Object.getOwnPropertyDescriptor(subtle, name));
        const original = subtle[name].bind(subtle);
        Object.defineProperty(subtle, name, {
            configurable: true,
            writable: true,
            value: (...args: unknown[]) => {
                inFlight++;
                started++;
                return original(...args).finally(() => inFlight--);
            },
        });
    }
    return {
        inFlight: () => inFlight,
        started: () => started,
        restore: () => {
            for (const [name, descriptor] of originals) {
                if (descriptor) Object.defineProperty(subtle, name, descriptor);
                else delete subtle[name];
            }
        },
    };
}

/** One turn of the REAL event loop, which is where WebCrypto's results land. */
export const realTurn = (): Promise<void> => new Promise(resolve => realImmediate(resolve));
