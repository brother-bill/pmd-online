/**
 * Which square v5 contract and atlas index are live on the CDN, for the
 * scripts that read them from Node (`og-image/capture.mjs`,
 * `title-film/assets.mjs`).
 *
 * Since #7222 (owner 2026-12-19) the contract and index are published under
 * content-hashed names, and `feature/hub-world/square-v5/manifest.json` names
 * the current ones; the fixed `square-v5.json` and
 * `atlas/square-v5-atlas.json` are frozen at their last upload. The game's
 * reader is `square-v5-manifest.ts`, whose name rules these copy.
 */

export const SQUARE_V5_PREFIX = 'feature/hub-world/square-v5';

/** The fixed names, for a CDN with no manifest. */
export const SQUARE_V5_FIXED = Object.freeze({ contract: 'square-v5.json', atlas: 'atlas/square-v5-atlas.json' });

const CONTRACT_NAME = /^square-v5\.[0-9a-f]{8}\.json$/;
const ATLAS_NAME = /^atlas\/square-v5-atlas\.[0-9a-f]{8}\.json$/;

/** A manifest's body as `{ contract, atlas }` paths under the prefix, or null when it is not one. */
export function readSquareV5Manifest(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
    const { contract } = body;
    const atlas = body.atlas ?? null;
    if (typeof contract !== 'string' || !CONTRACT_NAME.test(contract)) return null;
    if (atlas !== null && (typeof atlas !== 'string' || !ATLAS_NAME.test(atlas))) return null;
    return { contract, atlas };
}

/**
 * The live `{ contract, atlas }` paths under `SQUARE_V5_PREFIX` on `cdn`: the
 * hashed names the manifest gives, asked for with a query no cache has seen,
 * else the fixed names.
 */
export async function liveSquareV5Files(cdn, fetchImpl = fetch) {
    try {
        const res = await fetchImpl(`${cdn}/${SQUARE_V5_PREFIX}/manifest.json?v=${Date.now()}`);
        if (res.ok) {
            const files = readSquareV5Manifest(await res.json());
            if (files) return files;
        }
    } catch {
        /* no manifest to read: the fixed names */
    }
    return { ...SQUARE_V5_FIXED };
}
