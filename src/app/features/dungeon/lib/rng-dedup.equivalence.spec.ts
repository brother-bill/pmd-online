import { TestBed } from '@angular/core/testing';
import { hashString, mulberry32 } from '@singularity/pmd-contracts';
import {
    floorSeedFrom,
    freshSeed,
    gameplayRng,
    gameplaySeedForFloor,
    hash32,
    mixSeed,
    randInt,
    resetGameplayRng,
    seedGameplayRng,
    shuffleInPlace,
    unitHash,
    withSeededRng,
} from '../../../shared/lib/util/rng';
import { floorHasSealedStairs, hiddenStairsDestination, sealedStairsIndex } from '../../../shared/lib/dungeon-detour/dungeon-detour';
import { chamberTreasure } from '../../../shared/lib/items/deposit-box';
import { DEPOSIT_BOXES } from '../../../shared/config/deposit-box.config';
import type { DepositBoxTier } from '../../../shared/config/deposit-box.config';
import { dungeonShopPlacement, isPurpleStall } from '../../../shared/config/shops/kecleon-shop.config';
import { BALANCE } from '../../../shared/config/balance.config';
import { casinoDeck } from '../../../shared/lib/minigames/casino';
import { freshMatchSeed } from '../../../shared/lib/minigames/rock-paper-scissors';
import { TableSessionService } from '../../multiplayer/services/table-session.service';
import { genderOf } from './turn-system/gender';
import type { DungeonEntity } from './turn-system/entity-types';
import { rollGender } from '../../../shared/lib/pokemon-data';
import { hashSerializable, moveKey } from '../../../shared/lib/minigames/minigame-def';
import { dayOrder } from '../../restaurant/config/restaurant/days.config';
import { HomeResidentsService, RESIDENT_MOODS } from '../../home/services/home-residents.service';
import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';

/**
 * RNG dedup, round 2: six private copies of mulberry32 / FNV-1a / the
 * floor-seed mixer now call the shared helpers. That is only allowed while
 * the output is bit-identical, so each copy is frozen here VERBATIM as it
 * stood before the swap, and every public path that used it is compared
 * against it over a few thousand inputs — negatives, values past 2^32,
 * non-integers and NaN included, since every one of these coerces through
 * ToInt32 and a caller can pass any number.
 */

// ─── The copies, as they were ────────────────────────────────────────────

