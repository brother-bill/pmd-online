import { PIT_ORDER_DAILY, type PitRunOrder } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../../shared/config/balance.config';
import { isPitMiniBossFloor, isPitRestFloor, pitEnemyLevel, pitFloorDef, pitFloorInBand, pitFoeScale, pitMiniBossLevel, pitSegmentSlot, PIT_ENTRY_LEVEL, type PitMiniBossRule, type PitRestRule } from '../../../../shared/config/pit-config';
import {
    experienceCatchUp,
    levelForXp,
    xpForLevel,
    xpYield,
    type ExperienceCatchUp,
} from '../../../../shared/lib/xp-engine/xp-engine';
import { pitMiniBossSpecies } from '../pit-mini-boss';
import { PIT_STRENGTH } from '../../../../shared/lib/pit-order/pit-order';
import { pitWildStrength } from '../pit-strength';
import { DUNGEON_SPAWN_TABLES } from '../../config/dungeon-spawn-tables.generated';

/**
 * The Pit of 104 Trials' EXP (`BALANCE.pitExp`; Discord 2026-12-11,
 * megaw4tt: level 13 against a level-47 boss on floor 50; owner 2026-12-19:
 * raise the Pit's EXP, keep `pitEnemyLevel`'s ramp).
 *
 * A level-5 entrant fights `kills` foes a floor, each the floor's spawn
 * table's average (weighted, at `pitEnemyLevel`), paid as
 * `TurnEngine.grantPartyExperience` pays a Pit kill: the share times the
 * catch-up for the receiver's level before the kill. Bosses, items and
 * seeds are left out, so these are the floor of what a team reaches.
 *
 * With `rest`, the run has the Pit's rest floors (doc 97) where its seed puts
 * them: nobody is fought on one, and the next fighting floor holds its foes.
 * With mini bosses (doc 103) those floors keep off the tens, and every tenth
 * floor pays one kill more: the stairs are shut until its mini boss falls, so
 * no team gets past without it. It is the average of the three it can be.
 *
 * On a run in the order of a day (`order`, doc 106) the dungeons are that
 * day's, and every foe is worth its floor's share (`pitWildStrength`).
 */
function pitLevels(
    kills: number,
    lastFloor: number,
    scale: number,
    catchUp: ExperienceCatchUp | undefined,
    rest?: { seed: number; rule: PitRestRule; mini: PitMiniBossRule },
    order: PitRunOrder = {},
): number[] {
    let xp = xpForLevel(PIT_ENTRY_LEVEL);
    const levels = [PIT_ENTRY_LEVEL];
    for (let floor = 1; floor <= lastFloor; floor++) {
        if (rest && isPitRestFloor(rest.seed, floor, rest.rule, rest.mini)) {
            levels.push(levelForXp(xp));
            continue;
        }
        const def = pitFloorDef(floor, order);
        const slot = rest ? pitSegmentSlot(rest.seed, floor, rest.rule, rest.mini) : undefined;
        const table = DUNGEON_SPAWN_TABLES[def.id].filter(entry => pitFloorInBand(floor, entry.floors, def.floors, slot));
        const fought = rest ? kills * pitFoeScale(rest.seed, floor, rest.rule, rest.mini) : kills;
        const weight = table.reduce((sum, entry) => sum + entry.weight, 0);
        const foeLevel = pitEnemyLevel(floor);
        const worth = order.pitRule === PIT_ORDER_DAILY ? pitWildStrength(floor, table, { pitStrength: PIT_STRENGTH })!.exp : 1;
        for (let kill = 0; kill < fought; kill++) {
            const multiplier = catchUp ? experienceCatchUp(foeLevel, levelForXp(xp), catchUp) : 1;
            const gain = table.reduce(
                (sum, entry) => sum + entry.weight * xpYield(entry.species, foeLevel, xp, scale * multiplier * worth),
                0,
            ) / weight;
            xp += Math.max(1, Math.round(gain));
        }
        if (rest && isPitMiniBossFloor(floor, rest.mini)) {
            const level = pitMiniBossLevel(floor);
            const multiplier = catchUp ? experienceCatchUp(level, levelForXp(xp), catchUp) : 1;
            const pool = table.map(entry => entry.species);
            const met = [1, 2, 3, 4, 5, 6, 7, 8].map(seed => pitMiniBossSpecies(seed, floor, pool)!);
            xp += Math.round(met.reduce((sum, species) => sum + xpYield(species, level, xp, scale * multiplier * worth), 0) / met.length);
        }
        levels.push(levelForXp(xp));
    }
    return levels;
}

