import { describe, expect, it } from 'vitest';
import { BALANCE } from '../balance.config';
import { getDungeonById } from '../dungeon-registry';
import { tmStallStock } from './tm-stall.config';
import { ITEM_REGISTRY } from '../item-registry';
import {
    EVOLUTION_STALL_DUNGEONS,
    evolutionStallBand,
    evolutionStallStock,
    floorStallStock,
} from './evolution-stall.config';
import { dungeonBuyPrice, dungeonShopStock } from './kecleon-shop.config';
import { evolutionItemsInBand } from '../../lib/items/evolution-bands';

/**
 * The evolution stall, which sells the common and special bands (owner
 * ruling 2026-12-04, after a player could not work out how to get a Water
 * Stone). The bands themselves are pinned by name in
 * `lib/items/evolution-bands.spec.ts`.
 */

const SEEDS = Array.from({ length: 20000 }, (_, i) => i * 7919 + 13);

describe('which dungeons have evolution stalls', () => {
    it('names only registry dungeons', () => {
        for (const id of Object.keys(EVOLUTION_STALL_DUNGEONS)) expect(getDungeonById(id), id).toBeDefined();
    });

    it('sells the common band in the mid game and the special band after it', () => {
        const indexes = (band: string) =>
            Object.entries(EVOLUTION_STALL_DUNGEONS)
                .filter(([, b]) => b === band)
                .map(([id]) => getDungeonById(id)!.index);
        const common = indexes('common');
        const special = indexes('special');
        expect(common.length).toBeGreaterThan(0);
        expect(special.length).toBeGreaterThan(0);
        expect(Math.max(...common)).toBeLessThan(Math.min(...special));
        // Nothing in Act 1: a first-week team has no evolution stall to find.
        expect(Math.min(...common)).toBeGreaterThan(10);
    });

    it('never lists a stall for the treasure band', () => {
        expect(Object.values(EVOLUTION_STALL_DUNGEONS)).not.toContain('treasure');
    });
});

describe('evolutionStallBand — which floors have one', () => {
    it('is null off the list, and for a run with no dungeon', () => {
        for (const seed of SEEDS.slice(0, 500)) {
            expect(evolutionStallBand('tiny-woods', seed)).toBeNull();
            expect(evolutionStallBand(null, seed)).toBeNull();
            expect(evolutionStallBand(undefined, seed)).toBeNull();
        }
    });

    it("turns the dungeon's stall into its band's stall at the tuned share", () => {
        for (const [id, band] of Object.entries(EVOLUTION_STALL_DUNGEONS)) {
            const hits = SEEDS.map(seed => evolutionStallBand(id, seed)).filter(b => b !== null);
            for (const hit of hits) expect(hit).toBe(band);
            expect(hits.length / SEEDS.length, id).toBeCloseTo(BALANCE.evolutionItems.stallShare, 1);
        }
    });

    it('is the same answer for the same floor, on every peer', () => {
        for (const seed of SEEDS.slice(0, 200)) {
            expect(evolutionStallBand('mystifying-forest', seed)).toBe(evolutionStallBand('mystifying-forest', seed));
        }
    });
});

describe('evolutionStallStock — the shelf', () => {
    it('stocks the tuned number of distinct items, one each, all of its band', () => {
        const { min, max } = BALANCE.evolutionItems.stallStockSize;
        for (const band of ['common', 'special'] as const) {
            const pool = new Set(evolutionItemsInBand(band));
            for (const seed of SEEDS.slice(0, 500)) {
                const stock = evolutionStallStock(seed, 40, band);
                expect(stock.length).toBeGreaterThanOrEqual(min);
                expect(stock.length).toBeLessThanOrEqual(max);
                expect(new Set(stock.map(e => e.itemKey)).size).toBe(stock.length);
                for (const entry of stock) {
                    expect(pool.has(entry.itemKey), entry.itemKey).toBe(true);
                    expect(entry.count).toBe(1);
                    expect(entry.name).toBe(ITEM_REGISTRY[entry.itemKey].name);
                }
            }
        }
    });

    it('reaches every item of its band, so a hunt for one stone can end', () => {
        for (const band of ['common', 'special'] as const) {
            const seen = new Set<string>();
            for (const seed of SEEDS.slice(0, 2000)) {
                for (const entry of evolutionStallStock(seed, 40, band)) seen.add(entry.itemKey);
            }
            expect([...seen].sort()).toEqual(evolutionItemsInBand(band));
        }
    });

    it("prices from the band's base with the stall's depth markup, and buys back for less", () => {
        for (const band of ['common', 'special'] as const) {
            for (const dl of [26, 48, 82]) {
                for (const entry of evolutionStallStock(1234, dl, band)) {
                    expect(entry.buyPrice).toBe(dungeonBuyPrice(BALANCE.evolutionItems.stallBasePrice[band], dl));
                    expect(entry.sellPrice).toBeLessThan(entry.buyPrice);
                }
            }
        }
    });

    it('is a pure function of the floor, so every peer reads one shelf', () => {
        expect(evolutionStallStock(99, 48, 'common')).toEqual(evolutionStallStock(99, 48, 'common'));
        const shelves = new Set(SEEDS.slice(0, 50).map(seed => JSON.stringify(evolutionStallStock(seed, 48, 'common'))));
        expect(shelves.size).toBeGreaterThan(1);
    });
});

describe('floorStallStock — the stall a floor actually lays out', () => {
    it("is the ordinary stall's shelf wherever there is no evolution or TM stall", () => {
        // Tiny Woods' own DL is 3, shallower than any TM stall
        // (`tm-stall.config.spec.ts` holds the TM roll).
        for (const seed of SEEDS.slice(0, 100)) {
            expect(floorStallStock(seed, 30, null)).toEqual({ band: null, tm: false, stock: dungeonShopStock(seed, 30) });
            expect(floorStallStock(seed, 3, 'tiny-woods')).toEqual({ band: null, tm: false, stock: dungeonShopStock(seed, 3) });
        }
    });

    it("is the evolution shelf on a floor whose roll says so, and the ordinary one otherwise", () => {
        let evolution = 0;
        for (const seed of SEEDS.slice(0, 500)) {
            const { band, tm, stock } = floorStallStock(seed, 48, 'mystifying-forest');
            if (band) {
                evolution++;
                expect(band).toBe('common');
                expect(tm).toBe(false);
                expect(stock).toEqual(evolutionStallStock(seed, 48, 'common'));
            } else if (tm) {
                // Deep enough for a TM stall (2026-12-10): its own shelf.
                expect(stock).toEqual(tmStallStock(seed, 48));
            } else {
                expect(stock).toEqual(dungeonShopStock(seed, 48));
                for (const entry of stock) expect(ITEM_REGISTRY[entry.itemKey].evolutionItem ?? false).toBe(false);
            }
        }
        expect(evolution).toBeGreaterThan(0);
    });
});
