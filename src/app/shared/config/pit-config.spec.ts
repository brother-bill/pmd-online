import { PIT_ORDER_VECTORS } from '@singularity/pmd-contracts';
import {
    isPitBossFloor,
    isPitMiniBossFloor,
    isPitRestFloor,
    isPitRestockFloor,
    pitBossLevel,
    pitEnemyLevel,
    pitFloorDef,
    pitFloorInBand,
    pitFoeScale,
    pitRestockStretch,
    pitMiniBossLevel,
    pitSegmentSlot,
    pitShinyJoinLevel,
    type PitMiniBossRule,
    type PitRestRule,
    pitSegmentFloor,
    pitSegmentDef,
    PIT_BOSS_INTERVAL,
    PIT_NAME,
    PIT_NAME_KEY,
    PIT_SEGMENT_FLOORS,
    pitName,
} from './pit-config';
import { DUNGEON_REGISTRY, dungeonLevel } from './dungeon-registry';
import { BALANCE } from './balance.config';
import { MAX_LEVEL } from '../types/pokemon';
import { enInstant } from '../../../testing/en-pack';

describe('pit config (endless mode)', () => {
    it('names the pit after the registry size', () => {
        expect(PIT_NAME).toBe(`Pit of ${DUNGEON_REGISTRY.length} Trials`);
    });

    it('keys the name, and its English row says the registry size too', () => {
        expect(enInstant(PIT_NAME_KEY)).toBe(PIT_NAME);
        expect(pitName(key => enInstant(key))).toBe(PIT_NAME);
        // No pack (a raw key back): the English, never the key.
        expect(pitName(key => key)).toBe(PIT_NAME);
    });

    it('cycles a new registry dungeon every segment, wrapping at the end', () => {
        expect(pitSegmentDef(1)).toBe(DUNGEON_REGISTRY[0]);
        expect(pitSegmentDef(PIT_SEGMENT_FLOORS)).toBe(DUNGEON_REGISTRY[0]);
        expect(pitSegmentDef(PIT_SEGMENT_FLOORS + 1)).toBe(DUNGEON_REGISTRY[1]);
        // A full lap of all trials wraps back to the first dungeon
        const lap = DUNGEON_REGISTRY.length * PIT_SEGMENT_FLOORS;
        expect(pitSegmentDef(lap + 1)).toBe(DUNGEON_REGISTRY[0]);
    });

    it("wears the dungeons of the run's order, and without one the main quest's (doc 106 §5.2)", () => {
        for (const { floor, dungeon, ...order } of PIT_ORDER_VECTORS.floors) {
            if (dungeon !== null) expect(pitFloorDef(floor, order).id, `${JSON.stringify(order)} floor ${floor}`).toBe(dungeon);
        }
        for (let floor = 1; floor <= DUNGEON_REGISTRY.length * PIT_SEGMENT_FLOORS + 10; floor++) expect(pitFloorDef(floor, {})).toBe(pitSegmentDef(floor));
    });

    it('a wild shiny joins at its dungeon\'s level, never over the level it was met at', () => {
        for (let floor = 1; floor <= DUNGEON_REGISTRY.length * PIT_SEGMENT_FLOORS + 10; floor++) {
            const met = pitEnemyLevel(floor);
            expect(pitShinyJoinLevel(floor, met), `floor ${floor}`).toBe(Math.min(met, dungeonLevel(pitSegmentDef(floor).index)));
        }
        // Floor 1's wilds stand under Tiny Woods' own level.
        expect(pitShinyJoinLevel(1, 2)).toBe(2);
        expect(pitEnemyLevel(98)).toBe(80);
        expect(pitShinyJoinLevel(98, 80)).toBe(dungeonLevel(20));
    });

    it('places boss arenas exactly on interval multiples', () => {
        expect(isPitBossFloor(PIT_BOSS_INTERVAL)).toBe(true);
        expect(isPitBossFloor(PIT_BOSS_INTERVAL * 2)).toBe(true);
        expect(isPitBossFloor(PIT_BOSS_INTERVAL - 1)).toBe(false);
        expect(isPitBossFloor(PIT_BOSS_INTERVAL + 1)).toBe(false);
        expect(isPitBossFloor(0)).toBe(false);
    });

    // Owner, 2026-12-24: "you can go past floor 300, and every hundred floors
    // would have the shiny guarantee". The rule has no deepest floor.
    it('holds a trial on every 100th floor, however deep the run goes', () => {
        for (let floor = 100; floor <= 5000; floor += 100) {
            expect(isPitBossFloor(floor), `floor ${floor}`).toBe(true);
            expect(pitSegmentDef(floor).boss.species, `floor ${floor}`).toBeTruthy();
            expect(isPitRestFloor(floor, floor), `floor ${floor}`).toBe(false);
        }
    });

    it('the 50F boss is the shiny of the segment it lands in', () => {
        // Floor 50 sits in segment 9 (floors 46-50) → the 10th dungeon
        const def = pitSegmentDef(PIT_BOSS_INTERVAL);
        expect(def).toBe(DUNGEON_REGISTRY[Math.floor((PIT_BOSS_INTERVAL - 1) / PIT_SEGMENT_FLOORS)]);
    });

    it('numbers each floor within its segment, 1 to PIT_SEGMENT_FLOORS', () => {
        expect(pitSegmentFloor(1)).toBe(1);
        expect(pitSegmentFloor(PIT_SEGMENT_FLOORS)).toBe(PIT_SEGMENT_FLOORS);
        expect(pitSegmentFloor(PIT_SEGMENT_FLOORS + 1)).toBe(1);
        expect(pitSegmentFloor(246)).toBe(1);
        expect(pitSegmentFloor(250)).toBe(5);
    });

    it('walks a segment dungeon\'s bands across the segment, opening roster first', () => {
        // A 25-floor dungeon's bands, on Pit floors 246-250 (one segment)
        const floors = (band: [number, number]) =>
            [246, 247, 248, 249, 250].filter(floor => pitFloorInBand(floor, band, 25));
        expect(floors([1, 5])).toEqual([246]);
        expect(floors([21, 25])).toEqual([250]);
        expect(floors([1, 25])).toEqual([246, 247, 248, 249, 250]);
        // A one-floor band still lands somewhere, so nothing is unreachable
        for (let floor = 1; floor <= 25; floor++) {
            expect(floors([floor, floor]).length).toBeGreaterThan(0);
        }
        // Floorless entries spawn on every floor
        expect(pitFloorInBand(248, undefined, 25)).toBe(true);
        // A dungeon shorter than a segment (Tiny Woods' three floors) is stretched
        expect([1, 2, 3, 4, 5].filter(floor => pitFloorInBand(floor, [3, 3], 3))).toEqual([4, 5]);
    });

    it('ramps enemy levels with depth and caps at 100', () => {
        expect(pitEnemyLevel(1)).toBeLessThanOrEqual(5); // fair to level-5 entrants
        expect(pitEnemyLevel(50)).toBeGreaterThan(pitEnemyLevel(10));
        expect(pitEnemyLevel(500)).toBe(100);
    });

    it('keeps the trial boss over its floor and never above MAX_LEVEL (Discord 2026-12-12)', () => {
        expect(pitBossLevel(50)).toBe(pitEnemyLevel(50) + BALANCE.pitBossLevelBonus);
        // Floor 125 was a level-105 shiny prize.
        expect(pitEnemyLevel(125)).toBe(MAX_LEVEL);
        expect(pitBossLevel(125)).toBe(MAX_LEVEL);
        for (let floor = PIT_BOSS_INTERVAL; floor <= 2000; floor += PIT_BOSS_INTERVAL) {
            expect(pitBossLevel(floor)).toBeLessThanOrEqual(MAX_LEVEL);
        }
    });
});

