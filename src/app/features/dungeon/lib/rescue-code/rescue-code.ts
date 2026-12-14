/**
 * Shareable rescue codes — our own encoding (doc 16 §SOS/Wondermail, tier 3).
 *
 * Explorers of Sky's Wonder Mail / rescue passwords are not decodable from
 * the material we have (example codes and prose only) and their fields are
 * gen-4-dex-locked, so this is deliberately OUR format rather than an
 * imitation of theirs. It keeps the property that made theirs work — a code
 * is a dungeon, not a message; anyone who types it regenerates the same
 * floor from the same seed — and drops the parts that aged badly: the dex
 * is 11 bits wide (Paldea fits, and so will the next one), and every code
 * says which GENERATOR made it (`GENERATOR_VERSION`), so a code from a
 * generation this build can no longer reproduce is refused by name instead
 * of silently building the wrong floor.
 *
 * ## The wire format
 *
 * 100 bits, big-endian, rendered as 20 symbols of 5 bits in four groups of
 * five (`H7K2M-…`). Fixed length: a code either is one or is not, which is
 * a better error message than "that is not a valid anything".
 *
 * ```
 *  bits  field
 *    4   format     this file's version (RESCUE_CODE_FORMAT_VERSION)
 *    8   generator  GENERATOR_VERSION of the client that minted it
 *    3   kind       RESCUE_CODE_KINDS index (sos / a-ok / thank-you / mission)
 *    8   dungeon    registry index, 1..104
 *    8   floor      1..255
 *   32   seed       the run's PUBLIC seed, uint32
 *   11   species    national dex number, 0 = unspecified
 *   10   reserved   bit 0 (the lowest): offline; the other nine must be zero
 *   16   checksum   CRC-16/CCITT over the 84 payload bits
 * ```
 *
 * The 16-bit checksum is what makes a typo an error rather than a different
 * dungeon: one wrong symbol fails ~65535 times out of 65536. The reserved
 * field's unspent bits must read zero, so a future format that spends them
 * is refused here rather than misread.
 *
 * ## The offline bit (generator 17, doc 87 §9.2.3)
 *
 * The seed a code carries is the run's PUBLIC seed. Its floors are built
 * from a LAYOUT seed, which api-time derives from it under a salt it holds
 * for each generator version (`LayoutSeedService`), so a code with the bit
 * clear (a salted code) needs that answer wherever it is typed in, and
 * without it the run is refused by name rather than played on other floors.
 * A code with the bit SET (an offline code) is its own layout seed: the run
 * that minted it got no answer, played its public seed unsalted, and anyone
 * can replay it with no server.
 *
 * Spending a reserved bit needed no format bump: a generator 16 build reads
 * an offline code as `reserved` ("a newer rescue-code feature") and a salted
 * one as `generator`, and both tell the player to update.
 *
 * ## The alphabet
 *
 * 32 glyphs, no `0/O` and no `1/I` — the four that get read wrong off a
 * screenshot, a whiteboard or a friend's handwriting. Anything outside the
 * alphabet is rejected with `charset` rather than guessed at: with `O` and
 * `0` both absent there is no honest way to say which one a typed `0` meant.
 * Case and separators are noise — `normalizeRescueCode` strips them, so
 * pasting `h7k2m h9tbv…` works.
 *
 * Symbols are whitened by a fixed per-position offset before rendering
 * (reversed on read, so it protects nothing and is not security). It exists
 * because two rescues from adjacent seeds would otherwise differ in one
 * glyph and read as the same code at a glance.
 *
 * Deliberately dependency-free apart from `GENERATOR_VERSION`: no Angular,
 * no registry, no Pokémon data. Species is a NUMBER here — resolving it to
 * a name is `RescueCodeService`'s job, and keeping that out means this file
 * is a pure function the round-trip spec can hammer.
 */
import { GENERATOR_VERSION } from '../dungeon-generator/generator-version';

/** Bumped when the bit layout below changes. Old formats are refused. */
export const RESCUE_CODE_FORMAT_VERSION = 1;

/** 32 unambiguous glyphs — no `O`, `0`, `I` or `1`. Index = 5-bit value. */
export const RESCUE_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

/** Symbols in a code, and how they are grouped for reading. */
export const RESCUE_CODE_LENGTH = 20;
export const RESCUE_CODE_GROUP_SIZE = 5;

