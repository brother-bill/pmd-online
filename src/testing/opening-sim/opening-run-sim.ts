/**
 * The opening-dungeon estimator (owner 2026-12-02, launch-day feedback:
 * "make the first dungeon slightly easier, but not too much"). It plays
 * whole runs of a registry dungeon headless and counts clears and deaths per
 * floor, for a new save's team, solo or as a party of leaders.
 *
 * Like the Colosseum's sim it is not `TurnEngine` (that engine is bound to
 * Phaser and an ngrx store). It is a small synchronous loop over the SHIPPED
 * combat parts: `CombatResolver` (with the enemy tuning layer, because the
 * board is NOT `neutralSides`), `EnemyAI` for every body on both sides,
 * `StatusEngine`, `PPTracker`, `EntityGrid`, `createEntityStats`,
 * `getDefaultMoveset` (the team, the boss) and `getWildMoveset` (a floor's
 * wild Pokémon, EoS's roll on its own stream off the floor seed, as
 * `EnemySpawner` rolls it), the spawn tables, `enemyLevelFor`, `xpYield` and
 * `levelForXp`. What it models on top, and how:
 *
 * - A floor is `MET_PER_FLOOR` of its `BALANCE.maxEnemiesPerFloor` enemies,
 *   drawn from the floor's pool at the floor's level, met one encounter at a
 *   time in an open room (`ROOM`), a share of them two at once
 *   (`PAIR_CHANCE`). An enemy steps
 *   into view `ENCOUNTER_GAP` tiles off, so a ranged kit gets its free shots
 *   as it does on a real floor.
 * - Before each encounter the team walks `WALK_TURNS` turns, healing at the
 *   engine's own rate (`naturalRegenPerTurn`, a storm's part in it included).
 *   HP, PP and levels carry from floor to floor and into the boss.
 * - The leader is played by the same AI as everyone else, plus the player's
 *   two item habits: an Oran Berry (or Sitrus) eaten at `EAT_AT` of max HP,
 *   and a Reviver Seed in the bag getting the leader back up (the engine's
 *   leader-only intercept). A fallen partner is out for the run; in a party
 *   a fallen leader is down for the floor and the run ends when every leader
 *   is (doc 10 §1: a party run is leader-only, no partners).
 * - Floor loot is `getFloorItemDensity(dl)` draws a floor, each in
 *   `rollFloorItem`'s steps (generator v16, v19): a Poké pile at
 *   `BALANCE.moneyPileChance`, else a treasure row at
 *   `BALANCE.floorLoot.treasureShare`, else (on a namesake floor with
 *   lookalikes) a lookalike at `lookalikeShare`, else one draw of the
 *   floor's `floorLootPool` (the dungeon's theme and band, its signature
 *   rows on their floors). Only healing berries and seeds go in the bag,
 *   the rest changes no fight here; every find's belly and the Golden and
 *   Joy Seeds are counted (`SimRun.loot`, `rollRunLoot` for the loot
 *   alone).
 * - XP is the engine's payout: EoS's award at an opening dungeon's share
 *   (`dungeonExpLadderScale`), the main games' formula in any other, the
 *   whole of it to every standing member,
 *   leaders and partners alike. A level-up rebuilds
 *   the stats at the new level and relearns the level's default moveset.
 *
 * It estimates, it does not replay: no corridors, traps, belly, statuses
 * between fights, or a player who runs from a bad matchup. So it is read as
 * a comparison between curves and teams, not as a promise of a clear rate.
 */
import { mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE, getFloorItemDensity, isMeleeRange } from '../../app/shared/config/balance.config';
import {
    bossFixedKit,
    dungeonBossLevel,
    clampSpawnLevel,
    dungeonEnemyLevel,
    dungeonExpLadderScale,
    dungeonLevel,
    getDungeonById,
    weatherPoolFor,
    type DungeonDef,
    type SpawnEntry,
} from '../../app/shared/config/dungeon-registry';
import {
    TREASURE_SUBPOOL,
    floorItemBelly,
    floorLootKey,
    floorLootPool,
    lookalikeShare,
    pickLookalike,
} from '../../app/shared/lib/items/floor-loot-pool';
import { bossHpMultiplier } from '../../app/features/multiplayer/lib/run-entrants';
import { DUNGEON_SPAWN_TABLES } from '../../app/features/dungeon/config/dungeon-spawn-tables.generated';
import { CombatResolver } from '../../app/features/dungeon/lib/turn-system/combat-resolver';
import { EnemyAI } from '../../app/features/dungeon/lib/turn-system/enemy-ai';
import { NATURAL_REGEN, naturalRegenPerTurn, takeWholeHp, type NaturalRegenRule } from '../../app/features/dungeon/lib/turn-system/natural-regen';
import { chipImmune } from '../../app/features/dungeon/lib/turn-system/weather-chip';
import { isDamagingWeather } from '../../app/features/dungeon/lib/turn-system/weather-rules';
import { EntityGrid } from '../../app/features/dungeon/lib/turn-system/entity-grid';
import { dropCharge, takeChargedRelease } from '../../app/features/dungeon/lib/turn-system/held-aim';
import { applyPermanentBoosts, createEntityStats, getDefaultMoveset, getWildMoveset } from '../../app/features/dungeon/lib/turn-system/entity-stats-factory';
import { wildMovesetRng } from '../../app/features/dungeon/lib/wild-moveset';
import type { DungeonEntity, EntityAction, TurnEngineContext } from '../../app/features/dungeon/lib/turn-system/entity-types';
import { PPTracker } from '../../app/features/dungeon/lib/turn-system/pp-tracker';
import { StatusEngine, layWildSleep, sleepsUntilRoused } from '../../app/features/dungeon/lib/turn-system/status-engine';
import { drawsWildSleep, floorWildSleepPercent } from '../../app/features/dungeon/lib/wild-sleep';
import { DEFAULT_PMD_STAT_STAGES, getPMDMove, pmdGenerations } from '../../app/shared/lib/pokemon-data';
import { calcPMDTypeEffectiveness } from '../../app/shared/lib/pokemon-data/pmd-type-effectiveness';
import { levelForXp, xpForLevel, xpYield } from '../../app/shared/lib/xp-engine/xp-engine';
import { chebyshev } from '../../app/shared/lib/grid/grid-util';
import { PERMANENT_STATS, boostLimit, type PermanentBoosts } from '../../app/shared/lib/permanent-boosts/boost-limits';
import { floorSeedFrom, mixSeed, withGameplayRng } from '../../app/shared/lib/util/rng';
import type { Direction8, GridPosition } from '../../app/shared/types/grid';
import type { StatusType } from '../../app/shared/types/status';

