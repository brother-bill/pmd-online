import { fingerprintFloor } from '../../../../testing/floor-fingerprint';
import type { FloorFingerprint } from '../../../../testing/floor-fingerprint';
import { contentsShinyRoll, floorContentsSeed, freshContentsSalt } from './floor-contents';
import { floorSeedFrom } from '../../../shared/lib/util/rng';
import { BALANCE } from '../../../shared/config/balance.config';

/**
 * Rescues reroll a floor's ITEMS and shiny coats and keep everything else
 * (owner 2026-12-06, corrected on PR #2485: the Pokémon must not reroll). A
 * rescued floor replayed its seed byte for byte, so players fainted on
 * purpose beside a shiny or a box and got it back on every rescue, the
 * rescuer included. A rescue run and a resume now roll the floor's items on
 * a per-visit salt (`floor-contents.ts`); these specs hold that promise
 * over the real floor build (`src/testing/floor-fingerprint.ts` mirrors the
 * scene's order):
 *
 * - the LAYOUT and the wild Pokémon are the seed's on every visit: the same
 *   tiles, and the same gameplay stream for the roster to roll species,
 *   levels and movesets on,
 * - the ITEMS differ between two visits of one rescue, on the same tiles,
 * - the same salt rolls the same items, which is how every member of a
 *   party agrees on them (the run start carries the starter's salt),
 * - the shiny coats come from a salted stream of their own.
 *
 * Since 2026-12-10 (epic #84) EVERY run start rolls its own salt, so two
 * runs from one shared expedition code are two "visits" here too: same
 * floors and Pokémon, their own items and coats
 * (`dungeon-run.service.spec.ts` holds that every run is salted). An
 * unsalted floor (an authored run: the tutorial, the dojo) is pinned
 * unchanged by `floor-purity.spec.ts`.
 */

const CASES = [
    { dungeonId: 'tiny-woods', floor: 3, seed: 123456789 },
    { dungeonId: 'surrounded-sea', floor: 1, seed: -42 },
    { dungeonId: 'sky-tower', floor: 5, seed: 0x5eed1234 },
    { dungeonId: 'mt-thunder', floor: 4, seed: 9001 },
] as const;

/** Two visits of one rescue: two salts `freshContentsSalt` could deal. */
const VISIT_A = 0x1234567;
const VISIT_B = 0x7654321;

/** Everything about a floor a rescue keeps: its layout and its wild Pokémon. */
function kept(print: FloorFingerprint) {
    return {
        terrain: print.terrain,
        walkable: print.walkable,
        secondary: print.secondary,
        spawn: print.spawn,
        stairs: print.stairs,
        stairTiles: print.stairTiles,
        traps: print.traps,
        monsterHouse: print.monsterHouse,
        shop: print.shop,
        // Where the items lie (floor and buried): kept, so a resume's looted
        // tiles still name the right tiles. What they ARE rerolls.
        itemTiles: tilesOf(print.items),
        buriedTiles: tilesOf(print.buried),
        // The wild Pokémon: their tiles, and the stream their species,
        // levels and movesets are rolled on.
        spawnTiles: print.spawnTiles,
        stream: print.stream,
    };
}

/** What a rescue rerolls on the floor: the items a farmer was after. */
function items(print: FloorFingerprint) {
    return { items: print.items, buried: print.buried };
}

function tilesOf(list: string): string {
    return list
        .split('|')
        .filter(Boolean)
        .map(entry => entry.split(':')[0])
        .join('|');
}

describe('floorContentsSeed', () => {
    it('is the layout seed itself when the visit has no salt', () => {
        for (const seed of [0, 1, -42, 0x7fffffff, -0x80000000]) {
            expect(floorContentsSeed(seed, null)).toBe(seed);
        }
    });

    it('is a stable sub-seed of the layout seed per salt, and differs per salt', () => {
        const layoutSeed = floorSeedFrom(4242, 3);
        expect(floorContentsSeed(layoutSeed, VISIT_A)).toBe(floorContentsSeed(layoutSeed, VISIT_A));
        expect(floorContentsSeed(layoutSeed, VISIT_A)).not.toBe(layoutSeed);
        expect(floorContentsSeed(layoutSeed, VISIT_A)).not.toBe(floorContentsSeed(layoutSeed, VISIT_B));
    });
});

