import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { readDistrictMap, type TiledMapJson } from '../district/district-map';
import { resolvePoiAnchor } from '../district/district-poi';
import { REGIONS } from '../../../shared/config/regions.config';
import { regionsHaveMaps } from '../../../shared/components/dialog/set-out-dialog/set-out-rows';
import { REGION_MAPS, regionZoneId } from './region-maps';
import { REGION_SCENE_LOADERS, regionSceneLoader } from './region-scene-loaders';

function mapOf(path: string) {
    return readDistrictMap(JSON.parse(readFileSync(resolve('public', path), 'utf8')) as TiledMapJson);
}

function inside(point: { x: number; y: number }, rect: { x: number; y: number; w: number; h: number }): boolean {
    return point.x >= rect.x && point.x < rect.x + rect.w && point.y >= rect.y && point.y < rect.y + rect.h;
}

describe('region maps (doc 68 §5)', () => {
    for (const region of REGION_MAPS) {
        describe(region.regionId, () => {
            const map = mapOf(region.descriptor.mapJson);

            it('loads with collision, a spawn on open ground and a way home', () => {
                expect(map.colliders.length).toBeGreaterThan(0);
                const spawn = map.anchors.get('spawn');
                expect(spawn).toBeDefined();
                const rects = map.colliders.filter(c => c.kind === 'rect') as { x: number; y: number; w: number; h: number }[];
                expect(rects.some(rect => inside(spawn!, rect))).toBe(false);
                for (const name of Object.keys(region.descriptor.exits)) expect(map.exits.get(name)).toBeDefined();
            });

            it('stands every point of interest on a point the map has', () => {
                for (const poi of region.pois) expect(resolvePoiAnchor(poi, map.anchors), poi.id).not.toBeNull();
            });

            it('is the region its config names, sends its place and has a scene to load', () => {
                const def = REGIONS.find(r => r.id === region.regionId);
                expect(def?.mapSceneKey).toBe(region.descriptor.key);
                expect(region.descriptor.placeKey).toBe(region.regionId);
                expect(regionSceneLoader(region.descriptor.key)).toBeTypeOf('function');
                expect(regionZoneId(region.regionId)).toBe(`region:${region.regionId}`);
            });
        });
    }

    it('lights up the gate\'s Regions tab', () => {
        expect(regionsHaveMaps()).toBe(true);
    });

    it('every region with a map scene key has a loader', () => {
        for (const region of REGIONS.filter(r => r.mapSceneKey)) {
            expect(REGION_SCENE_LOADERS[region.mapSceneKey as keyof typeof REGION_SCENE_LOADERS], region.id).toBeDefined();
        }
    });

});