/** The open room every encounter is fought in, in tiles. */
const ROOM = { w: 9, h: 7 } as const;
/** How far off an enemy steps into view. */
const ENCOUNTER_GAP = 4;
/**
 * The two free numbers of the model, calibrated (2026-12-02) so that a solo
 * team that played the tutorial clears Tiny Woods about as often as the
 * owner's "two tries on average" says, ~55-60% a run. Enemies met on a regular
 * floor before the stairs (a 3-floor dungeon's floors are small and a player
 * heads for the stairs), and the share of encounters that are two at once.
 */
const MET_PER_FLOOR = 2;
const PAIR_CHANCE = 0.15;
/** Turns walked between encounters (regen time). */
const WALK_TURNS = 30;
/** A careful player rests (waits in place) when the leader is under this share of max HP… */
const REST_BELOW = 0.5;
/** …until it is back to this share, or the floor's rest budget is spent. */
const REST_TO = 0.8;
const REST_BUDGET = 300;
/** An encounter that runs this long ends with the enemy wandering off. */
const ENCOUNTER_TURN_LIMIT = 80;
/** The leader eats a healing berry at this share of max HP. */
const EAT_AT = 0.35;
/** Items the bag keeps track of; every other floor find changes no fight here. */
const HEALS: Readonly<Record<string, number>> = { oran_berry: 100, sitrus_berry: 200 };
const SEEDS = new Set(['reviver_seed', 'max_reviver_seed']);
/** How far each straight-line range reaches, for the player's pick (area ranges reach the adjacent ring). */
const REACH: Partial<Record<string, number>> = { 'front-1': 1, 'front-1-wide': 1, 'front-2': 2, 'front-area': 2, 'front-10': 10, 'front-10-piercing': 10, 'front-endlessly': 10, 'around-1': 1, 'around-2': 2, room: 10 };
/** A stream of its own for the floors' weather, so a floor's foes are the same with and without. */
const WEATHER_SALT = 0x5c1e5;
const GEN = pmdGenerations.get(9);
const DIRS: Readonly<Record<Direction8, readonly [number, number]>> = {
    up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0],
    'up-left': [-1, -1], 'up-right': [1, -1], 'down-left': [-1, 1], 'down-right': [1, 1],
};

/** One player's team at the door. */
export interface SimPlayer {
    starter: string;
    /** The partner, solo only (a party run fields leaders alone). */
    partner?: string;
    /** Starting total XP per body; absent is the floor of the level. */
    starterXp?: number;
    partnerXp?: number;
    level: number;
    partnerLevel?: number;
    /** Every permanent boost its Pokémon can take, leader and partner alike (`sim:boosts`). */
    boosted?: boolean;
    /** Bag at the door, by item id. */
    bag?: Readonly<Record<string, number>>;
}

export interface SimOptions {
    dungeonId: string;
    seed: number;
    players: readonly SimPlayer[];
    /** Use berries and seeds at all (false: a player who never opens the bag). */
    useItems?: boolean;
    /** Floor level override (`null` keeps the shipped one), for a what-if curve. */
    floorLevel?: (def: DungeonDef, floor: number) => number;
    /** Enemies the team meets on a regular floor before the stairs (default `MET_PER_FLOOR`). */
    met?: number;
    /** Share of encounters that are two enemies at once (default `PAIR_CHANCE`). */
    pairChance?: number;
    /** Every strike and faint, for a probe. */
    trace?: (line: string) => void;
    /**
     * Every attack turn taken, either side, for a tally (`pnpm sim:wild-moves`):
     * the move's name, `null` for the typeless regular attack, `'Struggle'`
     * for a body with no PP left. A charged move's release counts as a turn of
     * its own. `floor` is the floor it was fought on (floors + 1 is the boss
     * floor). Absent changes nothing.
     */
    onAttack?: (attacker: DungeonEntity, move: string | null, floor: number) => void;
    /**
     * How wild Pokémon pick their moves. `'eos'` (default) is the shipped rule:
     * Explorers of Sky's moveset roll and move draw (docs/audit/wild-move-variance.md
     * §7). `'level-kit'` is the rule before it, the reference the retune's
     * target is measured against (§8): every spawn knows its last four
     * level-up moves, and the tuned picker (`enemyMovePicker: 'tuned'`)
     * chooses among them.
     */
    wildRule?: 'eos' | 'level-kit';
    /**
     * A what-if for a lone boss's HP: this scale on `bossHpMultiplier` in
     * place of the dungeon's `BALANCE.openingBossHpScale` row. Absent is the
     * shipped value.
     */
    bossHpScale?: number;
    /**
     * A what-if for the guardian's kit, in place of its registry row's
     * `BossDef.kit`: `'level'` (its level-up kit) or a move list. Absent is
     * the shipped row.
     */
    bossKit?: 'level' | readonly string[];
    /**
     * The percent chance that a floor's wild Pokémon is asleep when the team
     * meets it, by dungeon level (`wild-sleep.ts`). Absent is this build's
     * own (`floorWildSleepPercent`). The team always goes for a sleeper, so
     * the rows read as the most sleepers can give a team that fights them.
     */
    sleepPercent?: (dungeonLevel: number) => number;
    /** A what-if for how the team heals as it walks. Absent is the shipped rule outside the Pit (`NATURAL_REGEN`). */
    regen?: NaturalRegenRule;
    /** Rolls each floor's weather as the scene does (its chip while the team walks, its part in every strike). Absent: clear skies. */
    floorWeather?: boolean;
}