describe('the Pit\'s mini bosses (doc 103)', () => {
    const REST: PitRestRule = { ...BALANCE.pitRest, enabled: true };
    /** The shipped interval with the switch on, whatever the switch says today. */
    const ON: PitMiniBossRule = { ...BALANCE.pitMiniBoss, enabled: true };
    const OFF: PitMiniBossRule = { ...ON, enabled: false };
    const SEEDS = Array.from({ length: 300 }, (_, i) => Math.imul(i + 1, 0x9e3779b1));
    const floorsTo = (last: number, holds: (floor: number) => boolean) =>
        Array.from({ length: last }, (_, i) => i + 1).filter(holds);

    it('guards every tenth floor but the trials, eight in every hundred, with no deepest one', () => {
        expect(floorsTo(120, floor => isPitMiniBossFloor(floor, ON))).toEqual([10, 20, 30, 40, 60, 70, 80, 90, 110, 120]);
        for (const floor of [410, 990, 1010, 2490, 5040]) expect(isPitMiniBossFloor(floor, ON), `floor ${floor}`).toBe(true);
        for (const floor of [0, 5, 50, 100, 400, 1000, 2500]) expect(isPitMiniBossFloor(floor, ON), `floor ${floor}`).toBe(false);
    });

    it('has none while the switch is off, and leaves every rest floor where it was', () => {
        expect(floorsTo(500, floor => isPitMiniBossFloor(floor, OFF))).toEqual([]);
        // Two runs of today's Pit, as they were before mini bosses existed
        const rests = (seed: number) => floorsTo(124, floor => isPitRestFloor(seed, floor, REST, OFF));
        expect([rests(1), rests(2)]).toMatchInlineSnapshot(`
          [
            [
              25,
              46,
              68,
              91,
              111,
            ],
            [
              23,
              46,
              69,
              94,
              114,
            ],
          ]
        `);
    });

    it('stands three levels over its floor, and never above MAX_LEVEL', () => {
        // Doc 103 §2.2's table
        expect([10, 20, 30, 40, 60, 120, 130].map(pitMiniBossLevel)).toEqual([13, 21, 29, 37, 53, 100, 100]);
        for (const floor of floorsTo(500, at => isPitMiniBossFloor(at, ON))) {
            expect(pitMiniBossLevel(floor)).toBeLessThanOrEqual(MAX_LEVEL);
            expect(pitMiniBossLevel(floor)).toBeLessThanOrEqual(pitBossLevel(floor));
        }
    });

    it('is never on a rest floor, which stay 20 to 25 floors apart, four in the first hundred (§5)', () => {
        let rightAbove = 0;
        let all = 0;
        for (const seed of SEEDS) {
            const floors = floorsTo(300, floor => isPitRestFloor(seed, floor, REST, ON));
            for (const [i, floor] of floors.entries()) {
                expect(floor % 10, `seed ${seed}, floor ${floor}`).not.toBe(0);
                const gap = floor - (floors[i - 1] ?? 0);
                expect(gap, `seed ${seed}, floor ${floor}`).toBeGreaterThanOrEqual(20);
                expect(gap, `seed ${seed}, floor ${floor}`).toBeLessThanOrEqual(25);
                all++;
                if (isPitMiniBossFloor(floor + 1, ON)) rightAbove++;
            }
            expect(floors.filter(floor => floor <= 100)).toHaveLength(4);
        }
        // Right above a mini boss about one time in ten
        expect(rightAbove / all).toBeGreaterThan(0.05);
        expect(rightAbove / all).toBeLessThan(0.15);
    });

    it('is not where the foes of a rest floor wait: they are on the floor below it', () => {
        const at29: PitRestRule = { enabled: true, minGapFloors: 29, maxGapFloors: 29, foesAfterRest: 2 };
        const doubled = (mini: PitMiniBossRule) => floorsTo(40, floor => pitFoeScale(1, floor, at29, mini) !== 1);
        expect(doubled(ON)).toEqual([31]);
        expect(doubled(OFF)).toEqual([30]);
        // Every rest floor's foes are met somewhere, once
        for (const seed of SEEDS.slice(0, 40)) {
            const waiting = floorsTo(300, floor => isPitRestFloor(seed, floor, REST, ON))
                .map(floor => (isPitBossFloor(floor + 1) || isPitMiniBossFloor(floor + 1, ON) ? floor + 2 : floor + 1));
            expect(floorsTo(300, floor => pitFoeScale(seed, floor, REST, ON) !== 1)).toEqual(waiting.filter(floor => floor <= 300));
        }
    });

    it('still lands every spawn band on a fighting floor of its segment', () => {
        for (const seed of SEEDS.slice(0, 12)) {
            for (let start = 1; start <= 125; start += PIT_SEGMENT_FLOORS) {
                const fighting = Array.from({ length: PIT_SEGMENT_FLOORS }, (_, i) => start + i)
                    .filter(floor => !isPitRestFloor(seed, floor, REST, ON) && !isPitBossFloor(floor) && !isPitMiniBossFloor(floor, ON));
                for (let at = 1; at <= 25; at++) {
                    const reached = fighting.filter(floor => pitFloorInBand(floor, [at, at], 25, pitSegmentSlot(seed, floor, REST, ON)));
                    // A trial's segment keeps its five floors, unless one of them is a rest floor
                    if (fighting.length < PIT_SEGMENT_FLOORS - 1 || !isPitBossFloor(start + PIT_SEGMENT_FLOORS - 1)) {
                        expect(reached.length, `seed ${seed}, segment ${start}, band ${at}/25`).toBeGreaterThan(0);
                    }
                }
            }
        }
    });
});

