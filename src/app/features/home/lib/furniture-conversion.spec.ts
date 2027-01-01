import { describe, expect, it } from 'vitest';

import { hashString } from '@singularity/pmd-contracts';
import { FURNITURE_REFUNDS, FURNITURE_SWAPS, OLD_SCROLLS } from '../../../shared/config/furniture-swaps.config';
import { getFurniturePiece } from '../../../shared/config/furniture-registry';
import { PACK_PRIZES } from '../../../shared/config/pack-prizes.config';
import { convert, craftedBefore, LOST_RECIPES, lostRecipes, takePrize, NOTHING_CONVERTED, OLD_FURNITURE, oldPieces, readConverted, type Counts, type OldPiece } from './furniture-conversion';

const pay = (money = 0, yard = 0, fishing = 0) => ({ money, yard, fishing });
const TABLE = new Map<string, OldPiece>([
    ['chair', { ware: '1/Chair', pay: pay() }],
    ['stool', { ware: '1/Chair', pay: pay(590) }],
    ['harp', { ware: null, pay: pay(2400) }],
    ['plaque', { ware: null, pay: pay(0, 12) }],
    ['tank', { ware: null, pay: pay(0, 0, 100) }],
]);
const NEW = { owned: { '9/Rug': 1 } as Counts, converted: NOTHING_CONVERTED };

describe('the conversion of old furniture', () => {
    it('gives a new piece for each, the difference where it is cheaper, and pays back the rest in what it cost', () => {
        const { owned, converted } = convert(NEW, { chair: 2, stool: 1, harp: 2, plaque: 1, tank: 1 }, TABLE);
        expect(owned).toEqual({ '9/Rug': 1, '1/Chair': 3 });
        expect(converted.paid).toEqual(pay(5390, 12, 100));
        expect(converted.due).toEqual([{ id: 'furniture-7', from: { chair: 2, stool: 1, harp: 2, plaque: 1, tank: 1 }, ...pay(5390, 12, 100) }]);
    });

    it('gives nothing a second time, and only the one more for a piece that came later', () => {
        const first = convert(NEW, { chair: 2, harp: 1 }, TABLE);
        expect(convert(first, { chair: 2, harp: 1 }, TABLE)).toBe(first);
        const later = convert(first, { chair: 3, harp: 1 }, TABLE);
        expect(later.owned).toEqual({ '9/Rug': 1, '1/Chair': 3 });
        expect(later.converted.due.map(({ id, money }) => [id, money])).toEqual([['furniture-3', 2400], ['furniture-4', 0]]);
    });

    it('hands a prize of the packs over once, through a save and beside a conversion', () => {
        for (const [prize, { ware }] of Object.entries(PACK_PRIZES)) {
            const had = takePrize({ ...NEW, owned: { [ware]: 1 } }, prize);
            expect(had.owned[ware], prize).toBe(2);
            const saved = { ...had, converted: readConverted(JSON.parse(JSON.stringify(had.converted))) };
            expect(takePrize(saved, prize)).toBe(saved);
            expect(had.converted.due).toEqual([]);
            expect(convert(had, { chair: 2 }, TABLE).converted.due[0].id).toBe('furniture-2');
        }
        expect(takePrize(NEW, 'yard-table-chess')).toBe(NEW);
    });

    it('pays nothing again for a piece that left and returned', () => {
        const first = convert(NEW, { harp: 2 }, TABLE);
        expect(convert(first, { harp: 1 }, TABLE)).toBe(first);
        expect(convert(first, { harp: 2 }, TABLE)).toBe(first);
    });

    it('leaves a home with no old piece as it is', () => {
        expect(convert(NEW, {}, TABLE)).toBe(NEW);
        expect(convert(NEW, { apple: 9 }, TABLE)).toBe(NEW);
    });

    it('comes back from the save as it was written, and as nothing from a save that is not one', () => {
        const { converted } = convert(NEW, { barrel: 2, harp: 1, aquarium: 1 });
        expect(readConverted(JSON.parse(JSON.stringify(converted)))).toEqual(converted);
        expect(readConverted(undefined)).toEqual(NOTHING_CONVERTED);
        expect(readConverted({ done: { barrel: -1, nobody: 3 }, paid: 4, due: [{ id: 5 }] })).toEqual(NOTHING_CONVERTED);
    });
});