/**
 * Per-position whitening offsets (mod 32), applied last on encode and first
 * on decode. Any 20 constants work; these are fixed forever because
 * changing them would invalidate every code in the wild without the
 * courtesy of a version bump.
 */
const WHITENING: readonly number[] = [
    17, 3, 28, 9, 22, 14, 31, 6, 11, 25, 2, 19, 7, 30, 13, 24, 5, 18, 27, 10,
];

/**
 * What a code is FOR. The order is the wire encoding — append only.
 *
 * - `sos` — "my team fell here, come and get us" (the fallen team mints it).
 * - `a-ok` — "I reached you" (the rescuer mints it; the fallen team types it
 *   in to be revived, which is the offline half of the board's `rescued`).
 * - `thank-you` — the fallen team's reply, so a rescuer who ran it offline
 *   has something to show for it when the board is not there to pay them.
 * - `mission` — share a run's seed so a friend walks the same floors; no
 *   rescue attached. Minted with floor 1 (the run starts at the top) and no
 *   species; redeeming one starts a run on the seed
 *   (`RescueCodeService.startMissionRun`).
 */
export const RESCUE_CODE_KINDS = ['sos', 'a-ok', 'thank-you', 'mission'] as const;
export type RescueCodeKind = (typeof RESCUE_CODE_KINDS)[number];

/** Widest values each field can hold — the bit widths, stated once. */
export const RESCUE_CODE_LIMITS = {
    maxDungeonIndex: 255,
    maxFloor: 255,
    /** National dex numbers up to 2047 (0 = unspecified). */
    maxSpecies: 2047,
} as const;

export interface RescueCodeFields {
    kind: RescueCodeKind;
    /** `DungeonDef.index` — the registry's stable 1..104 unlock number. */
    dungeonIndex: number;
    /** Floor the code is about, 1-based (the boss floor counts as one). */
    floor: number;
    /** The run's public seed; only the low 32 bits travel. */
    seed: number;
    /** National dex number of the leader this code is about; 0 = unstated. */
    species?: number;
    /**
     * The seed is its own layout seed (an offline run's, doc 87 §9.2.3).
     * Absent = false: a salted code, which asks the server for its layout.
     */
    offline?: boolean;
    /** Defaults to this build's GENERATOR_VERSION — tests override it. */
    generator?: number;
}

/** Everything a decoded code says, with nothing left optional. */
export interface DecodedRescueCode {
    format: number;
    generator: number;
    kind: RescueCodeKind;
    dungeonIndex: number;
    floor: number;
    /** The public seed, unsigned — `seedFor()` is the int32 a run holds it as. */
    seed: number;
    species: number;
    /** The offline bit: the seed is its own layout seed, played with no server. */
    offline: boolean;
}

export type RescueCodeError =
    /** Nothing typed yet. */
    | 'empty'
    /** Right glyphs, wrong number of them. */
    | 'length'
    /** A glyph outside the alphabet (the classic `0` for `O`). */
    | 'charset'
    /** Checksum failed — a typo, or a code from another game entirely. */
    | 'checksum'
    /** A format version this build does not know how to read. */
    | 'format'
    /** Reserved bits were not zero — a newer format wearing our version. */
    | 'reserved'
    /** Structurally fine, but a field is out of range (floor 0, kind 6…). */
    | 'field'
    /** Fine, but minted by a generator whose floors we cannot reproduce. */
    | 'generator';

export type RescueCodeResult =
    | { ok: true; code: DecodedRescueCode }
    | {
          ok: false;
          error: RescueCodeError;
          message: string;
          /**
           * The numbers in `message`, for a UI that words the error itself
           * (the dialog's keyed copy) rather than showing `message` as-is.
           */
          params?: Readonly<Record<string, string | number>>;
          /** Present for `generator`: the code read fine, we just can't run it. */
          code?: DecodedRescueCode;
      };

// ─── bit plumbing ───────────────────────────────────────────────────────
// A bit ARRAY rather than shifting into numbers: 100 bits do not fit in a
// JS integer, and the alternative (BigInt, or hand-rolled carry across two
// words) buys nothing at this size but places to be wrong.

/**
 * Field widths, in wire order. Encode and decode BOTH read this object, so
 * the two halves cannot drift apart the way two hand-written bit offsets do.
 */
