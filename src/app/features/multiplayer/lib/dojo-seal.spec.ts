import {
    attestationBytes,
    canonicalHash,
    canonicalJson,
    toBase64,
} from '@singularity/pmd-contracts';
import type {
    AttestationPayload,
    AttestationResponse,
    AttestedPokemon,
    RegisterMirror,
} from '@singularity/pmd-contracts';
import {
    admitSeal,
    attRef,
    checkSeal,
    declDigest,
    DOJO_SEAT_CTX,
    makeSeal,
    mintSparNonce,
    proofBytes,
    SealBook,
    type SealDeclaration,
    type SparSeal,
} from './dojo-seal';
import { MAX_ID_CHARS, parseSparNonce } from './parse';
import { MAX_ATTESTED_ROW_JSON, MAX_SEAL_ATTESTATION_B64 } from './protocol';
import { BALANCE } from '../../../shared/config/balance.config';

/**
 * Doc 62 §4 / §10.3–§10.5, with real WebCrypto and ephemeral keys: one
 * server key standing in for the registry's, and one device key per
 * (device, account), exactly as lane 3 will hold them.
 */

const NOW = new Date('2026-10-16T12:00:00Z');
const LATER = Date.parse('2026-10-17T11:00:00Z');

const MIRROR: RegisterMirror = {
    level: 12,
    xp: 340,
    moves: ['thunder-shock', 'growl'],
    iq: 5,
    heldItem: null,
    statBoosts: { atk: 0, def: 0, spAtk: 1, spDef: 0, speed: 0, maxHp: 2 },
};

async function keyPair() {
    const pair = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']);
    const publicKey = toBase64(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)));
    return { privateKey: pair.privateKey, publicKey };
}

type Server = Awaited<ReturnType<typeof keyPair>> & {
    sign(body: AttestationPayload): Promise<AttestationResponse>;
};

async function server(): Promise<Server> {
    const key = await keyPair();
    return {
        ...key,
        async sign(body) {
            const bytes = attestationBytes(body);
            const sig = await crypto.subtle.sign('Ed25519', key.privateKey, bytes);
            return { payload: toBase64(bytes), sig: toBase64(new Uint8Array(sig)) };
        },
    };
}

async function row(id: string, overrides: Partial<AttestedPokemon> = {}, mirror = MIRROR): Promise<AttestedPokemon> {
    return {
        id,
        species: 'pikachu',
        dexNo: 25,
        shiny: false,
        mirrorHash: await canonicalHash(mirror),
        level: mirror.level,
        moves: [...mirror.moves],
        ...overrides,
    };
}

function payload(holderKey: string | null, pokemon: AttestedPokemon[], overrides: Partial<AttestationPayload> = {}) {
    return {
        user: 42,
        teamName: 'Team Spark',
        rankTier: 1,
        issuedAt: '2026-10-16T11:00:00Z',
        expiresAt: '2026-10-17T11:00:00Z',
        pokemon,
        ...(holderKey !== null && { holder: { alg: 'Ed25519' as const, key: holderKey } }),
        ...overrides,
    };
}

const decl = (overrides: Partial<SealDeclaration> = {}): SealDeclaration => ({
    pokemonId: 'row-a',
    species: 'pikachu',
    dexNo: 25,
    shiny: false,
    mirror: MIRROR,
    ...overrides,
});

/** A server, one account's device, its signed roster (rows a and b), and a nonce. */
async function scene() {
    const registry = await server();
    const device = await keyPair();
    const rows = [await row('row-a'), await row('row-b', { species: 'eevee', dexNo: 133 })];
    const att = await registry.sign(payload(device.publicKey, rows));
    const n = mintSparNonce();
    const book = new SealBook();
    book.setEpoch(1);
    book.setNonce(n);
    const seal = (overrides: { peer?: string; decl?: SealDeclaration; att?: AttestationResponse; n?: string } = {}) =>
        makeSeal({
            privateKey: device.privateKey,
            peer: overrides.peer ?? 'alice',
            n: overrides.n ?? n,
            att: overrides.att ?? att,
            decl: overrides.decl ?? decl(),
        });
    const check = (sealed: SparSeal, from = 'alice', nonce: string | null = n) =>
        checkSeal(sealed, { from, nonce, att: sealed.att, publicKey: registry.publicKey, now: NOW });
    const admit = (from: string, sealed: SparSeal | null, now = NOW) =>
        admitSeal(book, from, sealed, { publicKey: registry.publicKey, now: () => now });
    return { registry, device, rows, att, n, book, seal, check, admit };
}

