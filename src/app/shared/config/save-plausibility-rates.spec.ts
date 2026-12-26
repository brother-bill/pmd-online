import { describe, expect, it } from 'vitest';
import {
    BOARD_REWARD_TUNING,
    SAVE_PLAUSIBILITY_RATES,
    rollBoardReward,
    rollTargetFloor,
    type BoardDifficulty,
} from '@singularity/pmd-contracts';
import { BALANCE, BOARD } from './balance.config';
import { BURIED_LOOT_TABLE } from './buried-loot.config';
import {
    DUNGEON_REGISTRY,
    dungeonBossLevel,
    dungeonExpLadderScale,
    dungeonLevel,
    enemyLevelForFloor,
    type DungeonDef,
} from './dungeon-registry';
import { POKE_MONEY_ITEM_ID } from './item-registry';
import { pitDungeonLevel } from './pit-config';
import { RANK_TIERS } from './rank.config';
import { RAID_DUNGEON_LEVEL, RAID_FLOORS, RAID_SCHEDULE, raidBossLevel, raidDungeonDef } from './raid-config';
import { MAX_PARTY_SLOT } from '../../core/services/save/party-slots';
import { bossStoryRewardMoney } from '../../features/dungeon/lib/boss-story-reward';
import { floorGenerationProfile, monsterHouseChances } from '../../features/dungeon/lib/dungeon-generator/floor-generation-profile';
import { moneyPileCenter } from '../../features/dungeon/lib/money-curve';
import { EXCLUSIVE_ITEM_DEFS } from './exclusive-items/exclusive-item-defs';
import { iqXpMultiplier } from '../../features/dungeon/lib/turn-system/iq-skills';
import type { DungeonEntity } from '../../features/dungeon/lib/turn-system/entity-types';
import { clearMoney } from '../../features/dungeon/scenes/expedition-settlement';
import { buriedItemCount, floorItemCount, monsterHouseChance } from '../../features/wiki/lib/floor-generation';
import { cafeMealXpMultiplier } from '../lib/cafe-meal/cafe-meal';
import { GenerationConstants } from '../lib/floor-generator/settings';
import { DERIVED_BASE_EXP, EOS_BASE_EXP } from '../lib/xp-engine/eos-exp.generated';
import { eosExpToGame, eosKillExp, levelForXp, mainSeriesExp, xpForLevel } from '../lib/xp-engine/xp-engine';
import { MAX_LEVEL } from '../types/pokemon';

/**
 * `SAVE_PLAUSIBILITY_RATES` (pmd-contracts, save-plausibility.ts) bounds how
 * fast Poké, the Persian Bank and the roster's EXP may grow between a
 * verified base and an unsigned save. Those bounds are built from COPIES of
 * this app's numbers (the library cannot import `BALANCE`), so this spec is
 * the other half: it derives the same ceilings from the live config and the
 * game's own reward functions, and fails the day a retune here lets honest
 * play earn faster than the contracts allow (a flag on an honest save).
 *
 * Every figure below is read from the code that pays it, with one exception
 * no config can supply: how fast a player clears a floor. That is the
 * owner's ruling (2026-12-12, quoted at `PACE_MULTIPLE` in
 * save-plausibility.ts): a floor can clear in 30 seconds or less, so 30 s a
 * floor sustained is the honest ceiling. The contracts round it loose to
 * 25 s; this spec holds them to the ruling itself, not to their rounding.
 */
const OWNER_SECONDS_PER_FLOOR = 30;
const FLOORS_PER_HOUR = 3600 / OWNER_SECONDS_PER_FLOOR;

// ── money ───────────────────────────────────────────────────────────────────

/** `DungeonStateManager.rollMoneyAmount` at its top draw: the center × (1 + variance), rounded. */
function topPile(dungeonLevel: number, floor: number): number {
    const center = moneyPileCenter(dungeonLevel, floor);
    return Math.max(BALANCE.moneyPileMin, Math.round(center * (1 + BALANCE.moneyPileVariance)));
}

/** Share of buried items that are Poké (`pickBuriedLoot` over `BURIED_LOOT_TABLE`). */
function buriedMoneyShare(): number {
    const total = BURIED_LOOT_TABLE.reduce((sum, row) => sum + row.weight, 0);
    const money = BURIED_LOOT_TABLE.filter(row => row.itemId === POKE_MONEY_ITEM_ID).reduce((sum, row) => sum + row.weight, 0);
    return money / total;
}

