import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import {
    DEPOSIT_BOXES,
    DEPOSIT_BOX_IDS,
    depositBox,
    isDepositBox,
} from '../../../features/town/config/deposit-box.config';
import type { DepositBoxTier } from '../../../features/town/config/deposit-box.config';
import { chamberTreasure, depositBoxPrizes, openDepositBox } from './deposit-box';
import {
    FLOOR_LOOT_POOL,
    ITEM_REGISTRY,
    VAULT_KEY_ITEM_IDS,
    getItemDef,
} from '../../config/item-registry';
import { stackCapFor } from './item-stacking';

/**
 * Deposit boxes (doc 30 §1.3.4) — the row the audit called "missing — chest
 * is home furniture only".
 *
 * A box is the one item in the game whose value is not in the bag: it is a
 * find in a dungeon, a walk home, and one item at Xatu's counter. So what is
 * tested here is the DATA staying honest (every box is a real registry row
 * with real art and a real tier) and the DRAW being a function of its inputs
 * — the dialog passes `Math.random()`, and a spec must be able to pass 0.
 */

describe('the eight boxes are real items (doc 30 §1.3.4)', () => {
    it('has a registry row per box, with the box art and the box category', () => {
        expect(DEPOSIT_BOXES).toHaveLength(8);
        for (const box of DEPOSIT_BOXES) {
            const item = getItemDef(box.id);
            expect(item, box.id).toBeDefined();
            expect(item!.name).toBe(box.name);
            expect(item!.texture).toBe(box.texture);
            // A category of its own, so nothing offers a box as equipment or
            // drops it in handfuls of three.
            expect(item!.category).toBe('box');
            expect(item!.effect.kind).toBe('deposit-box');
        }
    });

    it('draws each box on its own Box_* sprite', () => {
        // The asset audit HEAD-checks these against the CDN; what this adds
        // is that no two boxes share an icon, because the appraisal list is
        // read by colour before it is read by name.
        const textures = DEPOSIT_BOXES.map(box => box.texture);
        expect(new Set(textures).size).toBe(textures.length);
        for (const texture of textures) expect(texture).toMatch(/^Box_[A-Za-z]+\.None$/);
    });

    it('covers all three tiers and names each one once', () => {
        expect(new Set(DEPOSIT_BOXES.map(b => b.tier))).toEqual(new Set([1, 2, 3]));
        expect(new Set(DEPOSIT_BOX_IDS).size).toBe(DEPOSIT_BOX_IDS.length);
        for (const box of DEPOSIT_BOXES) expect(depositBox(box.id)).toBe(box);
        expect(depositBox('oran_berry')).toBeUndefined();
        expect(isDepositBox('box_nifty')).toBe(true);
        expect(isDepositBox('oran_berry')).toBe(false);
    });

    it('drops only its TIER-1 boxes on a floor, and never on a shelf', () => {
        for (const box of DEPOSIT_BOXES) {
            const item = getItemDef(box.id)!;
            // The good boxes come out of sealed chambers and nowhere else:
            // eight in the pool would be a box every second floor.
            expect(item.floorLoot ?? false, box.id).toBe(box.tier === 1);
            expect(item.shopWeight, box.id).toBe(0);
            expect(
                FLOOR_LOOT_POOL.filter(id => id === box.id),
                box.id,
            ).toHaveLength(box.tier === 1 ? BALANCE.reviverSeedSupply.floorLootPoolResolution : 0);
            // One box, one appraisal: a stacked "×3 Nifty Box" would have to
            // be opened three times anyway.
            expect(item.stackable ?? false, box.id).toBe(false);
            expect(stackCapFor(box.id), box.id).toBe(1);
        }
        // What IS in the pool is still a rare tile.
        const boxTiles = FLOOR_LOOT_POOL.filter(id => isDepositBox(id)).length;
        // Weight 1 each, at `floorLootPoolResolution` entries per unit.
        expect(boxTiles).toBe(
            DEPOSIT_BOXES.filter(b => b.tier === 1).length * BALANCE.reviverSeedSupply.floorLootPoolResolution,
        );
        expect(boxTiles / FLOOR_LOOT_POOL.length).toBeLessThan(0.02);
    });

    it('is worth more to buy than to sell, and worth more the higher the tier', () => {
        // The registry-wide invariant (`item-registry.spec.ts`) plus the one
        // this feature adds: a tier-3 box you refuse to open is worth more
        // than a tier-1 one.
        const byTier = new Map<DepositBoxTier, number>();
        for (const box of DEPOSIT_BOXES) {
            const item = getItemDef(box.id)!;
            expect(item.buyPrice, box.id).toBeGreaterThan(item.sellPrice);
            byTier.set(box.tier, item.sellPrice);
        }
        expect(byTier.get(1)!).toBeLessThan(byTier.get(2)!);
        expect(byTier.get(2)!).toBeLessThan(byTier.get(3)!);
    });
});

