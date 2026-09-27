import MANIFEST from '../../../../../testing/fixtures/objects-manifest.json';
import { animatedObject } from '../../../../shared/config/animated-objects.config';
import { FURNITURE_REGISTRY } from '../../../../shared/config/furniture-registry';
import type { CellKind } from '../../../../shared/config/restaurant/blueprints';
import {
    CAFE_ART_TEXTURES,
    CAFE_STATION_ART,
    CAFE_STATION_STRIPS,
    CAFE_STRIP_TEXTURES,
    CAFE_VESSEL_ART,
    cafeCounterArt,
} from '../../../../shared/config/restaurant/cafe-furniture';

const PUBLISHED = new Set(MANIFEST.sheets.map(sheet => sheet.key));
const SHEETS = new Map(MANIFEST.sheets.map(sheet => [sheet.key, sheet]));

describe('published café art bindings', () => {
    it('only names static Cafe sheets present in the frozen objects manifest', () => {
        expect(CAFE_ART_TEXTURES).toHaveLength(13);
        for (const texture of CAFE_ART_TEXTURES) {
            expect(PUBLISHED.has(texture), texture).toBe(true);
            expect(texture).toMatch(/^Cafe_[A-Za-z_]+\.None$/);
        }
    });

    it('binds the station appliances that have approved art', () => {
        expect(Object.keys(CAFE_STATION_ART).sort()).toEqual(['bin', 'board', 'pass', 'press', 'rack', 'sink']);
        expect(CAFE_STATION_ART.stove).toBeUndefined();
        for (const art of Object.values(CAFE_STATION_ART)) expect(PUBLISHED.has(art!.texture)).toBe(true);
    });

    it('binds the stove to the animated strip the home stove plays, never as a still', () => {
        expect(Object.keys(CAFE_STATION_STRIPS)).toEqual(['stove']);
        expect(CAFE_STRIP_TEXTURES).toEqual(['Stove_Iron.4']);
        const stove = CAFE_STATION_STRIPS.stove!;
        // One sheet for the café and the catalogue, loaded as an atlas: a
        // `load.image` of a strip paints all four frames onto one counter.
        expect(FURNITURE_REGISTRY['stove'].baseTexture).toBe(stove.texture);
        expect(FURNITURE_REGISTRY['stove'].animated).toBe(true);
        expect(CAFE_ART_TEXTURES).not.toContain(stove.texture);
        expect(animatedObject(stove.texture)).toEqual({ fps: 6, loop: true });
        const sheet = SHEETS.get(stove.texture)!;
        expect(sheet.frames_per_row).toBe(4);
        // The café's scale for every published sheet: 24 px authored → 16 px cell.
        expect(stove).toMatchObject({ w: (sheet.frame_width * 2) / 3, h: (sheet.frame_height * 2) / 3 });
    });

    it('binds the pan and all published plate variants without changing kitchen kinds', () => {
        expect(Object.keys(CAFE_VESSEL_ART).sort()).toEqual(['pan', 'plateClean', 'plateDirty', 'plateStack']);
        for (const art of Object.values(CAFE_VESSEL_ART)) expect(PUBLISHED.has(art.texture)).toBe(true);
    });

    it('selects counter ends from the authored horizontal run', () => {
        const kinds: CellKind[] = ['wall', 'counter', 'counter', 'counter', 'wall'];
        expect(cafeCounterArt(kinds, 1, 5)?.texture).toBe('Cafe_Counter_Left.None');
        expect(cafeCounterArt(kinds, 2, 5)?.texture).toBe('Cafe_Counter_Middle.None');
        expect(cafeCounterArt(kinds, 3, 5)?.texture).toBe('Cafe_Counter_Right.None');
        expect(cafeCounterArt(kinds, 0, 5)).toBeUndefined();
    });
});
