import { GENERATOR_VERSION } from '../dungeon-generator/generator-version';
import {
    RESCUE_CODE_ALPHABET,
    RESCUE_CODE_BITS,
    RESCUE_CODE_FORMAT_VERSION,
    RESCUE_CODE_KINDS,
    RESCUE_CODE_LENGTH,
    decodeRescueCode,
    encodeRescueCode,
    formatRescueCode,
    normalizeRescueCode,
    seedFor,
} from './rescue-code';
import type { RescueCodeFields } from './rescue-code';

const SAMPLE: RescueCodeFields = {
    kind: 'sos',
    dungeonIndex: 42,
    floor: 7,
    seed: 0xdeadbeef,
    species: 448, // Lucario
};

/** Decode and assert it worked, so the field checks read as one line each. */
function decoded(code: string, expectedGenerator = GENERATOR_VERSION) {
    const result = decodeRescueCode(code, expectedGenerator);
    if (!result.ok) throw new Error(`expected a readable code, got ${result.error}`);
    return result.code;
}

describe('rescue-code wire format (doc 16 tier 3)', () => {
    it('spends exactly the symbols it has', () => {
        expect(RESCUE_CODE_LENGTH * 5).toBe(RESCUE_CODE_BITS);
        expect(RESCUE_CODE_ALPHABET.length).toBe(32);
    });

    it('leaves out every glyph pair that gets misread', () => {
        for (const glyph of ['0', 'O', '1', 'I']) {
            expect(RESCUE_CODE_ALPHABET).not.toContain(glyph);
        }
        expect(new Set(RESCUE_CODE_ALPHABET).size).toBe(RESCUE_CODE_ALPHABET.length);
    });

    it('mints a fixed-length code in the alphabet', () => {
        const code = encodeRescueCode(SAMPLE);
        expect(code).toHaveLength(RESCUE_CODE_LENGTH);
        for (const symbol of code) expect(RESCUE_CODE_ALPHABET).toContain(symbol);
    });
});

describe('round trip', () => {
    it('gives back every field it was handed', () => {
        const code = decoded(encodeRescueCode(SAMPLE));
        expect(code).toEqual({
            format: RESCUE_CODE_FORMAT_VERSION,
            generator: GENERATOR_VERSION,
            kind: 'sos',
            dungeonIndex: 42,
            floor: 7,
            seed: 0xdeadbeef,
            species: 448,
            offline: false,
        });
    });

    it('survives every kind', () => {
        for (const kind of RESCUE_CODE_KINDS) {
            expect(decoded(encodeRescueCode({ ...SAMPLE, kind })).kind).toBe(kind);
        }
    });

    it('carries an 11-bit dex — the whole point of not copying EoS', () => {
        // Gen-4-dex-locked was the flaw in the original format (doc 16).
        for (const species of [0, 1, 493, 1025, 2047]) {
            expect(decoded(encodeRescueCode({ ...SAMPLE, species })).species).toBe(species);
        }
    });

    it('carries a full uint32 seed, sign bit and all', () => {
        for (const seed of [0, 1, 0x7fffffff, -1, -2147483648, 0xffffffff]) {
            const code = decoded(encodeRescueCode({ ...SAMPLE, seed }));
            expect(code.seed).toBe(seed >>> 0);
            // What a run is actually started from round-trips as the int32
            // the minting client held (both sides hash the same number).
            expect(seedFor(code)).toBe(seed | 0);
        }
    });

    it('covers the floor and dungeon ranges the registry can reach', () => {
        for (const dungeonIndex of [1, 52, 104, 255]) {
            for (const floor of [1, 100, 101, 255]) {
                const code = decoded(encodeRescueCode({ ...SAMPLE, dungeonIndex, floor }));
                expect([code.dungeonIndex, code.floor]).toEqual([dungeonIndex, floor]);
            }
        }
    });

    it('reads back what it printed, dashes and lowercase included', () => {
        const raw = encodeRescueCode(SAMPLE);
        const pretty = formatRescueCode(raw);
        expect(pretty).toMatch(/^[^-]{5}-[^-]{5}-[^-]{5}-[^-]{5}$/);
        expect(normalizeRescueCode(pretty)).toBe(raw);
        expect(decoded(pretty.toLowerCase())).toEqual(decoded(raw));
        expect(decoded(`  ${pretty.toLowerCase()} \n`)).toEqual(decoded(raw));
    });

    it('refuses to mint a field that would not fit', () => {
        expect(() => encodeRescueCode({ ...SAMPLE, floor: 0 })).toThrow();
        expect(() => encodeRescueCode({ ...SAMPLE, floor: 256 })).toThrow();
        expect(() => encodeRescueCode({ ...SAMPLE, dungeonIndex: 0 })).toThrow();
        expect(() => encodeRescueCode({ ...SAMPLE, species: 2048 })).toThrow();
        expect(() => encodeRescueCode({ ...SAMPLE, floor: 1.5 })).toThrow();
    });
});

