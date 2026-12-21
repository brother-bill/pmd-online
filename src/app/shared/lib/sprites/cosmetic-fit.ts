import type { AccessorySlot, CosmeticBodyFit, CosmeticSeatRow, SnapPoint } from './accessory-pose';

/**
 * Each body's measured cosmetic seats (doc 45 §16.7; the placement audit,
 * owner 2026-12-02), read by `resolveAccessoryPose` through
 * `PokemonAccessoryRig`.
 *
 * `pnpm run audit:cosmetics -- --write` reads every species' Idle and Walk
 * sheets off the CDN, finds the crown and the eyes in every facing and frame
 * (`scripts/cosmetic-fit-analysis.ts`), and writes where a hat and a pair of
 * glasses sit relative to the head dot, facing by facing, into
 * `cosmetic-fit.generated.ts`. That table is a lazy chunk:
 * `loadCosmeticFit()` (the game host starts it once at boot) fetches it, and
 * until it arrives, or for a body it does not list, a piece sits on its
 * slot's default seat, which is where every piece sat before.
 *
 * Encoding: one string per body, `FIT_SLOTS.length` × 8 facings × (x, y),
 * one `FIT_ALPHABET` character per coordinate (-32..31). `..` is a facing
 * with nothing read.
 */

export const FIT_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const FIT_ZERO = 32;
const FIT_NONE = '.';
const FACINGS = 8;
/** The slots the table measures. A neck piece keeps the body dot (it hangs; there is nothing to sit on). */
export const FIT_SLOTS: readonly AccessorySlot[] = ['hat', 'face'];
/** Characters per body. */
export const FIT_CODE_LENGTH = FIT_SLOTS.length * FACINGS * 2;

export type CosmeticFitTable = Readonly<Record<string, string>>;

function encodeValue(value: number): string | null {
    const index = Math.round(value) + FIT_ZERO;
    return index >= 0 && index < FIT_ALPHABET.length ? FIT_ALPHABET[index] : null;
}

/** One body's seats as a table string; a seat out of range is written as nothing read. */
export function encodeBodyFit(fit: CosmeticBodyFit): string {
    let out = '';
    for (const slot of FIT_SLOTS) {
        for (let facing = 0; facing < FACINGS; facing++) {
            const seat = fit[slot]?.[facing];
            const x = seat ? encodeValue(seat.x) : null;
            const y = seat ? encodeValue(seat.y) : null;
            out += x !== null && y !== null ? x + y : FIT_NONE + FIT_NONE;
        }
    }
    return out;
}

/** A table string back into seats, or null when it is not one. */
export function decodeBodyFit(code: string): CosmeticBodyFit | null {
    if (code.length !== FIT_CODE_LENGTH) return null;
    const fit: Partial<Record<AccessorySlot, CosmeticSeatRow>> = {};
    let at = 0;
    for (const slot of FIT_SLOTS) {
        const row: (SnapPoint | null)[] = [];
        for (let facing = 0; facing < FACINGS; facing++, at += 2) {
            if (code[at] === FIT_NONE || code[at + 1] === FIT_NONE) {
                row.push(null);
                continue;
            }
            const x = FIT_ALPHABET.indexOf(code[at]);
            const y = FIT_ALPHABET.indexOf(code[at + 1]);
            if (x < 0 || y < 0) return null;
            row.push({ x: x - FIT_ZERO, y: y - FIT_ZERO });
        }
        fit[slot] = row;
    }
    return fit;
}

// A spotted Spinda's painted copy (`:spots:<seed>`, `spotted-atlas.ts`) is its stock atlas's body.
const TEXTURE_KEY = /^[A-Za-z]+_Anim_(\d{4})_(.+?)(?::spots:\d+)?$/;

/**
 * The table keys a body texture can be listed under, most specific first.
 * A texture is `<Anim>_Anim_<sprite id>_<variant>` (`PokemonSpriteManager`);
 * a body is its sprite id for the species' own default, `<id>:<variant>` for
 * a form or a female body. A shiny coat is the same body, so its shiny
 * segment is read as `0000`; and a form the sweep did not list falls back to
 * the species.
 */
export function cosmeticFitKeys(textureKey: string): string[] {
    const match = TEXTURE_KEY.exec(textureKey);
    if (!match) return [];
    const [, id, variant] = match;
    const segments = variant.split('/');
    if (segments.length > 1) segments[1] = '0000';
    while (segments.length > 1 && segments[segments.length - 1] === '0000') segments.pop();
    const body = segments.join('/');
    const keys = [`${id}:${variant}`];
    if (body !== variant) keys.push(`${id}:${body}`);
    keys.push(id);
    return keys;
}

/** A body's seats out of a table: the first key it lists. */
export function bodyFitFrom(table: CosmeticFitTable, textureKey: string): CosmeticBodyFit | undefined {
    for (const key of cosmeticFitKeys(textureKey)) {
        const code = table[key];
        if (code !== undefined) return decodeBodyFit(code) ?? undefined;
    }
    return undefined;
}

// ── The loaded table ────────────────────────────────────────────────────────
// One per page, like the CDN's sheets it describes: the same keys mean the
// same bodies in every game. Read by key, cached per texture, so a rig's
// per-frame read is one map lookup and its result keeps its identity.

let table: CosmeticFitTable | null = null;
let loading: Promise<void> | null = null;
const byTexture = new Map<string, CosmeticBodyFit | null>();

/**
 * Fetch the table chunk once; later calls share the first. The game host
 * starts it at boot, after the front door; the cosmetics preview awaits it.
 */
export function loadCosmeticFit(): Promise<void> {
    loading ??= import('../../config/cosmetic-fit.generated').then(module => {
        table = module.COSMETIC_FIT;
        byTexture.clear();
    });
    return loading;
}

/** The loaded table's seats for a body texture; undefined before it loads or for a body it lacks. */
export function cosmeticFitFor(textureKey: string): CosmeticBodyFit | undefined {
    if (!table) return undefined;
    let fit = byTexture.get(textureKey);
    if (fit === undefined) {
        fit = bodyFitFrom(table, textureKey) ?? null;
        byTexture.set(textureKey, fit);
    }
    return fit ?? undefined;
}
