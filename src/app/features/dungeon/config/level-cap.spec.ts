import { TRANSFER_CONFIG, pmdXpForLevel } from '@singularity/pmd-contracts';
import { levelForXp, xpForLevel } from '../../../shared/lib/xp-engine/xp-engine';
import { MAX_LEVEL } from '../../../shared/types/pokemon';
import { BALANCE } from '../../../shared/config/balance.config';
import {
    DUNGEON_REGISTRY,
    DEFAULT_RAMP_FLOORS,
    bossLevel,
    dungeonLevel,
    enemyLevelForFloor,
    floorsForDungeon,
} from '../../../shared/config/dungeon-registry';
import { pitDungeonLevel, pitEnemyLevel } from '../../../shared/config/pit-config';
import { RAID_BOSS_LEVEL_BONUS, RAID_DUNGEON_LEVEL, RAID_FLOORS, raidBossLevel, raidEnemyLevel } from '../../../shared/config/raid-config';

/**
 * One level cap, one XP curve, one floor ramp.
 *
 * The cap used to be a bare `100` in nine places, the XP curve a
 * byte-identical copy of the contract's, and the raid's floor ramp a second
 * copy of `enemyLevelForFloor` with its span hard-coded. The `legacy*`
 * functions below are those copies VERBATIM, as they stood before the
 * dedup; every table here is exhaustive over the domain the game can reach
 * (and past it, into the cap), so a refactor that shifts any level output
 * anywhere goes red rather than rebalancing the game in silence.
 */

// ── the copies, as they were ────────────────────────────────────────────────

const legacyXpForLevel = (level: number): number => Math.max(0, level ** 3);

const legacyLevelForXp = (xp: number): number => {
    if (xp <= 0) return 1;
    return Math.min(100, Math.max(1, Math.floor(Math.cbrt(xp))));
};

const legacyDungeonLevel = (index: number): number =>
    Math.min(100, 3 + Math.round((index - 1) * BALANCE.dungeonLevelSlope));

const legacyEnemyLevelForFloor = (dl: number, floor: number, floors: number = DEFAULT_RAMP_FLOORS): number => {
    const lastFloor = Math.max(1, floors);
    const progress = lastFloor > 1 ? (Math.max(1, floor) - 1) / (lastFloor - 1) : 0;
    return Math.max(1, Math.min(100, dl + Math.floor(progress * BALANCE.dungeonFloorLevelSpan)));
};

const legacyBossLevel = (dl: number): number => Math.min(100, dl + BALANCE.dungeonBossLevelOffset);

const legacyRaidEnemyLevel = (floor: number): number => {
    const clamped = Math.max(1, Math.min(RAID_FLOORS, floor));
    const progress = (clamped - 1) / Math.max(1, RAID_FLOORS - 1);
    return Math.min(100, RAID_DUNGEON_LEVEL + Math.floor(progress * 8));
};

const legacyRaidBossLevel = (): number => Math.min(100, RAID_DUNGEON_LEVEL + 8 + RAID_BOSS_LEVEL_BONUS);

const legacyPitEnemyLevel = (floor: number): number => Math.min(100, 2 + Math.round(floor * 0.8));
const legacyPitDungeonLevel = (floor: number): number => Math.min(100, 3 + Math.floor(floor * 0.75));

/** The wiki's "Floor levels" top before it read the ramp. */
const legacyWikiTop = (dl: number): number => Math.min(100, dl + BALANCE.dungeonFloorLevelSpan);

/** Every input where `now` and `before` disagree, formatted for the failure message. */
function mismatches<A extends unknown[]>(
    inputs: Iterable<A>,
    now: (...args: A) => number,
    before: (...args: A) => number,
): string[] {
    const out: string[] = [];
    for (const args of inputs) {
        const a = now(...args);
        const b = before(...args);
        if (a !== b) out.push(`(${args.join(', ')}): ${b} → ${a}`);
    }
    return out;
}

function range(from: number, to: number): number[] {
    return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}

// ── the canonical sources ───────────────────────────────────────────────────