describe('freshContentsSalt', () => {
    it('is never 0 and always a positive int32, at both ends of the roll', () => {
        for (const roll of [0, 0.5, 0.999999999]) {
            const salt = freshContentsSalt(() => roll);
            expect(salt).toBeGreaterThanOrEqual(1);
            expect(salt).toBeLessThanOrEqual(0x7fffffff);
            expect(Number.isInteger(salt)).toBe(true);
        }
    });
});

describe('a rescued floor: the layout and Pokémon of its seed, fresh items', () => {
    for (const { dungeonId, floor, seed } of CASES) {
        describe(`${dungeonId} B${floor}F seed ${seed}`, () => {
            const original = fingerprintFloor(dungeonId, floor, seed);
            const visitA = fingerprintFloor(dungeonId, floor, seed, VISIT_A);
            const visitB = fingerprintFloor(dungeonId, floor, seed, VISIT_B);

            it('keeps the layout and the wild Pokémon the fallen team met, on every visit', () => {
                expect(kept(visitA)).toEqual(kept(original));
                expect(kept(visitB)).toEqual(kept(original));
            });

            it('rolls other items on each visit, and not the original ones', () => {
                expect(items(visitA)).not.toEqual(items(original));
                expect(items(visitB)).not.toEqual(items(original));
                expect(items(visitA)).not.toEqual(items(visitB));
            });

            it('rolls the same items for the same salt (every member of a party)', () => {
                expect(fingerprintFloor(dungeonId, floor, seed, VISIT_A)).toEqual(visitA);
            });
        });
    }
});

describe('contentsShinyRoll', () => {
    const rolls = (seed: number, odds: number, n: number) => {
        const roll = contentsShinyRoll(seed, { odds });
        return Array.from({ length: n }, () => roll());
    };

    it('rolls the same coats from the same contents seed, in spawn order', () => {
        expect(rolls(77, 0.5, 64)).toEqual(rolls(77, 0.5, 64));
    });

    it('rolls other coats on another visit', () => {
        expect(rolls(77, 0.5, 64)).not.toEqual(rolls(78, 0.5, 64));
    });

    it('rolls a legendary at its own odds off the same stream (owner 2026-12-12)', () => {
        const roll = contentsShinyRoll(9, { odds: 0, legendaryOdds: 1 });
        expect([roll(false), roll(true), roll(), roll(true)]).toEqual([false, true, false, true]);
        // Defaults: the wild odds, and BALANCE.legendaryShinyChance for a legendary
        const same = (legendary: boolean) => {
            const a = contentsShinyRoll(0x5eed);
            const b = contentsShinyRoll(0x5eed, { odds: BALANCE.shinySpawnChance, legendaryOdds: BALANCE.legendaryShinyChance });
            return Array.from({ length: 4096 }, () => a(legendary) === b(legendary)).every(Boolean);
        };
        expect(same(false)).toBe(true);
        expect(same(true)).toBe(true);
        const hits = (() => {
            const legendary = contentsShinyRoll(0x5eed);
            return Array.from({ length: 1_024_000 }, () => legendary(true)).filter(Boolean).length;
        })();
        // 1000 expected at 1/1024 (owner 2026-12-19: the wild rate); a fair
        // stream lands well inside ±20%.
        expect(hits).toBeGreaterThan(800);
        expect(hits).toBeLessThan(1200);
    });

    it('counts its draws, so the spawner can name the one a shiny took', () => {
        const roll = contentsShinyRoll(5);
        expect(roll.drawn).toBe(0);
        roll();
        roll(true);
        expect(roll.drawn).toBe(2);
    });

    it('rolls a taken draw plain and leaves every other coat where it was (a resume, owner 2026-12-19)', () => {
        const all = rolls(77, 0.5, 64);
        const shinyAt = all.flatMap((shiny, draw) => (shiny ? [draw] : []));
        expect(shinyAt.length).toBeGreaterThan(2);
        const taken = new Set([shinyAt[0]!, shinyAt[2]!]);
        const roll = contentsShinyRoll(77, { odds: 0.5, taken });
        const again = Array.from({ length: 64 }, () => roll());
        expect(again).toEqual(all.map((shiny, draw) => shiny && !taken.has(draw)));
    });

    it('keeps shinies rare: the wild odds, never more', () => {
        const hits = rolls(0x5eed, BALANCE.shinySpawnChance, 1_024_000).filter(Boolean).length;
        // 1000 expected at 1/1024; a fair stream lands well inside ±20%.
        expect(hits).toBeGreaterThan(800);
        expect(hits).toBeLessThan(1200);
    });
});
