import { describe, expect, it, vi } from 'vitest';
import { PlotScene } from './plot.scene';
import { readDistrictMap } from '../district/district-map';
import { GROUND_TIMBER } from '../district/district-ground-surfaces';
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

describe('PlotScene consumes only this visit mounted supports', () => {
    it('ignores planned metadata and cached texture success, including retired and other terrain visits', () => {
        const data = readDistrictMap({ width: 4, height: 4, tilewidth: 24, tileheight: 24, layers: [
            { name: 'Ground Surfaces', type: 'objectgroup', objects: [{ x: 0, y: 0, width: 24, height: 24, properties: { style: 'wood-deck', sheet: GROUND_TIMBER.sheet } }] },
        ] });
        const scene = Object.create(PlotScene.prototype) as PlotScene;
        Object.assign(scene, { map: data, descriptor: { key: 'river' }, textures: { exists: () => true }, cache: { tilemap: { get: () => ({ data }) } } });
        const supports = (key: string) => Reflect.get(PlotScene.prototype, 'yardSupports').call(scene, { key });
        expect(supports('river')).toEqual([]);
        data.activeGroundSurfaces = data.groundSurfaces;
        expect(supports('river')).toBe(data.activeGroundSurfaces);
        expect(supports('other-terrain')).toEqual([]);
        data.activeGroundSurfaces = [];
        expect(supports('river')).toEqual([]);
    });
});
