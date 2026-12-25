/**
 * Move mechanics audit (doc 83, built under #5461): every move the game can use,
 * classified the way combat reads it, with each field's source, who uses
 * it, and its risk flags. Writes `docs/design/83-move-balance-audit.md`.
 *
 *   pnpm run audit:move-mechanics              print the summary
 *   pnpm run audit:move-mechanics -- --write   write the table
 *   pnpm run audit:move-mechanics -- --check   fail when the table is stale
 *
 * "Every move the game can use" is the union of:
 *
 *   - every species' level-up learnset through level 100: its modern
 *     level-up list (`levelUpLearnset`, the newest generation that teaches
 *     it anything by level, #6785), filtered by `filterImplementedMoves`.
 *     That is `relearnableMoves`, the shipped function, at MAX_LEVEL.
 *   - egg moves (`eggMovesFor`) and the TM discs in `ITEM_REGISTRY`.
 *   - enemy kits: `getDefaultMoveset(species, level)` over every spawn table
 *     at the levels a run spawns it (the main quest, story runs and
 *     descents, the weekly raids and the Pit), the boss kits
 *     (`getBossMoveset` at the boss-floor cap, or the default kit for a
 *     swarm or a guardian held to its level kit, as `boss-floor.ts` picks
 *     through `bossUsesLevelKit`), and the dojo's bouts.
 *   - the starters and partners, by level 20: their level-5 default kit and
 *     every level-up move through level 20.
 *
 * Nothing is reimplemented that the game already decides: the movesets,
 * levels, bands, mechanics profile (`getMoveMechanics`) and the damage calc
 * are the shipped functions, imported. That is why this runs under
 * `--experimental-transform-types` with the extension resolver, as
 * `audit-move-vfx.ts` does. The one hand-written table is
 * `audit-move-mechanics.reference.ts`: what Bulbapedia's Mystery Dungeon
 * pages say for moves the game plays differently, with the page cited.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import type { TypeName } from '@pkmn/data';
import { BALANCE, getEnemyBpCap } from '../src/app/shared/config/balance.config';
import {
    DUNGEON_REGISTRY,
    bandFloorFor,
    bossAttackKit,
    bossFixedKit,
    bossLevel,
    bossUsesLevelKit,
    clampSpawnLevel,
    dungeonEnemyLevel,
    dungeonLevel,
    enemyLevelForFloor,
    getDungeonById,
    type DungeonDef,
    type SpawnEntry,
} from '../src/app/shared/config/dungeon-registry';
import { DOJO_BOUTS } from '../src/app/shared/config/dojo/dojo.config';
import { ITEM_REGISTRY } from '../src/app/shared/config/item-registry';
import { PIT_BOSS_INTERVAL, isPitBossFloor, pitDungeonLevel, pitEnemyLevel, pitFloorInBand, pitSegmentDef } from '../src/app/shared/config/pit-config';
import {
    RAID_DUNGEON_LEVEL,
    RAID_FLOORS,
    RAID_SCHEDULE,
    raidBossLevel,
    raidDungeonDef,
    raidEnemyLevel,
} from '../src/app/shared/config/raid-config';
import { MAX_LEVEL } from '../src/app/shared/types/pokemon';
import type { StatusType } from '../src/app/shared/types/status';
import { DUNGEON_SPAWN_TABLES } from '../src/app/features/dungeon/config/dungeon-spawn-tables.generated';
import { eggMovesFor, relearnableMoves } from '../src/app/features/dungeon/lib/progression/move-learn';
import { createEntityStats, getBossMoveset, getDefaultMoveset } from '../src/app/features/dungeon/lib/turn-system/entity-stats-factory';
import { MOVE_INFLICTED_STATUSES } from '../src/app/features/dungeon/lib/turn-system/move-support';
import { PARTNER_CANDIDATES } from '../src/app/features/story/config/partner-registry';
import { STORY_DESCENTS, storyDescentDungeon, storyDescentLevel } from '../src/app/features/story/config/story-descents.config';
import { STORY_RUNS } from '../src/app/features/story/config/story-runs.config';
import { QUIZ_STARTER_SPECIES } from '../src/app/features/story/scenes/personality-quiz/quiz-sitting';
import { calculatePMDDamage } from '../src/app/shared/lib/pokemon-data/pmd-damage';
import { pmdGenerations } from '../src/app/shared/lib/pokemon-data/pmd-generations';
import { getPMDMove } from '../src/app/shared/lib/pokemon-data/pmd-move-adapter';
import { moveBaseCritRate, moveCritRule } from '../src/app/shared/lib/pokemon-data/pmd-move-crit';
import { PMD_MOVE_DATA } from '../src/app/shared/lib/pokemon-data/pmd-move-data.generated';
import { getMoveMechanics, type MechanicField, type MoveMechanics } from '../src/app/shared/lib/pokemon-data/pmd-move-mechanics';
import { DEFAULT_PMD_STAT_STAGES, type PMDMoveTarget } from '../src/app/shared/lib/pokemon-data/pmd-types';
import { PMD_NEUTRAL } from '../src/app/shared/lib/pokemon-data/pmd-type-effectiveness';
import { reflectedShare } from '../src/app/shared/lib/pokemon-data/move-rules/counter';
import { mapDexStatus } from '../src/app/shared/lib/pokemon-data/move-rules/dex-status';
import type { MoveMechanicCategory } from '../src/app/shared/lib/pokemon-data/move-rules/move-rule';
import {
    AUDIT_TRACKING,
    CATEGORY_TICKETS,
    MD_REFERENCE,
    UNCHECKED_GROUP,
    type ReferenceOwner,
    type Tracking,
} from './audit-move-mechanics.reference.ts';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
export const AUDIT_DOC_PATH = 'docs/design/83-move-balance-audit.md';

// ─── Enumeration ───────────────────────────────────────────────────────────

/** One enemy body whose kit the game builds: which function, at what level. */
export interface KitRequest {
    species: string;
    level: number;
    /**
     * `default` is `getDefaultMoveset`; `boss` is `getBossMoveset` at `bpCap`;
     * `named` is a registry row's own list (`bossAttackKit`, `bossFixedKit`), in `moves`.
     */
    kit: 'default' | 'boss' | 'named';
    bpCap?: number;
    /** A `named` kit's moves. */
    moves?: readonly string[];
    /** Whether the body is a boss (a guardian, a swarm member, a crew member). */
    boss: boolean;
}

/** A run reduced to what its enemies are built from. */
export interface RunShape {
    floors: number;
    /** The bodies a regular floor can spawn, each at the level it spawns at there. */
    spawnsOn(floor: number): readonly { species: string; level: number }[];
    /** The boss floor's bodies, built as `boss-floor.ts` builds them. */
    bosses: readonly KitRequest[];
}

/**
 * Every distinct kit a run can build: each floor's spawns at their levels,
 * then its bosses. Distinct by species, level and kit, in first-seen order.
 */
