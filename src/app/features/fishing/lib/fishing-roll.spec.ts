import { BALANCE } from '../../../shared/config/balance.config';
import type { FishPoolEntry, FishTier } from '../../../shared/config/fishing/fishing.config';
import {
    DRAWS_PER_ROLL,
    eligibleInTier,
    rollBite,
    type CatchRollContext,
} from './fishing-roll';
import { resetGameplayRng, seedGameplayRng, setGameplayRng } from '../../../shared/lib/util/rng';

function entry(species: string, dexNo: number, extra: Partial<FishPoolEntry> = {}): FishPoolEntry {
    return { species, dexNo, bst: 300, baseSizeCm: 90, ...extra };
}

const POOLS: Record<FishTier, readonly FishPoolEntry[]> = {
    common: [entry('Magikarp', 129)],
    uncommon: [entry('Poliwhirl', 61, { bst: 385 })],
    rare: [entry('Lapras', 131, { bst: 535 })],
    veryRare: [entry('Dratini', 147, { bst: 300 })],
    legendary: [
        entry('Suicune', 245, { bst: 580, keeperDungeonId: 'northwind-field' }),
        entry('Kyogre', 382, { bst: 670, keeperDungeonId: 'stormy-sea' }),
    ],
};

function ctx(overrides: Partial<CatchRollContext> = {}): CatchRollContext {
    return {
        rod: 'old',
        pools: POOLS,
        isKeeperFreed: () => false,
        contestSpecies: null,
        ...overrides,
    };
}