const W = {
    format: 4,
    generator: 8,
    kind: 3,
    dungeon: 8,
    floor: 8,
    seed: 32,
    species: 11,
    reserved: 10,
} as const;

/** The reserved field's bit that marks an offline code (its lowest). */
const OFFLINE_BIT = 1;

/** The checksum covers exactly the payload above it. */
const PAYLOAD_BITS = Object.values(W).reduce((sum, bits) => sum + bits, 0);
const CHECKSUM_BITS = 16;

/** 100 — and `RESCUE_CODE_LENGTH * 5` has to equal it (spec'd). */
export const RESCUE_CODE_BITS = PAYLOAD_BITS + CHECKSUM_BITS;

function pushBits(into: number[], value: number, bits: number): void {
    for (let i = bits - 1; i >= 0; i--) {
        // `/ 2 ** i` rather than `>>> i`: the seed field is 32 bits wide and
        // a shift would sign-flip its top bit.
        into.push(Math.floor(value / 2 ** i) % 2);
    }
}

function readBits(from: readonly number[], at: number, bits: number): number {
    let value = 0;
    for (let i = 0; i < bits; i++) value = value * 2 + from[at + i];
    return value;
}

/** CRC-16/CCITT-FALSE over bits, zero-padded up to a byte boundary. */
function crc16(bits: readonly number[]): number {
    let crc = 0xffff;
    for (let i = 0; i < bits.length; i += 8) {
        let byte = 0;
        for (let b = 0; b < 8; b++) byte = (byte << 1) | (bits[i + b] ?? 0);
        crc ^= byte << 8;
        for (let b = 0; b < 8; b++) {
            crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
        }
    }
    return crc & 0xffff;
}

// ─── public API ─────────────────────────────────────────────────────────

/** `H7K2M-9TBVX-…` — the form a code is shown and copied in. */
export function formatRescueCode(symbols: string): string {
    const groups: string[] = [];
    for (let i = 0; i < symbols.length; i += RESCUE_CODE_GROUP_SIZE) {
        groups.push(symbols.slice(i, i + RESCUE_CODE_GROUP_SIZE));
    }
    return groups.join('-');
}

/**
 * Strip everything a human or a chat client adds — case, spaces, dashes,
 * the zero-width junk a copy out of a web page carries. What survives is
 * either the code or a charset error.
 */
export function normalizeRescueCode(text: string): string {
    return text.toUpperCase().replace(/[^0-9A-Z]/g, '');
}

/**
 * Mint a code. Throws on a field that cannot be represented — that is a
 * programming error at the call site, not a user's typo, and it is the one
 * case where failing loudly beats returning a result.
 */
export function encodeRescueCode(fields: RescueCodeFields): string {
    const generator = fields.generator ?? GENERATOR_VERSION;
    const species = fields.species ?? 0;
    const kind = RESCUE_CODE_KINDS.indexOf(fields.kind);
    if (kind < 0) throw new Error(`rescue code: unknown kind "${fields.kind}"`);
    assertRange('dungeonIndex', fields.dungeonIndex, 1, RESCUE_CODE_LIMITS.maxDungeonIndex);
    assertRange('floor', fields.floor, 1, RESCUE_CODE_LIMITS.maxFloor);
    assertRange('species', species, 0, RESCUE_CODE_LIMITS.maxSpecies);
    assertRange('generator', generator, 0, 255);

    const payload: number[] = [];
    pushBits(payload, RESCUE_CODE_FORMAT_VERSION, W.format);
    pushBits(payload, generator, W.generator);
    pushBits(payload, kind, W.kind);
    pushBits(payload, fields.dungeonIndex, W.dungeon);
    pushBits(payload, fields.floor, W.floor);
    pushBits(payload, fields.seed >>> 0, W.seed);
    pushBits(payload, species, W.species);
    pushBits(payload, fields.offline ? OFFLINE_BIT : 0, W.reserved);

    const bits = [...payload];
    pushBits(bits, crc16(payload), CHECKSUM_BITS);

    let out = '';
    for (let i = 0; i < RESCUE_CODE_LENGTH; i++) {
        const value = readBits(bits, i * 5, 5);
        out += RESCUE_CODE_ALPHABET[(value + WHITENING[i]) % 32];
    }
    return out;
}

