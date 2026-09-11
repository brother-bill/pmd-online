import { BALANCE } from './balance.config';
import {
    FURNITURE_REGISTRY,
    allowedRotations,
    furniturePrice,
    getFurnitureDef,
    nextRotation,
    rotatedFootprint,
} from './furniture-registry';
import { ITEM_REGISTRY } from './item-registry';
import { SWATCH_LIST, unlockedSwatches } from './swatch-registry';
import { DUNGEON_REGISTRY } from './dungeon-registry';

describe('furniture registry (doc 22 §5.1/§8)', () => {
    const all = Object.values(FURNITURE_REGISTRY);

    it('carries the launch catalogue of ~40 placeable pieces', () => {
        expect(all.length).toBeGreaterThanOrEqual(40);
    });

    it('ships the six real CDN props with a baseTexture and no placeholder flag', () => {
        for (const id of ['chest', 'sign', 'pot', 'tent', 'fence', 'campfire']) {
            const def = getFurnitureDef(id);
            expect(def, `${id} missing`).toBeDefined();
            expect(def!.placeholder).toBeUndefined();
            expect(def!.baseTexture).not.toBe('');
        }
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

describe('swatch registry (doc 22 §5.3)', () => {
    it('offers a wallpaper and a floor per distinct dungeon atlas', () => {
        const atlases = new Set(DUNGEON_REGISTRY.map(d => d.tileset));
        expect(SWATCH_LIST.length).toBe(atlases.size * 2);
        expect(SWATCH_LIST.filter(s => s.section === 'wall').length).toBe(atlases.size);
        expect(SWATCH_LIST.filter(s => s.section === 'floor').length).toBe(atlases.size);
    });

    it('gates every swatch on clearing the dungeon it remembers', () => {
        expect(unlockedSwatches(new Set())).toEqual([]);

        const first = DUNGEON_REGISTRY[0];
        const unlocked = unlockedSwatches(new Set([first.id]));
        expect(unlocked.length).toBe(2);
        expect(unlocked.every(s => s.tileset === first.tileset)).toBe(true);
        expect(unlocked.map(s => s.section).sort()).toEqual(['floor', 'wall']);
    });

    it('hands a shared atlas to the EARLIEST dungeon that uses it', () => {
        for (const swatch of SWATCH_LIST) {
            const earliest = DUNGEON_REGISTRY.find(d => d.tileset === swatch.tileset)!;
            expect(swatch.dungeonId, swatch.id).toBe(earliest.id);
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