describe('the Pit\'s rest floors (doc 97 §1)', () => {
    // On their own: these rules put them on the tens, which a mini boss takes (above)
    const miniSwitch: { enabled: boolean } = BALANCE.pitMiniBoss;
    const shippedMini = miniSwitch.enabled;
    beforeEach(() => { miniSwitch.enabled = false; });
    afterEach(() => { miniSwitch.enabled = shippedMini; });

    /** The shipped gaps with the switch on, whatever the switch says today. */
    const ON: PitRestRule = { ...BALANCE.pitRest, enabled: true };
    /** A fixed interval: the same rule with both gaps equal. */
    const EVERY_TEN: PitRestRule = { enabled: true, minGapFloors: 10, maxGapFloors: 10, foesAfterRest: 2 };
    const SEEDS = Array.from({ length: 300 }, (_, i) => Math.imul(i + 1, 0x9e3779b1));
    const restFloors = (seed: number, lastFloor: number, rule: PitRestRule) =>
        Array.from({ length: lastFloor }, (_, i) => i + 1).filter(floor => isPitRestFloor(seed, floor, rule));

    it('charges the town\'s price for a move', () => {
        expect(BALANCE.pitRest.relearnCost).toBe(BALANCE.relearnCost);
    });

    it('has none while the switch is off', () => {
        for (const seed of SEEDS.slice(0, 20)) expect(restFloors(seed, 300, { ...ON, enabled: false })).toEqual([]);
    });

    it('puts one every 20 to 25 floors, at depths the seed picks', () => {
        const firsts = new Map<number, number>();
        for (const seed of SEEDS) {
            const floors = restFloors(seed, 300, ON);
            for (const [i, floor] of floors.entries()) {
                const gap = floor - (floors[i - 1] ?? 0);
                expect(gap, `seed ${seed}, floor ${floor}`).toBeGreaterThanOrEqual(20);
                expect(gap, `seed ${seed}, floor ${floor}`).toBeLessThanOrEqual(25);
            }
            firsts.set(floors[0], (firsts.get(floors[0]) ?? 0) + 1);
            // Two before the first trial, four in the first hundred: every run
            expect(floors.filter(floor => floor < 50)).toHaveLength(2);
            expect(floors.filter(floor => floor <= 100)).toHaveLength(4);
        }
        // Each floor of the range turns up, none of them most of the time
        expect([...firsts.keys()].sort((a, b) => a - b)).toEqual([20, 21, 22, 23, 24, 25]);
        for (const count of firsts.values()) expect(count).toBeGreaterThan(SEEDS.length / 12);
    });

    it('never makes a trial a rest floor', () => {
        for (const rule of [ON, EVERY_TEN, { enabled: true, minGapFloors: 25, maxGapFloors: 25, foesAfterRest: 2 }]) {
            for (const seed of SEEDS.slice(0, 50)) {
                for (let floor = PIT_BOSS_INTERVAL; floor <= 500; floor += PIT_BOSS_INTERVAL) {
                    expect(isPitRestFloor(seed, floor, rule), `floor ${floor}`).toBe(false);
                }
            }
        }
    });

    it('steps over a trial a fixed interval lands on, for every seed alike', () => {
        for (const seed of SEEDS.slice(0, 10)) {
            expect(restFloors(seed, 120, EVERY_TEN)).toEqual([10, 20, 30, 40, 60, 70, 80, 90, 110, 120]);
        }
    });

    it('answers the same whatever floor is asked first, and never for floor 0', () => {
        const seed = SEEDS[3];
        const forward = restFloors(seed, 120, ON);
        const backward = Array.from({ length: 120 }, (_, i) => 120 - i).filter(floor => isPitRestFloor(seed, floor, ON));
        expect(backward.reverse()).toEqual(forward);
        expect(isPitRestFloor(seed, 0, ON)).toBe(false);
    });

    it('stocks the next fighting floor twice over, past a trial if one is between, and no other', () => {
        const scaled = (rule: PitRestRule, floors: number) =>
            Array.from({ length: floors }, (_, i) => i + 1).filter(floor => pitFoeScale(SEEDS[0], floor, rule) !== 1);
        expect(scaled(EVERY_TEN, 45)).toEqual([11, 21, 31, 41]);
        expect(pitFoeScale(SEEDS[0], 11, EVERY_TEN)).toBe(2);
        // A rest floor right above the trial on 50: the floor below it takes the foes
        expect(scaled({ ...EVERY_TEN, minGapFloors: 49, maxGapFloors: 49 }, 60)).toEqual([51]);
        expect(scaled({ ...EVERY_TEN, enabled: false }, 300)).toEqual([]);
    });

    it('lands every spawn band on a fighting floor of its segment', () => {
        for (const rule of [ON, EVERY_TEN]) {
            for (const seed of SEEDS.slice(0, 12)) {
                for (let start = 1; start <= 125; start += PIT_SEGMENT_FLOORS) {
                    const segment = Array.from({ length: PIT_SEGMENT_FLOORS }, (_, i) => start + i);
                    if (!segment.some(floor => isPitRestFloor(seed, floor, rule))) {
                        // No rest floor here: the bands lie as they always have
                        for (const floor of segment) {
                            expect(pitSegmentSlot(seed, floor, rule)).toEqual({ at: pitSegmentFloor(floor), of: PIT_SEGMENT_FLOORS });
                        }
                        continue;
                    }
                    const fighting = segment.filter(floor => !isPitRestFloor(seed, floor, rule) && !isPitBossFloor(floor));
                    for (const floors of [3, 5, 12, 25, 50]) {
                        for (let at = 1; at <= floors; at++) {
                            const reached = fighting.filter(floor =>
                                pitFloorInBand(floor, [at, at], floors, pitSegmentSlot(seed, floor, rule)));
                            expect(reached.length, `seed ${seed}, segment ${start}, band ${at}/${floors}`).toBeGreaterThan(0);
                        }
                    }
                }
            }
        }
    });
});

