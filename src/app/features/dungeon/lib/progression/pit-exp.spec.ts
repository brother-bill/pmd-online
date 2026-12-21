import { BALANCE } from '../../../../shared/config/balance.config';
import { pitEnemyLevel, pitFloorInBand, pitSegmentDef, PIT_ENTRY_LEVEL } from '../../../../shared/config/pit-config';
import {
    experienceCatchUp,
    levelForXp,
    xpForLevel,
    xpYield,
    type ExperienceCatchUp,
} from '../../../../shared/lib/xp-engine/xp-engine';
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
 */
function pitLevels(
    kills: number,
    lastFloor: number,
    scale: number,
    catchUp: ExperienceCatchUp | undefined,
): number[] {
    let xp = xpForLevel(PIT_ENTRY_LEVEL);
    const levels = [PIT_ENTRY_LEVEL];
    for (let floor = 1; floor <= lastFloor; floor++) {
        const def = pitSegmentDef(floor);
        const table = DUNGEON_SPAWN_TABLES[def.id].filter(entry => pitFloorInBand(floor, entry.floors, def.floors));
        const weight = table.reduce((sum, entry) => sum + entry.weight, 0);
        const foeLevel = pitEnemyLevel(floor);
        for (let kill = 0; kill < kills; kill++) {
            const multiplier = catchUp ? experienceCatchUp(foeLevel, levelForXp(xp), catchUp) : 1;
            const gain = table.reduce(
                (sum, entry) => sum + entry.weight * xpYield(entry.species, foeLevel, xp, scale * multiplier),
                0,
            ) / weight;
            xp += Math.max(1, Math.round(gain));
        }
        levels.push(levelForXp(xp));
    }
    return levels;
}

describe("the Pit's EXP (BALANCE.pitExp, owner 2026-12-19)", () => {
    const KILLS_PER_FLOOR = 4;
    const LAST_FLOOR = 124;

    it('pays at least double the main quest\'s share, as the report asked', () => {
        expect(BALANCE.pitExp.scale).toBeGreaterThanOrEqual(2 * BALANCE.eosExpLadderScale);
    });

    it('reproduces the report at the old pay: about level 14 among level-41 foes on floor 49', () => {
        // The old Pit paid the main quest's share and no catch-up.
        const old = pitLevels(KILLS_PER_FLOOR, 49, BALANCE.eosExpLadderScale, undefined);
        expect(old[49]).toBeLessThanOrEqual(16);
        expect(pitEnemyLevel(49) - old[49]).toBeGreaterThan(20);
        // Doubling alone is not enough to keep up: still 20 or more under.
        const doubled = pitLevels(KILLS_PER_FLOOR, 49, 2 * BALANCE.eosExpLadderScale, undefined);
        expect(pitEnemyLevel(49) - doubled[49]).toBeGreaterThanOrEqual(20);
    });

    it("keeps a four-kills-a-floor entrant within eight levels of the floor's foes from floor 30 down", () => {
        const levels = pitLevels(KILLS_PER_FLOOR, LAST_FLOOR, BALANCE.pitExp.scale, BALANCE.pitExp.catchUp);
        for (let floor = 30; floor <= LAST_FLOOR; floor++) {
            const detail = JSON.stringify({ floor, level: levels[floor], foes: pitEnemyLevel(floor) });
            expect(pitEnemyLevel(floor) - levels[floor], detail).toBeLessThanOrEqual(8);
        }
    });

    it('never runs an entrant far past the ramp, where it starts ahead of it', () => {
        // The catch-up pays nothing extra at or above the foes' level, so the
        // early floors, where the entrant outpaces the ramp, lead by little.
        const levels = pitLevels(6, LAST_FLOOR, BALANCE.pitExp.scale, BALANCE.pitExp.catchUp);
        for (let floor = 1; floor <= LAST_FLOOR; floor++) {
            const detail = JSON.stringify({ floor, level: levels[floor], foes: pitEnemyLevel(floor) });
            expect(levels[floor] - pitEnemyLevel(floor), detail).toBeLessThanOrEqual(4);
        }
    });

    it('still rewards fighting: more kills a floor never leaves a team lower', () => {
        const few = pitLevels(2, LAST_FLOOR, BALANCE.pitExp.scale, BALANCE.pitExp.catchUp);
        const many = pitLevels(6, LAST_FLOOR, BALANCE.pitExp.scale, BALANCE.pitExp.catchUp);
        for (let floor = 1; floor <= LAST_FLOOR; floor++) expect(many[floor], `floor ${floor}`).toBeGreaterThanOrEqual(few[floor]);
        expect(many[49]).toBeGreaterThan(few[49]);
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