/** Poké piles one floor can be expected to hold, by where they lie. */
interface FloorPiles {
    /** On the ground and in a Monster House: picked up on the way to the stairs. */
    readonly ground: number;
    /** In the walls: dug out by a wall-phaser or an Absolute Mover (`pickUpBuriedItem`). */
    readonly buried: number;
}

/**
 * Poké piles one floor can be expected to hold, at the generator's MOST item
 * tiles: the ground's top count (`floorItemCount`) and a Monster House's
 * item tiles at the floor's house chance, the dungeon's likeliest floor's (at most
 * `max_number_monster_house_item_spawns`, half of them items rather than
 * traps), each tile a pile at `moneyPileChance`; and the walls' top buried
 * count (`buriedItemCount`) at the buried table's Poké share. The pile
 * chance is a per-tile probability, so this is the expected pile count of
 * the richest floor the generator builds; over an hour's worth of floors
 * that is what the hour pays.
 */
function pilesPerFloor(dungeonLevelOrUndefined: number, profileId?: string, dungeon?: DungeonDef): FloorPiles {
    const props = floorGenerationProfile(dungeonLevelOrUndefined, profileId, dungeon).floor;
    // `monster_house_chance` is a percent (dungeon-mystery's `GenerateMonsterHouse`).
    const houseChance = profileId === undefined && dungeon ? Math.max(monsterHouseChance(props), ...monsterHouseChances(dungeon)) : monsterHouseChance(props);
    const houseItemTiles = (houseChance / 100) * new GenerationConstants().max_number_monster_house_item_spawns * 0.5;
    return {
        ground: (floorItemCount(props).max + houseItemTiles) * BALANCE.moneyPileChance,
        buried: buriedItemCount(props).max * buriedMoneyShare(),
    };
}

interface MoneyRow {
    readonly what: string;
    /** Poké one floor of this run pays: its ground piles and its share of the clear. */
    readonly perFloor: number;
    /** Poké one floor of this run hides in its walls, on top of `perFloor`. */
    readonly buriedPerFloor: number;
}

/** A run's row: every pile at its top roll on `pileFloor`, the clear spread over its floors and its boss floor. */
function moneyRow(what: string, piles: FloorPiles, pile: number, clear: number, floorsWithBoss: number): MoneyRow {
    return { what, perFloor: piles.ground * pile + clear / floorsWithBoss, buriedPerFloor: piles.buried * pile };
}

/**
 * Every way a run pays Poké by the floor, at the run's best: each pile at
 * its top roll on the run's DEEPEST floor, and the clear (`clearMoney`, paid
 * on every clear, plus the boss's story reward `bossStoryRewardMoney`, which
 * pays once per save but is counted on every clear here) spread over the
 * run's floors and its boss floor. A shorter dungeon at the same level pays
 * its clear more often, which is why this walks the registry rather than
 * assuming a run length.
 */
function moneyRows(): MoneyRow[] {
    const rows: MoneyRow[] = DUNGEON_REGISTRY.map(def => {
        const dl = dungeonLevel(def.index);
        const clear = clearMoney(dl) + bossStoryRewardMoney(dl);
        return moneyRow(def.id, pilesPerFloor(dl, undefined, def), topPile(dl, def.floors), clear, def.floors + 1);
    });
    // The weekly raid: its own level and depth, clear money on every clear
    // (a raid pays no first-clear rewards, so no story reward).
    for (const week of RAID_SCHEDULE) {
        const def = raidDungeonDef(week);
        if (!def) continue;
        rows.push(moneyRow(
            `raid ${week.boss}`,
            pilesPerFloor(RAID_DUNGEON_LEVEL, undefined, def),
            topPile(RAID_DUNGEON_LEVEL, RAID_FLOORS),
            clearMoney(RAID_DUNGEON_LEVEL),
            RAID_FLOORS + 1,
        ));
    }
    // The Pit: no end, so no clear; its piles read floor 1 at its climbing
    // level (`setMoneyLevel`), at most MAX_LEVEL.
    const pitTop = pitDungeonLevel(Number.MAX_SAFE_INTEGER);
    rows.push(moneyRow('the-pit', pilesPerFloor(pitTop, 'the-pit'), topPile(pitTop, 1), 0, 1));
    return rows;
}

