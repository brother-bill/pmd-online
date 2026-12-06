import { BALANCE } from '../../../shared/config/balance.config';
import type { FishPoolEntry, FishTier } from '../../../shared/config/fishing/fishing.config';
import { dungeonLevel, getDungeonByIndex } from '../../../shared/config/dungeon-registry';
import {
    DRAWS_PER_ROLL,
    catchLevel,
    eligibleInTier,
    fishingProgressLevel,
    rollBite,
    type CatchRollContext,
} from './fishing-roll';
import { resetGameplayRng, seedGameplayRng, setGameplayRng } from '../../../shared/lib/util/rng';

function entry(species: string, dexNo: number, extra: Partial<FishPoolEntry> = {}): FishPoolEntry {
    return { species, dexNo, bst: 300, baseSizeCm: 90, stage: 'basic', opensAtLevel: 0, ...extra };
}

/** Every tier has something open from the start, so the roll reaches them all. */
const POOLS: Record<FishTier, readonly FishPoolEntry[]> = {
    common: [entry('Magikarp', 129)],
    uncommon: [entry('Poliwhirl', 61, { bst: 385 })],
    rare: [entry('Lapras', 131, { bst: 535 })],
    veryRare: [entry('Dratini', 147, { bst: 300 })],
};

/** The shape the real pools have: commons open, the evolved behind dungeon levels. */
const GATED: Record<FishTier, readonly FishPoolEntry[]> = {
    common: [entry('Magikarp', 129), entry('Marill', 183, { stage: 'mid', opensAtLevel: 33 })],
    uncommon: [
        entry('Staryu', 120, { bst: 340 }),
        entry('Poliwhirl', 61, { bst: 385, stage: 'mid', opensAtLevel: 32 }),
    ],
    rare: [entry('Slowbro', 80, { bst: 490, stage: 'final', opensAtLevel: 12 })],
    veryRare: [entry('Walrein', 365, { bst: 530, stage: 'final', opensAtLevel: 87 })],
};

function ctx(overrides: Partial<CatchRollContext> = {}): CatchRollContext {
    return {
        rod: 'old',
        pools: POOLS,
        progressLevel: 0,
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
            rollBite(ctx({ rod: 'super' }));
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

    it('a fresh pond bites only species open from the first day (owner, 2026-12-06)', () => {
        seedGameplayRng(0x60d);
        const seen = new Set<string>();
        for (let i = 0; i < 20_000; i++) {
            const result = rollBite(ctx({ rod: 'super', pools: GATED, progressLevel: 0 }));
            if (result.kind === 'pokemon') seen.add(result.entry.species);
        }
        expect([...seen].sort()).toEqual(['Magikarp', 'Staryu']);
    });

    it('a species opens once the cleared depth reaches its gate, and not a level before', () => {
        seedGameplayRng(0x60d2);
        const caught = (progressLevel: number) => {
            const seen = new Set<string>();
            for (let i = 0; i < 20_000; i++) {
                const result = rollBite(ctx({ rod: 'super', pools: GATED, progressLevel }));
                if (result.kind === 'pokemon') seen.add(result.entry.species);
            }
            return seen;
        };
        expect(caught(11).has('Slowbro')).toBe(false);
        expect(caught(12).has('Slowbro')).toBe(true);
        expect(caught(86).has('Walrein')).toBe(false);
        expect(caught(87).has('Walrein')).toBe(true);
    });

    it('eligibleInTier filters by the progress gate', () => {
        const early = ctx({ pools: GATED, progressLevel: 0 });
        expect(eligibleInTier('common', early).map(e => e.species)).toEqual(['Magikarp']);
        expect(eligibleInTier('rare', early)).toEqual([]);
        const late = ctx({ pools: GATED, progressLevel: 100 });
        expect(eligibleInTier('common', late).map(e => e.species)).toEqual(['Magikarp', 'Marill']);
    });

    it('a tier with nothing open weighs 0 and the gated roll still spends DRAWS_PER_ROLL', () => {
        let draws = 0;
        let lcg = 0x5eed;
        setGameplayRng(() => {
            draws++;
            lcg = (lcg * 1664525 + 1013904223) >>> 0;
            return lcg / 2 ** 32;
        });
        for (let i = 0; i < 500; i++) {
            const before = draws;
            const result = rollBite(ctx({ rod: 'super', pools: GATED, progressLevel: 0 }));
            expect(draws - before).toBe(DRAWS_PER_ROLL);
            if (result.kind === 'pokemon') expect(['common', 'uncommon']).toContain(result.tier);
        }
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

describe('fishing progress and catch level (owner, 2026-12-06)', () => {
    it('progress is the deepest dungeon level cleared, 0 before any clear', () => {
        const first = getDungeonByIndex(1)!;
        const tenth = getDungeonByIndex(10)!;
        expect(fishingProgressLevel([])).toBe(0);
        expect(fishingProgressLevel([first.id])).toBe(dungeonLevel(1));
        expect(fishingProgressLevel([tenth.id, first.id])).toBe(dungeonLevel(10));
        expect(fishingProgressLevel(['not-a-dungeon'])).toBe(0);
    });

    it('a catch lands at fishCatchLevel, never above the leader', () => {
        expect(catchLevel(50)).toBe(BALANCE.fishCatchLevel);
        expect(catchLevel(BALANCE.fishCatchLevel)).toBe(BALANCE.fishCatchLevel);
        expect(catchLevel(3)).toBe(Math.min(3, BALANCE.fishCatchLevel));
        expect(catchLevel(1)).toBe(1);
    });

    it('no leader means no cap, and a bad level never lands a level-0 catch', () => {
        expect(catchLevel(undefined)).toBe(BALANCE.fishCatchLevel);
        expect(catchLevel(Number.NaN)).toBe(BALANCE.fishCatchLevel);
        expect(catchLevel(0)).toBe(1);
    });
});
