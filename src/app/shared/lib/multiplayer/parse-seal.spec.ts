import { toBase64 } from '@singularity/pmd-contracts';
import { MAX_ID_CHARS, parseSparNonce, parseSparRefuse, parseSparSeal, parseSparSeals } from './parse';
import { MAX_SEAL_ATTESTATION_B64, MAX_WIRE_SEATS } from './protocol';

/**
 * Doc 62 §10.2's bounds table, one row at a time. The seal's cryptography is
 * `dojo-seal.spec.ts`'s; this is only the shape gate in front of it, so the
 * bytes here are well-formed rather than signed.
 */

const bytes = (length: number, fill = 0) => toBase64(new Uint8Array(length).fill(fill));
const NONCE = bytes(16, 7);
const SIG = bytes(64, 9);
const HEX = 'a'.repeat(64);

const mirror = () => ({
    level: 12,
    xp: 340,
    moves: ['thunder-shock', 'growl'],
    iq: 5,
    heldItem: null,
    statBoosts: { atk: 0, def: 0, spAtk: 1, spDef: 0, speed: 0, maxHp: 2 },
});

const decl = () => ({ pokemonId: 'row-a', species: 'pikachu', dexNo: 25, shiny: false, mirror: mirror() });

const seal = (): Record<string, unknown> => ({
    n: NONCE,
    attRef: HEX,
    att: { payload: bytes(30), sig: SIG },
    decl: decl(),
    proof: SIG,
});

const withField = (path: string[], value: unknown): Record<string, unknown> => {
    const raw = structuredClone(seal());
    let at: Record<string, unknown> = raw;
    for (const key of path.slice(0, -1)) at = at[key] as Record<string, unknown>;
    at[path[path.length - 1]] = value;
    return raw;
};

describe('parseSparNonce — base64, 24 chars, 16 bytes', () => {
    it('accepts exactly 16 bytes in canonical padding', () => {
        expect(parseSparNonce(NONCE)).toBe(NONCE);
        expect(NONCE).toHaveLength(24);
    });

    it.each([
        ['15 bytes', bytes(15)],
        ['17 bytes', bytes(17)],
        ['unpadded', NONCE.replace(/=+$/, '')],
        ['a second spelling of the same bytes', `${NONCE.slice(0, 21)}x==`],
        ['url-safe alphabet', `${'-'.repeat(21)}A==`],
        ['not base64', '!'.repeat(24)],
        ['a number', 16],
        ['empty', ''],
    ])('refuses %s', (_label, raw) => {
        expect(parseSparNonce(raw)).toBeNull();
    });
});