/**
 * The best Poké an hour of dungeons pays at the owner's floor pace, and
 * which run pays it. `withBuried` adds each floor's buried piles as if the
 * walls were dug out inside the same 30 seconds (see the known gap below).
 */
function honestMoneyPerHour(withBuried = false): { perHour: number; what: string } {
    const perFloor = (row: MoneyRow) => row.perFloor + (withBuried ? row.buriedPerFloor : 0);
    const best = moneyRows().reduce((a, b) => (perFloor(b) > perFloor(a) ? b : a));
    return { perHour: perFloor(best) * FLOORS_PER_HOUR, what: best.what };
}

/**
 * The best notice the daily board can post, in Poké and in rank points:
 * every star rating at its deepest target floor (`rollTargetFloor` at the
 * top of its draw) and every jitter step, through `rollBoardReward` itself.
 */
function bestNotice(): { money: number; rp: number } {
    const deepest = rollTargetFloor(1 - Number.EPSILON, 'rescue');
    const steps = BOARD_REWARD_TUNING.jitterSteps.length;
    const best = { money: 0, rp: 0 };
    for (const difficulty of [1, 2, 3, 4, 5] as BoardDifficulty[]) {
        for (let step = 0; step < steps; step++) {
            // The first draw picks the jitter; the rest are the item's.
            const reward = rollBoardReward(() => (step + 0.5) / steps, difficulty, deepest);
            best.money = Math.max(best.money, reward.money);
            best.rp = Math.max(best.rp, reward.rp);
        }
    }
    return best;
}

/** A full board turned in at one sitting: `BOARD.maxAcceptedMissions` of the best notice. */
function fullBoard(): { money: number; rp: number } {
    const notice = bestNotice();
    return { money: BOARD.maxAcceptedMissions * notice.money, rp: BOARD.maxAcceptedMissions * notice.rp };
}

/**
 * The most rank-up money (`RankTier.rewardMoney`, paid into the wallet by
 * `SaveService.awardRp`) `rp` rank points can cross into at once: the
 * richest run of consecutive tiers whose thresholds fit inside `rp`, from a
 * total one point under the first of them.
 */
function bestRankUpMoney(rp: number): number {
    let best = 0;
    for (let first = 1; first < RANK_TIERS.length; first++) {
        let paid = 0;
        for (let last = first; last < RANK_TIERS.length; last++) {
            if (RANK_TIERS[last].rpNeeded - RANK_TIERS[first].rpNeeded + 1 > rp) break;
            paid += RANK_TIERS[last].rewardMoney;
            best = Math.max(best, paid);
        }
    }
    return best;
}

// ── EXP ─────────────────────────────────────────────────────────────────────

/** Bodies an award pays: the leader and every party slot (`MAX_PARTY_SLOT`, the save's own cap). */
const TEAM_SIZE = MAX_PARTY_SLOT + 1;

/** The most base EXP any species pays (`baseExpOf` reads only these two tables). */
const MAX_BASE_EXP = Math.max(...Object.values(EOS_BASE_EXP), ...Object.values(DERIVED_BASE_EXP));

/**
 * The largest multiplier on a member's award: Exp. Elite (`iqXpMultiplier`)
 * or a bright café meal, whichever is larger (`cafeMealXpMultiplier`), with
 * an `xpScale` exclusive item's share on top (doc 88 §8 EX-6g).
 * `regularOnlyExpScale` and a split `multiplayerXpShare` only ever shrink it.
 */
function maxXpMultiplier(): number {
    const eliteHolder = { stats: { iqSkills: ['Exp. Elite'] } } as unknown as DungeonEntity;
    const bagShare = Math.max(...EXCLUSIVE_ITEM_DEFS.map(({ exclusive: { effect } }) => (effect.kind === 'xpScale' ? BALANCE.exclusiveItems.expBoost : 0)));
    return cafeMealXpMultiplier(iqXpMultiplier(eliteHolder), 'bright') + bagShare;
}