/**
 * Read a code the player typed or pasted. Never throws: every way a code
 * can be wrong is a `RescueCodeError` with a sentence the UI can show as-is.
 *
 * `expectedGenerator` exists for the specs (and for a future "read-only"
 * view of an old code); production callers want the default.
 */
export function decodeRescueCode(
    text: string,
    expectedGenerator: number = GENERATOR_VERSION,
): RescueCodeResult {
    const symbols = normalizeRescueCode(text);
    if (symbols.length === 0) {
        return fail('empty', 'Enter a rescue code to continue.');
    }
    if (symbols.length !== RESCUE_CODE_LENGTH) {
        return fail(
            'length',
            `A rescue code is ${RESCUE_CODE_LENGTH} letters and numbers — this one has ${symbols.length}.`,
            { expected: RESCUE_CODE_LENGTH, count: symbols.length },
        );
    }

    const bits: number[] = [];
    for (let i = 0; i < RESCUE_CODE_LENGTH; i++) {
        const raw = RESCUE_CODE_ALPHABET.indexOf(symbols[i]);
        if (raw < 0) {
            return fail(
                'charset',
                `"${symbols[i]}" isn't part of a rescue code — codes never use O, 0, I or 1.`,
                { glyph: symbols[i] },
            );
        }
        pushBits(bits, (raw - WHITENING[i] + 32) % 32, 5);
    }

    const payload = bits.slice(0, PAYLOAD_BITS);
    if (readBits(bits, PAYLOAD_BITS, CHECKSUM_BITS) !== crc16(payload)) {
        return fail('checksum', "That code didn't check out — one of the letters is off.");
    }

    let at = 0;
    const read = (bitCount: number): number => {
        const value = readBits(payload, at, bitCount);
        at += bitCount;
        return value;
    };
    const format = read(W.format);
    if (format !== RESCUE_CODE_FORMAT_VERSION) {
        return fail(
            'format',
            `That code is in rescue-code format v${format}, and this game reads v${RESCUE_CODE_FORMAT_VERSION}.`,
            { format, expected: RESCUE_CODE_FORMAT_VERSION },
        );
    }
    const generator = read(W.generator);
    const kindIndex = read(W.kind);
    const dungeonIndex = read(W.dungeon);
    const floor = read(W.floor);
    const seed = read(W.seed);
    const species = read(W.species);
    const reserved = read(W.reserved);

    if ((reserved & ~OFFLINE_BIT) !== 0) {
        return fail(
            'reserved',
            "That code uses a newer rescue-code feature this game doesn't have yet.",
        );
    }
    const kind = RESCUE_CODE_KINDS[kindIndex];
    if (!kind || dungeonIndex < 1 || floor < 1) {
        return fail('field', "That code decoded, but it doesn't describe a place anyone can go.");
    }

    const code: DecodedRescueCode = {
        format,
        generator,
        kind,
        dungeonIndex,
        floor,
        seed: seed >>> 0,
        species,
        offline: (reserved & OFFLINE_BIT) !== 0,
    };
    if (generator !== expectedGenerator) {
        return {
            ok: false,
            error: 'generator',
            message: `That code was made in an older version of the dungeons (gen ${generator}; this game builds gen ${expectedGenerator}), so its floors would come out different. Ask for a fresh one.`,
            params: { generator, expected: expectedGenerator },
            code,
        };
    }
    return { ok: true, code };
}

/**
 * The code's public seed as the int32 the minting client held. Seeds travel
 * unsigned and a run holds the int32 (`floorSeedFrom` does `| 0` either way,
 * but the two must AGREE about which number they are hashing). For an
 * offline code it is also the layout seed the run starts from; a salted
 * code's layout seed is the server's answer for it (`LayoutSeedService`).
 */
export function seedFor(code: DecodedRescueCode): number {
    return code.seed | 0;
}

function assertRange(name: string, value: number, min: number, max: number): void {
    if (!Number.isInteger(value) || value < min || value > max) {
        throw new Error(`rescue code: ${name} must be an integer in [${min}, ${max}], got ${value}`);
    }
}

function fail(
    error: RescueCodeError,
    message: string,
    params?: Readonly<Record<string, string | number>>,
): RescueCodeResult {
    return params ? { ok: false, error, message, params } : { ok: false, error, message };
}