export function runKits(shape: RunShape): KitRequest[] {
    const seen = new Map<string, KitRequest>();
    const add = (request: KitRequest) => {
        const key = `${request.species}|${request.level}|${request.kit}|${request.bpCap ?? ''}|${request.moves?.join(',') ?? ''}`;
        if (!seen.has(key)) seen.set(key, request);
    };
    for (let floor = 1; floor <= shape.floors; floor++) {
        for (const spawn of shape.spawnsOn(floor)) add({ species: spawn.species, level: spawn.level, kit: 'default', boss: false });
    }
    for (const boss of shape.bosses) add(boss);
    return [...seen.values()];
}

/**
 * A boss floor's bodies (`BossFloor`'s `movesFor`): a swarm (`count` above
 * one) or a guardian the registry holds to it keeps the level kit
 * (`bossUsesLevelKit` says which), or the list its row names in its place
 * (`named`: `bossAttackKit`, `bossFixedKit`), a lone guardian fights with `getBossMoveset` at
 * the cap. `species` is one body per slot (a crew), or each forme of a
 * `phases` boss.
 */
export function bossKits(
    species: readonly string[],
    level: number,
    levelKit: boolean,
    bpCap: number,
    named: (species: string) => readonly string[] | undefined = () => undefined,
): KitRequest[] {
    return species.map((name): KitRequest => {
        const moves = named(name);
        if (moves) return { species: name, level, kit: 'named', moves, boss: true };
        return levelKit ? { species: name, level, kit: 'default', boss: true } : { species: name, level, kit: 'boss', bpCap, boss: true };
    });
}

/** A regular floor's spawns from a table, as `buildEnemyPool` and `spawnLevelFor` pick them. */
export function tableSpawns(
    table: readonly SpawnEntry[],
    inBand: (entry: SpawnEntry) => boolean,
    levelOf: (entry: SpawnEntry) => number,
): { species: string; level: number }[] {
    return table.filter(inBand).map(entry => ({ species: entry.species, level: levelOf(entry) }));
}

/** The boss-floor move cap outside a raid (`boss-floor.ts`). */
function bossBpCap(dl: number): number {
    return Math.max(BALANCE.bossMoveBpCap, getEnemyBpCap(dl));
}

/** A registry dungeon on the main quest: its ramp, its opening ease, its bands and its guardian. */
export function mainQuestShape(def: DungeonDef, table: readonly SpawnEntry[]): RunShape {
    const dl = dungeonLevel(def.index);
    const phases = def.boss.script === 'phases' && def.boss.phases?.length ? def.boss.phases : [def.boss.species];
    return {
        floors: def.floors,
        spawnsOn: floor =>
            tableSpawns(
                table,
                entry => !entry.floors || (floor >= entry.floors[0] && floor <= entry.floors[1]),
                entry => (entry.level === undefined ? dungeonEnemyLevel(def, floor) : clampSpawnLevel(entry.level, dl, floor, def.floors)),
            ),
        bosses: bossKits(phases, bossLevel(dl), bossUsesLevelKit(def.boss, { crew: false, raid: false, pit: false }), bossBpCap(dl), name => bossAttackKit(def.boss, name, { pit: false }) ?? bossFixedKit(def.boss, name)),
    };
}

/** A story descent (doc 68): its own level, the plain ramp, the source's bands read across its depth. */
function descentShape(source: DungeonDef, table: readonly SpawnEntry[], descent: (typeof STORY_DESCENTS)[number]): RunShape {
    const def = storyDescentDungeon(source, descent);
    const dl = storyDescentLevel(descent);
    const crew = descent.crew?.map(member => member.species);
    return {
        floors: def.floors,
        spawnsOn: floor => {
            const band = bandFloorFor(floor, def.floors, source.floors);
            return tableSpawns(
                table,
                entry => !entry.floors || (band >= entry.floors[0] && band <= entry.floors[1]),
                entry => (entry.level === undefined ? enemyLevelForFloor(dl, floor, def.floors) : clampSpawnLevel(entry.level, dl, floor, def.floors)),
            );
        },
        bosses: bossKits(
            crew ?? [def.boss.species],
            bossLevel(dl),
            bossUsesLevelKit(def.boss, { crew: !!crew, raid: false, pit: false }),
            bossBpCap(dl),
            name => (crew ? undefined : bossAttackKit(def.boss, name, { pit: false }) ?? bossFixedKit(def.boss, name)),
        ),
    };
}

/** A story run's own pool and crew. */
function storyRunShape(run: (typeof STORY_RUNS)[string]): RunShape {
    const def = run.def;
    const dl = dungeonLevel(def.index);
    return {
        floors: def.floors,
        spawnsOn: floor =>
            tableSpawns(
                run.pool,
                () => true,
                entry => (entry.level === undefined ? dungeonEnemyLevel(def, floor) : clampSpawnLevel(entry.level, dl, floor, def.floors)),
            ),
        bosses: bossKits(
            run.crew.map(member => member.species),
            bossLevel(dl),
            bossUsesLevelKit(def.boss, { crew: true, raid: false, pit: false }),
            bossBpCap(dl),
        ),
    };
}

/** A weekly raid: the source dungeon's table at the raid's ramp, its boss at the raid cap. */
function raidShape(week: (typeof RAID_SCHEDULE)[number]): RunShape | null {
    const def = raidDungeonDef(week);
    const source = getDungeonById(week.sourceDungeonId);
    if (!def || !source) return null;
    const table = DUNGEON_SPAWN_TABLES[source.id] ?? [];
    return {
        floors: RAID_FLOORS,
        spawnsOn: floor => {
            const band = bandFloorFor(floor, RAID_FLOORS, source.floors);
            return tableSpawns(
                table,
                entry => !entry.floors || (band >= entry.floors[0] && band <= entry.floors[1]),
                entry => (entry.level === undefined ? raidEnemyLevel(floor) : clampSpawnLevel(entry.level, RAID_DUNGEON_LEVEL, floor, RAID_FLOORS)),
            );
        },
        bosses: bossKits([def.boss.species], raidBossLevel(), bossUsesLevelKit(def.boss, { crew: false, raid: true, pit: false }), BALANCE.raidBossMoveBpCap),
    };
}

/**
 * The Pit, every trial deep: each floor borrows a registry dungeon's table
 * (`pitSegmentDef`), its bands across the segment (`pitFloorInBand`) and
 * the Pit's own level (an entry's EoS level dropped). Each trial floor
 * fights its segment's guardian five levels above the floor.
 */
function pitShape(): RunShape {
    const floors = PIT_BOSS_INTERVAL * DUNGEON_REGISTRY.length;
    const bosses: KitRequest[] = [];
    for (let floor = 1; floor <= floors; floor++) {
        if (!isPitBossFloor(floor)) continue;
        const def = pitSegmentDef(floor);
        bosses.push(...bossKits([def.boss.species], pitEnemyLevel(floor) + 5, bossUsesLevelKit(def.boss, { crew: false, raid: false, pit: true }), bossBpCap(pitDungeonLevel(floor)), name => bossAttackKit(def.boss, name, { pit: true })));
    }
    return {
        floors,
        spawnsOn: floor => {
            const def = pitSegmentDef(floor);
            return tableSpawns(
                DUNGEON_SPAWN_TABLES[def.id] ?? [],
                entry => pitFloorInBand(floor, entry.floors, def.floors),
                () => pitEnemyLevel(floor),
            );
        },
        bosses,
    };
}