/**
 * dungeon.scene.ts `spawnOutlaw`: an outlaw stands this many levels above
 * its floor (doc 05 §1). A literal there, so a literal here.
 */
const OUTLAW_LEVEL_BONUS = 3;

interface KillRow {
    readonly what: string;
    /** The run's share of EoS's award, undefined for the formula (`DungeonRunService.expLadderScale`). */
    readonly share: number | undefined;
    /** The highest level a foe on the run stands at. */
    readonly level: number;
}

/**
 * Every run that pays EXP, by the award it pays and its highest foe:
 * a registry dungeon by `dungeonExpLadderScale` (its jobs and rescues too),
 * its foes up to the top of its floor ramp plus an outlaw's bonus, or its
 * boss. The tutorial pays its own share at its authored yield level; the
 * raid, up to its boss, and a descent, taken at MAX_LEVEL, pay the main
 * games' formula. The Pit and a seeded run write no progression back
 * (`persistLeader`), so they pay no EXP at all.
 */
function killRows(): KillRow[] {
    const rows: KillRow[] = DUNGEON_REGISTRY.map(def => {
        const dl = dungeonLevel(def.index);
        const floorTop = enemyLevelForFloor(dl, def.floors, def.floors) + OUTLAW_LEVEL_BONUS;
        return {
            what: def.id,
            share: dungeonExpLadderScale(def),
            level: Math.min(MAX_LEVEL, Math.max(floorTop, dungeonBossLevel(def))),
        };
    });
    rows.push({ what: 'tutorial', share: BALANCE.eosExpLadderScale, level: BALANCE.tutorialExperienceLevel });
    rows.push({ what: 'raid', share: undefined, level: raidBossLevel() });
    rows.push({ what: 'story descent', share: undefined, level: MAX_LEVEL });
    return rows;
}

/** The best foe of each award: every award grows with the foe's level. */
const KILL_ROWS: readonly KillRow[] = [
    ...new Map([...killRows()].sort((a, b) => a.level - b.level).map(row => [row.share, row])).values(),
];

/**
 * The most game EXP one kill can pay a member holding `xp`: the best run's
 * award for the highest-base species at that run's highest level, times the
 * largest multiplier.
 */
function honestKillXp(xp: number): number {
    const awards = KILL_ROWS.map(({ level, share }) =>
        share === undefined
            ? mainSeriesExp(MAX_BASE_EXP, level, levelForXp(xp))
            : eosExpToGame(xp, eosKillExp(MAX_BASE_EXP, level) * share));
    return Math.max(...awards) * maxXpMultiplier();
}

/**
 * What a member that starts at `level` has gained after each of an hour's
 * knockouts, every one the best there is for the level it stands at by then.
 * The main games' formula pays a low level the most, and a member that earns
 * it is not at a low level for the next one, so an hour is walked and never
 * priced at its first knockout.
 */
function honestHour(level: number): number[] {
    const start = xpForLevel(level);
    const gained: number[] = [];
    let xp = start;
    for (let kill = 0; kill < FLOORS_PER_HOUR * killsPerFloor(); kill++) {
        xp += honestKillXp(xp);
        gained.push(xp - start);
    }
    return gained;
}

/**
 * The most foes one floor can put in front of the team, the same count the
 * contracts take (`killsPerFloor` there), from the live numbers: a full
 * arrival (`maxEnemiesPerFloor`), a reinforcement every
 * `reinforcementIntervalTurns` until the wind at `floorTurnLimit`, a Monster
 * House's wave and one Summon Trap's every use.
 */
function killsPerFloor(): number {
    const reinforcements = Math.floor((BALANCE.floorTurnLimit - 1) / BALANCE.reinforcementIntervalTurns);
    return BALANCE.maxEnemiesPerFloor + reinforcements + BALANCE.monsterHouseWaveSize
        + BALANCE.trapSummonMax * BALANCE.trapSummonUses;
}

/** EXP for the top `levels` levels of the curve, where a level costs the most. */
function topOfCurveXp(levels: number): number {
    return xpForLevel(MAX_LEVEL) - xpForLevel(MAX_LEVEL - levels);
}

// ── the spec ────────────────────────────────────────────────────────────────

