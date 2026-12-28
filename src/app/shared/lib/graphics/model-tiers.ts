import { modelFilePath, type ModelRow, type ModelTier } from '../../config/model-registry';
import { isRecord } from '../util/is-record';

/**
 * Which file of a tiered model a view fetches (#3531): the tier its video
 * preset names, else the next one DOWN, as the CDN's manifest lists them.
 * Pure, no three.js: the model library reads it, and so does the main
 * chunk's prefetch (`ModelPrefetchService`).
 *
 * The manifest is `models/manifest.json` on the CDN, written by
 * `scripts/derive-model-tiers.ts` beside the GLBs it derives and published
 * with them:
 *
 * ```json
 * { "version": 1, "models": { "house_house": { "phone": 152004, "desktop": 512331, "high": 1480212 } } }
 * ```
 *
 * One entry per model id, one byte size per tier that is on the CDN.
 */

/** Smallest first: a fallback walks down this list from the tier asked for. */
export const MODEL_TIER_ORDER: readonly ModelTier[] = ['phone', 'desktop', 'high'];

/** CDN-relative, beside the GLBs. */
export const MODEL_MANIFEST_PATH = 'models/manifest.json';

export interface ModelManifest {
    /** Model id → the tiers on the CDN, each with its file's size in bytes. */
    readonly models: Readonly<Record<string, Readonly<Partial<Record<ModelTier, number>>>>>;
}

/**
 * The manifest as fetched, or null for anything that is not one. A tier
 * with no whole, positive byte count is left out rather than trusted.
 */
export function parseModelManifest(value: unknown): ModelManifest | null {
    if (!isRecord(value) || value['version'] !== 1 || !isRecord(value['models'])) return null;
    const models: Record<string, Partial<Record<ModelTier, number>>> = {};
    for (const [id, entry] of Object.entries(value['models'])) {
        if (!isRecord(entry)) continue;
        const tiers: Partial<Record<ModelTier, number>> = {};
        for (const tier of MODEL_TIER_ORDER) {
            const bytes = entry[tier];
            if (typeof bytes === 'number' && Number.isInteger(bytes) && bytes > 0) tiers[tier] = bytes;
        }
        if (Object.keys(tiers).length) models[id] = tiers;
    }
    return { models };
}

/** `tier`, then every tier below it, largest first. */
export function modelTierFallbacks(tier: ModelTier): ModelTier[] {
    return MODEL_TIER_ORDER.slice(0, MODEL_TIER_ORDER.indexOf(tier) + 1).reverse();
}

/** One file a view may fetch for a model, in the order it tries them. */
export interface ModelFileCandidate {
    /** CDN-relative. */
    readonly path: string;
    /** The tier this file is; null for an untiered row's one file. */
    readonly tier: ModelTier | null;
    /**
     * Its size from the manifest: the file is known to be on the CDN, so
     * no HEAD is needed before the download. Null when the manifest does not
     * say, and the file is HEAD-checked first.
     */
    readonly bytes: number | null;
}

/**
 * The files to try for a row at `tier`, in order. An untiered row has its
 * one file. A tiered row has `tier` and each tier below it; where the
 * manifest has an entry for the model, only the tiers it lists, so a phone
 * on a desktop-only model never asks for anything and a desktop on a
 * phone-only one goes straight to the phone file. A model the manifest does
 * not mention (or no manifest at all) tries each tier down, HEAD first.
 * A row that names its own `tiers` has those, whatever the manifest says.
 * Never a tier ABOVE the one asked for: that is more than the device was
 * judged to hold.
 */
export function modelFileCandidates(id: string, row: ModelRow, tier: ModelTier, manifest: ModelManifest | null): ModelFileCandidate[] {
    if (!row.tiered) return [{ path: row.path, tier: null, bytes: null }];
    const listed = manifest?.models[id];
    return modelTierFallbacks(tier)
        .filter(candidate => (row.tiers ? row.tiers.includes(candidate) : !listed || listed[candidate] !== undefined))
        .map(candidate => ({ path: modelFilePath(row, candidate), tier: candidate, bytes: listed?.[candidate] ?? null }));
}
