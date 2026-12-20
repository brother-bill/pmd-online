import { isRecord } from '../../../../shared/lib/util/is-record';
import { SQUARE_V5_ATLAS_INDEX } from './square-v5-atlas';
import { SQUARE_V5_CONTRACT } from './square-v5-layout';

/**
 * Which square v5 contract and atlas index are live on the CDN (owner
 * 2026-12-19, option A of #7222's decision page).
 *
 * The contract and the index were overwritten in place, and Cloudflare keeps
 * a cached copy of each URL per `Origin` header for up to 30 days. A purge of
 * the bare URL missed the copy the game is served, so the guild stairway's
 * re-export stayed invisible. Now both are published under content-hashed
 * names, and this small file, the one name that is ever overwritten, says
 * which ones are current:
 *
 *     manifest.json
 *       { "contract": "square-v5.<fnv>.json",
 *         "atlas": "atlas/square-v5-atlas.<fnv>.json" }
 *
 * `<fnv>` is the FNV-1a 32 of the file's bytes (`square-v5-atlas.ts`'s
 * `fnv1a32`), so the contract's name carries the fingerprint the atlas index
 * is checked against. `scripts/square_v5_atlas.py --stage` writes all three.
 * The client asks for the manifest with a query that changes every
 * `BALANCE.squareV5ManifestFreshMs`, so no cache holds it longer than that,
 * and an upload is live with no purge. A hashed name is never overwritten
 * (`cdn-upload.sh` refuses), and an old one is never deleted, so a client
 * still holding the previous manifest finds every file it names.
 *
 * No manifest (a 404, a CDN from before it, a local export folder) means the
 * fixed names, `square-v5.json` and `atlas/square-v5-atlas.json`, as before.
 * Phaser-free.
 */

/** The manifest, beside the contract. */
export const SQUARE_V5_MANIFEST = 'manifest.json';

/** The two files a square v5 entry reads. */
export interface SquareV5Files {
    /** The contract's path in the folder: `square-v5.<fnv>.json`, or the fixed `square-v5.json`. */
    readonly contract: string;
    /** The atlas index's path, or null when the folder publishes none. */
    readonly atlas: string | null;
    /** The FNV-1a 32 the contract's name promises, when it is hashed. */
    readonly contractHash: string | null;
}

/** The fixed names, for a folder with no manifest. */
export const SQUARE_V5_FIXED_FILES: SquareV5Files = { contract: SQUARE_V5_CONTRACT, atlas: SQUARE_V5_ATLAS_INDEX, contractHash: null };

const CONTRACT_NAME = /^square-v5\.([0-9a-f]{8})\.json$/;
const ATLAS_NAME = /^atlas\/square-v5-atlas\.[0-9a-f]{8}\.json$/;

/**
 * Read a manifest. Null, with the reason, when it is not one, or names a
 * file that is not a hashed contract or index in this folder (nothing it
 * says can point the square outside its prefix).
 */
export function parseSquareV5Manifest(body: unknown): { files: SquareV5Files | null; problem?: string } {
    if (!isRecord(body)) return { files: null, problem: 'not a manifest' };
    const contract = body['contract'];
    const hash = typeof contract === 'string' ? CONTRACT_NAME.exec(contract)?.[1] : undefined;
    if (typeof contract !== 'string' || !hash) return { files: null, problem: `contract ${String(contract)} is not square-v5.<fnv>.json` };
    const atlas = body['atlas'] ?? null;
    if (atlas !== null && (typeof atlas !== 'string' || !ATLAS_NAME.test(atlas))) {
        return { files: null, problem: `atlas ${String(atlas)} is not atlas/square-v5-atlas.<fnv>.json` };
    }
    return { files: { contract, atlas, contractHash: hash } };
}

/** The manifest's path with this time window's query (`BALANCE.squareV5ManifestFreshMs`). */
export function squareV5ManifestPath(nowMs: number, freshMs: number): string {
    return `${SQUARE_V5_MANIFEST}?v=${Math.floor(nowMs / freshMs)}`;
}
