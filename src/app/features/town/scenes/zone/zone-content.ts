import type { DistrictPoi } from '../district/district-poi';
import type { DistrictStationDef } from '../../../../core/scenes/district-kit/district-stations';

export interface ZoneContent {
    /** Includes townsfolk through each POI's npcs field. */
    pois?: readonly DistrictPoi[];
    stations?: readonly DistrictStationDef[];
}

/** Content tickets add rows here and Tiled-shaped maps under public/maps. */
export const ZONE_CONTENT: Readonly<Record<string, ZoneContent>> = {};

export function zoneContent(slug: string): ZoneContent {
    return ZONE_CONTENT[slug] ?? {};
}

/** A registry painting alone is not a playable map; reject 404s and SPA fallbacks. */
export async function zoneMapAvailable(slug: string, fetchMap: typeof fetch = fetch): Promise<boolean> {
    try {
        const response = await fetchMap(`maps/zone-${slug}.json`);
        if (!response.ok) return false;
        const map: unknown = await response.json();
        if (!object(map) || !Array.isArray(map['layers'])) return false;
        for (const key of ['width', 'height', 'tilewidth', 'tileheight']) {
            const value = map[key];
            if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return false;
        }
        const layers: unknown[] = map['layers'];
        const spawn = layers.some(layer => object(layer) && layer['name'] === 'Stations'
            && Array.isArray(layer['objects']) && layer['objects'].some((point: unknown) =>
                object(point) && point['name'] === 'spawn'
                && typeof point['x'] === 'number' && Number.isFinite(point['x'])
                && typeof point['y'] === 'number' && Number.isFinite(point['y'])));
        const exit = layers.some(layer => object(layer) && layer['name'] === 'Exits'
            && Array.isArray(layer['objects']) && layer['objects'].some((rect: unknown) =>
                object(rect) && typeof rect['name'] === 'string'
                && typeof rect['width'] === 'number' && rect['width'] > 0
                && typeof rect['height'] === 'number' && rect['height'] > 0));
        return spawn && exit;
    } catch {
        return false;
    }
}

function object(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null;
}
