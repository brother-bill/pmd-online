import type { DistrictPoi } from '../district/district-poi';
import type { DistrictStationDef } from '../district/district-stations';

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