describe('level cap and XP curve', () => {
    it('MAX_LEVEL is the contract level cap', () => {
        expect(MAX_LEVEL).toBe(TRANSFER_CONFIG.pmdLevelCap);
    });

    it('xpForLevel IS the contract curve, not a copy of it', () => {
        expect(xpForLevel).toBe(pmdXpForLevel);
    });

    it('xpForLevel is unchanged for every level, 0 through past the cap', () => {
        expect(mismatches(range(0, MAX_LEVEL + 20).map(l => [l] as [number]), xpForLevel, legacyXpForLevel)).toEqual(
            [],
        );
    });

    it('levelForXp is unchanged around every level boundary, and caps at MAX_LEVEL', () => {
        const xps = [-1, 0];
        for (const level of range(1, MAX_LEVEL + 20)) {
            const floor = legacyXpForLevel(level);
            xps.push(floor - 1, floor, floor + 1);
        }
        expect(mismatches(xps.map(x => [x] as [number]), levelForXp, legacyLevelForXp)).toEqual([]);
        expect(levelForXp(xpForLevel(MAX_LEVEL + 5))).toBe(MAX_LEVEL);
    });
});

// ── the ramps ───────────────────────────────────────────────────────────────

describe('level ramps before/after', () => {
    it('dungeonLevel is unchanged for every dungeon and past the end of the quest', () => {
        const indices = range(1, DUNGEON_REGISTRY.length + 40).map(i => [i] as [number]);
        expect(mismatches(indices, dungeonLevel, legacyDungeonLevel)).toEqual([]);
    });

    it('enemyLevelForFloor is unchanged on every floor of every registry dungeon', () => {
        const inputs: [number, number, number][] = [];
        for (const index of range(1, DUNGEON_REGISTRY.length)) {
            const floors = floorsForDungeon(index);
            for (const floor of range(0, floors + 1)) inputs.push([dungeonLevel(index), floor, floors]);
        }
        expect(mismatches(inputs, (dl, f, n) => enemyLevelForFloor(dl, f, n), legacyEnemyLevelForFloor)).toEqual([]);
    });

    it('enemyLevelForFloor is unchanged for every level, floor count and floor — into the cap', () => {
        const inputs: [number, number, number][] = [];
        for (const dl of range(0, MAX_LEVEL + 10)) {
            for (const floors of range(0, 100)) {
                for (const floor of range(0, floors + 1)) inputs.push([dl, floor, floors]);
            }
        }
        expect(mismatches(inputs, (dl, f, n) => enemyLevelForFloor(dl, f, n), legacyEnemyLevelForFloor)).toEqual([]);
    });

    it('the default floor count is unchanged', () => {
        const inputs = range(0, DEFAULT_RAMP_FLOORS + 1).map(f => [30, f] as [number, number]);
        expect(mismatches(inputs, (dl, f) => enemyLevelForFloor(dl, f), (dl, f) => legacyEnemyLevelForFloor(dl, f))).toEqual(
            [],
        );
    });

    it('bossLevel is unchanged for every dungeon level, into the cap', () => {
        const dls = range(0, MAX_LEVEL + 10).map(dl => [dl] as [number]);
        expect(mismatches(dls, bossLevel, legacyBossLevel)).toEqual([]);
    });

    it('raidEnemyLevel is unchanged on every raid floor, and either side of the run', () => {
        const floors = range(-2, RAID_FLOORS + 3).map(f => [f] as [number]);
        expect(mismatches(floors, raidEnemyLevel, legacyRaidEnemyLevel)).toEqual([]);
    });

    it('raidBossLevel is unchanged', () => {
        expect(raidBossLevel()).toBe(legacyRaidBossLevel());
    });

    it('the raid ramp is the main-quest ramp with the raid span', () => {
        expect(BALANCE.raidLevelSpan).toBe(8);
        for (const floor of range(1, RAID_FLOORS)) {
            expect(raidEnemyLevel(floor)).toBe(
                enemyLevelForFloor(RAID_DUNGEON_LEVEL, floor, RAID_FLOORS, BALANCE.raidLevelSpan),
            );
        }
    });

    it('the pit ramps are unchanged on every floor down to the cap and past it', () => {
        const floors = range(0, 300).map(f => [f] as [number]);
        expect(mismatches(floors, pitEnemyLevel, legacyPitEnemyLevel)).toEqual([]);
        expect(mismatches(floors, pitDungeonLevel, legacyPitDungeonLevel)).toEqual([]);
    });

    it("the wiki's floor-level top, read from the ramp, is unchanged for every dungeon", () => {
        const now = (index: number): number => {
            const floors = floorsForDungeon(index);
            return enemyLevelForFloor(dungeonLevel(index), floors, floors);
        };
        const before = (index: number): number => legacyWikiTop(dungeonLevel(index));
        const indices = range(1, DUNGEON_REGISTRY.length).map(i => [i] as [number]);
        expect(mismatches(indices, now, before)).toEqual([]);
    });
});
