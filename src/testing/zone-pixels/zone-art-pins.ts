/**
 * The byte pin of every zone painting the CDN serves: the Rescue Team
 * stills from the zone manifest (`fixtures/zone-manifest.json`, its first
 * 69 rows), and every Explorers of Sky still, atlas page and page JSON from
 * the upload allowlist (`fixtures/zone-art-allowlist.json`, copied from the
 * pipeline's `upload-allowlist.json`: keys, sizes and hashes only).
 *
 * Pure data, so a spec may import it; reading the files the pins describe is
 * the generator's (`zone-art.ts`).
 */
import MANIFEST from '../fixtures/zone-manifest.json';
import ALLOWLIST from '../fixtures/zone-art-allowlist.json';

export interface ZoneArtPin { key: string; sha256: string; bytes?: number }

/** The Rescue Team rows: the manifest's first 69, the staged RT manifest row for row. */
export const RESCUE_ZONE_COUNT = 69;

const PINS = new Map<string, ZoneArtPin>([
    ...MANIFEST.zones.map(zone => [zone.image, { key: zone.image, sha256: zone.sha256 }] as const),
    ...ALLOWLIST.map(row => [row.key, { key: row.key, sha256: row.sha256, bytes: row.bytes }] as const),
]);

/** Every pinned key, Rescue Team stills first, in manifest then allowlist order. */
export const ZONE_ART_KEYS: readonly string[] = [...PINS.keys()];

export function zoneArtPin(key: string): ZoneArtPin {
    const pin = PINS.get(key);
    if (!pin) throw new Error(`${key} has no byte pin in the zone manifest or the upload allowlist`);
    return pin;
}