describe('fishing bite roll (doc 27 §4–§6)', () => {
    afterEach(() => resetGameplayRng());

    it('consumes exactly DRAWS_PER_ROLL seeded draws, junk or Pokémon alike', () => {
        // Counting wrapper around a local LCG — draws are observable AND varied.
        let draws = 0;
        let lcg = 0xba17;
        setGameplayRng(() => {
            draws++;
            lcg = (lcg * 1664525 + 1013904223) >>> 0;
            return lcg / 2 ** 32;
        });
        // Cover both outcomes across many rolls: the count never varies.
        for (let i = 0; i < 500; i++) {
            const before = draws;
            rollBite(ctx({ rod: 'super', isKeeperFreed: () => true }));
            expect(draws - before).toBe(DRAWS_PER_ROLL);
        }
    });

    it('rarity is independent of reaction — the roll happens at the bite, whole', () => {
        seedGameplayRng(42);
        const first = rollBite(ctx());
        seedGameplayRng(42);
        const second = rollBite(ctx());
        expect(second).toEqual(first);
    });

    it('never rolls a legendary without the Super Rod, even with every Keeper freed', () => {
        seedGameplayRng(0x60d);
        for (let i = 0; i < 20_000; i++) {
            const result = rollBite(ctx({ rod: 'good', isKeeperFreed: () => true }));
            if (result.kind === 'pokemon') expect(result.tier).not.toBe('legendary');
        }
    });

    it('never rolls a legendary whose Keeper dungeon is uncleared (Freed-Keeper rule)', () => {
        seedGameplayRng(0x60d2);
        const seen = new Set<string>();
        for (let i = 0; i < 50_000; i++) {
            const result = rollBite(
                ctx({ rod: 'super', isKeeperFreed: id => id === 'northwind-field' }),
            );
            if (result.kind === 'pokemon' && result.tier === 'legendary') {
                seen.add(result.entry.species);
            }
        }
        // Suicune's dungeon is cleared, Kyogre's is not: only Suicune bites.
        expect(seen.has('Kyogre')).toBe(false);
        expect(seen.has('Suicune')).toBe(true);
    });

    it('eligibleInTier filters exactly the freed legendaries', () => {
        const context = ctx({ isKeeperFreed: id => id === 'stormy-sea' });
        expect(eligibleInTier('legendary', context).map(e => e.species)).toEqual(['Kyogre']);
        expect(eligibleInTier('common', context)).toBe(POOLS.common);
    });

    it('shiny rate sits at the mainline-rare 1/1024 with a mortal rod (fixed seed)', () => {
        seedGameplayRng(0x5417e);
        let pokemon = 0;
        let shiny = 0;
        for (let i = 0; i < 120_000; i++) {
            const result = rollBite(ctx());
            if (result.kind === 'pokemon') {
                pokemon++;
                if (result.shiny) shiny++;
            }
        }
        const rate = shiny / pokemon;
        // ~88k Pokémon rolls; expected ≈ 86 shinies. Deterministic seed, wide
        // statistical window: the guard is against 1/256 creeping in, not noise.
        expect(rate).toBeGreaterThan(1 / 4096);
        expect(rate).toBeLessThan(1 / 400);
    });

    it('the Super Rod floors shiny odds at 1/512 (doc 27 §5)', () => {
        seedGameplayRng(0x5417f);
        let pokemon = 0;
        let shiny = 0;
        for (let i = 0; i < 120_000; i++) {
            const result = rollBite(ctx({ rod: 'super' }));
            if (result.kind === 'pokemon') {
                pokemon++;
                if (result.shiny) shiny++;
            }
        }
        const rate = shiny / pokemon;
        expect(rate).toBeGreaterThan(1 / 1024);
        expect(rate).toBeLessThan(1 / 200);
    });

    it('flags the daily contest species on the catch', () => {
        seedGameplayRng(7);
        let sawContest = false;
        for (let i = 0; i < 5_000 && !sawContest; i++) {
            const result = rollBite(ctx({ contestSpecies: 'Magikarp' }));
            if (result.kind === 'pokemon' && result.entry.species === 'Magikarp') {
                expect(result.isContest).toBe(true);
                sawContest = true;
            }
        }
        expect(sawContest).toBe(true);
    });

    it('junk pulls resolve from the junk table with a berry or material pick when due', () => {
        seedGameplayRng(0x1a);
        const kinds = new Set<string>();
        for (let i = 0; i < 4_000; i++) {
            const result = rollBite(ctx());
            if (result.kind === 'junk') {
                kinds.add(result.junk.kind);
                if (result.junk.kind === 'berry' || result.junk.kind === 'material') {
                    expect(result.junk.itemIds).toContain(result.berryItemId);
                } else {
                    expect(result.berryItemId).toBeNull();
                }
            }
        }
        expect(kinds).toContain('berry');
        expect(kinds).toContain('material');
    });

    it('a material pull spends DRAWS_PER_ROLL draws too (doc 53 §2.2)', () => {
        // Force the junk gate open and land the material row: draw 1 under
        // the junk chance, draw 2 at the very top of the table (material is
        // its last row), draw 3 the pick.
        const weights = BALANCE.fishJunkWeights;
        expect(weights.material).toBeGreaterThan(0);
        const draws = [0, 0.999_999, 0.5, 0.5, 0.5];
        let used = 0;
        setGameplayRng(() => draws[used++] ?? 0.5);
        const result = rollBite(ctx());
        expect(result.kind).toBe('junk');
        if (result.kind !== 'junk') return;
        expect(result.junk.kind).toBe('material');
        expect(result.junk.itemIds).toContain(result.berryItemId);
        expect(used).toBe(DRAWS_PER_ROLL);
        expect(DRAWS_PER_ROLL).toBe(5);
    });

    it('size comes from the species base scaled by the seeded variance band', () => {
        seedGameplayRng(3);
        for (let i = 0; i < 2_000; i++) {
            const result = rollBite(ctx());
            if (result.kind !== 'pokemon') continue;
            const min = Math.floor(result.entry.baseSizeCm * BALANCE.fishSizeVarianceMin);
            const max = Math.ceil(result.entry.baseSizeCm * BALANCE.fishSizeVarianceMax);
            expect(result.sizeCm).toBeGreaterThanOrEqual(min);
            expect(result.sizeCm).toBeLessThanOrEqual(max);
        }
    });
});
