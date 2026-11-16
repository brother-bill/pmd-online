import { describe, expect, it } from 'vitest';
import FOREST from '../../../../../../public/maps/forest.json';
import SOUTH from '../../../../../../public/maps/south.json';
import { collidersFrom, readDistrictMap, type TiledMapJson } from './district-map';

describe('legacy map geometry with optional ground supports', () => {
    it.each([FOREST, SOUTH])('preserves exact native obstacles and animated water metadata', json => {
        const original = JSON.stringify(json);
        const data = readDistrictMap(json as TiledMapJson);
        expect(data.groundSurfaces).toEqual([]);
        const raw = collidersFrom(json.layers.find(layer => layer.type === 'objectgroup' && layer.name === 'obstacles'));
        expect(data.colliders).toEqual(raw);
        expect(data.rawColliders).toEqual(raw);
        expect(JSON.stringify(json)).toBe(original);
        expect([data.widthPx, data.heightPx]).toEqual([json.width * json.tilewidth, json.height * json.tileheight]);
        if (data.colliders[0].kind === 'rect') data.colliders[0].x++;
        expect(data.rawColliders).toEqual(raw);
    });
});