describe('dojo seal — canonical bytes (§10.3)', () => {
    it('signs the canonical JSON of { ctx, peer, n, att, decl }, keys sorted', () => {
        const bytes = proofBytes({ peer: 'p', n: 'N', att: 'A', decl: 'D' });
        expect(new TextDecoder().decode(bytes)).toBe(
            `{"att":"A","ctx":"${DOJO_SEAT_CTX}","decl":"D","n":"N","peer":"p"}`,
        );
        expect(DOJO_SEAT_CTX).toBe('pmd-dojo-seat/1');
    });

    it('hashes the signed bytes as received for attRef, and the declaration for declDigest', async () => {
        const bytes = new TextEncoder().encode('{"b":1,  "a":2}');
        const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
        expect(await attRef(toBase64(bytes))).toBe([...digest].map(b => b.toString(16).padStart(2, '0')).join(''));
        expect(await declDigest(decl())).toBe(await canonicalHash(decl()));
        expect(await declDigest(decl())).toMatch(/^[0-9a-f]{64}$/);
    });

    it('mints a nonce its own parser accepts, fresh every time', () => {
        const a = mintSparNonce();
        expect(parseSparNonce(a)).toBe(a);
        expect(mintSparNonce()).not.toBe(a);
    });

    it('makes a seal whose proof and attRef verify', async () => {
        const s = await scene();
        const sealed = await s.seal();
        expect(sealed.attRef).toBe(await attRef(s.att.payload));
        expect(sealed.proof).toHaveLength(88);
        expect(await s.check(sealed)).toEqual({
            ok: true,
            seat: {
                user: 42,
                expiresAt: LATER,
                attRef: sealed.attRef,
                declDigest: await declDigest(decl()),
                decl: decl(),
            },
        });
    });
});