/** rng.ts's private stream (fed `seed | 0`). */
function oldMulberry32(seed: number): () => number {
    let a = seed;
    return () => {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** rng.ts's floorSeedFrom. */
function oldFloorSeedFrom(runSeed: number, floor: number): number {
    let h = 2166136261 ^ runSeed;
    h = Math.imul(h ^ floor, 16777619);
    h = Math.imul(h ^ (h >>> 13), 16777619);
    return h | 0;
}

/** rock-paper-scissors.ts's roundSeed. */
function oldRoundSeed(seed: number, round: number): number {
    let h = 2166136261 ^ seed;
    h = Math.imul(h ^ (round + 1), 16777619);
    h = Math.imul(h ^ (h >>> 13), 16777619);
    return h | 0;
}

/** minigame-def.ts's hashSerializable loop and home-residents' hash (the same body). */
function oldFnv1a(text: string): number {
    let hash = 2166136261;
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
}

/** gender.ts's hashUnit. */
function oldHashUnit(id: string): number {
    let hash = 0x811c9dc5;
    for (let i = 0; i < id.length; i++) {
        hash ^= id.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }
    hash ^= hash >>> 16;
    hash = Math.imul(hash, 0x85ebca6b);
    hash ^= hash >>> 13;
    hash = Math.imul(hash, 0xc2b2ae35);
    hash ^= hash >>> 16;
    return (hash >>> 0) / 0x100000000;
}

/** days.config.ts's dayOrder, remix branch. */
function oldDayOrder(runSeed: number): number[] {
    const order = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    let state = (runSeed ^ 0x5eed_da75) | 0;
    const draw = () => {
        state = (state + 0x6d2b79f5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    for (let i = order.length - 2; i > 1; i--) {
        const j = 1 + Math.floor(draw() * i);
        [order[i], order[j]] = [order[j], order[i]];
    }
    return order;
}

// ─── Inputs ──────────────────────────────────────────────────────────────

const EDGE_NUMBERS = [
    0, -0, 1, -1, 2 ** 31 - 1, -(2 ** 31), 2 ** 31, 2 ** 32 - 1, 2 ** 32, 2 ** 32 + 5, -(2 ** 32) - 7,
    2 ** 53, -(2 ** 53), 0.5, -0.5, 1.9999, -7.25, 3e9 + 0.75, 1e21, -1e21,
    Number.MAX_SAFE_INTEGER, Number.MIN_SAFE_INTEGER, Number.EPSILON,
    NaN, Infinity, -Infinity, 2166136261, 0x5eed_da75, 0x6d2b79f5,
];

/** Edge values plus a spread of integers and fractions from a fixed stream. */
function numbers(count: number, salt: number): number[] {
    const draw = oldMulberry32(salt);
    const out = [...EDGE_NUMBERS];
    while (out.length < count) {
        const raw = (draw() - 0.5) * 2 ** (1 + Math.floor(draw() * 40));
        out.push(draw() < 0.5 ? Math.trunc(raw) : raw);
    }
    return out;
}

/** Short ids, day-keyed strings and wide / surrogate UTF-16 text. */
function strings(count: number): string[] {
    const draw = oldMulberry32(0x57a1);
    const out = ['', 'a', 'enemy-0', 'enemy-39', '2026-09-09:roster-1', '☃', '🎟', '\u0000', '￿', '\ud800'];
    for (let i = 0; out.length < count; i++) {
        const len = Math.floor(draw() * 24);
        let s = '';
        for (let k = 0; k < len; k++) {
            const wide = draw() < 0.2;
            s += String.fromCharCode(Math.floor(draw() * (wide ? 0x10000 : 0x80)));
        }
        out.push(i % 3 === 0 ? `enemy-${i}` : s);
    }
    return out;
}

/**
 * `fn` over every input, each row `[...input, result]`: one `toEqual` per
 * sweep instead of one `expect` per input. `toEqual` compares numbers by
 * `Object.is`, as `toBe` did, so `-0` and `NaN` still count, and a failure's
 * diff names the inputs that drifted. The per-input `expect` calls (over
 * 300,000 of them) were most of this file's 3.6 s (2026-10-13).
 */
function sweep<I extends unknown[]>(inputs: readonly (readonly [...I])[], fn: (...input: I) => unknown): unknown[][] {
    return inputs.map(input => [...input, fn(...(input as I))]);
}

/** Every `[a, b]` pair, `as` first. */
function grid<A, B>(as: readonly A[], bs: readonly B[]): (readonly [A, B])[] {
    return as.flatMap(a => bs.map(b => [a, b] as const));
}

// ─── Old vs new ──────────────────────────────────────────────────────────

describe('RNG dedup round 2 — shared helpers are bit-identical to the copies they replaced', () => {
    afterEach(() => resetGameplayRng());

    it('the gameplay stream (seedGameplayRng / withSeededRng) draws what the private mulberry32 drew', () => {
        for (const seed of numbers(2000, 1)) {
            const old = oldMulberry32(seed | 0);
            const expected = Array.from({ length: 8 }, () => old());
            seedGameplayRng(seed);
            expect(Array.from({ length: 8 }, () => gameplayRng())).toEqual(expected);
            expect(withSeededRng(seed, () => Array.from({ length: 8 }, () => gameplayRng()))).toEqual(expected);
        }
    });

    it('floorSeedFrom and mixSeed match the old floor-seed mixer', () => {
        const pairs = grid(numbers(400, 2), [...numbers(40, 3), ...Array.from({ length: 100 }, (_, f) => f)]);
        const expected = sweep(pairs, oldFloorSeedFrom);
        expect(sweep(pairs, floorSeedFrom)).toEqual(expected);
        expect(sweep(pairs, mixSeed)).toEqual(expected);
    });

    it("mixSeed(seed, round + 1) matches rock-paper-scissors' old roundSeed", () => {
        const pairs = grid(numbers(2000, 4), [0, 1, 2, 4, 9, -1, 0.5, 2 ** 31 - 1, NaN]);
        expect(sweep(pairs, (seed, round) => mixSeed(seed, round + 1))).toEqual(sweep(pairs, oldRoundSeed));
    });

    it('hashString / hashSerializable match the old FNV-1a copies', () => {
        for (const text of strings(4000)) {
            expect(hashString(text)).toBe(oldFnv1a(text));
        }
        const values: unknown[] = [
            null, 0, -1, 1.5, 'x', [], {}, [1, [2, 3]], { b: 1, a: [true, null] },
            ...numbers(500, 5).map(n => ({ n, board: [n, -n], label: `v${n}` })),
            ...strings(500).map(s => ({ s, seats: [s, s.length] })),
        ];
        for (const value of values) {
            expect(hashSerializable(value)).toBe(oldFnv1a(moveKey(value)));
        }
    });

    it('dayOrder (Remix) shuffles exactly as its inline mulberry32 step did', () => {
        for (const seed of numbers(3000, 6)) {
            expect(dayOrder(seed, true)).toEqual(oldDayOrder(seed));
        }
    });

    it('genderOf derives the same gender as the old hashUnit, for every ratio', () => {
        const species = ['Rattata', 'Pikachu', 'Eevee', 'Bulbasaur', 'Chansey', 'Magnemite', 'Nidoran-M', 'Bidoof'];
        const pairs = grid(strings(3000), species);
        expect(sweep(pairs, (id, speciesName) => genderOf({ id, speciesName, stats: {} } as unknown as DungeonEntity) ?? null))
            .toEqual(sweep(pairs, (id, speciesName) => rollGender(speciesName, () => oldHashUnit(id)) ?? null));
    });

    it('HomeResidentsService.lineKey picks the same mood and line as its old private hash', () => {
        TestBed.configureTestingModule({
            providers: [
                HomeResidentsService,
                { provide: SaveService, useValue: {} },
                { provide: SyncService, useValue: {} },
            ],
        });
        const service = TestBed.inject(HomeResidentsService);
        try {
            const days = Array.from({ length: 60 }, (_, d) => `2026-${String(1 + (d % 12)).padStart(2, '0')}-${String(1 + d).padStart(2, '0')}`);
            for (const id of strings(100)) {
                for (const dayKey of days) {
                    const seed = oldFnv1a(`${dayKey}:${id}`);
                    const mood = RESIDENT_MOODS[seed % RESIDENT_MOODS.length];
                    const line = (Math.floor(seed / RESIDENT_MOODS.length) % 2) + 1;
                    expect(service.lineKey({ id } as never, dayKey, 2)).toBe(`story.home.resident.${mood}.${line}`);
                }
            }
        } finally {
            TestBed.resetTestingModule();
        }
    });
});

// ─── Round 3: hash32, Fisher–Yates and the fresh-seed mint ───────────────
//
// Four byte-identical copies of the hash32 finaliser (kecleon-shop,
// secret-bazaar, deposit-box, dungeon-detour), seven Fisher–Yates loops
// and seven `Math.random() * 0x7fffffff` mints became `hash32` / `unitHash`,
// `shuffleInPlace` and `freshSeed`; the scene's three
// `floorSeed ^ 0x9e3779b9` and floor-fingerprint's mirror of them became
// `gameplaySeedForFloor`. Each copy is frozen below as it stood.

/** The finaliser all four files carried, verbatim. */
function oldHash32(n: number): number {
    let h = (n ^ 0x9e3779b9) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 2246822507) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
}

/** dungeon-detour.ts's unitHash. */
function oldUnitHash(seed: number, salt: number): number {
    return oldHash32(seed ^ salt) / 4294967296;
}

/** kecleon-shop.config.ts's and shop.config.ts's loop: a private mulberry32 stream. */
function oldStreamShuffle<T>(items: T[], rng: () => number): T[] {
    for (let i = items.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [items[i], items[j]] = [items[j], items[i]];
    }
    return items;
}

/** enemy-spawner / casino / enemy-ai (twice): the gameplay stream through randInt. */
function oldGameplayShuffle<T>(items: T[]): T[] {
    for (let i = items.length - 1; i > 0; i--) {
        const j = randInt(i + 1);
        [items[i], items[j]] = [items[j], items[i]];
    }
    return items;
}

/** kecleon-shop.config.ts's dungeonShopPlacement. */
function oldShopPlacement<T>(tiles: readonly T[], floorSeed: number, count: number): T[] {
    const rng = mulberry32(oldHash32(floorSeed ^ 0x5bf03635));
    const shuffled = [...tiles];
    for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled.slice(0, Math.min(count, shuffled.length));
}

/** casino.ts's casinoDeck, on the gameplay stream. */
function oldCasinoDeck(): number[] {
    const RULES = BALANCE.casino;
    const deck = Array.from(
        { length: RULES.ranks * RULES.suits * RULES.decks },
        (_, i) => (i % RULES.ranks) + 1,
    );
    for (let i = deck.length - 1; i > 0; i--) {
        const j = randInt(i + 1);
        [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    return deck;
}

/** Rolls `Math.random` can return, the ends of [0, 1) included. */
function platformRolls(count: number): number[] {
    const draw = oldMulberry32(0xf2e5);
    const out = [0, Number.MIN_VALUE, 2 ** -53, 1 / 0x7fffffff, 2 / 0x7fffffff, 0.5, 1 - 2 ** -53, 1 - 2 ** -31];
    while (out.length < count) out.push(draw());
    return out;
}

describe('RNG dedup round 3 — hash32, shuffleInPlace, freshSeed and gameplaySeedForFloor', () => {
    afterEach(() => {
        resetGameplayRng();
        vi.restoreAllMocks();
    });

    it('hash32 and unitHash match the four private copies', () => {
        const salts = [0x7bada2, 0x5ea1ed, 0x10cbed, 0xb0bed, 0x5bf03635, 0x632be5ab, 0, -1];
        const ns = numbers(5000, 7).map(n => [n] as const);
        expect(sweep(ns, hash32)).toEqual(sweep(ns, oldHash32));
        const pairs = grid(numbers(5000, 7), salts);
        expect(sweep(pairs, unitHash)).toEqual(sweep(pairs, oldUnitHash));
    });

    it('the floor-seed hashes (detour, sealed stairs, chamber box, purple stall) answer as before', () => {
        const tierWeights: Record<DepositBoxTier, number> = { 1: 2, 2: 3, 3: 2 };
        const bag = DEPOSIT_BOXES.flatMap(box => Array<string>(tierWeights[box.tier]).fill(box.id)).sort(
            (a, b) => a.localeCompare(b),
        );
        const seeds = numbers(3000, 8).map(seed => [seed] as const);
        expect(sweep(seeds, hiddenStairsDestination)).toEqual(
            sweep(seeds, seed => (oldUnitHash(seed, 0x7bada2) < BALANCE.secretBazaarChance ? 'bazaar' : 'room')),
        );
        expect(sweep(seeds, floorHasSealedStairs)).toEqual(
            sweep(seeds, seed => oldUnitHash(seed, 0x5ea1ed) < BALANCE.sealedChamberChance),
        );
        const counted = grid(numbers(3000, 8), [1, 2, 3, 7, 40]);
        expect(sweep(counted, sealedStairsIndex)).toEqual(sweep(counted, (seed, count) => oldHash32(seed ^ 0x10cbed) % count));
        // The chamber's TIER draw is the old bag hash. A tier-1 or tier-3 box
        // is the box it landed on; which tier-2 box fills a tier-2 draw is
        // the depth ramp's (#5498), so it is compared as its tier.
        const tierTwoAsTier = (box: string) => (DEPOSIT_BOXES.find(b => b.id === box)?.tier === 2 ? 'tier 2' : box);
        expect(sweep(seeds, seed => tierTwoAsTier(chamberTreasure(seed, 1)))).toEqual(
            sweep(seeds, seed => tierTwoAsTier(bag[oldHash32(seed ^ 0xb0bed) % bag.length])),
        );
        expect(sweep(seeds, isPurpleStall)).toEqual(sweep(seeds, seed => (oldHash32(seed ^ 0x632be5ab) & 1) === 1));
    });

    it('dungeonShopPlacement lays the wares where its private hash and shuffle did', () => {
        const tiles = Array.from({ length: 24 }, (_, i) => ({ x: i % 6, y: Math.floor(i / 6) }));
        const cases = grid(grid(numbers(2000, 9), [0, 1, 5, 24, 30]), [0, 1, 2, 9, 24])
            .map(([[seed, take], length]) => [seed, take, length] as const);
        expect(sweep(cases, (seed, take, length) => dungeonShopPlacement(tiles.slice(0, length), seed, take)))
            .toEqual(sweep(cases, (seed, take, length) => oldShopPlacement(tiles.slice(0, length), seed, take)));
    });

    it('shuffleInPlace on a private stream permutes as the inline loop did, and leaves the stream where it did', () => {
        const pairs = grid(numbers(1500, 10), [0, 1, 2, 3, 8, 33]);
        // [returned its own array, the permutation, the stream's next draw]
        const actual = sweep(pairs, (seed, length) => {
            const items = Array.from({ length }, (_, i) => i);
            const rng = mulberry32(seed | 0);
            return [shuffleInPlace(items, rng) === items, items, rng()];
        });
        const expected = sweep(pairs, (seed, length) => {
            const rng = mulberry32(seed | 0);
            return [true, oldStreamShuffle(Array.from({ length }, (_, i) => i), rng), rng()];
        });
        expect(actual).toEqual(expected);
    });

    it('shuffleInPlace on the gameplay stream draws exactly what randInt(i + 1) drew', () => {
        for (const seed of numbers(1500, 11)) {
            for (const length of [0, 1, 2, 7, 8, 52]) {
                const items = Array.from({ length }, (_, i) => `t${i}`);
                const expected = withSeededRng(seed, () => [oldGameplayShuffle([...items]), gameplayRng()]);
                const actual = withSeededRng(seed, () => [shuffleInPlace([...items]), gameplayRng()]);
                expect(actual).toEqual(expected);
            }
        }
    });

    it('casinoDeck deals the deck its inline loop dealt', () => {
        for (const seed of numbers(500, 12)) {
            expect(withSeededRng(seed, () => [casinoDeck(), gameplayRng()])).toEqual(
                withSeededRng(seed, () => [oldCasinoDeck(), gameplayRng()]),
            );
        }
    });

    it('freshSeed keeps each caller\'s mint, including its non-zero rule', () => {
        const rolls = platformRolls(5000).map(roll => [roll] as const);
        const mint = (nonZero?: 'shift' | 'one') => (roll: number) => freshSeed({ random: () => roll, nonZero });
        // rps / table / rescue / dungeon-run: `| 0`; the scene's trap salt: Math.floor
        expect(sweep(rolls, mint())).toEqual(sweep(rolls, roll => (roll * 0x7fffffff) | 0));
        expect(sweep(rolls, mint())).toEqual(sweep(rolls, roll => Math.floor(roll * 0x7fffffff)));
        // spar-lobby: + 1
        expect(sweep(rolls, mint('shift'))).toEqual(sweep(rolls, roll => Math.floor(roll * 0x7fffffff) + 1));
        // garden: || 1
        expect(sweep(rolls, mint('one'))).toEqual(sweep(rolls, roll => Math.floor(roll * 0x7fffffff) || 1));
    });

    it('freshMatchSeed and TableSessionService.drawSeed mint from Math.random as they did', () => {
        for (const roll of platformRolls(200)) {
            vi.spyOn(Math, 'random').mockReturnValue(roll);
            expect(freshMatchSeed()).toBe((roll * 0x7fffffff) | 0);
            expect(TableSessionService.drawSeed()).toBe((roll * 0x7fffffff) | 0);
            expect(freshSeed()).toBe((roll * 0x7fffffff) | 0);
            vi.restoreAllMocks();
        }
    });

    it('gameplaySeedForFloor seeds the stream the scene seeded with floorSeed ^ 0x9e3779b9', () => {
        for (const seed of numbers(2000, 13)) {
            expect(gameplaySeedForFloor(seed)).toBe(seed ^ 0x9e3779b9);
            seedGameplayRng(gameplaySeedForFloor(seed));
            const actual = Array.from({ length: 4 }, () => gameplayRng());
            seedGameplayRng(seed ^ 0x9e3779b9);
            expect(actual).toEqual(Array.from({ length: 4 }, () => gameplayRng()));
        }
    });
});

// ─── Round 4: the café sync harness ──────────────────────────────────────

/** src/testing/restaurant-sync.harness.ts's mulberry32 (unsigned state). */
function oldHarnessMulberry32(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

describe('RNG dedup round 4 — the café sync harness stream', () => {
    it("pmd-contracts' mulberry32 draws what the harness's unsigned copy drew", () => {
        const seeds = numbers(2000, 17);
        const draws = (make: (seed: number) => () => number) =>
            sweep(seeds.map(seed => [seed] as const), seed => {
                const next = make(seed);
                return Array.from({ length: 16 }, () => next());
            });
        expect(draws(mulberry32)).toEqual(draws(oldHarnessMulberry32));
    });
});