export interface SimRun {
    cleared: boolean;
    /** The floor the run ended on (floors + 1 is the boss floor), or null on a clear. */
    diedOn: number | null;
    /** Leader faints across the run (a seed that got one back up counts). */
    leaderFaints: number;
    seedsUsed: number;
    berriesUsed: number;
    /** Each leader's level when the run ended. */
    endLevels: number[];
    /** What the floors' loot rolls found, whether or not the team kept it. */
    loot: SimLoot;
    /** Wild Pokémon met on the regular floors, and how many of them were asleep. */
    met: number;
    metAsleep: number;
}

/** A run's floor loot, counted (the boss floor's included, as the sim rolls one there). */
export interface SimLoot {
    /** Floors that rolled loot. */
    floors: number;
    /** Item tiles rolled (Poké piles included). */
    itemTiles: number;
    /** Belly the finds would restore eaten (`floorItemBelly`: Apples, Grimy Food, Gummis, Nectar). */
    belly: number;
    goldenSeeds: number;
    joySeeds: number;
}

interface Body {
    entity: DungeonEntity;
    side: 'team' | 'wild';
    owner: number;
    leader: boolean;
}

export interface Team {
    bag: Record<string, number>;
    leader: DungeonEntity;
    partner?: DungeonEntity;
    leaderDown: boolean;
}

/** Every permanent boost `species` takes. */
function fullBoosts(species: string): PermanentBoosts {
    return Object.fromEntries(PERMANENT_STATS.map(stat => [stat, boostLimit(species, stat)]));
}

