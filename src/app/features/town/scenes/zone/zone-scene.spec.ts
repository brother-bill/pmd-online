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
import { friendAreaDescriptor, zoneDescriptor, zoneMusic, ZONE_ZOOM } from '../../../../core/scenes/district-kit/zone-descriptor';
import { mapCoversView, outdoorFitZoom } from '../../../../core/scenes/district-kit/district-letterbox';
import { BALANCE } from '../../../../shared/config/balance.config';
import { FRIEND_AREA_SCREENS, screenGame } from '../../../../../testing/friend-area-screens';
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

    it('a Friend Area visit puts painting px on whole device px; a bare zone descriptor does not ask', () => {
        const visit = friendAreaDescriptor(row, false);
        expect(visit).toMatchObject({ key: Scenes.Zone, zoom: 4, wholeDevicePixelZoom: true });
        expect(visit.exits['square'].to).toBe(Scenes.HubWorld);
        // A camp's road leads back to the plot's sign.
        const camp = friendAreaDescriptor(row, true);
        expect(camp.wholeDevicePixelZoom).toBe(true);
        expect(camp.exits['square']).toEqual({ to: Scenes.Plot, spawnOnArrival: 'camp' });
        expect(zoneDescriptor(row).wholeDevicePixelZoom).toBeUndefined();
    });

    /**
     * The rule, per screen, for the commonest 480×312 painting: never short of
     * the view (operator 2026-11-22), then the largest whole device-px zoom
     * in [3, 4] among the covering ones (#4613 item 1), else 4 or the covering
     * zoom — while the same painting as a home ground on the plot keeps the
     * letterbox fit (capped at +25%, centred over the backdrop) everywhere.
     */
    it.each([
        { screen: '1920×1080 DPR 1', zone: 4, plot: 4 },
        { screen: '2560×1440 DPR 1', zone: 4, plot: 4 },
        { screen: '1366×768 DPR 1', zone: 4, plot: 4 },
        { screen: '1280×720 DPR 1', zone: 4, plot: 4 },
        { screen: '390×844 DPR 3 portrait', zone: 5, plot: 5 },
        { screen: '844×390 DPR 3 landscape', zone: 5, plot: 5 },
    ])('$screen: a Friend Area at zoom $zone, the plot at $plot', ({ screen, zone, plot }) => {
        const { view, renderScale } = screenGame(FRIEND_AREA_SCREENS.find(s => s.name === screen)!);
        const painting = { width: 480, height: 312 };
        expect(outdoorFitZoom(friendAreaDescriptor(row, true), view, painting, renderScale)).toBe(zone);
        expect(outdoorFitZoom(zoneDescriptor(row, { key: Scenes.Plot }), view, painting, renderScale)).toBe(plot);
        expect(zone).toBeGreaterThanOrEqual(BALANCE.zoneZoomFloor);
        expect(mapCoversView(view, painting, zone)).toBe(true);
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
