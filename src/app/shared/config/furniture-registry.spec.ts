import { BALANCE } from './balance.config';
import {
    CRAFTING_TABLE_ID,
    FURNITURE_PIECES,
    FURNITURE_REGISTRY,
    allowedRotations,
    furniturePrice,
    getFurnitureDef,
    getFurniturePiece,
    nextRotation,
    rotatedFootprint,
} from './furniture-registry';
import { ITEM_REGISTRY } from './item-registry';
import { isReplacedFurniture } from './furniture-old.config';
import { OLD_FURNITURE_ROWS } from './furniture-old-rows.config';
import { MODEL_HOMES } from '../../features/home/config/model-homes';
import { CAMP_DRESSING } from '../../features/home/config/camp-dressing.config';
import { itemIconChain } from '../lib/items/item-icon';
import en from '../../../../public/i18n/en.json';
import es from '../../../../public/i18n/es.json';
import ja from '../../../../public/i18n/ja.json';
import {
    MAX_SWATCH_FPS,
    SWATCH_LIST,
    isSheetSwatch,
    swatchForRef,
    swatchRef,
} from './swatch-registry';
import type { SwatchDef } from './swatch-registry';
import { DUNGEON_REGISTRY } from './dungeon-registry';
import { furniture3dKind } from '../lib/home-layout/furniture-3d-kind';
import { surfaceSlotsOf } from '../lib/home-layout/placement';
import { isGardenPiece } from '../lib/home-snapshot/placement-pose';
import { roomModelId } from './model-registry';