/** The shipped Pit: its rest floors where each seed puts them. */
const shippedRest = (seed: number, enabled: boolean) => ({ seed, rule: BALANCE.pitRest, mini: { ...BALANCE.pitMiniBoss, enabled } });
/** Both sides of the mini bosses' switch: every bound below holds on either. */
const MINI_BOSSES = [false, true];
const RUN_SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);

describe("the Pit's EXP (BALANCE.pitExp, owner 2026-12-19)", () => {
    const KILLS_PER_FLOOR = 4;
    const LAST_FLOOR = 124;

    it('pays at least double what it did, as the report asked', () => {
        expect(BALANCE.pitExp.scale).toBeGreaterThanOrEqual(2 * BALANCE.eosExpLadderScale);
    });

    it('reproduces the report at the old pay: about level 14 among level-41 foes on floor 49', () => {
        // The old Pit paid the base share and no catch-up.
        const old = pitLevels(KILLS_PER_FLOOR, 49, BALANCE.eosExpLadderScale, undefined);
        expect(old[49]).toBeLessThanOrEqual(16);
        expect(pitEnemyLevel(49) - old[49]).toBeGreaterThan(20);
        // Doubling alone is not enough to keep up: still 20 or more under.
        const doubled = pitLevels(KILLS_PER_FLOOR, 49, 2 * BALANCE.eosExpLadderScale, undefined);
        expect(pitEnemyLevel(49) - doubled[49]).toBeGreaterThanOrEqual(20);
    });

    it("keeps a four-kills-a-floor entrant within eight levels of the floor's foes from floor 30 down", () => {
        for (const [seed, mini] of RUN_SEEDS.flatMap(at => MINI_BOSSES.map(on => [at, on] as const))) {
            const run = shippedRest(seed, mini);
            const levels = pitLevels(KILLS_PER_FLOOR, LAST_FLOOR, BALANCE.pitExp.scale, BALANCE.pitExp.catchUp, run);
            for (let floor = 30; floor <= LAST_FLOOR; floor++) {
                // A rest floor has no foes to be behind
                if (isPitRestFloor(seed, floor, run.rule, run.mini)) continue;
                const detail = JSON.stringify({ seed, mini, floor, level: levels[floor], foes: pitEnemyLevel(floor) });
                expect(pitEnemyLevel(floor) - levels[floor], detail).toBeLessThanOrEqual(8);
            }
        }
    });

    it('never runs an entrant far past the ramp, where it starts ahead of it', () => {
        // The catch-up pays nothing extra at or above the foes' level, so the
        // early floors, where the entrant outpaces the ramp, lead by little.
        for (const [seed, mini] of RUN_SEEDS.flatMap(at => MINI_BOSSES.map(on => [at, on] as const))) {
            const levels = pitLevels(6, LAST_FLOOR, BALANCE.pitExp.scale, BALANCE.pitExp.catchUp, shippedRest(seed, mini));
            for (let floor = 1; floor <= LAST_FLOOR; floor++) {
                const detail = JSON.stringify({ seed, mini, floor, level: levels[floor], foes: pitEnemyLevel(floor) });
                expect(levels[floor] - pitEnemyLevel(floor), detail).toBeLessThanOrEqual(4);
            }
        }
    });

    it('still rewards fighting: more kills a floor never leaves a team lower', () => {
        for (const mini of MINI_BOSSES) {
            const few = pitLevels(2, LAST_FLOOR, BALANCE.pitExp.scale, BALANCE.pitExp.catchUp, shippedRest(1, mini));
            const many = pitLevels(6, LAST_FLOOR, BALANCE.pitExp.scale, BALANCE.pitExp.catchUp, shippedRest(1, mini));
            for (let floor = 1; floor <= LAST_FLOOR; floor++) expect(many[floor], `floor ${floor}`).toBeGreaterThanOrEqual(few[floor]);
            expect(many[49]).toBeGreaterThan(few[49]);
        }
    });

    it('rest floors (doc 97) neither level a team up faster nor leave it behind for long', () => {
        // The foes a rest floor skips are met on the next one
        const { scale, catchUp } = BALANCE.pitExp;
        const today = pitLevels(KILLS_PER_FLOOR, LAST_FLOOR, scale, catchUp);
        for (const [seed, mini] of RUN_SEEDS.flatMap(at => MINI_BOSSES.map(on => [at, on] as const))) {
            const run = shippedRest(seed, mini);
            const levels = pitLevels(KILLS_PER_FLOOR, LAST_FLOOR, scale, catchUp, run);
            for (let floor = 1; floor <= LAST_FLOOR; floor++) {
                // With the tens closed to them more rest floors land on 47,
                // where today's team gains a level: two behind while it
                // rests, and level again a floor later
                if (mini && isPitRestFloor(seed, floor, run.rule, run.mini)) continue;
                const detail = JSON.stringify({ seed, mini, floor, level: levels[floor], today: today[floor] });
                expect(Math.abs(levels[floor] - today[floor]), detail).toBeLessThanOrEqual(1);
            }
        }
    });
});