/** Every run shape the shipped configs describe. */
export function shippedRunShapes(): RunShape[] {
    const shapes: RunShape[] = DUNGEON_REGISTRY.map(def => mainQuestShape(def, DUNGEON_SPAWN_TABLES[def.id] ?? []));
    for (const descent of STORY_DESCENTS) {
        const source = getDungeonById(descent.dungeonId);
        if (source) shapes.push(descentShape(source, DUNGEON_SPAWN_TABLES[source.id] ?? [], descent));
    }
    for (const run of Object.values(STORY_RUNS)) shapes.push(storyRunShape(run));
    for (const week of RAID_SCHEDULE) {
        const shape = raidShape(week);
        if (shape) shapes.push(shape);
    }
    shapes.push(pitShape());
    return shapes;
}

/** An authored kit (a dojo opponent): the moves it names, or its default kit at its level. */
export interface AuthoredKit {
    species: string;
    level: number;
    moves?: readonly string[];
}

/** What the enumeration reads. The shipped functions in the script, a fixture in the spec. */
export interface MoveSources {
    /** Every species a learnset is read for. */
    species: readonly string[];
    /** A species' level-up moves through `level`, implemented only (`relearnableMoves`). */
    levelUpMoves(species: string, level: number): Promise<readonly string[]>;
    eggMoves(species: string): Promise<readonly string[]>;
    tmMoves: readonly string[];
    defaultMoveset(species: string, level: number): Promise<readonly string[]>;
    bossMoveset(species: string, level: number, bpCap: number): Promise<readonly string[]>;
    enemyKits: readonly KitRequest[];
    dojo: readonly AuthoredKit[];
    starters: readonly string[];
    starterLevel: number;
    /** The level a starter's moves are counted through. */
    starterHorizon: number;
}

/** Who can reach one move, by route. Species names, sorted when rendered. */
export interface MoveUsage {
    learnset: Set<string>;
    egg: Set<string>;
    tm: boolean;
    enemies: Set<string>;
    bosses: Set<string>;
    dojo: Set<string>;
    starters: Set<string>;
}

function emptyUsage(): MoveUsage {
    return { learnset: new Set(), egg: new Set(), tm: false, enemies: new Set(), bosses: new Set(), dojo: new Set(), starters: new Set() };
}

/** Every move any route reaches, keyed by display name, with who reaches it. */
export async function enumerateMoves(sources: MoveSources): Promise<Map<string, MoveUsage>> {
    const usage = new Map<string, MoveUsage>();
    const at = (move: string): MoveUsage => {
        let row = usage.get(move);
        if (!row) usage.set(move, (row = emptyUsage()));
        return row;
    };
    for (const species of sources.species) {
        for (const move of await sources.levelUpMoves(species, MAX_LEVEL)) at(move).learnset.add(species);
        for (const move of await sources.eggMoves(species)) at(move).egg.add(species);
    }
    for (const move of sources.tmMoves) at(move).tm = true;

    const kits = new Map<string, Promise<readonly string[]>>();
    const kitOf = (request: KitRequest): Promise<readonly string[]> => {
        const key = `${request.species}|${request.level}|${request.kit}|${request.bpCap ?? ''}|${request.moves?.join(',') ?? ''}`;
        let kit = kits.get(key);
        if (!kit) {
            kit = request.kit === 'named'
                ? Promise.resolve(request.moves ?? [])
                : request.kit === 'boss'
                  ? sources.bossMoveset(request.species, request.level, request.bpCap ?? BALANCE.bossMoveBpCap)
                  : sources.defaultMoveset(request.species, request.level);
            kits.set(key, kit);
        }
        return kit;
    };
    for (const request of sources.enemyKits) {
        for (const move of await kitOf(request)) at(move)[request.boss ? 'bosses' : 'enemies'].add(request.species);
    }
    for (const opponent of sources.dojo) {
        const moves = opponent.moves ?? (await sources.defaultMoveset(opponent.species, opponent.level));
        for (const move of moves) at(move).dojo.add(opponent.species);
    }
    for (const species of sources.starters) {
        const moves = new Set([
            ...(await sources.defaultMoveset(species, sources.starterLevel)),
            ...(await sources.levelUpMoves(species, sources.starterHorizon)),
        ]);
        for (const move of moves) at(move).starters.add(species);
    }
    return usage;
}

/** The shipped sources: every species in the dex, every run shape, every bout, every starter and partner. */
export function shippedSources(): MoveSources {
    const enemyKits: KitRequest[] = [];
    for (const shape of shippedRunShapes()) enemyKits.push(...runKits(shape));
    return {
        species: [...pmdGenerations.get(9).species].map(species => species.name),
        levelUpMoves: (species, level) => relearnableMoves(species, level),
        eggMoves: species => Promise.resolve(eggMovesFor(species)),
        tmMoves: Object.values(ITEM_REGISTRY).flatMap(item => (item.effect?.kind === 'teach-move' ? [item.effect.move] : [])),
        defaultMoveset: (species, level) => getDefaultMoveset(species, level),
        bossMoveset: (species, level, bpCap) => getBossMoveset(species, level, 9, bpCap),
        enemyKits,
        dojo: DOJO_BOUTS.flatMap(bout => bout.team),
        starters: [...new Set([...QUIZ_STARTER_SPECIES, ...PARTNER_CANDIDATES])],
        starterLevel: BALANCE.starterLevel,
        starterHorizon: 20,
    };
}

// ─── Classification ────────────────────────────────────────────────────────

/**
 * The turn-costing states of doc 83 §5.1, which a foe repeating one move
 * could chain: cringe, sleep (Yawn's drowsiness ends in it), paralysis's
 * skipped turn, immobilize and Perish Song's count.
 */
const TURN_COSTING: ReadonlySet<StatusType> = new Set<StatusType>(['cringe', 'sleep', 'yawn', 'paralysis', 'immobilized', 'wrapped', 'perishSong']);

/** The levels the "over half a same-level target's HP" check is run at. */
export const REFERENCE_LEVELS: readonly number[] = [10, 30, 50, 80];

/** Above this share of a same-level target's max HP, one use is a one-shot risk. */
export const ONE_SHOT_SHARE = 0.5;

/**
 * Doc 83 §4.1's cap for a turn-costing status on a damaging move EoS never
 * had (§6(c)'s recommended default), as combat applies it.
 */
export const DOC83_STATUS_CHANCE_CAP = BALANCE.nonEosStatusChanceCap;

/** Doc 83 §4.4's hit cap, read from where the multi-hit rule reads it. */
export const DOC83_HIT_CAP = BALANCE.moveRules.hitCap;

/** The doc-83 category that owns a gap, by the rule file it changes, or none. */
export type GapOwner = ReferenceOwner;

/** Each owner's name as the audit's headings and bullets say it (lowercase). The open-moves wiki page reads it too. */
export const OWNER_LABEL: Readonly<Record<GapOwner, string>> = {
    'multi-hit': 'multi-hit',
    'fixed-damage': 'fixed, OHKO and HP-based',
    range: 'range and field',
    'recoil-drain': 'recoil and drain',
    deferred: 'charge, recharge and delayed',
    trapping: 'trapping',
    'stat-stages': 'stat moves',
    'status-chance': 'status',
    protection: 'protection',
    counter: 'counters',
    'self-ko': 'self-KO',
    none: 'no category ticket',
};

