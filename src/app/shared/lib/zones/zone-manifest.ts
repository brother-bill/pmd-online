import { ZONE_SOURCES, ZONE_TAGS } from './zone-contract';
import type { ZoneSource, ZoneTag, ZoneFrames, ZoneSourceAlias, ZonePagedFrames } from './zone-contract';

/**
 * `feature/zone/manifest.json` — Rescue Team zone paintings and native
 * Explorers map backgrounds, including bounded, exact-delay animation pages.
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

export const ZONE_KINDS = ['friend-area', 'boss-arena', 'map-background'] as const;
export type ZoneKind = (typeof ZONE_KINDS)[number];

export interface ZoneManifestEntry {
    /** Kebab-case id, stable across re-cuts; `ZONE_REGISTRY` is keyed by it. */
    slug: string;
    /** Catalogue name or source ID; not player-facing until nameKey is assigned. */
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
    /** Original capture id (imgur for Rescue Team, file ID for Explorers); null if unknown. */
    source: string | null;
    /** Set when the capture IS a live district painting: the key it reuses. */
    reuses?: string;
    /** Set when the capture is a second copy of another zone: that zone's slug. */
    duplicate_of?: string;
    /** Optional source-independent metadata; source remains the original capture id. */
    sourceGame?: ZoneSource;
    sourceId?: string;
    sourceAliases?: readonly ZoneSourceAlias[];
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
const isAssetKey = (v: unknown, extension: 'png' | 'json'): v is string =>
    isText(v) && (new RegExp(`^feature/zone/eos/[a-z0-9]+(?:-[a-z0-9]+)*/[a-z0-9]+(?:-[a-z0-9]+)*\\.${extension}$`).test(v) ||
        (extension === 'png' && /^feature\/(?:zone|district)\/[a-z0-9]+(?:-[a-z0-9]+)*\.png$/.test(v)));
const isImageKey = (v: unknown): v is string => isAssetKey(v, 'png');
const isHash = (v: unknown): v is string => isText(v) && /^[a-f0-9]{64}$/.test(v);
const isHttps = (v: unknown): v is string => isText(v) && /^https:\/\/[^\s]+$/.test(v);

function isPage(v: unknown): v is ZonePagedFrames['pages'][number] {
    return isRecord(v) && isImageKey(v['image']) && isAssetKey(v['atlas'], 'json') &&
        isSize(v['width']) && isSize(v['height']) && v['width'] <= 4096 && v['height'] <= 4096;
}

function isFrames(v: unknown): v is ZoneFrames {
    if (!isRecord(v) || !isSize(v['frameW']) || !isSize(v['frameH']) || !isSize(v['count'])) return false;
    if (v['pages'] === undefined) {
        return v['durationsMs'] === undefined && v['locations'] === undefined &&
            isImageKey(v['sheet']) && typeof v['fps'] === 'number' && Number.isFinite(v['fps']) && v['fps'] > 0;
    }
    if (v['sheet'] !== undefined || v['fps'] !== undefined) return false;
    const frameW = v['frameW'];
    const frameH = v['frameH'];
    const pages = v['pages'];
    const locations = v['locations'];
    const durations = v['durationsMs'];
    if (!Array.isArray(pages) || pages.length === 0 || pages.length > v['count'] ||
        !pages.every(isPage) || !pages.every(p => p.width >= frameW && p.height >= frameH)) return false;
    if (new Set(pages.map(p => p.image)).size !== pages.length ||
        new Set(pages.map(p => p.atlas)).size !== pages.length) return false;
    if (!Array.isArray(durations) || durations.length !== v['count'] || !durations.every(d =>
        typeof d === 'number' && Number.isFinite(d) && d > 0)) return false;
    if (!Array.isArray(locations) || locations.length !== v['count']) return false;
    const occupied = new Set<string>();
    const usedPages = new Set<number>();
    for (const loc of locations) {
        if (!isRecord(loc) || !Number.isInteger(loc['page']) || typeof loc['page'] !== 'number' ||
            loc['page'] < 0 || loc['page'] >= pages.length ||
            typeof loc['x'] !== 'number' || !Number.isInteger(loc['x']) || loc['x'] < 0 ||
            typeof loc['y'] !== 'number' || !Number.isInteger(loc['y']) || loc['y'] < 0) return false;
        const p = pages[loc['page']];
        if (loc['x'] % v['frameW'] !== 0 || loc['y'] % v['frameH'] !== 0 ||
            loc['x'] + v['frameW'] > p.width || loc['y'] + v['frameH'] > p.height) return false;
        const key = `${loc['page']}:${loc['x']}:${loc['y']}`;
        if (occupied.has(key)) return false;
        occupied.add(key);
        usedPages.add(loc['page']);
    }
    return usedPages.size === pages.length;
}

function isAlias(v: unknown): v is ZoneSourceAlias {
    return isRecord(v) && isText(v['filename']) &&
        /^(?:878-map-backgrounds|879-animated-map-backgrounds|908-animated-map-backgrounds-gif)\/[A-Za-z0-9]+\.(?:png|gif)$/.test(v['filename']) &&
        isText(v['sourceId']) && /^[A-Za-z0-9]+$/.test(v['sourceId']) &&
        isHash(v['sha256']) && isHttps(v['albumUrl']) &&
        (v['pageUrl'] === undefined || isHttps(v['pageUrl']));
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
        (v['sourceAliases'] === undefined || (Array.isArray(v['sourceAliases']) &&
            v['sourceAliases'].length > 0 && v['sourceAliases'].every(isAlias) &&
            new Set(v['sourceAliases'].map(a => a.filename)).size === v['sourceAliases'].length)) &&
        (v['placeId'] === undefined || isSlug(v['placeId'])) &&
        (v['nameKey'] === undefined || typeof v['nameKey'] === 'string') &&
        (v['tags'] === undefined || (Array.isArray(v['tags']) &&
            v['tags'].every(tag => ZONE_TAGS.includes(tag as ZoneTag)) &&
            new Set(v['tags']).size === v['tags'].length)) &&
        (v['frames'] === undefined || (isFrames(v['frames']) &&
            (!('pages' in v['frames']) || (v['frames'].frameW === v['width'] && v['frames'].frameH === v['height']))))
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