describe('dojo seal — the four checks (§4), in order', () => {
    it('check 1: no key, no bytes, a bad server signature, an expired or holder-less attestation', async () => {
        const s = await scene();
        const sealed = await s.seal();
        expect(await checkSeal(sealed, { from: 'alice', nonce: s.n, att: s.att, publicKey: '', now: NOW }))
            .toEqual({ ok: false, reason: 'no-key' });
        expect(await s.check({ ...sealed, att: undefined })).toEqual({ ok: false, reason: 'no-attestation' });
        const forger = await server();
        expect(await checkSeal(sealed, { from: 'alice', nonce: s.n, att: s.att, publicKey: forger.publicKey, now: NOW }))
            .toEqual({ ok: false, reason: 'bad-signature' });
        // Expiry is the VERIFIER's clock: the same seal, read a day on.
        expect(await checkSeal(sealed, {
            from: 'alice', nonce: s.n, att: s.att, publicKey: s.registry.publicKey, now: new Date(LATER),
        })).toEqual({ ok: false, reason: 'expired' });
        const legacy = await s.registry.sign(payload(null, s.rows));
        expect(await s.check(await s.seal({ att: legacy }))).toEqual({ ok: false, reason: 'legacy-attestation' });
    });

    it('check 2: a copied attestation presented from a foreign peer fails the proof', async () => {
        const s = await scene();
        const alices = await s.seal();
        // Mallory replays Alice's whole seal from her own connection…
        expect(await s.check(alices, 'mallory')).toEqual({ ok: false, reason: 'bad-proof' });
        // …or re-signs it for her own label with her own device key.
        const mallory = await keyPair();
        const resigned = await makeSeal({
            privateKey: mallory.privateKey, peer: 'mallory', n: s.n, att: s.att, decl: decl(),
        });
        expect(await s.check(resigned, 'mallory')).toEqual({ ok: false, reason: 'bad-proof' });
        // A declaration edited after signing breaks the same proof.
        expect(await s.check({ ...alices, decl: decl({ pokemonId: 'row-b', species: 'eevee', dexNo: 133 }) }))
            .toEqual({ ok: false, reason: 'bad-proof' });
    });

    it('check 2: an old nonce, no nonce at all, and an attRef that is not these bytes', async () => {
        const s = await scene();
        const old = await s.seal({ n: mintSparNonce() });
        expect(await s.check(old)).toEqual({ ok: false, reason: 'stale-nonce' });
        expect(await s.check(await s.seal(), 'alice', null)).toEqual({ ok: false, reason: 'stale-nonce' });
        const sealed = await s.seal();
        expect(await s.check({ ...sealed, attRef: 'f'.repeat(64) })).toEqual({ ok: false, reason: 'att-mismatch' });
    });

    it('check 3: another owned row is not this one — a missing id, or a row with another identity', async () => {
        const s = await scene();
        // Someone else's row id: not in this attestation at all.
        expect(await s.check(await s.seal({ decl: decl({ pokemonId: 'row-z' }) })))
            .toEqual({ ok: false, reason: 'no-row' });
        // Row a's id fielded as row b's Eevee.
        expect(await s.check(await s.seal({ decl: decl({ species: 'eevee', dexNo: 133 }) })))
            .toEqual({ ok: false, reason: 'row-mismatch' });
        expect(await s.check(await s.seal({ decl: decl({ shiny: true }) })))
            .toEqual({ ok: false, reason: 'row-mismatch' });
        // Row b, honestly declared, is fine: it is the substitution that fails.
        expect((await s.check(await s.seal({ decl: decl({ pokemonId: 'row-b', species: 'eevee', dexNo: 133 }) }))).ok)
            .toBe(true);
    });

    it('check 3: a null mirrorHash is never eligible', async () => {
        const s = await scene();
        const att = await s.registry.sign(payload(s.device.publicKey, [await row('row-a', { mirrorHash: null })]));
        expect(await s.check(await s.seal({ att }))).toEqual({ ok: false, reason: 'unsynced-row' });
    });

    it('check 3: a mirror the server did not sign — level, moves, or only the hash', async () => {
        const s = await scene();
        for (const mirror of [
            { ...MIRROR, level: 13 },
            { ...MIRROR, moves: ['thunder-shock', 'quick-attack'] },
            // Level and moves agree; xp, held item and boosts only the hash sees.
            { ...MIRROR, xp: 341 },
            { ...MIRROR, heldItem: 'oran-berry' },
            { ...MIRROR, statBoosts: { ...MIRROR.statBoosts, atk: 1 } },
        ]) {
            expect(await s.check(await s.seal({ decl: decl({ mirror }) })))
                .toEqual({ ok: false, reason: 'mirror-mismatch' });
        }
    });

    it('check 4: two seats from one account are both refused, whichever verified first', async () => {
        const s = await scene();
        // A second tab: same account, its own device key, its own attestation.
        const tab = await keyPair();
        const tabAtt = await s.registry.sign(payload(tab.publicKey, s.rows));
        const tabSeal = await makeSeal({
            privateKey: tab.privateKey, peer: 'alice-tab', n: s.n, att: tabAtt,
            decl: decl({ pokemonId: 'row-b', species: 'eevee', dexNo: 133 }),
        });
        expect(await s.admit('alice', await s.seal())).toBe(true);
        expect(s.book.statusOf('alice', NOW.getTime())).toBe('eligible');
        expect(await s.admit('alice-tab', tabSeal)).toBe(true);
        expect(s.book.statusOf('alice', NOW.getTime())).toBe('duplicate-user');
        expect(s.book.statusOf('alice-tab', NOW.getTime())).toBe('duplicate-user');
        expect(s.book.sealOf('alice', NOW.getTime())).toBeNull();
        // Another account beside them is unaffected; one tab standing frees the other.
        const bob = await keyPair();
        const bobAtt = await s.registry.sign(payload(bob.publicKey, s.rows, { user: 7 }));
        await s.admit('bob', await makeSeal({ privateKey: bob.privateKey, peer: 'bob', n: s.n, att: bobAtt, decl: decl() }));
        expect(s.book.isEligible('bob', NOW.getTime())).toBe(true);
        await s.admit('alice-tab', null);
        expect(s.book.isEligible('alice', NOW.getTime())).toBe(true);
    });
});

