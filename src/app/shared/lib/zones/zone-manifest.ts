import { ZONE_SOURCES, ZONE_TAGS } from './zone-contract';
import type { ZoneSource, ZoneTag, ZoneFrames } from './zone-contract';

/**
 * `feature/zone/manifest.json` — the 69 Red/Blue Rescue Team zone paintings
 * (58 friend areas, 11 boss arenas), the friend-areas epic's art.
 *
 * Written by the zone-painting pipeline
 * (`docs/reference/zone-paintings/pipeline/zone_paintings.py`) next to the
 * PNGs it stages, and uploaded with them. Same rule as the sheet manifests
 * (doc 30 §3): a painting's CDN key is whatever its entry's `image` says,
 * never `feature/zone/<slug>.png` spelled at a call site. That is not
 * pedantry: a capture that turned out pixel-identical to a live district
 * painting points at `feature/district/<name>.png` (`reuses`), and a second
 * copy of another zone points at that zone's file (`duplicate_of`), so for
 * those the guessed key is a 404.
 */

/** The CDN key of the manifest itself, relative to the asset base. */
export const ZONE_MANIFEST_PATH = 'feature/zone/manifest.json';

export const ZONE_KINDS = ['friend-area', 'boss-arena'] as const;
export type ZoneKind = (typeof ZONE_KINDS)[number];

export interface ZoneManifestEntry {
    /** Kebab-case id, stable across re-cuts; `ZONE_REGISTRY` is keyed by it. */
    slug: string;
    /** Display name from the album catalogue (English; not i18n-keyed yet). */
    name: string;
    /** The album's region heading: "Plains", "Caves", … */
    group: string;
    kind: ZoneKind;
    /** CDN key of the PNG, relative to the asset base. Ask this; never build one. */
    image: string;
    /** Native pixels: no upscale, no filtering, palette sources expanded to RGBA. */
    width: number;
    height: number;
    /** sha256 of the file at `image`. */
    sha256: string;
    /** The imgur id the capture came from; null if the catalogue had none. */
    source: string | null;
    /** Set when the capture IS a live district painting: the key it reuses. */
    reuses?: string;
    /** Set when the capture is a second copy of another zone: that zone's slug. */
    duplicate_of?: string;
    /** Optional source-independent metadata; source remains the original capture id. */
    sourceGame?: ZoneSource;
    sourceId?: string;
    placeId?: string;
    tags?: readonly ZoneTag[];
    frames?: ZoneFrames;
    nameKey?: string;
}

export interface ZoneManifest {
    version: string;
    category: 'zone';
    count: number;
    /** Provenance line; the licence status is the release-blockers ticket #2026. */
    source: string;
    zones: ZoneManifestEntry[];
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
    typeof v === 'object' && v !== null && !Array.isArray(v);

const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

const isSize = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0;

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const isSlug = (v: unknown): v is string => isText(v) && v.length <= 32 && SLUG.test(v);
const isImageKey = (v: unknown): v is string =>
    isText(v) && /^feature\/(?:zone|district)\/[a-z0-9]+(?:-[a-z0-9]+)*\.png$/.test(v);

function isFrames(v: unknown): v is ZoneFrames {
    return isRecord(v) && isImageKey(v['sheet']) && isSize(v['frameW']) &&
        isSize(v['frameH']) && isSize(v['count']) && typeof v['fps'] === 'number' &&
        Number.isFinite(v['fps']) && v['fps'] > 0;
}

function isZoneEntry(v: unknown): v is ZoneManifestEntry {
    if (!isRecord(v)) return false;
    return (
        isSlug(v['slug']) &&
        isText(v['name']) &&
        isText(v['group']) &&
        (ZONE_KINDS as readonly unknown[]).includes(v['kind']) &&
        isImageKey(v['image']) &&
        isSize(v['width']) &&
        isSize(v['height']) &&
        isText(v['sha256']) && /^[a-f0-9]{64}$/.test(v['sha256']) &&
        (v['source'] === null || isText(v['source'])) &&
        (v['reuses'] === undefined || isImageKey(v['reuses'])) &&
        (v['duplicate_of'] === undefined || isSlug(v['duplicate_of'])) &&
        (v['sourceGame'] === undefined || ZONE_SOURCES.includes(v['sourceGame'] as ZoneSource)) &&
        (v['sourceId'] === undefined || isText(v['sourceId'])) &&
        (v['placeId'] === undefined || isSlug(v['placeId'])) &&
        (v['nameKey'] === undefined || typeof v['nameKey'] === 'string') &&
        (v['tags'] === undefined || (Array.isArray(v['tags']) &&
            v['tags'].every(tag => ZONE_TAGS.includes(tag as ZoneTag)) &&
            new Set(v['tags']).size === v['tags'].length)) &&
        (v['frames'] === undefined || isFrames(v['frames']))
    );
}

/**
 * Narrow a fetched blob to a manifest, or null. All-or-nothing: one bad
 * entry rejects the file, because a manifest the pipeline wrote is never
 * partly malformed — a bad row means the wrong file came back.
 */
export function parseZoneManifest(value: unknown): ZoneManifest | null {
    if (!isRecord(value) || value['category'] !== 'zone' ||
        !isText(value['version']) || !isText(value['source'])) return null;
    const zones = value['zones'];
    if (!Array.isArray(zones) || !zones.every(isZoneEntry)) return null;
    if (value['count'] !== zones.length) return null;
    if (new Set(zones.map(z => z.slug)).size !== zones.length) return null;
    return value as unknown as ZoneManifest;
}

/** Compatibility export; the source-independent contract is authoritative. */
export type { ZoneRegistryEntry } from './zone-contract';