describe('a wrong code is an error, never a different dungeon', () => {
    it('names the empty and short cases apart', () => {
        expect(decodeRescueCode('')).toMatchObject({ ok: false, error: 'empty' });
        expect(decodeRescueCode('ABC-DEF')).toMatchObject({ ok: false, error: 'length' });
        expect(decodeRescueCode(encodeRescueCode(SAMPLE) + 'A')).toMatchObject({
            ok: false,
            error: 'length',
        });
    });

    it('rejects the glyphs that are not in the alphabet', () => {
        const code = encodeRescueCode(SAMPLE);
        for (const glyph of ['0', 'O', '1', 'I']) {
            const typo = glyph + code.slice(1);
            expect(decodeRescueCode(typo)).toMatchObject({ ok: false, error: 'charset' });
        }
    });

    it('catches every single-symbol typo', () => {
        // The promise the checksum makes: one wrong letter is an error, not
        // a rescuer walking a floor that is nearly the right one.
        const code = encodeRescueCode(SAMPLE);
        let caught = 0;
        let tried = 0;
        for (let i = 0; i < code.length; i++) {
            for (const symbol of RESCUE_CODE_ALPHABET) {
                if (symbol === code[i]) continue;
                tried++;
                const typo = code.slice(0, i) + symbol + code.slice(i + 1);
                if (!decodeRescueCode(typo).ok) caught++;
            }
        }
        expect(tried).toBe(RESCUE_CODE_LENGTH * 31);
        expect(caught).toBe(tried);
    });

    it('catches swapped neighbours', () => {
        const code = encodeRescueCode({ ...SAMPLE, seed: 12345 });
        for (let i = 0; i + 1 < code.length; i++) {
            if (code[i] === code[i + 1]) continue;
            const swapped = code.slice(0, i) + code[i + 1] + code[i] + code.slice(i + 2);
            expect(decodeRescueCode(swapped).ok).toBe(false);
        }
    });

    it('almost never accepts a random string', () => {
        // 16 checksum bits + the version/reserved/field checks. A handful of
        // decodes out of 20k would still be within the checksum's own odds;
        // this is a smoke test that garbage does not sail through.
        let accepted = 0;
        let state = 0x12345678;
        for (let n = 0; n < 20000; n++) {
            let text = '';
            for (let i = 0; i < RESCUE_CODE_LENGTH; i++) {
                state = (Math.imul(state, 1664525) + 1013904223) | 0;
                text += RESCUE_CODE_ALPHABET[(state >>> 9) % 32];
            }
            if (decodeRescueCode(text).ok) accepted++;
        }
        expect(accepted).toBeLessThan(5);
    });

    it('does not read as the same code from a neighbouring seed', () => {
        const a = encodeRescueCode({ ...SAMPLE, seed: 1000 });
        const b = encodeRescueCode({ ...SAMPLE, seed: 1001 });
        expect(a).not.toBe(b);
        // Whitening + the checksum: adjacent seeds must not look alike, or
        // a player reads one and types the other.
        const differing = [...a].filter((symbol, i) => symbol !== b[i]).length;
        expect(differing).toBeGreaterThan(3);
    });
});