describe('dojo seal — the eligibility book (§6, §10.5)', () => {
    it('a pending verification counts as not eligible', async () => {
        const s = await scene();
        const sealed = await s.seal();
        const admitting = s.admit('alice', sealed);
        expect(s.book.statusOf('alice', NOW.getTime())).toBe('pending');
        expect(s.book.isEligible('alice', NOW.getTime())).toBe(false);
        await admitting;
        expect(s.book.isEligible('alice', NOW.getTime())).toBe(true);
        expect(s.book.sealOf('alice', NOW.getTime())?.declDigest).toBe(await declDigest(decl()));
        expect(s.book.statusOf('nobody', NOW.getTime())).toBe('none');
    });

    it('a new seal voids the old record at once, before any hashing', async () => {
        const s = await scene();
        await s.admit('alice', await s.seal());
        const replacing = s.admit('alice', await s.seal({ decl: decl({ pokemonId: 'row-b', species: 'eevee', dexNo: 133 }) }));
        expect(s.book.statusOf('alice', NOW.getTime())).toBe('pending');
        await replacing;
        expect(s.book.sealOf('alice', NOW.getTime())?.decl.pokemonId).toBe('row-b');
    });

    it('a stale token writes nothing: a new nonce, an epoch move, a departure, a newer seal', async () => {
        const s = await scene();
        const sealed = await s.seal();

        const raced = s.admit('alice', sealed);
        s.book.setNonce(mintSparNonce());
        expect(await raced).toBe(false);
        expect(s.book.statusOf('alice', NOW.getTime())).toBe('none');

        s.book.setNonce(s.n);
        const moved = s.admit('alice', sealed);
        s.book.setEpoch(2);
        expect(await moved).toBe(false);
        expect(s.book.statusOf('alice', NOW.getTime())).toBe('none');

        s.book.setNonce(s.n);
        const left = s.admit('alice', sealed);
        s.book.peerLeft('alice');
        expect(await left).toBe(false);
        expect(s.book.statusOf('alice', NOW.getTime())).toBe('none');

        // Two seals in flight: the older one's result may not land over the newer.
        const newer = await s.seal({ decl: decl({ pokemonId: 'row-b', species: 'eevee', dexNo: 133 }) });
        const first = s.admit('alice', sealed);
        const second = s.admit('alice', newer);
        expect(await first).toBe(false);
        expect(await second).toBe(true);
        expect(s.book.sealOf('alice', NOW.getTime())?.decl.pokemonId).toBe('row-b');
    });

    it('settle refuses a token the book no longer holds, even with a passing check', async () => {
        const s = await scene();
        const arrival = s.book.arrive('alice');
        const token = s.book.begin('alice', arrival, 'd'.repeat(64))!;
        const passing = await s.check(await s.seal());
        expect(s.book.isCurrent(token)).toBe(true);
        s.book.withdraw('alice');
        expect(s.book.isCurrent(token)).toBe(false);
        expect(s.book.settle(token, passing)).toBe(false);
        // And a begin for an overtaken arrival never gets a token at all.
        const older = s.book.arrive('alice');
        s.book.arrive('alice');
        expect(s.book.begin('alice', older, 'd'.repeat(64))).toBeNull();
    });

    it('a new nonce voids every seal, and re-sealing over it restores them', async () => {
        const s = await scene();
        await s.admit('alice', await s.seal());
        const generation = s.book.generation;
        const next = mintSparNonce();
        s.book.setNonce(next);
        expect(s.book.generation).toBeGreaterThan(generation);
        expect(s.book.statusOf('alice', NOW.getTime())).toBe('none');
        // The old seal, resent, is over the old nonce.
        await s.admit('alice', await s.seal());
        expect(s.book.statusOf('alice', NOW.getTime())).toBe('stale-nonce');
        await s.admit('alice', await s.seal({ n: next }));
        expect(s.book.isEligible('alice', NOW.getTime())).toBe(true);
    });

    it('expiry is re-checked on every read, and earliestExpiry names the timer', async () => {
        const s = await scene();
        await s.admit('alice', await s.seal());
        expect(s.book.earliestExpiry()).toBe(LATER);
        expect(s.book.isEligible('alice', LATER - 1)).toBe(true);
        expect(s.book.statusOf('alice', LATER)).toBe('expired');
        expect(s.book.sealOf('alice', LATER)).toBeNull();
    });

    it('expire drops only the lapsed records, so the timer moves on to the next one', async () => {
        const s = await scene();
        const sooner = await s.registry.sign(payload(s.device.publicKey, s.rows, {
            user: 7,
            expiresAt: '2026-10-16T18:00:00Z',
        }));
        await s.admit('alice', await s.seal());
        await s.admit('bob', await s.seal({ peer: 'bob', att: sooner }));
        const soon = Date.parse('2026-10-16T18:00:00Z');
        expect(s.book.earliestExpiry()).toBe(soon);
        expect(s.book.expire(soon - 1)).toEqual([]);
        const generation = s.book.generation;
        expect(s.book.expire(soon)).toEqual(['bob']);
        expect(s.book.generation).toBeGreaterThan(generation);
        expect(s.book.statusOf('bob', soon)).toBe('none');
        expect(s.book.isEligible('alice', soon)).toBe(true);
        expect(s.book.earliestExpiry()).toBe(LATER);
    });

    it('keeps a peer\'s bytes for a later attRef-only seal, until that peer leaves', async () => {
        const s = await scene();
        await s.admit('alice', await s.seal());
        const { att: _att, ...bare } = await s.seal({ decl: decl({ pokemonId: 'row-b', species: 'eevee', dexNo: 133 }) });
        expect(await s.admit('alice', bare)).toBe(true);
        expect(s.book.isEligible('alice', NOW.getTime())).toBe(true);
        // Bytes are per sender: Bob cannot lean on Alice's cache.
        expect(s.book.attFor('bob', bare.attRef)).toBeUndefined();
        s.book.peerLeft('alice');
        await s.admit('alice', bare);
        expect(s.book.statusOf('alice', NOW.getTime())).toBe('no-attestation');
    });

    it('never caches bytes that do not hash to the attRef they arrived under', async () => {
        const s = await scene();
        const other = await s.registry.sign(payload(s.device.publicKey, s.rows, { teamName: 'Other' }));
        const sealed = await s.seal();
        await s.admit('alice', { ...sealed, att: other });
        expect(s.book.attFor('alice', sealed.attRef)).toBeUndefined();
        expect(s.book.statusOf('alice', NOW.getTime())).toBe('no-attestation');
    });

    it('a withdrawal drops the record; clear drops everything', async () => {
        const s = await scene();
        const sealed = await s.seal();
        await s.admit('alice', sealed);
        await s.admit('alice', null);
        expect(s.book.statusOf('alice', NOW.getTime())).toBe('none');
        await s.admit('alice', sealed);
        s.book.clear();
        expect(s.book.statusOf('alice', NOW.getTime())).toBe('none');
        expect(s.book.attFor('alice', sealed.attRef)).toBeUndefined();
        expect(s.book.earliestExpiry()).toBeNull();
    });
});