describe('parseSparSeal — §10.2 bounds', () => {
    it('rebuilds a well-formed seal from known fields only', () => {
        const raw = { ...seal(), extra: 'dropped' };
        expect(parseSparSeal(raw)).toEqual(seal());
        const { att: _att, ...bare } = seal();
        expect(parseSparSeal(bare)).toEqual(bare);
    });

    it('attRef is 64 lowercase hex', () => {
        expect(parseSparSeal(withField(['attRef'], 'A'.repeat(64)))).toBeNull();
        expect(parseSparSeal(withField(['attRef'], 'a'.repeat(63)))).toBeNull();
        expect(parseSparSeal(withField(['attRef'], 'a'.repeat(65)))).toBeNull();
        expect(parseSparSeal(withField(['attRef'], 'g'.repeat(64)))).toBeNull();
    });

    it('proof and att.sig are base64 of exactly 64 bytes', () => {
        for (const path of [['proof'], ['att', 'sig']]) {
            expect(parseSparSeal(withField(path, bytes(64, 255)))).not.toBeNull();
            expect(parseSparSeal(withField(path, bytes(63)))).toBeNull();
            expect(parseSparSeal(withField(path, bytes(65)))).toBeNull();
            // The same 64 bytes, spelled with stray low bits in the last character.
            expect(parseSparSeal(withField(path, `${SIG.slice(0, 85)}R==`))).toBeNull();
            expect(parseSparSeal(withField(path, null))).toBeNull();
        }
    });

    it('n is a nonce', () => {
        expect(parseSparSeal(withField(['n'], bytes(15)))).toBeNull();
        expect(parseSparSeal(withField(['n'], undefined))).toBeNull();
    });

    it('att.payload is non-empty base64 of at most MAX_SEAL_ATTESTATION_B64', () => {
        expect(MAX_SEAL_ATTESTATION_B64 % 4).toBe(0);
        expect(parseSparSeal(withField(['att', 'payload'], 'A'.repeat(MAX_SEAL_ATTESTATION_B64)))).not.toBeNull();
        expect(parseSparSeal(withField(['att', 'payload'], 'A'.repeat(MAX_SEAL_ATTESTATION_B64 + 4)))).toBeNull();
        expect(parseSparSeal(withField(['att', 'payload'], ''))).toBeNull();
        expect(parseSparSeal(withField(['att', 'payload'], 'AAA'))).toBeNull();
        expect(parseSparSeal(withField(['att', 'payload'], '{"user":1}'))).toBeNull();
        // Present but malformed is a refusal, not a seal without bytes.
        expect(parseSparSeal(withField(['att'], 'bytes'))).toBeNull();
        expect(parseSparSeal(withField(['att'], null))).toBeNull();
    });

    it('decl ids are labels; dexNo is 0..1025; shiny is a boolean', () => {
        expect(parseSparSeal(withField(['decl', 'pokemonId'], 'x'.repeat(MAX_ID_CHARS)))).not.toBeNull();
        expect(parseSparSeal(withField(['decl', 'pokemonId'], 'x'.repeat(MAX_ID_CHARS + 1)))).toBeNull();
        expect(parseSparSeal(withField(['decl', 'pokemonId'], ''))).toBeNull();
        expect(parseSparSeal(withField(['decl', 'species'], 7))).toBeNull();
        expect(parseSparSeal(withField(['decl', 'dexNo'], 0))).not.toBeNull();
        expect(parseSparSeal(withField(['decl', 'dexNo'], 1025))).not.toBeNull();
        for (const dexNo of [-1, 1026, 25.5, '25']) {
            expect(parseSparSeal(withField(['decl', 'dexNo'], dexNo))).toBeNull();
        }
        expect(parseSparSeal(withField(['decl', 'shiny'], 1))).toBeNull();
        expect(parseSparSeal(withField(['decl'], null))).toBeNull();
    });

    it('decl.mirror is RegisterMirrorSchema, its labels id-sized', () => {
        expect(parseSparSeal(withField(['decl', 'mirror', 'heldItem'], 'oran-berry'))).not.toBeNull();
        for (const [path, value] of [
            [['level'], 0],
            [['level'], 101],
            [['xp'], -1],
            [['iq'], 1.5],
            [['moves'], ['a', 'b', 'c', 'd', 'e']],
            [['moves'], ['x'.repeat(MAX_ID_CHARS + 1)]],
            [['moves'], [3]],
            [['heldItem'], 'x'.repeat(MAX_ID_CHARS + 1)],
            [['heldItem'], undefined],
            [['statBoosts', 'atk'], 0.5],
            [['statBoosts', 'maxHp'], undefined],
        ] as const) {
            expect(parseSparSeal(withField(['decl', 'mirror', ...path], value))).toBeNull();
        }
    });

    it('is total: never throws on junk', () => {
        for (const raw of [null, undefined, 1, 'seal', [], { n: {} }, { decl: [] }]) {
            expect(parseSparSeal(raw)).toBeNull();
        }
    });
});

describe('parseSparRefuse', () => {
    it('takes a finite seed and a closed reason', () => {
        expect(parseSparRefuse({ seed: 12, reason: 'stale' })).toEqual({ seed: 12, reason: 'stale' });
        expect(parseSparRefuse({ seed: 12, reason: 'unattested', k: 'refuse' }))
            .toEqual({ seed: 12, reason: 'unattested' });
        expect(parseSparRefuse({ seed: 12, reason: 'busy' })).toBeNull();
        expect(parseSparRefuse({ seed: '12', reason: 'stale' })).toBeNull();
        expect(parseSparRefuse({ reason: 'stale' })).toBeNull();
        expect(parseSparRefuse(null)).toBeNull();
    });
});

describe('parseSparSeals — at most MAX_WIRE_SEATS, each a 64-hex digest', () => {
    const seals = (count: number) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`peer-${i}`, HEX]));

    it('accepts a full arena and refuses one more', () => {
        expect(parseSparSeals(seals(MAX_WIRE_SEATS))).toEqual(seals(MAX_WIRE_SEATS));
        expect(parseSparSeals({})).toEqual({});
        expect(parseSparSeals(seals(MAX_WIRE_SEATS + 1))).toBeNull();
    });

    it('refuses a value that is not a digest, and a key that is not a label', () => {
        expect(parseSparSeals({ a: 'A'.repeat(64) })).toBeNull();
        expect(parseSparSeals({ a: 'a'.repeat(63) })).toBeNull();
        expect(parseSparSeals({ a: null })).toBeNull();
        expect(parseSparSeals({ ['x'.repeat(MAX_ID_CHARS + 1)]: HEX })).toBeNull();
        expect(parseSparSeals([HEX])).toBeNull();
    });
});