/** A body built the way a roster entry or a floor spawn is. */
export async function makeBody(
    id: string,
    species: string,
    level: number,
    side: 'team' | 'wild',
    leader: boolean,
    xp?: number,
    /** A floor spawn's floor seed: its moves are EoS's roll, as `EnemySpawner`'s are. */
    movesetSeed?: number,
): Promise<DungeonEntity> {
    const stats = createEntityStats(species, level);
    stats.xp = xp ?? xpForLevel(level);
    return {
        id,
        speciesName: species,
        pokemonId: '0000',
        position: { x: 0, y: 0 },
        direction: side === 'team' ? 'right' : 'left',
        stats,
        moves:
            movesetSeed === undefined
                ? await getDefaultMoveset(species, level)
                : await getWildMoveset(species, level, wildMovesetRng(movesetSeed, id)),
        isPlayer: leader && id === 'player',
        isAlly: side === 'team' && id !== 'player',
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

/** Does any damaging move in this kit reach past the adjacent tile? */
export function isRangedKit(moves: readonly string[]): boolean {
    return moves.some(name => {
        try {
            const move = getPMDMove(name);
            return move.category !== 'Status' && (move.basePower ?? 0) > 0 && !isMeleeRange(move.range);
        } catch {
            return false;
        }
    });
}

/** The floor's pool, as `DungeonRunService.buildEnemyPool` filters it. */
export function floorPool(def: DungeonDef, floor: number) {
    return (DUNGEON_SPAWN_TABLES[def.id] ?? []).filter(e => !e.floors || (floor >= e.floors[0] && floor <= e.floors[1]));
}

/** One pool entry's level on a floor whose level is `floorLevel`: its own EoS level, clamped, or the floor's. */
export function spawnLevelFor(def: DungeonDef, entry: { level?: number }, floor: number, floorLevel: number): number {
    return entry.level === undefined ? floorLevel : clampSpawnLevel(entry.level, dungeonLevel(def.index), floor, def.floors);
}

export class OpeningRunSim {
    // `PitRunSim` (`src/testing/pit-sim`) plays the Pit over this class: what
    // it reads or replaces floor by floor is `protected`.
    protected def: DungeonDef;
    protected dl: number;
    protected stream: () => number;
    private readonly status: StatusEngine;
    protected readonly pp = new PPTracker();
    private grid = new EntityGrid();
    private bodies: Body[] = [];
    private claimed: Set<string> | null = null;
    private turn = 0;
    protected floor = 0;
    private spawned = 0;
    protected readonly teams: Team[] = [];
    /** The bodies with every permanent boost they can take. */
    private readonly boosted = new Set<string>();
    private readonly useItems: boolean;
    protected readonly result: SimRun = {
        cleared: false,
        diedOn: null,
        leaderFaints: 0,
        seedsUsed: 0,
        berriesUsed: 0,
        endLevels: [],
        loot: { floors: 0, itemTiles: 0, belly: 0, goldenSeeds: 0, joySeeds: 0 },
        met: 0,
        metAsleep: 0,
    };
    protected sky: string | null = null;
    /** Turns the floor's damaging weather still has. */
    protected skyTurns = 0;
    /** The part of 1 HP each body has healed so far, as the engine keeps it. */
    private readonly owedHp = new WeakMap<DungeonEntity, number>();
    private readonly party: boolean;
    protected readonly context: TurnEngineContext;

    constructor(protected readonly options: SimOptions) {
        const def = getDungeonById(options.dungeonId);
        if (!def) throw new Error(`No dungeon ${options.dungeonId}`);
        this.def = def;
        this.dl = dungeonLevel(def.index);
        this.stream = mulberry32(options.seed | 0);
        this.status = new StatusEngine(() => this.stream());
        this.useItems = options.useItems ?? true;
        this.party = options.players.length > 1;
        this.context = this.buildContext();
    }

    private rand(): number {
        return this.stream();
    }

    protected levelOn(floor: number): number {
        return this.options.floorLevel ? this.options.floorLevel(this.def, floor) : dungeonEnemyLevel(this.def, floor);
    }

    async run(): Promise<SimRun> {
        await this.buildTeams();
        const floors = this.def.floors;
        for (let floor = 1; floor <= floors + 1; floor++) {
            this.floor = floor;
            const boss = floor > floors;
            this.rollLoot();
            this.rollWeather(this.options.seed, floor, this.options.floorWeather === true && !boss);
            this.arriveOnFloor();
            const survived = boss ? this.encounter(await this.bossGroup()) : await this.fightFloor(floor);
            if (!survived) {
                this.result.diedOn = floor;
                return this.finish();
            }
        }
        this.result.cleared = true;
        return this.finish();
    }

    /** What the stairs do to the team itself. */
    protected arriveOnFloor(): void {
        // Stat stages last the floor.
        for (const team of this.teams) for (const e of [team.leader, team.partner]) if (e) e.stats.statStages = { ...DEFAULT_PMD_STAT_STAGES };
        // A party member down on the last floor wakes on this one at 1 HP (doc 10 §5).
        for (const team of this.teams) {
            if (team.leaderDown || team.leader.stats.hp <= 0) {
                team.leaderDown = false;
                team.leader.stats.hp = 1;
            }
        }
    }

    /** Enemies the team meets on a regular floor before the stairs. */
    protected metOn(_floor: number): number {
        return Math.min(BALANCE.maxEnemiesPerFloor, this.options.met ?? MET_PER_FLOOR);
    }

    /** A regular floor, from its first step to its stairs. False when the run is over. */
    protected async fightFloor(floor: number): Promise<boolean> {
        const queue = await this.floorGroups(floor, this.metOn(floor), true);
        let restTurns = 0;
        // The stairs are the last stop: a careful player rests there too.
        for (let i = 0; i <= queue.length; i++) {
            this.walk(WALK_TURNS);
            // Rest up before the next fight, and pay for it: the floor restocks
            // every `BALANCE.reinforcementIntervalTurns` turns, and the newcomer finds the team.
            while (this.weakestLeaderShare() < REST_BELOW && restTurns < REST_BUDGET) {
                this.walk(BALANCE.naturalRegenEveryTurns);
                const before = Math.floor(restTurns / BALANCE.reinforcementIntervalTurns);
                restTurns += BALANCE.naturalRegenEveryTurns;
                if (Math.floor(restTurns / BALANCE.reinforcementIntervalTurns) > before) queue.splice(i, 0, ...(await this.floorGroups(floor, 1)));
                if (this.weakestLeaderShare() >= REST_TO) break;
            }
            const group = queue[i];
            if (!group) break;
            if (!this.encounter(group)) return false;
        }
        return true;
    }

    protected finish(): SimRun {
        this.result.endLevels = this.teams.map(t => t.leader.stats.level);
        return this.result;
    }

    protected async buildTeams(): Promise<void> {
        for (const [i, player] of this.options.players.entries()) {
            const leader = await makeBody(i === 0 ? 'player' : `peer-${i}`, player.starter, player.level, 'team', true, player.starterXp);
            const partner = !this.party && player.partner
                ? await makeBody(`ally-${i}`, player.partner, player.partnerLevel ?? player.level, 'team', false, player.partnerXp)
                : undefined;
            if (player.boosted) {
                for (const member of [leader, partner]) {
                    if (!member) continue;
                    this.boosted.add(member.id);
                    applyPermanentBoosts(member.stats, fullBoosts(member.speciesName), member.speciesName);
                }
            }
            this.teams.push({ bag: { ...(player.bag ?? {}) }, leader, partner, leaderDown: false });
            this.pp.initEntity(leader.id, leader.moves);
            if (partner) this.pp.initEntity(partner.id, partner.moves);
        }
    }

    /**
     * The loot of every floor of a run, boss floor included, and nothing
     * else: no team, no fight. The same draws `run()` takes for loot, so a
     * band's belly and seed supply can be read over many dungeons fast.
     */
    rollRunLoot(): SimLoot {
        for (let floor = 1; floor <= this.def.floors + 1; floor++) {
            this.floor = floor;
            this.rollLoot();
        }
        return this.result.loot;
    }

    protected rollLoot(): void {
        const draws = getFloorItemDensity(this.dl);
        // The boss arena is keyed as the dungeon's last floor.
        const key = floorLootKey({
            themeTags: this.def.themeTags,
            dungeonId: this.def.id,
            dungeonLevel: this.dl,
            floor: Math.min(this.floor, this.def.floors),
        });
        const pool = floorLootPool(key);
        const lookalikes = lookalikeShare(key);
        const loot = this.result.loot;
        loot.floors++;
        for (let i = 0; i < draws; i++) {
            loot.itemTiles++;
            if (this.rand() < BALANCE.moneyPileChance) continue;
            const treasure = this.rand() < BALANCE.floorLoot.treasureShare;
            const lookalike = !treasure && lookalikes > 0 && this.rand() < lookalikes;
            const from = treasure ? TREASURE_SUBPOOL : pool;
            const item = lookalike ? pickLookalike(key, this.rand()) : from[Math.floor(this.rand() * from.length)];
            if (!item) continue;
            loot.belly += floorItemBelly(item);
            if (item === 'golden_seed') loot.goldenSeeds++;
            if (item === 'joy_seed') loot.joySeeds++;
            if (!(item in HEALS) && !SEEDS.has(item)) continue;
            if (this.teams.length === 0) continue;
            // Whoever walks over it: the party's items are each player's own.
            const team = this.teams[Math.floor(this.rand() * this.teams.length)]!;
            this.pickUp(team, item, 1);
        }
    }

    /** `qty` of a find goes in this team's bag. */
    protected pickUp(team: Team, item: string, qty: number): void {
        team.bag[item] = (team.bag[item] ?? 0) + qty;
    }

    private weakestLeaderShare(): number {
        return Math.min(...this.teams.filter(t => t.leader.stats.hp > 0).map(t => t.leader.stats.hp / t.leader.stats.maxHp), 1);
    }

    protected poolOn(floor: number): SpawnEntry[] {
        return floorPool(this.def, floor);
    }

    protected entryLevel(entry: SpawnEntry, floor: number, floorLevel: number): number {
        return spawnLevelFor(this.def, entry, floor, floorLevel);
    }

    /** A floor's wild Pokémon as it is built, before it is met: here it stays as its species and level make it. */
    protected fitWild(_enemy: DungeonEntity, _floor: number): void {}

    /** The sky the fight is under. */
    protected weather(): string | null {
        return this.sky;
    }

    /** The floor's weather as the scene rolls it, or a clear sky. */
    protected rollWeather(seed: number, floor: number, rolls: boolean): void {
        this.sky = null;
        this.skyTurns = 0;
        if (!rolls) return;
        const draw = mulberry32(mixSeed(floorSeedFrom(seed, floor), WEATHER_SALT));
        const pool = weatherPoolFor(this.def);
        if (pool.length > 0 && draw() < BALANCE.floorWeatherChance) this.sky = pool[Math.floor(draw() * pool.length)]!;
        this.skyTurns = isDamagingWeather(this.sky) ? BALANCE.damagingWeatherTurns : 0;
    }

    protected regenRule(): NaturalRegenRule {
        return this.options.regen ?? NATURAL_REGEN;
    }

    /** `opening`: here since the floor began, so some are asleep; a newcomer never is. */
    protected async floorGroups(floor: number, count: number, opening = false): Promise<DungeonEntity[][]> {
        const pool = this.poolOn(floor);
        const level = this.levelOn(floor);
        const enemies: DungeonEntity[] = [];
        for (let i = 0; i < count; i++) {
            const total = pool.reduce((s, e) => s + Math.max(1, e.weight), 0);
            let roll = this.rand() * total;
            const entry = pool.find(e => (roll -= Math.max(1, e.weight)) < 0) ?? pool[pool.length - 1]!;
            const at = this.entryLevel(entry, floor, level);
            const id = `enemy-${floor}-${this.spawned++}`;
            const floorSeed = floorSeedFrom(this.options.seed | 0, floor);
            const enemy = await makeBody(
                id,
                entry.species,
                at,
                'wild',
                false,
                undefined,
                this.options.wildRule === 'level-kit' ? undefined : floorSeed,
            );
            this.fitWild(enemy, floor);
            const percent = (this.options.sleepPercent ?? floorWildSleepPercent)(this.dl);
            this.result.met++;
            if (opening && drawsWildSleep(floorSeed, id, percent) && layWildSleep(enemy)) this.result.metAsleep++;
            enemies.push(enemy);
        }
        const groups: DungeonEntity[][] = [];
        for (let i = 0; i < enemies.length; ) {
            const pair = i + 1 < enemies.length && this.rand() < (this.options.pairChance ?? PAIR_CHANCE);
            groups.push(enemies.slice(i, i + (pair ? 2 : 1)));
            i += pair ? 2 : 1;
        }
        return groups;
    }

    protected async bossGroup(): Promise<DungeonEntity[]> {
        const level = dungeonBossLevel(this.def);
        const count = this.def.boss.count ?? 1;
        const swarm = count > 1;
        const standing = this.teamBodies().length;
        const crowd = { extraMembers: Math.max(0, standing - 1), isSwarm: swarm, isRaid: false };
        const scale = this.options.bossHpScale;
        const mult = scale === undefined || swarm
            ? bossHpMultiplier({ ...crowd, dungeonId: this.def.id })
            : bossHpMultiplier(crowd) * scale;
        // Every boss here fights with its level kit, as the level-kit
        // guardians do in the game, unless its row names a kit (`bossFixedKit`).
        const species = this.def.boss.species;
        const named = bossFixedKit({ species, kit: this.options.bossKit ?? this.def.boss.kit }, species);
        const out: DungeonEntity[] = [];
        for (let i = 0; i < count; i++) {
            const boss = await makeBody(`boss-${i}`, species, level, 'wild', false);
            if (named) boss.moves = [...named];
            boss.isBoss = true;
            boss.stats.maxHp = Math.round(boss.stats.maxHp * mult);
            boss.stats.hp = boss.stats.maxHp;
            out.push(boss);
        }
        return out;
    }

    protected teamBodies(): DungeonEntity[] {
        const out: DungeonEntity[] = [];
        for (const team of this.teams) {
            if (!team.leaderDown && team.leader.stats.hp > 0) out.push(team.leader);
            if (team.partner && team.partner.stats.hp > 0) out.push(team.partner);
        }
        return out;
    }

    /** Fight one group to the end. False when the run is over. */
    protected encounter(wild: DungeonEntity[]): boolean {
        this.grid = new EntityGrid();
        this.bodies = [];
        const team = this.teamBodies();
        this.options.trace?.(`-- ${team.map(e => `${e.speciesName}(${e.stats.level}) ${e.stats.hp}/${e.stats.maxHp}`).join(', ')} vs ${wild.map(e => `${e.speciesName}(${e.stats.level}) ${e.stats.hp}`).join(', ')}`);
        const midY = Math.floor(ROOM.h / 2);
        team.forEach((e, i) => this.place(e, 'team', { x: 1 + Math.floor(i / 2), y: midY - 1 + (i % 2) * 2 }));
        wild.forEach((e, i) => {
            // Past the fourth the room's width is used up: a second row, one tile up
            this.place(e, 'wild', { x: 1 + ENCOUNTER_GAP + (i % 4), y: midY + (i % 2) - (i < 4 ? 0 : 2) });
            this.pp.initEntity(e.id, e.moves);
        });
        for (let t = 0; t < ENCOUNTER_TURN_LIMIT; t++) {
            withGameplayRng(this.stream, () => this.playTurn());
            this.turnEnded();
            if (this.teams.every(tm => tm.leaderDown || tm.leader.stats.hp <= 0)) return false;
            if (this.living('wild').length === 0) break;
        }
        for (const e of wild) this.pp.removeEntity(e.id);
        // Statuses wear off on the walk.
        for (const e of this.teamBodies()) this.status.clearAll(e);
        return true;
    }

    /** The end of one turn of a fight, everybody's. */
    protected turnEnded(): void {}

    /** Does the leader spend this turn on a change of its own (Mega Evolving)? */
    protected changesItself(_leader: DungeonEntity): boolean {
        return false;
    }

    /** What the player weighs a move's power by, besides its type. */
    protected statBehind(_entity: DungeonEntity, _category: string): number {
        return 1;
    }

    private place(entity: DungeonEntity, side: Body['side'], pos: GridPosition): void {
        entity.position = { ...pos };
        const owner = this.teams.findIndex(t => t.leader === entity || t.partner === entity);
        this.bodies.push({ entity, side, owner, leader: this.teams[owner]?.leader === entity });
        this.grid.add(entity);
    }

    protected living(side?: Body['side']): DungeonEntity[] {
        return this.bodies.filter(b => b.entity.stats.hp > 0 && (!side || b.side === side)).map(b => b.entity);
    }

    private playTurn(): void {
        this.turn++;
        // The player phase first (leaders, then the partners), then the wild.
        const order = [...this.bodies.filter(b => b.side === 'team' && b.leader), ...this.bodies.filter(b => b.side === 'team' && !b.leader), ...this.bodies.filter(b => b.side === 'wild')];
        for (const body of order) {
            const entity = body.entity;
            if (entity.stats.hp <= 0 || !this.grid.isIndexed(entity)) continue;
            if (this.living(body.side === 'team' ? 'wild' : 'team').length === 0) return;
            if (body.side === 'wild' && this.staysAsleep(entity)) continue;
            if (!this.status.canAct(entity)) {
                dropCharge(entity);
                continue;
            }
            if (body.leader && (this.changesItself(entity) || this.eat(body))) continue;
            this.claimed = new Set(this.living().filter(e => e !== entity).map(e => `${e.position.x},${e.position.y}`));
            const decided = takeChargedRelease(entity) ?? EnemyAI.decide(entity, this.context, false);
            const action = body.leader && !decided.chargedRelease ? this.playerChoice(entity) ?? decided : decided;
            this.claimed = null;
            this.act(body, action);
        }
        for (const body of this.bodies) {
            if (body.entity.stats.hp <= 0) continue;
            const { damage } = this.status.tick(body.entity, () => undefined, {
                getEntitiesById: id => this.bodies.find(b => b.entity.id === id)?.entity,
                getRoomIndex: () => 0,
            });
            if (damage > 0) body.entity.stats.hp -= damage;
        }
        this.sweep(null);
    }

    /** The engine's rule (`TurnEngine.rouseWildSleepers`): a sleeper wakes hurt or with somebody beside it, and acts at once. */
    private staysAsleep(enemy: DungeonEntity): boolean {
        if (!sleepsUntilRoused(enemy)) return false;
        const near = this.living('team').some(e => chebyshev(e.position, enemy.position) <= 1);
        if (near || enemy.stats.hp < enemy.stats.maxHp) this.status.rouse(enemy);
        return sleepsUntilRoused(enemy);
    }

    private eat(body: Body): boolean {
        if (!this.useItems) return false;
        const team = this.teams[body.owner]!;
        const e = body.entity;
        if (e.stats.hp > e.stats.maxHp * EAT_AT) return false;
        const berry = Object.keys(HEALS).find(id => (team.bag[id] ?? 0) > 0);
        if (!berry) return false;
        team.bag[berry]!--;
        e.stats.hp = Math.min(e.stats.maxHp, e.stats.hp + HEALS[berry]!);
        this.result.berriesUsed++;
        return true;
    }

    /**
     * The player's own pick, where it differs from the ally AI: with a foe in
     * reach, the strongest damaging move that reaches it (base power, STAB and
     * type), never a stat move. Null leaves the turn to the AI (walking up).
     */
    private playerChoice(entity: DungeonEntity): EntityAction | null {
        let best: { score: number; action: EntityAction } | null = null;
        for (const moveName of entity.moves) {
            if (!this.pp.canUseMove(entity.id, moveName)) continue;
            let move;
            try {
                move = getPMDMove(moveName);
            } catch {
                continue;
            }
            if (move.category === 'Status' || !(move.basePower > 0)) continue;
            const reach = REACH[move.range] ?? 0;
            if (reach <= 0) continue;
            for (const [dir, [dx, dy]] of Object.entries(DIRS) as [Direction8, readonly [number, number]][]) {
                for (let step = 1; step <= reach; step++) {
                    const at = this.livingAt({ x: entity.position.x + dx * step, y: entity.position.y + dy * step });
                    if (!at) continue;
                    if (at.isPlayer || at.isAlly) break;
                    const stab = entity.stats.types.includes(move.type) ? 1.5 : 1;
                    const eff = calcPMDTypeEffectiveness(move.type, at.stats.types, GEN);
                    // PMD's 0 is "never misses".
                    const score = move.basePower * stab * eff * (move.accuracy > 0 ? move.accuracy / 100 : 1) * this.statBehind(entity, move.category);
                    if (!best || score > best.score) best = { score, action: { type: 'attack', moveName, direction: dir } };
                    break;
                }
            }
        }
        return best?.action ?? null;
    }

    private act(body: Body, action: EntityAction): void {
        const entity = body.entity;
        if (action.type === 'move' && action.targetPosition) {
            if (this.canMoveTo(action.targetPosition) && this.grid.moveEntity(entity, { ...entity.position }, action.targetPosition)) {
                if (action.direction) entity.direction = action.direction;
            }
            return;
        }
        if (action.type !== 'attack') return;
        if (action.direction) entity.direction = action.direction;
        // No move named: for the team it is the typeless regular attack (no
        // PP, the engine's `performEntityAttack`; a partner's AI picks it);
        // for a foe it is its first slot, as the engine does for an enemy.
        // No move named is the regular attack, on either side: a wild
        // Pokémon draws it beside its moves (`EnemyAI.eosMoveDraw`). One with
        // no PP left Struggles instead, as the engine's `mustStruggle` has it.
        const regular = !action.moveName;
        const moveName = regular ? undefined : action.moveName;
        if (regular && body.side === 'wild' && !action.chargedRelease && !this.pp.hasAnyUsableMove(entity.id)) {
            this.options.onAttack?.(entity, 'Struggle', this.floor);
            return this.struggle(body);
        }
        if (!action.chargedRelease && moveName) {
            if (!this.pp.hasAnyUsableMove(entity.id)) {
                this.options.onAttack?.(entity, 'Struggle', this.floor);
                return this.struggle(body);
            }
            if (!this.pp.canUseMove(entity.id, moveName)) return;
            this.pp.deductPP(entity.id, moveName);
        }
        this.options.onAttack?.(entity, moveName ?? null, this.floor);
        const before = new Map(this.living().map(e => [e.id, e.stats.hp]));
        const results = CombatResolver.resolve(entity, { ...action, moveName }, this.context);
        this.options.trace?.(`t${this.turn} ${entity.speciesName}(${entity.stats.level}) ${moveName ?? 'regular attack'} ${action.direction} [${results.map(r => r.hit ? 'hit' : 'miss').join(',')}]: ` +
            this.living().concat(this.bodies.filter(b => b.entity.stats.hp <= 0).map(b => b.entity))
                .filter(e => before.has(e.id) && before.get(e.id) !== e.stats.hp)
                .map(e => `${e.speciesName} ${before.get(e.id)}→${e.stats.hp}/${e.stats.maxHp}`).join(', '));
        this.sweep(body, before);
    }

    private struggle(body: Body): void {
        const off = DIRS[body.entity.direction] ?? DIRS.right;
        const target = this.grid.getAt({ x: body.entity.position.x + off[0]!, y: body.entity.position.y + off[1]! });
        if (!target || target.stats.hp <= 0) return;
        target.stats.hp -= 1;
        this.sweep(body);
    }

    /** Take the fallen off the board: seeds, XP, the run's end. */
    private sweep(killer: Body | null, before?: Map<string, number>): void {
        for (const body of this.bodies) {
            const e = body.entity;
            if (e.stats.hp > 0 || !this.grid.isIndexed(e)) continue;
            if (body.side === 'team') {
                const team = this.teams[body.owner]!;
                if (body.leader) {
                    this.result.leaderFaints++;
                    const seed = this.useItems ? [...SEEDS].find(id => (team.bag[id] ?? 0) > 0) : undefined;
                    if (seed) {
                        team.bag[seed]!--;
                        this.result.seedsUsed++;
                        e.stats.hp = e.stats.maxHp;
                        this.status.clearAll(e);
                        if (seed === 'max_reviver_seed') this.pp.restoreAllPP(e.id);
                        else this.pp.restorePPFraction(e.id, 0.5);
                        continue;
                    }
                    team.leaderDown = true;
                }
                e.stats.hp = 0;
                this.grid.remove(e);
                continue;
            }
            e.stats.hp = 0;
            this.grid.remove(e);
            if (before?.has(e.id) || killer) this.payXp(e);
        }
    }

    private payXp(defeated: DungeonEntity): void {
        for (const team of this.teams) {
            for (const member of [team.leader, team.partner]) {
                if (!member || member.stats.hp <= 0) continue;
                // EoS's rule, as the engine pays it: every member the whole award.
                this.gainXp(member, xpYield(defeated.speciesName, defeated.stats.level, member.stats.xp ?? xpForLevel(member.stats.level), this.expShare(defeated, member)));
            }
        }
    }

    /** The share of a foe's EoS award `member` is paid; undefined for the main games' formula. */
    protected expShare(_defeated: DungeonEntity, _member: DungeonEntity): number | undefined {
        return dungeonExpLadderScale(this.def);
    }

    /** A member's stats at a level it has just reached. */
    protected statsAt(member: DungeonEntity, level: number): DungeonEntity['stats'] {
        const stats = createEntityStats(member.speciesName, level);
        if (this.boosted.has(member.id)) applyPermanentBoosts(stats, fullBoosts(member.speciesName), member.speciesName);
        return stats;
    }

    private gainXp(member: DungeonEntity, gained: number): void {
        member.stats.xp = (member.stats.xp ?? xpForLevel(member.stats.level)) + gained;
        const level = levelForXp(member.stats.xp);
        if (level <= member.stats.level) return;
        const fresh = this.statsAt(member, level);
        const hpGain = fresh.maxHp - member.stats.maxHp;
        const xp = member.stats.xp;
        member.stats = { ...fresh, xp, hp: Math.min(fresh.maxHp, member.stats.hp + Math.max(0, hpGain)), statStages: member.stats.statStages };
        this.learnMoves(member, level);
    }

    protected learnMoves(member: DungeonEntity, level: number): void {
        // The default kit for the new level is what a player keeps when a move is offered.
        void getDefaultMoveset(member.speciesName, level).then(moves => {
            const learned = moves.filter(m => !member.moves.includes(m));
            for (const move of learned) {
                if (member.moves.length < 4) {
                    member.moves.push(move);
                    this.pp.addMove(member.id, move);
                }
            }
        });
    }

    protected walk(turns: number): void {
        const stormy = Math.min(turns, this.skyTurns);
        const chip = Math.floor(stormy / BALANCE.damagingWeatherTickEvery) * BALANCE.damagingWeatherDamage;
        for (const e of this.teamBodies()) {
            const { maxHp } = e.stats;
            const hurtByWeather = stormy > 0 && !chipImmune(e, this.sky);
            const { hp, left } = takeWholeHp(
                (this.owedHp.get(e) ?? 0) +
                    stormy * naturalRegenPerTurn(this.regenRule(), { maxHp, hurtByWeather }) +
                    (turns - stormy) * naturalRegenPerTurn(this.regenRule(), { maxHp }),
            );
            e.stats.hp = Math.min(maxHp, e.stats.hp + hp);
            this.owedHp.set(e, e.stats.hp >= maxHp ? 0 : left);
            if (hurtByWeather) e.stats.hp = Math.max(1, e.stats.hp - chip);
        }
        this.skyTurns -= stormy;
        if (stormy > 0 && this.skyTurns <= 0) this.sky = null;
    }

    private inRoom(pos: GridPosition): boolean {
        return pos.x >= 0 && pos.y >= 0 && pos.x < ROOM.w && pos.y < ROOM.h;
    }

    private livingAt(pos: GridPosition): DungeonEntity | undefined {
        const e = this.grid.getAt(pos);
        return e && e.stats.hp > 0 ? e : undefined;
    }

    private canMoveTo(pos: GridPosition): boolean {
        if (!this.inRoom(pos) || this.livingAt(pos)) return false;
        return !this.claimed?.has(`${pos.x},${pos.y}`);
    }

    private buildContext(): TurnEngineContext {
        const byId = (id: string) => this.bodies.find(b => b.entity.id === id)?.entity;
        return {
            captureCombatEvent: () => undefined,
            getEntityAt: pos => this.livingAt(pos),
            canMoveTo: (_e, pos) => this.canMoveTo(pos),
            isWalkable: pos => this.inRoom(pos),
            getTurnNumber: () => this.turn,
            getPhase: () => 'enemy',
            addMessage: () => undefined,
            removeEntity: () => undefined,
            canEntityUseMove: (id, move) => this.pp.canUseMove(id, move),
            getEntitiesById: id => byId(id),
            getRoomIndex: pos => (this.inRoom(pos) ? 0 : 0xff),
            getDungeonLevel: () => this.dl,
            enemyMovePicker: this.options.wildRule === 'level-kit' ? 'tuned' : undefined,
            getWeather: () => this.weather(),
            getAllEnemies: () => this.living('wild'),
            getAllAllies: () => this.living('team').filter(e => !e.isPlayer),
            getAllCombatants: () => this.living(),
            getTeamLeader: () => this.teams[0]?.leader,
            isXpDisabled: () => true,
            applyStatusToEntity: (target, status: StatusType, source, data) =>
                status === 'terrified' ? false : this.status.apply(target, status, () => undefined, source, data),
            notifyEntityDamaged: (target, moveType) => this.status.onDamaged(target, () => undefined, moveType),
            spendExtraPp: (entity, moveName, amount) => {
                for (let i = 0; i < amount; i++) if (!this.pp.deductPP(entity.id, moveName)) break;
            },
            movePpFraction: (entity, moveName) => {
                const slot = this.pp.getMoveSlotsForEntity(entity.id)?.find(s => s.name === moveName);
                return slot && slot.maxPp > 0 ? slot.currentPp / slot.maxPp : undefined;
            },
        };
    }
}