/** One way the game's move differs from Bulbapedia's Mystery Dungeon data or the doc-83 rule. */
export interface MoveGap {
    gap: string;
    owner: GapOwner;
    /** The file a fix starts in. */
    file: string;
    /** What the verdict rests on: a doc-83 section or the Bulbapedia page read. */
    source: string;
}

export interface MoveRow {
    name: string;
    id: string;
    eos: boolean;
    categories: readonly MoveMechanicCategory[];
    /** `field source` for every field whose value is not the dex's. */
    sources: readonly string[];
    usage: MoveUsage;
    risks: readonly string[];
    /** In the priority subset: an enemy, boss or dojo kit, a starter's by level 20, or a risk flag. */
    priority: boolean;
    gaps: readonly MoveGap[];
    /** Set when the move is a candidate Bulbapedia check has not been made for (see `uncheckedReason`). */
    unchecked: string | null;
}

const FIELD_LABEL: Readonly<Record<MechanicField, string>> = {
    accuracy: 'accuracy',
    hits: 'hits',
    confusesUser: 'self-confusion',
    boosts: 'stages',
    selfBoosts: 'self stages',
    stageRider: 'stage rider',
    status: 'status',
    volatileStatus: 'volatile',
    selfStatus: 'self status',
    recoil: 'recoil',
    drain: 'drain',
    crash: 'crash',
    priority: 'priority',
    range: 'range',
    damageRule: 'damage rule',
    selfKo: 'self-KO',
    explosion: 'explosion',
    hpCost: 'HP cost',
    typeCost: 'type cost',
    charge: 'charge',
    recharge: 'recharge',
    repeatLockout: 'repeat lockout',
    trap: 'trap',
    guard: 'guard',
    breaksScreens: 'screen break',
    breaksGuard: 'guard break',
    freesUser: 'frees user',
    heldItem: 'held item',
    swapsBehind: 'teammate swap',
    allyHeal: 'teammate heal',
    movedTargetStatus: 'moved-target status',
};

/** `range eos`, `cringe eos`: every field (and effect) whose value is not the dex fallback. */
export function fieldSources(mechanics: MoveMechanics): string[] {
    const out: string[] = [];
    for (const [field, source] of Object.entries(mechanics.sources) as [MechanicField, string][]) {
        if (source !== 'dex') out.push(`${FIELD_LABEL[field]} ${source}`);
    }
    for (const effect of mechanics.effects) {
        if (effect.source !== 'dex') out.push(`${effect.lays ?? effect.laysOneOf?.join(' or ') ?? 'stages'} chance ${effect.source}`);
        if (effect.stagesSource !== null && effect.stagesSource !== 'dex') out.push(`side stages ${effect.stagesSource}`);
    }
    return out;
}

/** The statuses a move can lay on somebody other than its user. */
function laidOnOthers(name: string, mechanics: MoveMechanics, target: PMDMoveTarget | null): StatusType[] {
    const laid: StatusType[] = [];
    for (const effect of mechanics.effects) {
        if (effect.chance <= 0) continue;
        if (effect.lays) laid.push(effect.lays);
        if (effect.laysOneOf) laid.push(...effect.laysOneOf);
    }
    if (target !== 'self' && target !== 'party' && target !== 'ally' && target !== 'allies-only') {
        // Wrap's own state is its trap's, below, not the volatile it shares with Bind.
        const volatile = mechanics.trap?.kind === 'wrap' ? null : mechanics.volatileStatus;
        for (const id of [mechanics.status, volatile]) {
            const mapped = id ? mapDexStatus(id) : null;
            if (mapped) laid.push(mapped);
        }
        const inflicted = MOVE_INFLICTED_STATUSES[name];
        if (inflicted) laid.push(inflicted);
        // The hold a trapping move lays (`move-rules/trapping.ts`), Spirit
        // Shackle's and Anchor Shot's included, which no dex field names.
        if (mechanics.trap && mechanics.trap.chance > 0) laid.push(mechanics.trap.kind === 'wrap' ? 'wrapped' : 'immobilized');
    }
    return laid;
}

/** Whether a use reaches a foe's body: a damaging move, or a status move that lays something on its target. */
function touchesBodies(name: string, mechanics: MoveMechanics, target: PMDMoveTarget | null, category: string | null): boolean {
    if (target !== 'enemy' && target !== 'all') return false;
    if (category !== null && category !== 'Status') return true;
    return laidOnOthers(name, mechanics, target).length > 0 || mechanics.boosts !== null;
}

/**
 * The most a single use deals to a same-level target, as a share of its
 * max HP, over `REFERENCE_LEVELS`: no crit, the top roll, every strike of
 * a multi-hit. Attacker and target are both Arceus (base 120 everywhere),
 * the attacker in the move's type for STAB and the target in the first type
 * that takes it neutrally, so the number is the move's alone. HP is the
 * dungeon's (`createEntityStats`), as combat compares it. `null` for a
 * status move, a fixed or one-hit KO rule (flagged by name), and a move the
 * calc refuses without a live context.
 */
export function referenceOneShotShare(name: string, mechanics: MoveMechanics): number | null {
    let move;
    try {
        move = getPMDMove(name);
    } catch {
        return null;
    }
    if (move.category === 'Status' || mechanics.damageRule === 'fixed' || mechanics.damageRule === 'ohko' || mechanics.damageRule === 'resolver') return null;
    const type = move.type as TypeName;
    const attacker = type === 'Normal' ? 'Arceus' : `Arceus-${type}`;
    const defenders: readonly [string, TypeName][] = [['Arceus', 'Normal'], ['Arceus-Water', 'Water'], ['Arceus-Steel', 'Steel'], ['Arceus-Fire', 'Fire']];
    // Every strike of the longest use; a rising move's nth strike counts n
    // times (Triple Kick's three are worth 1 + 2 + 3).
    const max = mechanics.hits?.max ?? 1;
    const strikes = mechanics.hits?.rising ? (max * (max + 1)) / 2 : max;
    let best: number | null = null;
    for (const level of REFERENCE_LEVELS) {
        for (const [defender, defenderType] of defenders) {
            const hp = createEntityStats(defender, level).maxHp;
            let neutral = false;
            for (const isTeamMember of [false, true]) {
                try {
                    const result = calculatePMDDamage(attacker, defender, name, {
                        attackerLevel: level,
                        defenderLevel: level,
                        attackerTypes: [type],
                        defenderTypes: [defenderType],
                        isTeamMember,
                        isCritical: false,
                        attackerStatStages: DEFAULT_PMD_STAT_STAGES,
                        defenderStatStages: DEFAULT_PMD_STAT_STAGES,
                        iqSkills: [],
                        hitsOverride: 1,
                        attackerHp: hp,
                        defenderHp: hp,
                        magnitudeLevel: 10,
                        presentPower: 120,
                        stockpileCount: 3,
                        movePpFraction: 1,
                        psywaveRatio: 383,
                        attackerIq: 100,
                    });
                    if (result.typeEffectiveness !== PMD_NEUTRAL) break;
                    neutral = true;
                    const share = (result.damage[1] * strikes) / hp;
                    best = best === null ? share : Math.max(best, share);
                } catch {
                    return best;
                }
            }
            if (neutral) break;
        }
    }
    return best;
}