describe('versioning refuses cleanly (doc 16: "so a code reproduces byte-identical dungeons")', () => {
    it('names an old generator instead of building the wrong floor', () => {
        const stale = encodeRescueCode({ ...SAMPLE, generator: GENERATOR_VERSION + 1 });
        const result = decodeRescueCode(stale);
        expect(result.ok).toBe(false);
        if (result.ok) return;
        expect(result.error).toBe('generator');
        // The fields still came through — the UI can say WHICH dungeon the
        // stale code was for, which is what makes "ask for a fresh one"
        // actionable.
        expect(result.code?.dungeonIndex).toBe(SAMPLE.dungeonIndex);
        expect(result.message).toContain(String(GENERATOR_VERSION + 1));
    });

    it('refuses a v16 code on v17 by name: the layout salt moved what every public seed names', () => {
        // v17 (doc 87 §9.2.4): a v16 expedition code's seed was its layout
        // seed; here it is a public seed the server salts into other floors.
        expect(GENERATOR_VERSION).toBeGreaterThanOrEqual(17);
        const v16 = encodeRescueCode({ ...SAMPLE, generator: 16 });
        const result = decodeRescueCode(v16);
        expect(result.ok).toBe(false);
        if (result.ok) return;
        expect(result.error).toBe('generator');
        expect(result.code?.dungeonIndex).toBe(SAMPLE.dungeonIndex);
        expect(result.message).toMatch(/\b16\b/);
    });

    it('refuses a v17 code by name: its floors were built with no Monster House', () => {
        // 18's change (Discord 2026-12-11), shipped in 19: the profile stopped
        // marking every floor as a fixed floor, so a floor can now hold a
        // Monster House and the generator's own stairs check rebuilds layouts
        // it refuses. 17 is the last version that shipped before 19.
        expect(GENERATOR_VERSION).toBeGreaterThanOrEqual(18);
        const result = decodeRescueCode(encodeRescueCode({ ...SAMPLE, generator: 17 }));
        expect(result.ok).toBe(false);
        if (result.ok) return;
        expect(result.error).toBe('generator');
        expect(result.message).toMatch(/\b17\b/);
    });

    it('refuses a v17 code by name: the same Pokémon know other moves', () => {
        // #6785 (written as 18, shipped in 19): wild movesets roll over the
        // modern level-up lists, so a v17 code's floors hold the same bodies
        // with other moves.
        expect(GENERATOR_VERSION).toBeGreaterThanOrEqual(18);
        const v17 = encodeRescueCode({ ...SAMPLE, generator: 17 });
        const result = decodeRescueCode(v17);
        expect(result.ok).toBe(false);
        if (result.ok) return;
        expect(result.error).toBe('generator');
        expect(result.code?.dungeonIndex).toBe(SAMPLE.dungeonIndex);
        expect(result.message).toMatch(/\b17\b/);
    });

    it('refuses a v18 code on v19 by name: its floors hold no lookalike', () => {
        // 18 never shipped (owner 2026-12-17), so a v18 code comes only from a
        // local build; it is still refused, by name. v19 (#6643): a floor of a
        // lookalike's Explorers of Sky namesake draws a lookalike step after
        // the treasure draw, so a v18 code's floor there holds other items on
        // the same tiles, and a stall at DL 70 or deeper other wares.
        expect(GENERATOR_VERSION).toBeGreaterThanOrEqual(19);
        const v18 = encodeRescueCode({ ...SAMPLE, generator: 18 });
        const result = decodeRescueCode(v18);
        expect(result.ok).toBe(false);
        if (result.ok) return;
        expect(result.error).toBe('generator');
        expect(result.code?.dungeonIndex).toBe(SAMPLE.dungeonIndex);
        expect(result.message).toMatch(/\b18\b/);
    });

    it('refuses a v19 code on v20 by name: its floor may bury an item in the border, or hold a Monster House this one does not', () => {
        // v20, two changes. Buried items lie only in walls something can open
        // (player report 2026-12-10), so a v19 floor that buried one in the
        // border or other impassable rock promised an item a v20 floor lacks.
        // The Monster House chances from DL 9 went 10/15/20 → 8/10/12 (Discord
        // 2026-12-19), so a floor whose roll fell between the two lost its
        // house and every field after it.
        expect(GENERATOR_VERSION).toBeGreaterThanOrEqual(20);
        const v19 = encodeRescueCode({ ...SAMPLE, generator: 19 });
        const result = decodeRescueCode(v19);
        expect(result.ok).toBe(false);
        if (result.ok) return;
        expect(result.error).toBe('generator');
        expect(result.code?.dungeonIndex).toBe(SAMPLE.dungeonIndex);
        expect(result.message).toMatch(/\b19\b/);
    });

    it('refuses a v20 code by name: its Monster House may hold traps this one does not', () => {
        // v21 (player report 2026-12-19): a house lays at most two traps (one
        // at DL 12-14, none below), and DL 9-11 lays one trap a floor where
        // it laid none, so a v20 floor promised traps a v21 floor lacks.
        expect(GENERATOR_VERSION).toBeGreaterThanOrEqual(21);
        const v20 = encodeRescueCode({ ...SAMPLE, generator: 20 });
        const result = decodeRescueCode(v20);
        expect(result.ok).toBe(false);
        if (result.ok) return;
        expect(result.error).toBe('generator');
        expect(result.code?.dungeonIndex).toBe(SAMPLE.dungeonIndex);
        expect(result.message).toMatch(/\b20\b/);
    });

    it('refuses a v21 code on v22 by name: its floor may hold a shop or a Monster House this one does not', () => {
        // v22 (owner 2026-12-22): a Kecleon Shop on 10% of floors, not 20, and
        // Explorers of Sky's own Monster House chances.
        const result = decodeRescueCode(encodeRescueCode({ ...SAMPLE, generator: 21 }), 22);
        expect(result.ok).toBe(false);
        if (result.ok) return;
        expect(result.error).toBe('generator');
        expect(result.code?.dungeonIndex).toBe(SAMPLE.dungeonIndex);
        expect(result.message).toMatch(/\b21\b/);
    });

    it('refuses a v22 code on v23 by name: its floor may hold another wild Pokémon', () => {
        // v23 (doc 109): 26 dungeons' wild tables gained a row each.
        const result = decodeRescueCode(encodeRescueCode({ ...SAMPLE, generator: 22 }), 23);
        expect(result.ok).toBe(false);
        if (result.ok) return;
        expect(result.error).toBe('generator');
        expect(result.code?.dungeonIndex).toBe(SAMPLE.dungeonIndex);
        expect(result.message).toMatch(/\b22\b/);
    });

    it('refuses a v23 code on v24 by name: its floor may hold another wild Pokémon', () => {
        // v24 (doc 115): 16 late dungeons' wild tables gained a Paradox Pokémon each.
        expect(GENERATOR_VERSION).toBe(24);
        const result = decodeRescueCode(encodeRescueCode({ ...SAMPLE, generator: 23 }));
        expect(result.ok).toBe(false);
        if (result.ok) return;
        expect(result.error).toBe('generator');
        expect(result.code?.dungeonIndex).toBe(SAMPLE.dungeonIndex);
        expect(result.message).toMatch(/\b23\b/);
    });

    it('accepts the stale code when asked to read that generation', () => {
        const stale = encodeRescueCode({ ...SAMPLE, generator: 9 });
        expect(decodeRescueCode(stale, 9).ok).toBe(true);
    });

    it('embeds this build’s generator version by default', () => {
        expect(decoded(encodeRescueCode(SAMPLE)).generator).toBe(GENERATOR_VERSION);
    });
});

