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

function isZoneEntry(v: unknown): v is ZoneManifestEntry {
    if (!isRecord(v)) return false;
    return (
        isText(v['slug']) &&
        isText(v['name']) &&
        isText(v['group']) &&
        (ZONE_KINDS as readonly unknown[]).includes(v['kind']) &&
        isText(v['image']) &&
        isSize(v['width']) &&
        isSize(v['height']) &&
        isText(v['sha256']) &&
        (v['source'] === null || isText(v['source'])) &&
        (v['reuses'] === undefined || isText(v['reuses'])) &&
        (v['duplicate_of'] === undefined || isText(v['duplicate_of']))
    );
}

/**
 * Narrow a fetched blob to a manifest, or null. All-or-nothing: one bad
 * entry rejects the file, because a manifest the pipeline wrote is never
 * partly malformed — a bad row means the wrong file came back.
 */
export function parseZoneManifest(value: unknown): ZoneManifest | null {
    if (!isRecord(value) || value['category'] !== 'zone') return null;
    const zones = value['zones'];
    if (!Array.isArray(zones) || !zones.every(isZoneEntry)) return null;
    if (value['count'] !== zones.length) return null;
    if (new Set(zones.map(z => z.slug)).size !== zones.length) return null;
    return value as unknown as ZoneManifest;
}

/** What `ZONE_REGISTRY` carries per zone — the identity, not the file. */
export type ZoneRegistryEntry = Readonly<Pick<ZoneManifestEntry, 'slug' | 'name' | 'group' | 'kind'>>;
