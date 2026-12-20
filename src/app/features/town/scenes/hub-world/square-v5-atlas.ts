import { isRecord } from '../../../../shared/lib/util/is-record';
import { SQUARE_V5_CACHE_KEY } from './square-v5-layout';

/**
 * Square v5's sprite atlas (`scripts/square_v5_atlas.py`): every object,
 * window and plant sheet the contract names, packed into one png beside it.
 *
 * Without it v5 is ~272 separate pngs on every cold page (65 objects, 16
 * windows, 191 plants), each its own trip through the CDN, and the square's
 * entry and its settled state wait on the slowest of them. CI run
 * 40047409163 met them while Cloudflare revalidated its edge copies against
 * R2: 1-50 s a file, and a worker's boot ran out waiting. With the atlas the
 * square makes two requests for all of it.
 *
 *     atlas/square-v5-atlas.json
 *       { "frames": { "<sheet path>": { "frame": { x, y, w, h } } },
 *         "meta": { "image": "square-v5-atlas-<fnv>.png", "contract": "<fnv>" } }
 *
 * A frame is named by the sheet path the contract gives (`objects/<id>.png`),
 * so a row finds its pixels by the same string it would load. `meta.contract`
 * is the FNV-1a 32 of the contract's bytes: an atlas cut from another
 * contract is not used, and the square loads the sheets one by one as it
 * always could (slow, never wrong). Phaser-free.
 *
 * On the CDN the index is published as `atlas/square-v5-atlas.<fnv>.json`
 * and found through the manifest (`square-v5-manifest.ts`, #7222); the fixed
 * name below is what a folder with no manifest is read by.
 */

/** The atlas index's fixed name, beside the contract. */
export const SQUARE_V5_ATLAS_INDEX = 'atlas/square-v5-atlas.json';

export interface SquareV5AtlasFrame {
    readonly frame: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
}

export interface SquareV5Atlas {
    /** The png's path beside the contract (`atlas/square-v5-atlas-<fnv>.png`). */
    readonly image: string;
    /** Phaser's JSON-hash atlas data, by sheet path. */
    readonly frames: Readonly<Record<string, SquareV5AtlasFrame>>;
}

/** FNV-1a, 32-bit, as 8 hex digits; `square_v5_atlas.py`'s `fnv1a32`. */
export function fnv1a32(bytes: Uint8Array): string {
    let h = 0x811c9dc5;
    for (const byte of bytes) {
        h ^= byte;
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, '0');
}

/** The contract's fingerprint, from the text `Response.text()` gave (UTF-8, BOM already dropped). */
export function contractFingerprint(text: string): string {
    return fnv1a32(new TextEncoder().encode(text));
}

const IMAGE_NAME = /^square-v5-atlas-[0-9a-f]{8}\.png$/;

function whole(value: unknown): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/**
 * Read an atlas index. Null, with the reason, when it is not one, names an
 * image outside its folder, or was cut from another contract than
 * `fingerprint`; a frame that is not a rect is dropped.
 */
export function parseSquareV5Atlas(body: unknown, fingerprint: string): { atlas: SquareV5Atlas | null; problem?: string } {
    if (!isRecord(body) || !isRecord(body['meta']) || !isRecord(body['frames'])) return { atlas: null, problem: 'not an atlas index' };
    const meta = body['meta'];
    if (meta['contract'] !== fingerprint) {
        return { atlas: null, problem: `cut from contract ${String(meta['contract'])}, not ${fingerprint}: re-run scripts/square_v5_atlas.py` };
    }
    const image = meta['image'];
    if (typeof image !== 'string' || !IMAGE_NAME.test(image)) return { atlas: null, problem: `image ${String(image)} is not an atlas png` };
    const frames: Record<string, SquareV5AtlasFrame> = {};
    for (const [sheet, entry] of Object.entries(body['frames'])) {
        const rect = isRecord(entry) ? entry['frame'] : undefined;
        if (!isRecord(rect)) continue;
        const { x, y, w, h } = rect;
        if (!whole(x) || !whole(y) || !whole(w) || !whole(h) || !w || !h) continue;
        frames[sheet] = { frame: { x, y, w, h } };
    }
    if (!Object.keys(frames).length) return { atlas: null, problem: 'no frames' };
    return { atlas: { image: `atlas/${image}`, frames } };
}

/** The atlas's texture key: one per png, so a repack in the same session is a new texture. */
export function squareV5AtlasKey(atlas: SquareV5Atlas): string {
    return `${SQUARE_V5_CACHE_KEY}:atlas:${atlas.image}`;
}