describe('the offline bit (reserved bit 0, doc 87 §9.2.3)', () => {
    it('round-trips: set on an offline code, clear on a salted one', () => {
        expect(decoded(encodeRescueCode({ ...SAMPLE, offline: true })).offline).toBe(true);
        expect(decoded(encodeRescueCode({ ...SAMPLE, offline: false })).offline).toBe(false);
        expect(decoded(encodeRescueCode(SAMPLE)).offline).toBe(false);
    });

    it('keeps the code its length and changes it: an offline seed is another code', () => {
        const salted = encodeRescueCode(SAMPLE);
        const offline = encodeRescueCode({ ...SAMPLE, offline: true });
        expect(offline).toHaveLength(RESCUE_CODE_LENGTH);
        expect(offline).not.toBe(salted);
    });

    it('needs no new format: an offline code is still format 1', () => {
        // A generator 16 build refused ANY set reserved bit as `reserved`
        // ("a newer rescue-code feature"), and a salted v17 code as
        // `generator`: both tell its player to update, so the format stays.
        expect(RESCUE_CODE_FORMAT_VERSION).toBe(1);
        expect(decoded(encodeRescueCode({ ...SAMPLE, offline: true })).format).toBe(1);
    });
});

describe('mission codes ride the same format', () => {
    // What `RescueCodeService.missionCodeFor` mints: floor 1, no species.
    const MISSION: RescueCodeFields = { kind: 'mission', dungeonIndex: 12, floor: 1, seed: 0x2468ace };

    it('round-trips a mission code field for field', () => {
        const text = encodeRescueCode(MISSION);
        expect(text).toHaveLength(RESCUE_CODE_LENGTH);
        expect(decoded(text)).toEqual({
            format: RESCUE_CODE_FORMAT_VERSION,
            generator: GENERATOR_VERSION,
            kind: 'mission',
            dungeonIndex: 12,
            floor: 1,
            seed: 0x2468ace,
            species: 0,
            offline: false,
        });
        // …and through the grouped form a player actually copies.
        expect(decoded(formatRescueCode(text).toLowerCase()).kind).toBe('mission');
    });

    it('is only a kind — the same place and seed as an SOS, one field apart', () => {
        const mission = decoded(encodeRescueCode(MISSION));
        const sos = decoded(encodeRescueCode({ ...MISSION, kind: 'sos' }));
        expect({ ...mission, kind: 'sos' }).toEqual(sos);
        expect(encodeRescueCode(MISSION)).not.toBe(encodeRescueCode({ ...MISSION, kind: 'sos' }));
    });

    it('keeps a negative int32 run seed exactly', () => {
        const seed = -123456789;
        const code = decoded(encodeRescueCode({ ...MISSION, seed }));
        expect(seedFor(code)).toBe(seed);
    });

    it('rejects a corrupted mission code with a sentence and its numbers', () => {
        const text = encodeRescueCode(MISSION);
        const at = 9;
        const wrong = RESCUE_CODE_ALPHABET[(RESCUE_CODE_ALPHABET.indexOf(text[at]) + 5) % 32];
        const result = decodeRescueCode(text.slice(0, at) + wrong + text.slice(at + 1));
        expect(result.ok).toBe(false);
        if (result.ok) return;
        expect(result.error).toBe('checksum');
        expect(result.message).toMatch(/didn't check out/);

        const short = decodeRescueCode(text.slice(0, 17));
        expect(short.ok).toBe(false);
        if (short.ok) return;
        expect(short.error).toBe('length');
        expect(short.params).toEqual({ expected: RESCUE_CODE_LENGTH, count: 17 });
    });
});