describe('dojo seal — wire bounds (§10.2)', () => {
    it('MAX_ATTESTED_ROW_JSON is measured: a row at every maximum fits, with its separator', () => {
        const label = 'x'.repeat(MAX_ID_CHARS);
        const widest: AttestedPokemon = {
            id: label,
            species: label,
            dexNo: 1025,
            shiny: false,
            mirrorHash: 'f'.repeat(64),
            level: 100,
            moves: [label, label, label, label],
        };
        const measured = canonicalJson(widest).length + 1;
        expect(measured).toBeLessThanOrEqual(MAX_ATTESTED_ROW_JSON);
        // Measured, not padded: the constant is the measurement.
        expect(MAX_ATTESTED_ROW_JSON).toBe(measured);
        // `true` is never wider than `false`, and a null hash is narrower.
        expect(canonicalJson({ ...widest, shiny: true }).length).toBeLessThan(measured);
        expect(canonicalJson({ ...widest, mirrorHash: null }).length).toBeLessThan(measured);
    });

    it('MAX_SEAL_ATTESTATION_B64 holds a full roster of widest rows and its header', async () => {
        const label = 'x'.repeat(MAX_ID_CHARS);
        const widest: AttestedPokemon = {
            id: label, species: label, dexNo: 1025, shiny: false,
            mirrorHash: 'f'.repeat(64), level: 100, moves: [label, label, label, label],
        };
        const device = await keyPair();
        const full = payload(device.publicKey, Array.from({ length: BALANCE.rosterCap }, () => widest), {
            teamName: label,
            user: Number.MAX_SAFE_INTEGER,
            rankTier: Number.MAX_SAFE_INTEGER,
            issuedAt: '2026-10-16T11:00:00.000Z',
            expiresAt: '2026-10-17T11:00:00.000Z',
        });
        expect(toBase64(attestationBytes(full)).length).toBeLessThanOrEqual(MAX_SEAL_ATTESTATION_B64);
        expect(MAX_SEAL_ATTESTATION_B64 % 4).toBe(0);
    });
});