/**
 * The same in the order of a day (doc 106 §3.1): without the floor's share of
 * a kill's worth, a day with strong dungeons early would level a team faster.
 * Thirty-two days over 2027, each on a run seed of its own, the mini bosses'
 * switch on for one and off for the next; a quarter of the year a test, so no
 * one of them is slow.
 */
describe("the Pit's EXP in the order of a day (doc 106, PD-6)", () => {
    const LAST_FLOOR = 124;
    const { scale, catchUp } = BALANCE.pitExp;
    const RUNS = Array.from({ length: 32 }, (_, i) => ({
        order: { pitDay: new Date(Date.UTC(2027, 0, 1 + i * 11)).toISOString().slice(0, 10), pitRule: PIT_ORDER_DAILY },
        rest: shippedRest(i + 1, i % 2 === 0),
    }));

    it.each([1, 2, 3, 4])("keeps an entrant within the bounds of the main quest's order, and near where that puts it (quarter %i)", quarter => {
        const outside: string[] = [];
        for (const { order, rest } of RUNS.slice((quarter - 1) * 8, quarter * 8)) {
            const [few, many] = [4, 6].map(kills => pitLevels(kills, LAST_FLOOR, scale, catchUp, rest, order));
            const mainQuest = pitLevels(4, LAST_FLOOR, scale, catchUp, rest);
            for (let floor = 1; floor <= LAST_FLOOR; floor++) {
                if (isPitRestFloor(rest.seed, floor, rest.rule, rest.mini)) continue;
                const foes = pitEnemyLevel(floor);
                const inside = (floor < 30 || foes - few[floor] <= 8) && many[floor] - foes <= 4 && Math.abs(few[floor] - mainQuest[floor]) <= 2;
                if (!inside) outside.push(JSON.stringify({ day: order.pitDay, floor, few: few[floor], many: many[floor], mainQuest: mainQuest[floor], foes }));
            }
        }
        expect(outside).toEqual([]);
    });
});

describe('experienceCatchUp', () => {
    const rule: ExperienceCatchUp = { levelsPerDoubling: 2, maxMultiplier: 64 };

    it('pays nothing extra at or above the foe\'s level', () => {
        expect(experienceCatchUp(20, 20, rule)).toBe(1);
        expect(experienceCatchUp(20, 35, rule)).toBe(1);
        expect(experienceCatchUp(Number.NaN, 20, rule)).toBe(1);
    });

    it('doubles for every step the receiver trails, up to the cap', () => {
        expect(experienceCatchUp(22, 20, rule)).toBe(2);
        expect(experienceCatchUp(24, 20, rule)).toBe(4);
        expect(experienceCatchUp(21, 20, rule)).toBeCloseTo(Math.SQRT2);
        expect(experienceCatchUp(32, 20, rule)).toBe(64);
        expect(experienceCatchUp(90, 5, rule)).toBe(64);
    });
});