describe('the Pit\'s restock floors (doc 104 §6)', () => {
    const REST: PitRestRule = { ...BALANCE.pitRest, enabled: true };
    const MINI: PitMiniBossRule = { ...BALANCE.pitMiniBoss, enabled: true };
    const SEEDS = Array.from({ length: 60 }, (_, i) => Math.imul(i + 1, 0x9e3779b1));
    const LAST = 2500;
    const restocks = (seed: number, last: number, mini: PitMiniBossRule, every = BALANCE.pitRest.restockEveryFloors) =>
        Array.from({ length: last }, (_, i) => i + 1).filter(floor => isPitRestockFloor(seed, floor, every, REST, mini));

    it('come every 100 floors', () => {
        expect(BALANCE.pitRest.restockEveryFloors).toBe(100);
        expect([1, 100, 101, 200, 201, 2401].map(floor => pitRestockStretch(floor))).toEqual([0, 0, 1, 1, 2, 24]);
    });

    it.each([['with', true], ['without', false]])('are the first rest floor after every hundred, one each, 1 to 24 floors after it, without end, %s mini bosses', (_, enabled) => {
        const mini = { ...MINI, enabled };
        // A long run costs its depth squared to list, so the many seeds are read shallower
        for (const [i, seed] of SEEDS.entries()) {
            const last = i < 6 ? LAST : 420;
            const floors = restocks(seed, last, mini);
            const hundreds = Array.from({ length: Math.floor(last / 100) }, (_, at) => (at + 1) * 100);
            // The last hundred's own restock can be past where the list stops
            expect(floors.map(floor => Math.floor(floor / 100) * 100), `seed ${seed}`)
                .toEqual(last % 100 === 0 ? hundreds.slice(0, -1) : hundreds.slice(0, floors.length));
            expect(floors.length).toBeGreaterThanOrEqual(hundreds.length - 1);
            for (const floor of floors) {
                expect(isPitRestFloor(seed, floor, REST, mini), `seed ${seed}, floor ${floor}`).toBe(true);
                expect(floor % 100, `seed ${seed}, floor ${floor}`).toBeGreaterThanOrEqual(1);
                expect(floor % 100, `seed ${seed}, floor ${floor}`).toBeLessThanOrEqual(24);
                const hundred = floor - (floor % 100);
                for (let above = hundred + 1; above < floor; above++) expect(isPitRestFloor(seed, above, REST, mini)).toBe(false);
            }
        }
    });

    it('still come far past any floor a run has reached', () => {
        for (const seed of SEEDS.slice(0, 4)) {
            const after = Array.from({ length: 100 }, (_, i) => 9_001 + i).filter(floor => isPitRestockFloor(seed, floor, 100, REST, MINI));
            expect(after, `seed ${seed}`).toHaveLength(1);
            expect(after[0]).toBeLessThanOrEqual(9_024);
        }
    });

    it('are none before the first hundred, and none while there are no rest floors', () => {
        for (const seed of SEEDS) expect(restocks(seed, 100, MINI)).toEqual([]);
        expect(Array.from({ length: 300 }, (_, i) => i + 1)
            .filter(floor => isPitRestockFloor(SEEDS[0], floor, 100, { ...REST, enabled: false }, MINI))).toEqual([]);
    });
});