describe('the old pieces a player has', () => {
    it('are counted in every room, in the bag and in storage, and nothing else is', () => {
        const rooms = [{ placed: [{ furnitureId: 'chair' }, { furnitureId: 'chair' }] }, {}, { placed: [{ furnitureId: 'harp' }, { furnitureId: 'lamp' }] }];
        expect(oldPieces(rooms, [{ itemId: 'chair', qty: 1, lockedQty: 2 }, { itemId: 'apple', qty: 5 }, { itemId: 'harp', qty: 0 }], TABLE)).toEqual({ chair: 5, harp: 1 });
        expect(oldPieces(undefined, [], TABLE)).toEqual({});
    });
});

describe('the recipes that are paid back', () => {
    it('are those a scroll taught for furniture that is gone, each once', () => {
        // A scroll's, twice; one that stays; one a rank taught; one of a newer build.
        expect(lostRecipes(['patchwork_quilt_bed', 'patchwork_quilt_bed', 'cloth', 'trophy_bronze', 'later'])).toEqual({ [LOST_RECIPES]: 1 });
        expect(lostRecipes([])).toEqual({});
    });

    it('come back from the save, and are paid no second time', () => {
        const had = convert(NEW, { [LOST_RECIPES]: 3 });
        const saved = { ...had, converted: readConverted(JSON.parse(JSON.stringify(had.converted))) };
        expect(saved).toEqual(had);
        expect(convert(saved, { [LOST_RECIPES]: 3 })).toBe(saved);
        expect(convert(saved, { [LOST_RECIPES]: 4 }).converted.due.at(-1)?.from).toEqual({ [LOST_RECIPES]: 1 });
    });
});

describe('an old save with every old piece and every old recipe', () => {
    /**
     * What it came to on the build before the old rows, recipes and sets left
     * the game (main at 3daa825e8), as one number over the new furniture, what
     * was paid and what the player is told. Another number is another amount
     * for somebody: never pin a new one to make this pass.
     */
    const AS_BEFORE = 3586192327;
    const sorted = (counts: Counts) => Object.fromEntries(Object.entries(counts).sort(([a], [b]) => (a < b ? -1 : 1)));

    it('comes to exactly what it did, once', () => {
        const ids = [...OLD_FURNITURE.keys()].sort();
        expect(ids).toHaveLength(346);
        const rooms = [{ placed: ids.map((furnitureId, i) => ({ instanceId: `p${i}`, furnitureId, x: 0, y: 0 })) }];
        const rows = ids.flatMap((itemId, i) => [{ itemId, qty: 1 + i % 3 }, { itemId, qty: 0, lockedQty: i % 2 }]);
        // Every recipe there was for old furniture, the nine nobody paid a scroll for among them.
        const known = [...OLD_SCROLLS, 'rustic_stool', 'fiber_mat', 'twig_wreath', 'woven_basket', 'statue_lugia', 'statue_jirachi', 'statue_manaphy', 'statue_groudon', 'trophy_bronze', 'trophy_silver', 'trophy_gold', 'trophy_diamond', 'trophy_master'];
        const have = { ...oldPieces(rooms, rows), ...lostRecipes(known), ...craftedBefore([], { anvil: 1 }) };
        const bare: { readonly owned: Counts; readonly converted: typeof NOTHING_CONVERTED } = { owned: {}, converted: NOTHING_CONVERTED };
        const home = convert(bare, have);
        const { done, paid, due } = home.converted;
        expect(hashString(JSON.stringify([sorted(home.owned), sorted(done), paid, due.map(each => ({ ...each, from: sorted(each.from) }))]))).toBe(AS_BEFORE);
        expect(convert(home, have)).toBe(home);
        // And once over a save that was written and read back.
        const read = { ...home, converted: readConverted(JSON.parse(JSON.stringify(home.converted))) };
        expect(convert(read, have)).toBe(read);
    });
});

describe('the table', () => {
    it('names each old piece once, and only pieces the game has', () => {
        const ids = [...FURNITURE_SWAPS, ...FURNITURE_REFUNDS].map(([id]) => id);
        expect(new Set(ids).size).toBe(ids.length);
        expect(ids.filter(id => !getFurniturePiece(id))).toEqual([]);
        expect(OLD_FURNITURE.size).toBe(ids.length);
    });
});
