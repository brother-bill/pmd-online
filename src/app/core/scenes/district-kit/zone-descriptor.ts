import { BALANCE } from '../../../shared/config/balance.config';
import { Scenes } from '../../../shared/enums/scenes';
import type { ZoneRegistryEntry } from '../../../shared/config/zones/zone-registry';
import {
    CANYON_BGM, CAVESTOP_BGM, CLIFF_BGM, FOREST_BGM,
    GARDEN_BGM, SNOW_BGM, SPRING_BGM,
} from '../../../shared/config/music-registry';
import type { DistrictDescriptor } from './district-descriptor';

export const ZONE_ZOOM = BALANCE.zoneZoom;

/** Friend Area music follows the landscape, with the field theme as fallback. */
export function zoneMusic(row: ZoneRegistryEntry): string {
    if (row.tags.includes('ice')) return SNOW_BGM;
    if (row.tags.some(tag => ['cave', 'ruins'].includes(tag))) return CAVESTOP_BGM;
    if (row.tags.some(tag => ['pond', 'lake', 'river', 'sea', 'beach', 'swamp'].includes(tag))) return SPRING_BGM;
    if (row.tags.some(tag => ['badlands', 'desert', 'volcano', 'arena'].includes(tag))) return CANYON_BGM;
    if (row.tags.some(tag => ['mountain', 'sky'].includes(tag))) return CLIFF_BGM;
    if (row.tags.includes('forest')) return FOREST_BGM;
    if (row.tags.includes('camp')) return GARDEN_BGM;
    return 'blue_rescue_team/1-15-friend-area-field';
}

/** Home zones reuse the same native painting and map at the same integer zoom. */
export function zoneDescriptor(
    row: ZoneRegistryEntry,
    overrides: Partial<Omit<DistrictDescriptor, 'zoom'>> = {},
): DistrictDescriptor {
    return {
        lighting: {},
        key: Scenes.Zone,
        cacheKey: `zone-${row.slug}`,
        mapJson: `maps/zone-${row.slug}.json`,
        image: row.image,
        bgm: zoneMusic(row),
        presence: 'zone',
        spawnDefault: { x: 240, y: 280 },
        stationsOnMap: true,
        exits: { square: { to: Scenes.HubWorld, spawnOnArrival: 'zone' } },
        ...overrides,
        zoom: ZONE_ZOOM,
    };
}

/**
 * A Friend Area visit's descriptor (`ZoneScene`): the zone's own, with a
 * camp's road back to the plot's sign, and the camera that puts painting px
 * on whole device px (`wholeDevicePixelZoom`, owner #4613). The plot's home
 * grounds use `zoneDescriptor` itself and keep the letterbox fit.
 */
export function friendAreaDescriptor(row: ZoneRegistryEntry, camp: boolean): DistrictDescriptor {
    return zoneDescriptor(row, {
        wholeDevicePixelZoom: true,
        ...(camp ? { exits: { square: { to: Scenes.Plot, spawnOnArrival: 'camp' } } } : {}),
    });
}
