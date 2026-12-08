import { BURIED_LOOT_TABLE, BURIED_LOOT_TOTAL_WEIGHT, pickBuriedLoot } from './buried-loot.config';
import { DEPOSIT_BOXES } from './deposit-box.config';
import { ITEM_REGISTRY, POKE_MONEY_ITEM_ID, SEALED_KEY_ITEM_ID } from './item-registry';

/** The items `treasure-rates.ts` publishes odds for (Keys, boxes, evolution items, Mega Stones, the Ribbon). */
function isTreasureRatesItem(itemId: string): boolean {
    if (itemId === SEALED_KEY_ITEM_ID || itemId === 'luminous_ribbon') return true;
    if (DEPOSIT_BOXES.some(box => box.id === itemId)) return true;
    const item = ITEM_REGISTRY[itemId];
    if (!item) return false;
    return item.category === 'key' || item.category === 'box' || item.evolutionItem === true || item.megaStone === true;
}

function share(itemIds: (id: string) => boolean): number {
    return (
        BURIED_LOOT_TABLE.filter(row => itemIds(row.itemId)).reduce((sum, row) => sum + row.weight, 0) /
        BURIED_LOOT_TOTAL_WEIGHT
    );
}

describe('buried loot table', () => {
    it('names only items the registry knows, or Poké', () => {
        for (const row of BURIED_LOOT_TABLE) {
            expect(row.itemId === POKE_MONEY_ITEM_ID || ITEM_REGISTRY[row.itemId] !== undefined, row.itemId).toBe(true);
        }
    });

    it('lists each item once, with a positive weight', () => {
        expect(new Set(BURIED_LOOT_TABLE.map(row => row.itemId)).size).toBe(BURIED_LOOT_TABLE.length);
        for (const row of BURIED_LOOT_TABLE) {
            expect(Number.isFinite(row.weight), row.itemId).toBe(true);
            expect(row.weight, row.itemId).toBeGreaterThan(0);
        }
    });

    it('digs up Poké about half the time', () => {
        // 100 of 203 since the Golden Apple's row (2026-12-07): within a
        // point of half, which a rare row appended to the table keeps.
        expect(Math.abs(share(id => id === POKE_MONEY_ITEM_ID) - 0.5)).toBeLessThan(0.01);
    });

    it('carries vitamins, gummis, seeds and Sitrus, and a TM and a valuable only rarely', () => {
        expect(share(id => ['protein', 'iron', 'calcium', 'zinc'].includes(id))).toBeGreaterThan(0);
        expect(share(id => id.endsWith('_gummi'))).toBeGreaterThan(0);
        expect(share(id => ITEM_REGISTRY[id]?.category === 'seed')).toBeGreaterThan(0);
        expect(share(id => id === 'sitrus_berry')).toBeGreaterThan(0);
        const tm = share(id => id.startsWith('tm_'));
        const valuable = share(id => ITEM_REGISTRY[id]?.category === 'material');
        expect(tm).toBeGreaterThan(0);
        expect(tm).toBeLessThanOrEqual(0.02);
        expect(valuable).toBeGreaterThan(0);
        expect(valuable).toBeLessThanOrEqual(0.02);
    });

    it('holds no treasure-rates item', () => {
        for (const row of BURIED_LOOT_TABLE) {
            expect(isTreasureRatesItem(row.itemId), row.itemId).toBe(false);
        }
    });
});

describe('pickBuriedLoot', () => {
    it('reaches every row, in table order, across [0, 1)', () => {
        let start = 0;
        for (const row of BURIED_LOOT_TABLE) {
            const end = start + row.weight;
            expect(pickBuriedLoot((start + 1e-6) / BURIED_LOOT_TOTAL_WEIGHT), row.itemId).toBe(row.itemId);
            expect(pickBuriedLoot((end - 1e-6) / BURIED_LOOT_TOTAL_WEIGHT), row.itemId).toBe(row.itemId);
            start = end;
        }
    });

    it('opens at the first row and closes at the last', () => {
        const first = BURIED_LOOT_TABLE[0].itemId;
        const last = BURIED_LOOT_TABLE[BURIED_LOOT_TABLE.length - 1].itemId;
        expect(pickBuriedLoot(0)).toBe(first);
        expect(pickBuriedLoot(1 - Number.EPSILON)).toBe(last);
    });

    it('gives each row its weight share over an even sweep', () => {
        const steps = BURIED_LOOT_TOTAL_WEIGHT * 50;
        const counts = new Map<string, number>();
        for (let i = 0; i < steps; i++) {
            const id = pickBuriedLoot((i + 0.5) / steps);
            counts.set(id, (counts.get(id) ?? 0) + 1);
        }
        for (const row of BURIED_LOOT_TABLE) {
            expect(counts.get(row.itemId), row.itemId).toBe(row.weight * 50);
        }
    });

    it('never returns undefined for a bad roll', () => {
        const first = BURIED_LOOT_TABLE[0].itemId;
        const last = BURIED_LOOT_TABLE[BURIED_LOOT_TABLE.length - 1].itemId;
        expect(pickBuriedLoot(Number.NaN)).toBe(first);
        expect(pickBuriedLoot(Number.POSITIVE_INFINITY)).toBe(first);
        expect(pickBuriedLoot(-0.5)).toBe(first);
        expect(pickBuriedLoot(1)).toBe(last);
        expect(pickBuriedLoot(7)).toBe(last);
    });
});
