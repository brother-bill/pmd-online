import { describe, expect, it } from 'vitest';
import ROW from '../../../../../testing/fixtures/zone-test-row.json';
import MAP from '../../../../../testing/fixtures/zone-test-map.json';
import type { ZoneRegistryEntry } from '../../../../shared/config/zones/zone-registry';
import { Scenes } from '../../../../shared/enums/scenes';
import { FOREST_BGM, SPRING_BGM } from '../../../../shared/config/music-registry';
import { locationKeyFor, presenceForScene } from '../../../../shared/config/scene-registry';
import { readDistrictMap } from '../../../../core/scenes/district-kit/district-map';
import type { TiledMapJson } from '../../../../core/scenes/district-kit/district-map';
import { arrivalPoint } from '../../../../core/scenes/district-kit/district-descriptor';
import { mapReach } from '../../../../../testing/station-reach';
import { zoneDescriptor, zoneMusic, ZONE_ZOOM } from '../../../../core/scenes/district-kit/zone-descriptor';
import { zoneContent } from './zone-content';

const row = ROW as ZoneRegistryEntry;
const map = readDistrictMap(MAP as TiledMapJson);

describe('zone scene descriptor', () => {
    it('uses the registry painting and a local Tiled map, with a route home', () => {
        const descriptor = zoneDescriptor(row);
        expect(descriptor).toMatchObject({
            key: Scenes.Zone, cacheKey: 'zone-fixture-zone',
            image: row.image, mapJson: 'maps/zone-fixture-zone.json',
            presence: 'zone', bgm: FOREST_BGM, stationsOnMap: true,
        });
        expect(descriptor.exits['square'].to).toBe(Scenes.HubWorld);
        expect(arrivalPoint(descriptor, map).spawn).toEqual({ x: 240, y: 280 });
        expect(presenceForScene(Scenes.Zone)).toBe('zone');
        expect(locationKeyFor('zone')).toBe('story.party.location.zone');
    });

    it('enables the shared outdoor cycle and respects home lighting overrides', () => {
        expect(zoneDescriptor(row).lighting).toEqual({});
        const lighting = { alwaysDaytime: true };
        expect(zoneDescriptor(row, { lighting }).lighting).toBe(lighting);
        expect(zoneDescriptor(row, { lighting: undefined }).lighting).toBeUndefined();
        expect(zoneDescriptor(row).ambience).toBeUndefined();
    });

    it('pins zoom 4 for ordinary and home zones', () => {
        expect(ZONE_ZOOM).toBe(4);
        expect(zoneDescriptor(row).zoom).toBe(4);
        expect(zoneDescriptor(row, { key: Scenes.Plot, presence: 'plot' })).toMatchObject({
            key: Scenes.Plot, presence: 'plot', zoom: 4,
        });
    });

    it('selects a Friend Area theme by landscape tag', () => {
        expect(zoneMusic({ ...row, tags: ['lake'] })).toBe(SPRING_BGM);
        expect(zoneMusic({ ...row, tags: [] })).toBe('blue_rescue_team/1-15-friend-area-field');
    });

    it('starts with no content and proves the fixture station is reachable', () => {
        expect(zoneContent(row.slug)).toEqual({});
        const reach = mapReach({
            mapWidth: map.widthPx, mapHeight: map.heightPx, colliders: map.colliders,
        }, map.anchors.get('spawn')!);
        expect(reach.approach(map.anchors.get('lookout')!).octants.length).toBeGreaterThan(0);
    });
});
