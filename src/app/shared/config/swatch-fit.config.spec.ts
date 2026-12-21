import { DUNGEON_REGISTRY } from './dungeon-registry';
import { SWATCH_LIST, type SwatchDef } from './swatch-registry';
import {
    SWATCH_FIT,
    compareSwatchFit,
    swatchGrade,
    swatchOffered,
    type SwatchFitTable,
} from './swatch-fit.config';

const atlasOf = (def: SwatchDef): string => (def.art.kind === 'atlas' ? def.art.tileset : '');

describe('SWATCH_FIT (#4727)', () => {
    it('has exactly one row per tileset in DUNGEON_REGISTRY', () => {
        const tilesets = [...new Set(DUNGEON_REGISTRY.map(d => d.tileset))].sort();
        expect(Object.keys(SWATCH_FIT).sort()).toEqual(tilesets);
    });

    it('names no tileset the registry does not have', () => {
        const known = new Set(DUNGEON_REGISTRY.map(d => d.tileset));
        for (const tileset of Object.keys(SWATCH_FIT)) {
            expect(known.has(tileset), tileset).toBe(true);
        }
    });

    it('grades both sections of every row with a known grade', () => {
        for (const [tileset, row] of Object.entries(SWATCH_FIT)) {
            expect(['best', 'fine', 'unsuited'], `${tileset} wall`).toContain(row.wall);
            expect(['best', 'fine', 'unsuited'], `${tileset} floor`).toContain(row.floor);
        }
    });
});

describe('swatchGrade / swatchOffered', () => {
    const atlasWall = SWATCH_LIST.find(s => s.section === 'wall' && s.art.kind === 'atlas')!;
    const atlasFloor = SWATCH_LIST.find(
        s => s.section === 'floor' && s.art.kind === 'atlas' && atlasOf(s) === atlasOf(atlasWall),
    )!;
    const sheets = SWATCH_LIST.filter(s => s.art.kind === 'sheet');

    it('reads an atlas swatch from its own tileset and section', () => {
        const fit: SwatchFitTable = { [atlasOf(atlasWall)]: { wall: 'unsuited', floor: 'best' } };
        expect(swatchGrade(atlasWall, fit)).toBe('unsuited');
        expect(swatchOffered(atlasWall, fit)).toBe(false);
        expect(swatchGrade(atlasFloor, fit)).toBe('best');
        expect(swatchOffered(atlasFloor, fit)).toBe(true);
        const fine: SwatchFitTable = { [atlasOf(atlasWall)]: { wall: 'fine', floor: 'fine' } };
        expect(swatchGrade(atlasWall, fine)).toBe('fine');
        expect(swatchOffered(atlasWall, fine)).toBe(true);
    });

    it('reads the real table by default', () => {
        for (const def of SWATCH_LIST.filter(s => s.art.kind === 'atlas')) {
            expect(swatchGrade(def), def.id).toBe(SWATCH_FIT[atlasOf(def)][def.section]);
        }
    });

    it('always grades an animated swatch fine and offers it unless retired, whatever its still atlas says', () => {
        expect(sheets.length).toBeGreaterThan(0);
        const fit: SwatchFitTable = Object.fromEntries(
            DUNGEON_REGISTRY.map(d => [d.tileset, { wall: 'unsuited', floor: 'unsuited' }]),
        );
        for (const def of sheets) {
            expect(swatchGrade(def, fit), def.id).toBe('fine');
            expect(swatchOffered(def, fit), def.id).toBe(!def.retired);
            expect(swatchGrade(def), def.id).toBe('fine');
        }
    });

    it('never offers the two retired walls, and keeps the three still floors offered (owner 2026-12-21, #7148 item 5)', () => {
        expect(SWATCH_LIST.filter(s => s.retired).map(s => s.id).sort()).toEqual([
            'swatch_wall_crystalglow',
            'swatch_wall_steam',
        ]);
        expect(SWATCH_LIST.filter(s => s.stillTile).map(s => s.id).sort()).toEqual([
            'swatch_floor_lavaflow',
            'swatch_floor_shallows',
            'swatch_floor_tide',
        ]);
        const allBest: SwatchFitTable = Object.fromEntries(
            DUNGEON_REGISTRY.map(d => [d.tileset, { wall: 'best', floor: 'best' }]),
        );
        for (const def of SWATCH_LIST.filter(s => s.retired)) {
            expect(def.section, def.id).toBe('wall');
            expect(swatchOffered(def), def.id).toBe(false);
            expect(swatchOffered(def, allBest), def.id).toBe(false);
        }
        // Offered even where the tileset's plain floor is unsuited (Miracle
        // Sea, Waterfall Pond): these rows are the only way to lay those tiles.
        for (const def of SWATCH_LIST.filter(s => s.stillTile)) {
            expect(def.section, def.id).toBe('floor');
            expect(def.retired, def.id).toBeUndefined();
            expect(swatchOffered(def), def.id).toBe(true);
        }
        // Every other animated swatch is still offered.
        expect(sheets.filter(s => !s.retired && !s.stillTile).map(s => s.id).sort()).toEqual([
            'swatch_floor_signal',
            'swatch_floor_tidepool',
            'swatch_wall_updraft',
        ]);
    });

    it('reads an atlas with no row as fine, so a gap never hides a theme', () => {
        expect(swatchGrade(atlasWall, {})).toBe('fine');
        expect(swatchOffered(atlasWall, {})).toBe(true);
    });
});

describe('compareSwatchFit', () => {
    const walls = SWATCH_LIST.filter(s => s.section === 'wall' && s.art.kind === 'atlas').slice(0, 3);

    it('puts best before fine, and orders a grade by id', () => {
        const [a, b, c] = [...walls].sort((x, y) => x.id.localeCompare(y.id));
        const fit: SwatchFitTable = {
            [atlasOf(a)]: { wall: 'fine', floor: 'fine' },
            [atlasOf(b)]: { wall: 'fine', floor: 'fine' },
            [atlasOf(c)]: { wall: 'best', floor: 'fine' },
        };
        expect([a, b, c].sort((x, y) => compareSwatchFit(x, y, fit)).map(s => s.id))
            .toEqual([c.id, a.id, b.id]);
    });
});