describe('furniture registry (doc 22 §5.1/§8)', () => {
    const all = Object.values(FURNITURE_REGISTRY);

    it('stands the garden, and of the old furniture only what the game itself still stands', () => {
        // The neighbors' homes, a camp's fire, the floors' loot, the Crafting
        // Table, and the plants the garden's own tables name.
        const neighbors = MODEL_HOMES.flatMap(home => home.snapshot.rooms).flatMap(room => room.placed).map(piece => piece.furnitureId);
        const fires = Object.values(CAMP_DRESSING).flat().map(piece => piece.furnitureId);
        const garden = all.filter(({ id }) => isGardenPiece(id)).map(({ id }) => id);
        const stood = new Set([...neighbors, ...fires, ...garden, CRAFTING_TABLE_ID]);
        expect(all.filter(({ id }) => isReplacedFurniture(id) && !stood.has(id)).map(({ id }) => id)).toEqual([]);
    });

    it('has every old piece\'s name in each language, its icon and its price, and no size for the rest of them', () => {
        const old = FURNITURE_PIECES.filter(({ id }) => isReplacedFurniture(id));
        expect(old).toHaveLength(346);
        for (const piece of old) {
            expect(getFurniturePiece(piece.id), piece.id).toBe(piece);
            for (const pack of [en, es, ja]) expect(pack.story.home.furniture, piece.id).toHaveProperty(piece.id);
            expect(itemIconChain(piece.id).length, piece.id).toBeGreaterThan(0);
            expect(furniturePrice(piece).sell, piece.id).toBeGreaterThan(0);
        }
        const names = Object.keys(OLD_FURNITURE_ROWS);
        expect(names.filter(id => getFurnitureDef(id) || !isReplacedFurniture(id))).toEqual([]);
    });

    it('gives every art-less row an empty baseTexture so the audit skips it', () => {
        for (const def of all) {
            if (def.placeholder) expect(def.baseTexture, def.id).toBe('');
            else expect(def.baseTexture, def.id).not.toBe('');
        }
    });

    it('keys ids, names and footprints consistently', () => {
        for (const [key, def] of Object.entries(FURNITURE_REGISTRY)) {
            expect(def.id).toBe(key);
            expect(def.nameKey).toBe(`story.home.furniture.${key}`);
            expect(def.label.length).toBeGreaterThan(0);
            expect(def.footprint.w).toBeGreaterThan(0);
            expect(def.footprint.h).toBeGreaterThan(0);
        }
    });

    it('prices every piece from a BALANCE band', () => {
        for (const def of all) {
            const { buy, sell } = furniturePrice(def);
            expect(buy).toBe(BALANCE.furniturePriceBand[def.size].buy);
            expect(sell).toBe(BALANCE.furniturePriceBand[def.size].sell);
            expect(buy).toBeGreaterThan(sell);
        }
    });

    it('makes every piece an unstackable furniture-category ItemDef', () => {
        for (const def of all) {
            const item = ITEM_REGISTRY[def.id];
            expect(item, `${def.id} has no ItemDef`).toBeDefined();
            expect(item.category).toBe('furniture');
            expect(item.stackable).toBe(false);
            expect(item.effect.kind).toBe('none');
        }
    });

    it('keeps furniture RARE in floor loot even when it is a common shop row', () => {
        for (const def of all) {
            if (!def.floorLoot) continue;
            expect(def.lootWeight, `${def.id} needs a lootWeight`).toBeDefined();
            expect(def.lootWeight!).toBeLessThan(def.shopWeight);
        }
    });

    it('rotates footprints on the odd quarter-turns only', () => {
        const bed = getFurnitureDef('bed')!;
        expect(rotatedFootprint(bed, 0)).toEqual({ w: 2, h: 3 });
        expect(rotatedFootprint(bed, 1)).toEqual({ w: 3, h: 2 });
        expect(rotatedFootprint(bed, 2)).toEqual({ w: 2, h: 3 });
        expect(rotatedFootprint(bed, 3)).toEqual({ w: 3, h: 2 });
    });

    it('cycles rotation only through the orientations a piece actually has', () => {
        const lamp = getFurnitureDef('lamp')!; // rotations: 1
        expect(allowedRotations(lamp)).toEqual([0]);
        expect(nextRotation(lamp, 0)).toBe(0);

        const pot = getFurnitureDef('pot')!; // rotations: 2
        expect(allowedRotations(pot)).toEqual([0, 1]);
        expect(nextRotation(pot, 1)).toBe(0);

        const bed = getFurnitureDef('bed')!; // rotations: 4
        expect(allowedRotations(bed)).toEqual([0, 1, 2, 3]);
        expect(nextRotation(bed, 3)).toBe(0);
    });

    it('keeps the real Reviver crop bed craft-only and waterable in the yard', () => {
        const def = getFurnitureDef('crop_bed_reviver')!;
        expect(def).toMatchObject({
            baseTexture: 'Crop_Reviver.None', art: { w: 16, h: 16 },
            footprint: { w: 1, h: 1 }, layer: 'floor', rotations: 1,
            walkable: true, interact: 'water', outdoors: true, yardOnly: true,
            category: 'plants', source: 'craft', shopWeight: 0,
            itemTexture: 'Seed_Yellow.None', size: 'medium',
        });
        expect(def.placeholder).toBeUndefined();
        expect(def.feet ?? 0).toBe(0);
        expect(furniturePrice(def).sell).toBe(210);
        expect(furniture3dKind(def)).toBe('floor-decal');
    });

    it('keeps every footprint inside the 4×3 ceiling doc 31 §3 states', () => {
        // The yard is 8×4 and the smallest room 8×6, so a piece wider than
        // this places nowhere — which is a catalogue row you can buy and
        // never put down, the worst failure this table has.
        for (const def of all) {
            expect(def.footprint.w, def.id).toBeLessThanOrEqual(4);
            expect(def.footprint.h, def.id).toBeLessThanOrEqual(4);
            expect(Math.min(def.footprint.w, def.footprint.h), def.id).toBeLessThanOrEqual(3);
        }
    });

    it('never lets a yard-only piece be barred from the yard', () => {
        for (const def of all) {
            if (def.yardOnly) expect(def.outdoors, def.id).toBe(true);
        }
        expect(getFurnitureDef('crop_bed_reviver')!.yardOnly).toBe(true);
    });

    it('never offers a wall piece for the yard, and lets you walk on every rug', () => {
        // A wall piece outdoors places nowhere (`indoors-only`), and a
        // `surface` row outdoors would need a host the yard cannot give it.
        for (const def of all) {
            if (def.layer === 'wall') expect(def.outdoors, def.id).toBeUndefined();
            if (def.layer === 'rug') expect(def.walkable, def.id).toBe(true);
        }
    });

    it('lets no row declare `pickup`: a ground pickup is a camp anchor, never furniture (#3303 step 6)', () => {
        const declaring = all.filter(def => def.interact === 'pickup').map(def => def.id);
        expect(declaring).toEqual([]);
    });

    it('only lets surface pieces sit on something and only tables be tables', () => {
        for (const def of all) {
            if (def.surfaceSlots !== undefined) {
                expect(def.surfaceSlots, def.id).toBeGreaterThan(0);
                expect(def.layer, def.id).toBe('object');
            }
            if (def.table) expect(def.layer, def.id).toBe('object');
        }
    });
});