describe('SAVE_PLAUSIBILITY_RATES against what balance.config pays', () => {
    it('allows at least the best Poké an hour of dungeons can pay', () => {
        const honest = honestMoneyPerHour();
        expect(honest.perHour, `best run: ${honest.what}`).toBeGreaterThan(0);
        expect(SAVE_PLAUSIBILITY_RATES.money.perHour, `best run: ${honest.what}`).toBeGreaterThanOrEqual(honest.perHour);
    });

    it("allows the bank at least money's hourly rate (a deposit moves earned Poké there)", () => {
        expect(SAVE_PLAUSIBILITY_RATES.bank.perHour).toBeGreaterThanOrEqual(honestMoneyPerHour().perHour);
    });

    it('allows a full board turned in at once, in money and in the bank', () => {
        expect(SAVE_PLAUSIBILITY_RATES.money.burst).toBeGreaterThanOrEqual(fullBoard().money);
        expect(SAVE_PLAUSIBILITY_RATES.bank.burst).toBeGreaterThanOrEqual(fullBoard().money);
    });

    it.each([1, 10, 25, 50, 75, 99])('allows at least the most EXP an hour of floors, or any part of one, can pay a team from Lv %i', level => {
        const { perHour, burst } = SAVE_PLAUSIBILITY_RATES.xp;
        const gained = honestHour(level);
        expect(gained[0]).toBeGreaterThan(0);
        expect(perHour).toBeGreaterThanOrEqual(TEAM_SIZE * gained[gained.length - 1]);
        const over = gained.findIndex((sum, kill) => TEAM_SIZE * sum > burst + (perHour * (kill + 1)) / gained.length);
        expect(over, 'the first knockout past the bound').toBe(-1);
    });

    it('allows a Golden Seed for every member at the top of the curve at once', () => {
        expect(SAVE_PLAUSIBILITY_RATES.xp.burst).toBeGreaterThanOrEqual(TEAM_SIZE * topOfCurveXp(BALANCE.goldenSeedLevels));
    });

    it('reads every run the registry holds, so a new dungeon is priced the day it lands', () => {
        // A guard on the walk itself: a registry the rows silently skipped
        // would price nothing and pass every bound above.
        expect(moneyRows().length).toBeGreaterThanOrEqual(DUNGEON_REGISTRY.length + 1);
        expect(killRows().length).toBeGreaterThanOrEqual(DUNGEON_REGISTRY.length);
        for (const row of moneyRows()) {
            expect(Number.isFinite(row.perFloor + row.buriedPerFloor), row.what).toBe(true);
        }
        for (const row of killRows()) expect(row.level, row.what).toBeGreaterThan(0);
    });

    // Turning in a full board can cross a rank tier, and `awardRp` pays
    // the tier's `rewardMoney` into the wallet in the same write. The
    // contracts' money burst covers both.
    it('allows a full board turned in at once together with the rank-up it can cross', () => {
        const board = fullBoard();
        expect(SAVE_PLAUSIBILITY_RATES.money.burst).toBeGreaterThanOrEqual(board.money + bestRankUpMoney(board.rp));
    });

    /**
     * KNOWN GAPS: honest play the contracts' bounds do not cover yet. Each is
     * `it.fails`, the e2e suite's `knownGap`: it passes while the gap is
     * open and goes red the day pmd-contracts covers it, which is the
     * reminder to turn it into a plain `it`. They need a pmd-shared change,
     * which this repository cannot make. If the contracts close one another
     * way (an allowance read off the rank points the file crossed, say),
     * rewrite its test against that way rather than leave it expected to fail.
     */
    describe('known gaps (pmd-contracts too tight)', () => {
        // Buried piles (`buryItems`) are dug out by a wall-phasing leader or
        // ally or an Absolute Mover, and the Buried Relics bury 12 and 15 a
        // floor (`buried(...)` in dungeon-registry.ts). The contracts count
        // ground piles only. Whether a dug-out floor still clears at the
        // owner's 30 seconds is a question no config answers; counted at
        // that pace, an hour pays this.
        it.fails('allows the Poké an hour pays with every floor\'s buried piles dug out', () => {
            const honest = honestMoneyPerHour(true);
            expect(SAVE_PLAUSIBILITY_RATES.money.perHour, `best run: ${honest.what}`).toBeGreaterThanOrEqual(honest.perHour);
        });
    });
});