describe('what is inside — the prize pools', () => {
    it('derives each tier from the registry, never a hand-written id list', () => {
        // The point of deriving: a mega stone or evolution item added later
        // joins the top pools by existing, and a `VAULT_KEY_ITEM_IDS` row
        // that is deleted cannot become an `undefined` prize.
        expect(depositBoxPrizes(1)).toEqual(
            [...VAULT_KEY_ITEM_IDS]
                .filter(id => ITEM_REGISTRY[id] && !ITEM_REGISTRY[id].floorLoot)
                .sort(),
        );
        expect(depositBoxPrizes(2)).toEqual(
            Object.values(ITEM_REGISTRY)
                .filter(i => i.evolutionItem)
                .map(i => i.id)
                .sort(),
        );
        expect(depositBoxPrizes(3)).toEqual(
            Object.values(ITEM_REGISTRY)
                .filter(i => i.megaStone)
                .map(i => i.id)
                .sort(),
        );
    });

    it('never offers a prize that is not a real item, or a box', () => {
        for (const tier of [1, 2, 3] as const) {
            const prizes = depositBoxPrizes(tier);
            expect(prizes.length, `tier ${tier}`).toBeGreaterThan(0);
            for (const id of prizes) {
                expect(getItemDef(id), id).toBeDefined();
                expect(isDepositBox(id), 'a box that holds a box').toBe(false);
            }
        }
    });

    it('holds things a player cannot simply find on a floor', () => {
        // The reading of "exclusive item" this game can honour (see the
        // config header): if a tier's prizes were ordinary floor loot, the
        // box would be worth less than the tile it was standing on.
        for (const tier of [1, 2, 3] as const) {
            for (const id of depositBoxPrizes(tier)) {
                expect(getItemDef(id)!.floorLoot ?? false, `${id} is floor loot`).toBe(false);
            }
        }
    });
});

describe('openDepositBox — the draw', () => {
    it('is a function of the roll, so a spec can pin it', () => {
        for (const box of DEPOSIT_BOXES) {
            const prizes = depositBoxPrizes(box.tier);
            expect(openDepositBox(box.id, 0)).toBe(prizes[0]);
            expect(openDepositBox(box.id, 0.999999999)).toBe(prizes[prizes.length - 1]);
            expect(openDepositBox(box.id, 0.5)).toBe(openDepositBox(box.id, 0.5));
        }
    });

    it('clamps a roll outside [0,1) instead of returning undefined', () => {
        // `Math.random()` cannot produce these, but a caller that hands over
        // a badly scaled number must not mint `undefined` into a bag.
        for (const roll of [-1, 0, 1, 2, Number.NaN]) {
            const prize = openDepositBox('box_nifty', roll);
            expect(prize, String(roll)).toBeTruthy();
            expect(getItemDef(prize!)).toBeDefined();
        }
    });

    it('opens nothing that is not a box', () => {
        expect(openDepositBox('oran_berry', 0.5)).toBeNull();
        expect(openDepositBox('not_an_item', 0.5)).toBeNull();
    });

    it('reaches every prize in a tier across the roll range', () => {
        // A draw that could only ever hand out the first three of forty-odd
        // mega stones would pass every test above.
        for (const tier of [1, 2, 3] as const) {
            const box = DEPOSIT_BOXES.find(b => b.tier === tier)!;
            const prizes = depositBoxPrizes(tier);
            const seen = new Set<string>();
            for (let i = 0; i < 2000; i++) seen.add(openDepositBox(box.id, i / 2000)!);
            expect(seen.size, `tier ${tier}`).toBe(prizes.length);
        }
    });
});

describe('chamberTreasure — which box the sealed chamber holds', () => {
    it('is always a box, and the same box on every peer', () => {
        for (const seed of [0, 1, 512, 0x51de, 0x7fffffff]) {
            const box = chamberTreasure(seed);
            expect(DEPOSIT_BOX_IDS, String(seed)).toContain(box);
            expect(chamberTreasure(seed)).toBe(box);
        }
    });

    it('can produce every box, not just the common ones', () => {
        const seen = new Set<string>();
        for (let seed = 0; seed < 5000; seed++) seen.add(chamberTreasure(seed));
        expect(seen.size).toBe(DEPOSIT_BOXES.length);
    });
});