describe('small decor on a top (#4859, perch rows)', () => {
    const all = Object.values(FURNITURE_REGISTRY);

    it("holds every perch row to the owner's rule (Q5): small 1×1 decor with a model, not a seat, a garden piece or a station", () => {
        const perches = all.filter(def => def.perch);
        expect(perches.map(({ id }) => id)).toEqual(['lamp']);
        for (const def of perches) {
            const { id } = def;
            expect(def.layer, id).toBe('object');
            expect(def.footprint, id).toEqual({ w: 1, h: 1 });
            expect(['decor', 'small'], id).toContain(def.size);
            expect(roomModelId(id), id).not.toBeNull();
            expect(def.category, id).not.toBe('seating');
            expect(def.interact, id).toBeUndefined();
            expect(def.station, id).toBeUndefined();
            expect(def.table, id).toBeUndefined();
            expect(def.walkable, id).toBeUndefined();
            expect(def.yardOnly, id).toBeUndefined();
            expect(isGardenPiece(id), id).toBe(false);
            // A piece that is itself a top does not go on one.
            expect(surfaceSlotsOf(def), id).toBe(0);
        }
    });
});

describe('swatch registry (doc 22 §5.3)', () => {
    const atlasSwatches = SWATCH_LIST.filter(s => s.art.kind === 'atlas');
    const sheetSwatches = SWATCH_LIST.filter(
        (s): s is SwatchDef & { art: { kind: 'sheet'; sheet: string; fps: number } } =>
            s.art.kind === 'sheet',
    );

    it('offers a wallpaper and a floor per distinct dungeon atlas', () => {
        const atlases = new Set(DUNGEON_REGISTRY.map(d => d.tileset));
        expect(atlasSwatches.length).toBe(atlases.size * 2);
        expect(atlasSwatches.filter(s => s.section === 'wall').length).toBe(atlases.size);
        expect(atlasSwatches.filter(s => s.section === 'floor').length).toBe(atlases.size);
    });

    it('hands a shared atlas to the EARLIEST dungeon that uses it', () => {
        for (const swatch of atlasSwatches) {
            const tileset = swatch.art.kind === 'atlas' ? swatch.art.tileset : '';
            const earliest = DUNGEON_REGISTRY.find(d => d.tileset === tileset)!;
            expect(swatch.dungeonId, swatch.id).toBe(earliest.id);
        }
    });

    // ─── the animated shape (doc 31 §2.2, D3) ───

    it('ships animated swatches for both sections, gated like the rest', () => {
        expect(sheetSwatches.length).toBeGreaterThanOrEqual(6);
        expect(sheetSwatches.some(s => s.section === 'wall')).toBe(true);
        expect(sheetSwatches.some(s => s.section === 'floor')).toBe(true);
        for (const swatch of sheetSwatches) {
            // Unlocked by a real dungeon, exactly like a static theme — an
            // animated wall is a nicer wall, never a second kind of thing.
            expect(
                DUNGEON_REGISTRY.some(d => d.id === swatch.dungeonId),
                `${swatch.id} names a dungeon that does not exist`,
            ).toBe(true);
            expect(swatch.art.sheet.length, swatch.id).toBeGreaterThan(0);
            expect(swatch.art.fps, swatch.id).toBeGreaterThan(0);
            expect(swatch.art.fps, swatch.id).toBeLessThanOrEqual(MAX_SWATCH_FPS);
        }
    });

    it('gives every animated swatch the still twin of its own dungeon', () => {
        // The fallback is what makes the D5 pipeline upload a no-deploy
        // change (swatch-registry.ts's header). A row that fell back to some
        // OTHER dungeon's walls would be a theme that changes when the art
        // lands, which is the one thing the fallback exists to avoid.
        for (const swatch of sheetSwatches) {
            const dungeon = DUNGEON_REGISTRY.find(d => d.id === swatch.dungeonId)!;
            const ref = swatchRef(swatch);
            expect(isSheetSwatch(ref), swatch.id).toBe(true);
            expect((ref as { tileset?: string }).tileset, swatch.id).toBe(dungeon.tileset);
        }
    });

    it('finds the row a stored ref came from, for both shapes', () => {
        // How a room's EFFECTS are found again: the save carries the art,
        // not the id (doc 22 §4), and a visitor resolves from the snapshot.
        for (const swatch of [...sheetSwatches, ...atlasSwatches.slice(0, 4)]) {
            expect(swatchForRef(swatch.section, swatchRef(swatch))?.id).toBe(swatch.id);
        }
        // Another section's ref is a different swatch, never this one.
        const floor = atlasSwatches.find(s => s.section === 'floor')!;
        expect(swatchForRef('wall', swatchRef(floor))?.id).not.toBe(floor.id);
        expect(swatchForRef('floor', undefined)).toBeUndefined();
    });

    it('never declares a room effect that is not cosmetic', () => {
        // The one rule doc 31 §2.2 states twice: room effects are ambience,
        // music, a mood tag and a tint. If a fifth field ever appears here,
        // this is where somebody has to argue for it.
        for (const swatch of SWATCH_LIST) {
            if (!swatch.effects) continue;
            expect(Object.keys(swatch.effects).sort(), swatch.id).toEqual(
                Object.keys(swatch.effects)
                    .filter(k => ['ambience', 'bgm', 'mood', 'light'].includes(k))
                    .sort(),
            );
        }
    });

    it('prices every swatch flat from BALANCE', () => {
        for (const swatch of SWATCH_LIST) {
            const item = ITEM_REGISTRY[swatch.id];
            expect(item, `${swatch.id} has no ItemDef`).toBeDefined();
            expect(item.buyPrice).toBe(BALANCE.wallpaperPrice);
            expect(item.sellPrice).toBe(BALANCE.swatchSellPrice);
            // Never in the daily roll — the whole owned shelf is always there
            expect(item.shopWeight).toBe(0);
        }
    });
});

describe('declared native top-source padding', () => {
    it('activates no production row while original art remains held', () => {
        expect(Object.values(FURNITURE_REGISTRY).filter(def => Object.prototype.hasOwnProperty.call(def, 'boxTopSourceInset')).map(def => def.id)).toEqual([]);
    });

    it('requires nonnegative integral source rows on object boxes whenever a future row declares it', () => {
        for (const def of Object.values(FURNITURE_REGISTRY)) {
            if (def.boxTopSourceInset === undefined) continue;
            expect(Number.isSafeInteger(def.boxTopSourceInset), def.id).toBe(true);
            expect(def.boxTopSourceInset, def.id).toBeGreaterThanOrEqual(0);
            expect(def.layer, def.id).toBe('object');
            expect(furniture3dKind(def), def.id).toBe('box');
            expect(def.boxTop, def.id).toBeDefined();
        }
    });
});