/**
 * The fixed moves that take half the target's current HP, rounded down
 * (`PMD_VARIABLE_DAMAGE.halveHpFraction`): never more than half, and 1 HP is
 * a failure, so never a knockout (EoS's Super Fang; doc 83 gives the other
 * two its rule). Not a one-shot risk, so no `KO fixed`.
 */
const HALVING_MOVES: ReadonlySet<string> = new Set(['superfang', 'naturesmadness', 'ruination']);

function normalizedId(name: string): string {
    return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** The risk flags of doc 83's brief: chain-disable, one-shot, through walls or floors. */
export function riskFlags(name: string, mechanics: MoveMechanics): string[] {
    let target: PMDMoveTarget | null = null;
    let category: string | null = null;
    try {
        const move = getPMDMove(name);
        target = move.target;
        category = move.category;
    } catch {
        // An unknown move: no target, no category, no flags from them.
    }
    const flags: string[] = [];
    const chained = [...new Set(laidOnOthers(name, mechanics, target).filter(status => TURN_COSTING.has(status)))].sort();
    for (const status of chained) flags.push(`chain ${status}`);
    // An explosion's flat bite is a foe's: a team member loses half its
    // current HP (doc 83 §3.16), so it is never a one-shot on the team.
    if (mechanics.damageRule === 'fixed' && !HALVING_MOVES.has(normalizedId(name)) && !mechanics.explosion) {
        flags.push('KO fixed');
    }
    if (mechanics.damageRule === 'ohko') flags.push('KO one-hit');
    // Only an explosion can still knock out its own user (a foe's flat bite,
    // a teammate on 1 HP). Every other price stops at 1 HP.
    if (mechanics.explosion) flags.push('KO self');
    // A reflection or a Bide release is the damage the holder survived, at
    // least once over: a holder above its attacker's level can send back
    // more than the attacker's whole HP (`move-rules/counter.ts`).
    const reflected = reflectedShare(mechanics.id);
    if (reflected !== null && reflected >= 1) flags.push('KO reflected');
    const share = referenceOneShotShare(name, mechanics);
    if (share !== null && share > ONE_SHOT_SHARE) flags.push(`KO ${Math.round(share * 100)}% HP`);
    if ((mechanics.range === 'room' || mechanics.range === 'floor') && touchesBodies(name, mechanics, target, category)) {
        flags.push(`wall ${mechanics.range}`);
    }
    return flags;
}

/**
 * Where current behavior differs from the doc-83 rule, read off the profile:
 * §4.1's caps, §4.2's dash, §4.3 and §5.2's room for a body and §4.4's hit
 * cap (§4.5's one-hit KO limits are built: `move-rules/ohko.ts`, and §3.17's
 * Future Sight and Doom Desire are EoS's Set Damage: `move-rules/deferred.ts`).
 * Each names the category
 * ticket that owns the fix.
 */
export function ruleGaps(name: string, mechanics: MoveMechanics, eos: boolean): MoveGap[] {
    const gaps: MoveGap[] = [];
    const dex = pmdGenerations.get(9).moves.get(name);
    let target: PMDMoveTarget | null = null;
    let category: string | null = dex?.category ?? null;
    try {
        const move = getPMDMove(name);
        target = move.target;
        category = move.category;
    } catch {
        // An unknown move has nothing to compare.
    }
    const rules = 'src/app/shared/lib/pokemon-data/move-rules';
    if (!eos && mechanics.hits && mechanics.hits.max > DOC83_HIT_CAP) {
        gaps.push({ gap: `${mechanics.hits.max} hits; §4.4 caps a non-EoS move at ${DOC83_HIT_CAP}`, owner: 'multi-hit', file: `${rules}/multi-hit.ts`, source: 'doc 83 §4.4' });
    }
    for (const effect of mechanics.effects) {
        if (effect.lays === 'cringe' && !eos && effect.chance > BALANCE.nonEosCringeChanceCap) {
            gaps.push({ gap: `cringe ${Math.round(effect.chance * 100)}%, above the non-EoS cap`, owner: 'none', file: `${rules}/flinch.ts`, source: 'doc 83 §4.1' });
        }
        const capped = [effect.lays, ...(effect.laysOneOf ?? [])].filter(
            status => status === 'sleep' || status === 'paralysis' || status === 'freeze' || status === 'confusion',
        );
        if (!eos && category !== 'Status' && capped.length > 0 && effect.chance > DOC83_STATUS_CHANCE_CAP) {
            gaps.push({
                gap: `${capped.join(' or ')} ${Math.round(effect.chance * 100)}% on a hit; §4.1 caps it at ${Math.round(DOC83_STATUS_CHANCE_CAP * 100)}%`,
                owner: 'status-chance',
                file: `${rules}/status-chance.ts`,
                source: 'doc 83 §4.1',
            });
        }
        if (!eos && category !== 'Status' && effect.lays === 'immobilized' && effect.chance > DOC83_STATUS_CHANCE_CAP) {
            gaps.push({
                gap: `immobilize ${Math.round(effect.chance * 100)}% on a hit; §4.1 caps it at ${Math.round(DOC83_STATUS_CHANCE_CAP * 100)}%`,
                owner: 'trapping',
                file: `${rules}/trapping.ts`,
                source: 'doc 83 §4.1',
            });
        }
    }
    if (!eos && category !== 'Status' && mechanics.trap && mechanics.trap.chance > DOC83_STATUS_CHANCE_CAP) {
        gaps.push({
            gap: `immobilize ${Math.round(mechanics.trap.chance * 100)}% on a hit; §4.1 caps it at ${Math.round(DOC83_STATUS_CHANCE_CAP * 100)}%`,
            owner: 'trapping',
            file: `${rules}/trapping.ts`,
            source: 'doc 83 §4.1',
        });
    }
    if (category !== 'Status' && mechanics.priority > 0 && mechanics.sources.range === 'dex' && mechanics.range !== 'front-2') {
        gaps.push({ gap: `priority +${mechanics.priority} plays as ${mechanics.range}; §4.2 makes it the front-2 dash`, owner: 'range', file: `${rules}/range.ts`, source: 'doc 83 §4.2' });
    }
    // §4.3 and §5.2 hold a body-touching move to the room, except an EoS
    // floor row: Perish Song keeps Explorers' floor (the Perish Song ticket,
    // #2229, with EoS's 15 accuracy per foe as its balance), and the floor
    // party moves are canon (§4.3).
    if (mechanics.range === 'floor' && mechanics.sources.range !== 'eos' && touchesBodies(name, mechanics, target, category)) {
        gaps.push({ gap: 'reaches bodies across the floor; §4.3 and §5.2 hold it to the room', owner: 'range', file: `${rules}/range.ts`, source: 'doc 83 §5.2' });
    }
    // `CANON_MOVE_RANGES` lists every Explorers range group but the plain
    // "enemy in front" one and the user's own, so an EoS move with no row is
    // canon front-1 (or self). The classifier answering anything else is a gap.
    if (eos && mechanics.sources.range === 'dex' && mechanics.range !== 'front-1' && mechanics.range !== 'self') {
        gaps.push({
            gap: `EoS move with no canon range row plays the classifier's ${mechanics.range}, not Explorers' front-1`,
            owner: 'range',
            file: 'src/app/shared/lib/pokemon-data/pmd-canon-ranges.ts',
            source: `${BULBAPEDIA}${moveSlug(name)}`,
        });
    }
    // The crit roll reads the move's ratio through `moveBaseCritRate`; a
    // dex high or sure ratio it answers with the flat rate is a gap.
    if (dex && (dex.willCrit || (dex.critRatio ?? 1) > 1) && moveBaseCritRate(name) <= BALANCE.critRate) {
        gaps.push({
            gap: dex.willCrit
                ? 'always a critical hit in the dex; crits at the flat rate here'
                : 'high critical-hit ratio ignored; crits at the flat rate (Explorers gives Slash, Karate Chop, Night Slash and Razor Leaf 30%)',
            owner: 'none',
            file: 'src/app/features/dungeon/lib/turn-system/combat-resolver.ts',
            source: `${BULBAPEDIA}${moveSlug(name)}`,
        });
    }
    return gaps;
}

const BULBAPEDIA = 'https://bulbapedia.bulbagarden.net/wiki/';

/** A move's Bulbapedia page name (`Air Slash` → `Air_Slash_(move)`). */
function moveSlug(name: string): string {
    return `${name.replace(/ /g, '_')}_(move)`;
}

/** A move's Bulbapedia page, as the audit cites it. */
export function bulbapediaUrl(name: string): string {
    return `${BULBAPEDIA}${moveSlug(name)}`;
}

/**
 * The turn-system and pokemon-data source a move name can be handled in.
 * A move name that appears in none of it, in no doc-83 category, with a
 * dex effect beyond "no additional effect", plays as plain damage: that is
 * a candidate for a Bulbapedia check, not yet a verdict.
 */
function handledNames(): string {
    const dirs = [
        'src/app/features/dungeon/lib/turn-system',
        'src/app/shared/lib/pokemon-data',
        'src/app/shared/lib/pokemon-data/move-rules',
    ];
    let text = '';
    for (const dir of dirs) {
        for (const file of readdirSync(join(APP, dir))) {
            if (file.endsWith('.ts') && !file.endsWith('.spec.ts') && !file.endsWith('.generated.ts')) text += readFileSync(join(APP, dir, file), 'utf8');
        }
    }
    return text;
}

/** The dex's short line for a high or sure critical-hit ratio. */
const CRIT_SENTENCE = /^(High critical hit ratio\.|Always results in a critical hit\.)/;

/** Why an unchecked damaging move is a candidate, or null when it is not one. */
export function uncheckedReason(name: string, mechanics: MoveMechanics, handled: string): string | null {
    if (mechanics.categories.length > 0) return null;
    const dex = pmdGenerations.get(9).moves.get(name);
    if (!dex || dex.category === 'Status') return null;
    // The crit roll reads a high or sure ratio off the dex (`moveCritRule`),
    // so that sentence is handled; anything after it still wants a check.
    const desc = moveCritRule(name) === 'normal' ? dex.shortDesc : dex.shortDesc?.replace(CRIT_SENTENCE, '').trim();
    if (!desc || desc === 'No additional effect.') return null;
    if (handled.includes(`'${name}'`) || handled.includes(`"${name}"`) || handled.includes(`${mechanics.id}:`)) return null;
    return desc;
}

/**
 * Every row of the table, sorted by move name. `asPriority` classifies every
 * row as if it were in the priority subset, which a TM disc alone does not
 * put a move in: that is how a move's Check is read before anything reaches
 * it (`checkIfReached`).
 */
export function classify(usage: Map<string, MoveUsage>, asPriority = false): MoveRow[] {
    const handled = handledNames();
    const rows: MoveRow[] = [];
    for (const [name, use] of usage) {
        const mechanics = getMoveMechanics(name);
        const eos = Object.hasOwn(PMD_MOVE_DATA, mechanics.id);
        const risks = riskFlags(name, mechanics);
        const used = use.enemies.size + use.bosses.size + use.dojo.size + use.starters.size > 0;
        const priority = asPriority || used || risks.length > 0;
        const gaps = priority ? ruleGaps(name, mechanics, eos) : [];
        const reference = MD_REFERENCE[mechanics.id];
        if (priority && reference?.differs) {
            gaps.push({ gap: reference.gap, owner: reference.owner, file: reference.file, source: reference.source });
        }
        rows.push({
            name,
            id: mechanics.id,
            eos,
            categories: mechanics.categories,
            sources: fieldSources(mechanics),
            usage: use,
            risks,
            priority,
            gaps,
            unchecked: priority && !reference ? uncheckedReason(name, mechanics, handled) : null,
        });
    }
    return rows.sort((a, b) => a.name.localeCompare(b.name, 'en'));
}

/** A priority row's Check column, without the owners a `differs` names. */
export type MoveCheck = 'same' | 'differs' | 'unchecked';

/**
 * The Check each move would read once a route reaches it: `same` when the
 * audit finds no difference from Bulbapedia's Mystery Dungeon data or the
 * doc-83 rule, `differs` or `unchecked` otherwise. Doc 06's TM rule (section
 * 3.11) sells a Scarlet and Violet TM's move only when it reads `same`
 * (`tm-rule.spec.ts`).
 */
export function checkIfReached(moves: readonly string[]): Map<string, MoveCheck> {
    const usage = new Map(moves.map(move => [move, emptyUsage()]));
    const checks = new Map<string, MoveCheck>();
    for (const row of classify(usage, true)) {
        checks.set(row.name, row.gaps.length > 0 ? 'differs' : row.unchecked ? 'unchecked' : 'same');
    }
    return checks;
}

// ─── Rendering ─────────────────────────────────────────────────────────────

function names(set: ReadonlySet<string>, max = 3): string {
    const sorted = [...set].sort((a, b) => a.localeCompare(b, 'en'));
    if (sorted.length <= max) return sorted.join(', ');
    return `${sorted.slice(0, max).join(', ')} +${sorted.length - max}`;
}

function cell(text: string): string {
    return text.replace(/\|/g, '\\|') || ' ';
}

function enemiesCell(use: MoveUsage): string {
    const parts: string[] = [];
    if (use.enemies.size) parts.push(names(use.enemies));
    if (use.bosses.size) parts.push(`boss: ${names(use.bosses, 2)}`);
    if (use.dojo.size) parts.push(`dojo: ${names(use.dojo, 2)}`);
    return parts.join('; ');
}

function reachCell(use: MoveUsage): string {
    const parts: string[] = [];
    if (use.learnset.size) parts.push(`L${use.learnset.size}`);
    if (use.egg.size) parts.push(`E${use.egg.size}`);
    if (use.tm) parts.push('TM');
    return parts.join(' ');
}

function checkCell(row: MoveRow): string {
    if (!row.priority) return '';
    if (row.gaps.length > 0) return row.gaps.map(gap => `differs (${OWNER_LABEL[gap.owner]})`).filter((v, i, all) => all.indexOf(v) === i).join(', ');
    if (row.unchecked) return 'unchecked';
    return 'same';
}

/** The tracking `renderAudit` reads: by default the reference file's tables. */
export interface AuditTracking {
    /** Each Needs a decision candidate by dex id, or `UNCHECKED_GROUP` for the unchecked moves without a row. */
    readonly candidates: Readonly<Record<string, Tracking>>;
    /** What tracks each category's differences: its open ticket, or the reason it has none. */
    readonly categories: Readonly<Partial<Record<GapOwner, Tracking>>>;
}

const SHIPPED_TRACKING: AuditTracking = { candidates: AUDIT_TRACKING, categories: CATEGORY_TICKETS };

const TRACKING_FILE = 'scripts/audit-move-mechanics.reference.ts';

/** An Open items bullet's opening: the ticket id, or `none (<reason>)`. */
export function trackingHead(tracking: Tracking): string {
    return 'ticket' in tracking ? tracking.ticket : `none (${tracking.none})`;
}

/** A row's differences as one clause, each gap with its file and source. */
function gapsClause(gaps: readonly MoveGap[]): string {
    return gaps
        .map(gap => {
            const source = gap.source.startsWith('http') ? `[Bulbapedia](${gap.source})` : gap.source;
            return `${gap.gap} (\`${gap.file}\`, ${source})`;
        })
        .join('; ');
}

/**
 * The `## Needs a decision` and `## Open items` sections (docs/design/README.md,
 * "Open items"). The candidates are the differences no category ticket owns and
 * the unchecked moves, one bullet each with the move's name first. Open items
 * names every candidate: under its own tracking row, the unchecked moves
 * without one under the `UNCHECKED_GROUP` row, and a candidate with no row at
 * all in a bullet with no ticket, which `lint:doc-followups` fails. Then one
 * bullet per category ticket for the differences it owns.
 */
export function renderTracking(rows: readonly MoveRow[], tracking: AuditTracking = SHIPPED_TRACKING): string[] {
    const priority = rows.filter(row => row.priority);
    const differing = priority.filter(row => row.gaps.length > 0);
    const unowned = differing.filter(row => row.gaps.some(gap => gap.owner === 'none'));
    const unchecked = priority.filter(row => row.gaps.length === 0 && row.unchecked);
    const lines: string[] = [];
    lines.push('## Needs a decision');
    lines.push('');
    lines.push(
        `The candidates this audit cannot settle by itself: each difference no category ticket owns, and each priority move not yet checked against Bulbapedia. Their tracking is \`AUDIT_TRACKING\` in \`${TRACKING_FILE}\`.`,
    );
    lines.push('');
    if (unowned.length + unchecked.length === 0) {
        lines.push('None today.');
    }
    for (const row of unowned) {
        lines.push(`- **${row.name}**: differs, with no category ticket: ${gapsClause(row.gaps.filter(gap => gap.owner === 'none'))}.`);
    }
    for (const row of unchecked) {
        lines.push(`- **${row.name}**: not yet checked against Bulbapedia; plays as plain damage today (the dex says "${row.unchecked?.trim()}").`);
    }
    lines.push('');
    lines.push('## Open items');
    lines.push('');
    const missing = (row: MoveRow, what: string) =>
        `- **${row.name}** (${what}) has no tracking row: add its ticket id, or none (<reason>), to \`AUDIT_TRACKING\` in \`${TRACKING_FILE}\`.`;
    for (const row of unowned) {
        const own = tracking.candidates[row.id];
        lines.push(own ? `- ${trackingHead(own)} **${row.name}**: ${gapsClause(row.gaps.filter(gap => gap.owner === 'none'))}.` : missing(row, 'a difference with no category ticket'));
    }
    const grouped: MoveRow[] = [];
    for (const row of unchecked) {
        const own = tracking.candidates[row.id];
        if (own) lines.push(`- ${trackingHead(own)} **${row.name}**: check it against Bulbapedia's Mystery Dungeon data.`);
        else grouped.push(row);
    }
    const group = tracking.candidates[UNCHECKED_GROUP];
    if (grouped.length > 0 && group) {
        lines.push(
            `- ${trackingHead(group)} Check the ${grouped.length} moves not yet checked against Bulbapedia: ${grouped.map(row => row.name).join(', ')}. Each check adds the move to \`MD_REFERENCE\`.`,
        );
    } else {
        for (const row of grouped) lines.push(missing(row, 'not yet checked against Bulbapedia'));
    }
    const owners = [...new Set(differing.flatMap(row => row.gaps.map(gap => gap.owner)))]
        .filter(owner => owner !== 'none')
        .sort((a, b) => OWNER_LABEL[a].localeCompare(OWNER_LABEL[b], 'en'));
    for (const owner of owners) {
        const moves = differing
            .filter(row => row.gaps.some(gap => gap.owner === owner))
            .map(row => `${row.name} (${row.gaps.filter(gap => gap.owner === owner).map(gap => gap.gap).join('; ')})`)
            .join(', ');
        const ticket = tracking.categories[owner];
        lines.push(
            ticket
                ? `- ${trackingHead(ticket)} The ${OWNER_LABEL[owner]} category's differences: ${moves}.`
                : `- The ${OWNER_LABEL[owner]} category has no ticket in \`CATEGORY_TICKETS\` (\`${TRACKING_FILE}\`) for: ${moves}.`,
        );
    }
    if (unowned.length + unchecked.length + owners.length === 0) {
        lines.push('- none (the audit finds no difference and no unchecked move)');
    }
    return lines;
}

/** The whole document, as `--write` writes it. */
export function renderAudit(rows: readonly MoveRow[], tracking: AuditTracking = SHIPPED_TRACKING): string {
    const priority = rows.filter(row => row.priority);
    const differing = priority.filter(row => row.gaps.length > 0);
    const unowned = differing.filter(row => row.gaps.some(gap => gap.owner === 'none'));
    const unchecked = priority.filter(row => row.gaps.length === 0 && row.unchecked);
    const count = (predicate: (row: MoveRow) => boolean) => rows.filter(predicate).length;
    const lines: string[] = [];
    lines.push('# 83a. Move balance audit: every move the game can use');
    lines.push('');
    lines.push('<!-- GENERATED by scripts/audit-move-mechanics.ts (pnpm run audit:move-mechanics -- --write). Do not hand-edit:');
    lines.push('     `--check` fails when this file is stale. The Bulbapedia verdicts live in');
    lines.push('     scripts/audit-move-mechanics.reference.ts. -->');
    lines.push('');
    lines.push('The table behind [doc 83](83-move-balance.md): each move any route reaches, the');
    lines.push('doc-83 categories `getMoveMechanics` puts it in, where its fields come from, who');
    lines.push('uses it, and what could go wrong with it. The routes are every species\' level-up');
    lines.push('learnset (`relearnableMoves` at level 100: the newest generation\'s level-up list,');
    lines.push('then `filterImplementedMoves`), egg moves, TM discs, the enemy kits of every spawn table');
    lines.push('at every level a run spawns it (main quest, story runs and descents, weekly raids,');
    lines.push('the Pit), the boss kits, the dojo\'s bouts, and the starters and partners by level 20.');
    lines.push('');
    lines.push('## Summary');
    lines.push('');
    lines.push(`- **${rows.length}** moves; **${count(row => row.eos)}** have an Explorers of Sky row (\`PMD_MOVE_DATA\`).`);
    lines.push(`- **${count(row => row.usage.enemies.size + row.usage.bosses.size + row.usage.dojo.size > 0)}** are in an enemy, boss or dojo kit; **${count(row => row.usage.starters.size > 0)}** reach a starter or partner by level 20.`);
    lines.push(`- **${count(row => row.risks.length > 0)}** carry a risk flag: ${count(row => row.risks.some(r => r.startsWith('chain')))} can chain-disable, ${count(row => row.risks.some(r => r.startsWith('KO')))} can one-shot, ${count(row => row.risks.some(r => r.startsWith('wall')))} reach past walls.`);
    lines.push(`- **${priority.length}** are in the priority subset (used by an enemy or a starter, or risk-flagged). Of those, **${differing.length}** differ from Bulbapedia's Mystery Dungeon data or the doc-83 rule, **${unowned.length}** of them in a way no category ticket owns, and **${unchecked.length}** are candidates not yet checked against Bulbapedia.`);
    lines.push('');
    lines.push('## How to read the table');
    lines.push('');
    lines.push('- **EoS:** ✓ when Explorers of Sky has the move. Doc 83 §2 confines the balance rules to the moves without it.');
    lines.push('- **Categories:** the doc-83 §3 rule files the move sits in (`MOVE_MECHANIC_CATEGORIES`).');
    lines.push('- **Not from the dex:** every field whose value comes from an override row (`override`), a committed EoS fact (`eos`) or a category rule (`rule`). Every field not listed is the gen-9 dex fallback.');
    lines.push('- **Reached by:** `L` level-up learnsets and `E` egg learnsets (species counts), `TM` a disc.');
    lines.push('- **Enemies:** the species whose spawn kit carries it, then bosses and dojo opponents.');
    lines.push('- **Starters by Lv 20:** quiz starters and partners whose level-5 kit or level-up moves through 20 carry it.');
    lines.push(`- **Risk:** \`chain <status>\` lays a turn-costing state of §5.1; \`KO self\` is an explosion, which can knock out its own user (every other price stops at 1 HP, §3.16); \`KO reflected\` (one use sends back at least the whole hit its user survived: Counter, Payback, Mirror Coat, the Bide wait, Comeuppance); \`KO fixed\`, \`KO one-hit\` or \`KO n% HP\` when one use deals more than half a same-level target's HP (Arceus against Arceus, STAB, neutral, top roll, no crit, every strike, at levels ${REFERENCE_LEVELS.join(', ')}); \`wall room\` or \`wall floor\` reaches bodies by room or floor range.`);
    lines.push('- **Check:** for the priority subset only. `same` found no difference; `differs` names who owns the fix; `unchecked` is a damaging move in no category whose dex effect is handled nowhere by name, which plays as plain damage and still wants a Bulbapedia check.');
    lines.push('');
    lines.push('## Differences');
    lines.push('');
    lines.push('Grouped by the doc-83 category that owns the fix. Each "no category ticket" row is a candidate under Needs a decision, and Open items names the ticket each row is tracked by.');
    const owners = [...new Set(differing.flatMap(row => row.gaps.map(gap => gap.owner)))].sort((a, b) =>
        a === 'none' ? -1 : b === 'none' ? 1 : OWNER_LABEL[a].localeCompare(OWNER_LABEL[b], 'en'),
    );
    for (const owner of owners) {
        lines.push('');
        lines.push(`### ${OWNER_LABEL[owner]}`);
        lines.push('');
        lines.push('| Move | Gap | File | Source |');
        lines.push('|---|---|---|---|');
        for (const row of differing) {
            for (const gap of row.gaps.filter(g => g.owner === owner)) {
                const source = gap.source.startsWith('http') ? `[Bulbapedia](${gap.source})` : gap.source;
                lines.push(`| ${cell(row.name)} | ${cell(gap.gap)} | \`${gap.file}\` | ${source} |`);
            }
        }
    }
    lines.push('');
    lines.push('## Not yet checked against Bulbapedia');
    lines.push('');
    lines.push('Damaging priority moves in no doc-83 category whose dex effect (quoted) no turn-system or pokemon-data file names. Each plays as plain damage today. A check adds the move to `audit-move-mechanics.reference.ts` with the page it read.');
    lines.push('');
    if (unchecked.length === 0) {
        lines.push('None today.');
    } else {
        lines.push('| Move | EoS | Dex says | Enemies | Starters by Lv 20 |');
        lines.push('|---|---|---|---|---|');
        for (const row of unchecked) {
            lines.push(`| ${cell(row.name)} | ${row.eos ? '✓' : ''} | ${cell(row.unchecked ?? '')} | ${cell(enemiesCell(row.usage))} | ${cell(names(row.usage.starters))} |`);
        }
    }
    lines.push('');
    lines.push(...renderTracking(rows, tracking));
    lines.push('');
    lines.push('## Every move');
    lines.push('');
    lines.push('| Move | EoS | Categories | Not from the dex | Reached by | Enemies | Starters by Lv 20 | Risk | Check |');
    lines.push('|---|---|---|---|---|---|---|---|---|');
    for (const row of rows) {
        lines.push(
            `| ${cell(row.name)} | ${row.eos ? '✓' : ''} | ${cell(row.categories.join(', '))} | ${cell(row.sources.join(', '))} | ${cell(reachCell(row.usage))} | ${cell(enemiesCell(row.usage))} | ${cell(names(row.usage.starters))} | ${cell(row.risks.join(', '))} | ${cell(checkCell(row))} |`,
        );
    }
    lines.push('');
    return lines.join('\n');
}

// ─── Entry ─────────────────────────────────────────────────────────────────

export async function run(argv: readonly string[]): Promise<number> {
    const rows = classify(await enumerateMoves(shippedSources()));
    const text = renderAudit(rows);
    const path = join(APP, AUDIT_DOC_PATH);
    if (argv.includes('--check')) {
        let current = '';
        try {
            current = readFileSync(path, 'utf8');
        } catch {
            // Missing reads as stale.
        }
        if (current !== text) {
            console.error(`✗ ${AUDIT_DOC_PATH} is stale: run pnpm run audit:move-mechanics -- --write`);
            return 1;
        }
        console.log(`✓ ${AUDIT_DOC_PATH} is current (${rows.length} moves)`);
        return 0;
    }
    if (argv.includes('--write')) {
        writeFileSync(path, text);
        console.log(`wrote ${AUDIT_DOC_PATH} (${rows.length} moves)`);
        return 0;
    }
    const priority = rows.filter(row => row.priority);
    console.log(`${rows.length} moves, ${priority.length} in the priority subset`);
    for (const row of priority) {
        for (const gap of row.gaps) console.log(`  differs  ${row.name}: ${gap.gap} (${OWNER_LABEL[gap.owner]}, ${gap.file})`);
    }
    for (const row of priority) if (row.gaps.length === 0 && row.unchecked) console.log(`  unchecked  ${row.name}: ${row.unchecked}`);
    return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    run(process.argv.slice(2)).then(
        code => process.exit(code),
        (error: unknown) => {
            console.error(error);
            process.exit(1);
        },
    );
}
