import { TestBed } from '@angular/core/testing';
import { hashString } from '@singularity/pmd-contracts';
import { floorSeedFrom, gameplayRng, mixSeed, resetGameplayRng, seedGameplayRng, withSeededRng } from './rng';
import { genderOf } from './turn-system/gender';
import type { DungeonEntity } from './turn-system/entity-types';
import { rollGender } from '../pokemon-data';
import { hashSerializable, moveKey } from '../minigames/minigame-def';
import { dayOrder } from '../../config/restaurant/days.config';
import { HomeResidentsService, RESIDENT_MOODS } from '../../../core/services/home/home-residents.service';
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
        const seeds = numbers(400, 2);
        const floors = [...numbers(40, 3), ...Array.from({ length: 100 }, (_, f) => f)];
        for (const seed of seeds) {
            for (const floor of floors) {
                const expected = oldFloorSeedFrom(seed, floor);
                expect(floorSeedFrom(seed, floor)).toBe(expected);
                expect(mixSeed(seed, floor)).toBe(expected);
            }
        }
    });

    it("mixSeed(seed, round + 1) matches rock-paper-scissors' old roundSeed", () => {
        for (const seed of numbers(2000, 4)) {
            for (const round of [0, 1, 2, 4, 9, -1, 0.5, 2 ** 31 - 1, NaN]) {
                expect(mixSeed(seed, round + 1)).toBe(oldRoundSeed(seed, round));
            }
        }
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
        for (const id of strings(3000)) {
            for (const speciesName of species) {
                const entity = { id, speciesName, stats: {} } as unknown as DungeonEntity;
                expect(genderOf(entity) ?? null).toBe(rollGender(speciesName, () => oldHashUnit(id)) ?? null);
            }
        }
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
