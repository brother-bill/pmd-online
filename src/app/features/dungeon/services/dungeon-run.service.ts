import { Injectable, computed, inject, signal, type Provider } from '@angular/core';
import { LOG_SIDES, type LogLine, type LogParamValue } from '../../../shared/lib/log-line/log-line';
import { foldedMessages } from '../../../shared/lib/log-line/fold-ticks';
import type { TurnMessage } from '../../../shared/types/turn-message';
import { GUILD_NIGHT_REPORT } from '../../multiplayer/services/guild-night-report';
import type { DojoStartPayload, RunStartPayload } from '../../multiplayer/lib/protocol';
import type { DojoRuleset as ArenaRuleset } from '../../../shared/config/dojo/dojo.config';
import { PIT_ORDER_FIXED, type Mission, type PitRunOrder, type SeededKitItem, type SeededRun } from '@singularity/pmd-contracts';
import type { DungeonMissionPlan } from '../../../shared/lib/mission-ledger/run-missions';
import type { DungeonDef, SpawnEntry } from '../../../shared/config/dungeon-registry';
import type { ExperienceCatchUp } from '../../../shared/lib/xp-engine/xp-engine';
import type { CapRunKind } from '../lib/progression/first-clear-cap';
import type { PmdRunShortcuts, PmdRunState } from '../../../core/services/database/database.service';
import { RUN_COATS_TAKEN_MAX } from '../../../core/services/database/database.schema';
import { sharedFloorTaken, type FloorTaken } from '../../../shared/lib/floor-taken/floor-taken';
import { withRecruitAsk, withoutRecruitAsk, type PmdRecruitAsk, type ShinyCoat } from '../../../shared/lib/recruit-ask/recruit-ask';
import { parkedRunResume, type RunResume } from './parked-resume';
import { MoveRankLedger } from '../lib/progression/move-rank-ledger';
import { partyShortcutRecord, type ShortcutWord } from '../lib/rescue-shortcut/rescue-shortcut';
import { RUN_IN_PLAY, type RunInPlay } from '../../../core/services/sync/run-in-play';
import { BALANCE } from '../../../shared/config/balance.config';
import {
    bandFloorFor,
    bossLevel,
    dungeonBossLevel,
    dungeonExpLadderScale,
    dungeonLevel,
    enemyLevelForFloor,
    openingFloorLevelEase,
    DEFAULT_RAMP_FLOORS,
    getDungeonById,
    tilesetForFloor,
} from '../../../shared/config/dungeon-registry';
import {
    storyDescentDungeon,
    storyDescentFor,
    storyDescentLevel,
    type StoryDescentDef,
} from '../../story/config/story-descents.config';
import { PLAYED_BEATS } from '../../../core/services/story/played-beats';
import { DungeonSpawnTablesService } from './dungeon-spawn-tables.service';
import { canLiveWild, getPMDSpriteInfo } from '../../../shared/lib/pokemon-data';
import { floorSeedFrom, freshSeed } from '../../../shared/lib/util/rng';
import { offlineSeeds, runSeedRecord, type LayoutSource, type RunSeedRecord, type RunSeeds } from '../../../shared/lib/run-seeds/run-seeds';
import { noRunNumberExtra, type NoRunNumber } from '../../../shared/lib/registry/run-number';
import { numberAskDay as askDayFor, type LateNumber } from '../../../shared/lib/registry/late-number';
import { GAME_CLOCK } from '../../../core/services/clock/game-clock';
import { floorContentsSeed, freshContentsSalt } from '../lib/floor-contents';
import { NO_FLOOR_BOOSTS, hasFloorBoosts, type FloorBoosts } from '../../../shared/lib/items/exclusive-floor-boosts';
import { hasLiveHands } from '../../../core/services/save/parked-hands';
import { pitGuardianStrength, pitWildStrength } from '../lib/pit-strength';
import type { FoeStrength } from '../lib/turn-system/entity-types';
import { NATURAL_REGEN, type NaturalRegenRule } from '../lib/turn-system/natural-regen';
import { doughSeedWorksIn } from '../lib/floor-dressing';
import {
    SEEDED_REFUSAL_KEYS,
    SEEDED_RUN_ID,
    seededKit,
    seededModifier,
    seededRampFloor,
    seededRunRefusal,
    seededSegmentDef,
} from '../lib/seeded-run';
import { GENERATOR_VERSION } from '../lib/dungeon-generator/generator-version';
import type { PokemonConfig, WeightedPokemonConfig } from '../../../shared/config/pokemon.config';
import {
    isPitBossFloor,
    isPitMiniBossFloor,
    isPitRestFloor,
    isPitRestockFloor,
    pitDungeonLevel,
    pitBossLevel,
    pitEnemyLevel,
    pitFloorInBand,
    pitFoeScale,
    pitRestockStretch,
    pitFloorDef,
    pitSegmentSlot,
    PIT_ID,
    type PitMiniBossRule,
    type PitRestRule,
} from '../../../shared/config/pit-config';
import {
    RAID_DUNGEON_LEVEL,
    RAID_ID,
    raidBossLevel,
    raidDungeonDef,
    raidEnemyLevel,
} from '../../../shared/config/raid-config';
import type { ResolvedRaidWeek } from './raid-schedule.service';
import {
    dojoDungeonDef,
    getDojoBout,
    DOJO_KIT,
    getDojoRuleset,
    type DojoBout,
} from '../../../shared/config/dojo/dojo.config';
import { tutorialDungeonDef } from '../../story/config/tutorial.config';
import { isStoryRunId, storyRun } from '../../story/config/story-runs.config';
import { storyMissionTally, type PartyStoryWord, type StoryMissionTally } from '../../story/lib/party-story';
import type { StoryRunDef } from '../../story/config/story-runs.config';
import { RUN_MEAL, RUN_REST } from '../../../core/services/town-ledger/run-provisions';
import {
    cafeMealFloorsLeft,
    cafeMealLastFloor,
    cafeMealRunOf,
    type CafeMealRun,
} from '../../../shared/lib/cafe-meal/cafe-meal';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { isRecord } from '../../../shared/lib/util/is-record';
import { slotScopedKey } from '../../../core/services/save-slots/save-slot-pointer';

/**
 * State of the active main-quest dungeon run (design doc 02).
 * The dungeon scene reads this to pick tileset, spawn pool, enemy levels,
 * and to route floor 5's stairs onto the boss floor. Null dungeon = the
 * legacy free-roam debug mode (endless floors, debug spawn pool).
 */
/** Quicksave payload handed to the scene on a resumed run: `parked-resume.ts`, re-exported here. */
export type { RunResume } from './parked-resume';

/**
 * ════ The previous expedition's combat log ════════════════════════════════
 *
 * Kept for the hub's "Last Expedition" page (`LastRunLogDialogComponent`).
 *
 * ── Lifecycle ────────────────────────────────────────────────────────────
 *
 * ONE slot. `DungeonTurnStore.endDungeon()` hands it here (`recordLastRun`)
 * the moment a live run closes — a clear, an escape, a defeat, a Rest, a
 * forfeited spar — and the next run's close overwrites it. Starting a run does NOT clear it: the old
 * log stays readable until there is a newer one to replace it with, so a
 * run abandoned by a reload leaves the previous log standing rather than
 * an empty page. A co-op revive reopens the run and the eventual second
 * close overwrites the first capture with the fuller log, which is the same
 * rule rather than a special case.
 *
 * ── Bounds ───────────────────────────────────────────────────────────────
 *
 * The newest `LAST_RUN_LOG_LINES` lines, then trimmed from the oldest end
 * until the serialised slot fits `LAST_RUN_LOG_MAX_CHARS`. So the stored
 * size is capped no matter how long the run or how long the names in its
 * params were, and there is never more than one run on disk.
 *
 * ── Storage ──────────────────────────────────────────────────────────────
 *
 * localStorage, not the save: this is a convenience for the device the run
 * was played on, and a combat log riding every `pmd/save` snapshot to the
 * backend is exactly the save growth this must not cause. It is stored as
 * the `{ key, params }` pairs the store holds (doc 30 §1.7), never as prose,
 * so a language switch re-translates it like live scrollback. A slot that
 * fails the shape check on read is treated as no slot at all.
 */
export const LAST_RUN_LOG_KEY = 'pmd.dungeon.lastRunLog';
// Per save slot (`slotScopedKey`); slot 1 keeps this bare key.

/** Lines kept: what a reader can reasonably page through. */
export const LAST_RUN_LOG_LINES = BALANCE.lastRunLogLines;

/** Stored-slot bound in UTF-16 code units; params may contain long names. */
export const LAST_RUN_LOG_MAX_CHARS = BALANCE.lastRunLogMaxChars;

/** Lines per page on the hub's page — twice the defeat dialog's five. */
export const LAST_RUN_LOG_PAGE_SIZE = BALANCE.lastRunLogPageSize;

/** Bumped when the stored shape changes; an older slot then reads as empty. */
const LAST_RUN_LOG_VERSION = 1;

/**
 * How the run ended, as the page words it. `left` is a close with no end
 * reason: a Rest that parked the run, a forfeited spar, a scene torn down.
 */
export type LastRunOutcome = 'defeat' | 'clear' | 'escape' | 'left';

export interface LastRunLog {
    /** Registry display name, or null for a run with no dungeon def (dojo). */
    dungeonName: string | null;
    outcome: LastRunOutcome;
    /** The floor the run closed on. */
    floor: number;
    /** Lines, oldest first — the newest ones kept when the run was longer. */
    lines: TurnMessage[];
    /** True when older lines were dropped to fit the bounds. */
    truncated: boolean;
}

/** The subset of `Storage` this module touches. */
export type LastRunLogStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/**
 * Snapshot a closing run into the bounded slot. Lines are copied, so the
 * store's own array (and anything holding it) is never shared.
 */
export function captureLastRunLog(
    run: { dungeonName: string | null; outcome: LastRunOutcome; floor: number },
    messages: readonly TurnMessage[],
    limits: { lines: number; chars: number } = {
        lines: LAST_RUN_LOG_LINES,
        chars: LAST_RUN_LOG_MAX_CHARS,
    },
): LastRunLog {
    const rows = foldedMessages(messages);
    let lines = rows.slice(-limits.lines);
    let truncated = lines.length < rows.length;
    const size = (kept: TurnMessage[]) =>
        serialise({ ...run, lines: kept, truncated: true }).length;
    // Oldest lines go first, a quarter at a time: a handful of passes even
    // for a slot that is wildly over, and the newest lines always survive.
    while (lines.length > 0 && size(lines) > limits.chars) {
        lines = lines.slice(Math.max(1, Math.floor(lines.length / 4)));
        truncated = true;
    }
    return { ...run, lines, truncated };
}

function serialise(log: LastRunLog): string {
    return JSON.stringify({ v: LAST_RUN_LOG_VERSION, ...log });
}

/** `window.localStorage`, or null where storage is absent or blocked. */
export function defaultLastRunLogStorage(): LastRunLogStorage | null {
    try {
        return typeof localStorage === 'undefined' ? null : localStorage;
    } catch {
        // Safari in private mode throws on the property itself.
        return null;
    }
}

/** Write the slot, or clear it with null. A full or blocked quota costs the page, nothing more. */
export function writeLastRunLog(storage: LastRunLogStorage | null, log: LastRunLog | null): void {
    try {
        if (log) storage?.setItem(slotScopedKey(LAST_RUN_LOG_KEY), serialise(log));
        else storage?.removeItem(slotScopedKey(LAST_RUN_LOG_KEY));
    } catch {
        /* see above */
    }
}

/** Read the slot, shape-checked; null when there is nothing usable. */
export function readLastRunLog(storage: LastRunLogStorage | null): LastRunLog | null {
    try {
        const raw = storage?.getItem(slotScopedKey(LAST_RUN_LOG_KEY));
        if (!raw || raw.length > LAST_RUN_LOG_MAX_CHARS) return null;
        const parsed: unknown = JSON.parse(raw);
        if (!isRecord(parsed) || parsed['v'] !== LAST_RUN_LOG_VERSION) return null;
        const { dungeonName, outcome, floor, lines, truncated } = parsed;
        if (dungeonName !== null && typeof dungeonName !== 'string') return null;
        if (!isOutcome(outcome)) return null;
        if (!isWholeNumber(floor) || typeof truncated !== 'boolean') return null;
        if (!Array.isArray(lines) || lines.length > LAST_RUN_LOG_LINES) return null;
        if (!lines.every(isTurnMessage)) return null;
        return { dungeonName, outcome, floor, lines, truncated };
    } catch {
        return null;
    }
}

function isWholeNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isOutcome(value: unknown): value is LastRunOutcome {
    return value === 'defeat' || value === 'clear' || value === 'escape' || value === 'left';
}

function isTurnMessage(value: unknown): value is TurnMessage {
    if (!isRecord(value) || !isWholeNumber(value['turn'])) return false;
    return (value['times'] === undefined || isWholeNumber(value['times'])) && isLogLine(value, 0);
}

/** A line nests a line only as a translated param, so a shallow cap is plenty. */
const MAX_PARAM_DEPTH = 4;

function isLogLine(value: unknown, depth: number): value is LogLine {
    if (!isRecord(value) || typeof value['key'] !== 'string') return false;
    const params = value['params'];
    if (params === undefined) return true;
    if (!isRecord(params)) return false;
    return Object.values(params).every(param => isParam(param, depth));
}

function isParam(value: unknown, depth: number): value is LogParamValue {
    if (typeof value === 'string') return true;
    if (typeof value === 'number') return Number.isFinite(value);
    // An entity ref (doc 69 §5.1): a side and the name it prints.
    if (isRecord(value) && 'ref' in value) {
        return (LOG_SIDES as readonly unknown[]).includes(value['ref']) && typeof value['name'] === 'string';
    }
    return depth < MAX_PARAM_DEPTH && isLogLine(value, depth + 1);
}

/**
 * A seeded attempt the save already holds (doc 87 §4.1, SR-3), handed to
 * `startSeededRun`: the contents salt it rolled its items from, the
 * checkpoint a reload resumes, and the play time it had banked.
 */
export interface SeededRunAttempt {
    readonly salt: number | null;
    readonly resume?: RunResume | null;
    readonly elapsedMs?: number;
    /**
     * A recorded attempt's `attemptKey` (doc 87 §5.2, SR-5): the scene
     * reports each new floor and the end under it. Absent for an attempt
     * that is never recorded (phase 1: offline, or a guest).
     */
    readonly attemptKey?: string;
    /** The week's one rewarded attempt (doc 87 §10.3), as its ticket marked it. */
    readonly rewarded?: boolean;
    /** A rewarded attempt opened after the week had paid (doc 87 §12): it ranks and pays nothing. */
    readonly paidBefore?: boolean;
}

@Injectable({ providedIn: 'root' })
export class DungeonRunService implements RunInPlay {
    /**
     * The previous run's log, bounded — see "The previous expedition's
     * combat log" above. Read from storage at construction so a reload keeps
     * it; survives `startRun`/`endRun` on purpose.
     */
    private readonly _lastRunLog = signal<LastRunLog | null>(
        readLastRunLog(defaultLastRunLogStorage()),
    );
    readonly lastRunLog = this._lastRunLog.asReadonly();

    private readonly _dungeon = signal<DungeonDef | null>(null);
    /** The story descent this run is (doc 68 §3.9, `story-descents.config.ts`), or null. */
    private readonly _descent = signal<StoryDescentDef | null>(null);
    readonly descent = this._descent.asReadonly();
    private readonly _onBossFloor = signal(false);
    /**
     * Per-run seed: floors derive from it (shared-seed MP + rescues, doc 10).
     * It is the LAYOUT seed (doc 87 §9.2.1): for a salted expedition, the
     * server's answer for the public seed below, and otherwise the public
     * seed itself.
     */
    private readonly _runSeed = signal<number>(0);
    /** The seed the player sees and shares (`publicSeed`), and how the layout seed came from it. */
    private _publicSeed = 0;
    private _layoutSource: LayoutSource = 'offline';
    /**
     * This visit's contents salt (`floor-contents.ts`): a fresh number for
     * every run start, so a shared seed (an expedition code, a rescue, a
     * resume) replays its layout and its Pokémon but never its items or its
     * shiny coats (owner 2026-12-07 and 2026-12-10, epic #84). Null only for
     * the authored modes, the tutorial and the dojo, whose floors replay
     * everything, and between runs. In a party the starter's salt is
     * everyone's (`setContentsSalt`).
     */
    private _contentsSalt: number | null = null;
    /**
     * The salt this visit's shiny COATS roll on (`floor-contents.ts`), when
     * it is not the contents salt: a parked run's resume puts back the salt
     * it was parked with (owner 2026-12-19, epic #85), so the floors keep
     * their coats while the items roll again. Null = the contents salt, which
     * every run start and every follower without the field gets.
     */
    private _coatSalt: number | null = null;
    /**
     * The key of the server's number for this run (doc 28 §3.1.4), when the
     * coat salt above is that number: its starter was given it before the
     * first floor, a follower took the starter's, or a resume put the parked
     * one back. Null = a run with no number, which keeps the game's own salt.
     */
    private _numberKey: string | null = null;
    /**
     * The number a run that started with none was given on its way, for the
     * floors from its `fromFloor` on (`LateRunNumber`). The salt above stays:
     * the floors before it rolled on it, and what was taken on them goes by it.
     */
    private _lateNumber: LateNumber | null = null;
    /** The first game day a run with no number may ask for one on its way, or null for never (`numberAskDay`). */
    private _numberAskDay: string | null = null;
    private readonly gameClock = inject(GAME_CLOCK);
    /** Why a run whose starter asked for a number has none, or null where nobody here knows (`noNumberWhy`). */
    private _noNumberWhy: NoRunNumber | null = null;
    /**
     * What the team's exclusive items raise on this run's floors (doc 88 §8,
     * EX-6d), worked out once as the run starts and never again until the
     * next start: a floor is rebuilt from its seed (a leader's retry, a
     * rejoiner) and must come out the same. In a party the starter's word is
     * everyone's (`setFloorBoosts`). None until something says otherwise, so
     * the tutorial, a dojo bout, a spar and a seeded run never have any.
     */
    private _floorBoosts: FloorBoosts = NO_FLOOR_BOOSTS;
    /**
     * The coat draws on one floor whose shiny was knocked out
     * (`noteCoatTaken`), so a park can record them and its resume rolls them
     * plain (`coatsTakenOn`). Only the latest floor's: a later floor is
     * rebuilt from nothing, and only the parked floor is built again.
     */
    private _coatsTaken: { floor: number; draws: Set<number> } | null = null;

    /**
     * The boss floor whose boss joined this save, or whose Pit trial paid
     * it, on this run (`noteBossTaken`): a park records it, so its resume
     * offers and pays that boss no second time (owner 2026-12-23).
     */
    private _bossTakenFloor: number | null = null;

    /**
     * What this run's shortcuts skipped so far, and the floor the last one
     * came out on (doc 105, `noteShortcut`), or null before the first: a park
     * records it, so its resume still walks at least half of the way.
     */
    private _shortcuts: PmdRunShortcuts | null = null;
    /** Roster ids of the members sent home on this run (`PmdRunState.sentHome`). */
    private _sentHome: readonly string[] = [];

    /**
     * What the run's shortcuts are worked out from beside its jobs
     * (`ShortcutWord`): the same for every member, whoever is asked. Undefined
     * until somebody says; null when the starter's build does not know
     * shortcuts, and then the run has none.
     */
    private _shortcutWord: ShortcutWord | null | undefined;

    /**
     * Beaten shinies the player has not answered yet (`openRecruitAsk`): a
     * park records them, so its resume asks again (`PmdRunState.recruitAsks`).
     */
    private _recruitAsks: PmdRecruitAsk[] = [];

    /**
     * Those of them nobody has put to the player on this visit yet: the ones
     * the run was parked with, and a knockout heard of only by catching up
     * (`takeUnaskedRecruits`).
     */
    private _unaskedRecruits: PmdRecruitAsk[] = [];

    /**
     * The shinies of this run that already joined this save, as the save
     * tells it (`setShiniesJoined`): they come back plain on every floor,
     * also on a visit that has no parked row to say so.
     */
    private _shiniesJoined: readonly ShinyCoat[] = [];

    /**
     * What the run had taken on the floor it was resumed on, as the whole
     * party is told it (`RunStartPayload.floorTaken`), or null.
     */
    private _floorTaken: { floor: number; taken: FloorTaken } | null = null;
    /** Endless-mode state (pit-config): 0 = not a pit run. */
    private readonly _pitFloor = signal(0);
    /** The order this Pit run's dungeons come in, kept to its end (`pitOrder`). */
    private _pitOrder: PitRunOrder = {};
    /** Seeded-run state (doc 87 §4.1, `startSeededRun`): the day's or the week's run, or null. */
    private readonly _seeded = signal<SeededRun | null>(null);
    /** The seeded run's floor, for its skin and its ramp (`seededAdvanceTo`); 0 outside one. */
    private readonly _seededFloor = signal(0);
    /** The seeded run's clock (`seededElapsedMs`): time banked by a resume, and when this visit's started. */
    private _seededClock: { baseMs: number; from: number | null } = { baseMs: 0, from: null };
    /** The recorded seeded attempt's key (`seededAttemptKey`), or null for one never recorded. */
    private _seededAttemptKey: string | null = null;
    /** The recorded attempt is the week's rewarded one (`seededRewarded`). */
    private _seededRewarded = false;
    /** …and the week had paid before it opened (`seededPays`). */
    private _seededPaidBefore = false;
    private readonly _tutorial = signal(false);
    /** Weekly-raid state (raid-config): the ISO week key, or null. */
    private readonly _raidWeekKey = signal<string | null>(null);
    /** Dojo state (dojo-config): the bout id being fought, or null. */
    private readonly _dojoBoutId = signal<string | null>(null);
    /** Open mat (doc 25 §5.1): this bout runs with no level sync at all. */
    private readonly _dojoUnrestricted = signal(false);
    private readonly _sparring = signal<DojoStartPayload | null>(null);
    readonly sparring = this._sparring.asReadonly();
    private _resume: RunResume | null = null;
    private readonly crashReports = inject(CrashReportService);
    /** The generated spawn tables, loaded on demand (`buildEnemyPool`). */
    private readonly spawnTables = inject(DungeonSpawnTablesService);
    /** What the run takes from town (`RUN_MEAL`, `RUN_REST`). */
    private readonly meal = inject(RUN_MEAL);
    private readonly rest = inject(RUN_REST);
    /** This save's played beats: whether a descent's dark band is lit (`applyStoryDescent`). */
    private readonly playedBeats = inject(PLAYED_BEATS);
    /** A raid that reaches its boss is taking part in guild night (doc 107 §2). */
    private readonly guildNight = inject(GUILD_NIGHT_REPORT);

    /**
     * Well rested (doc 58 §4.2, item 5) for THIS run: the max-belly bonus,
     * 0 unless the run took the stamp.
     *
     * Only `startRun` arms the take — a registry dungeon, a rescue, a party
     * run, i.e. a `capRunKind()` of `'expedition'`. The pit, a raid, a dojo
     * bout and a spar never arm it, so the stamp waits for the next
     * expedition. A resume disarms it and carries the saved bonus instead
     * (`setResume`): coming back to a parked run is the same run, not a new
     * night's worth of it.
     *
     * The stamp is SPENT when the run's first floor is built
     * (`takeRestedBellyBonus`), not inside `startRun`: that is synchronous,
     * and a run start that never reaches the dungeon spends nothing.
     */
    private _restedArmed = false;
    private _restedBellyBonus = 0;
    /** Bumped by every run start/end, so a take that lands late is dropped. */
    private _restedRun = 0;
    /**
     * A Zosma café meal (#4189, doc 75 §4.3) for THIS run, on Well rested's
     * path exactly: armed by `startRun` for an expedition only, spent when
     * the first floor is built (`takeCafeMeal`), carried by a resume. Held
     * as the LAST floor its buff runs on, so the floors left are a function
     * of the floor (`cafeMealOn`) and rebuilding a floor spends none. Any
     * run start or end clears it: the meal ends on leaving the dungeon.
     */
    private _mealArmed = false;
    /**
     * The run's move rank points (doc 87 §5, `MoveRankLedger`): a fresh one
     * at every run start and end, the parked run's unbanked points on a
     * resume (`setResume`). Read through `moveRankLedger`, which hides it
     * outside a run and in a dojo bout or a spar.
     */
    private _moveRanks = new MoveRankLedger();
    /** Moves bought from the Pit's relearner this run (`tutorMovesLeft`). */
    private _tutorMoves = 0;
    /** The floor of this run's last refill from storage, 0 before the first (`restockOpen`). */
    private _restockFloor = 0;
    private readonly _cafeMeal = signal<{ dish: string; lastFloor: number } | null>(null);
    /**
     * The floor a Dough Seed was eaten on (#6643), or null: the next floor
     * built past it lays extra Poké piles (`takeDoughSeed`). Held as the
     * floor it was eaten on, the café meal's way, so rebuilding THAT floor
     * spends nothing. Run-scoped only: any run start or end clears it, and
     * a resume does not carry it (persisting it would be a `pmdRunState`
     * schema bump, deliberately not made).
     */
    private _doughEatenOn: number | null = null;
    /**
     * A seed the NEXT seedless run start must take, then forget (e2e).
     *
     * Three specs used to "pin the seed" by calling `startRun` themselves
     * between the dungeon list and the party panel's "Enter!". That never
     * worked: Enter! runs `HubWorldScene.launchRun`, which calls `startRun`
     * again with no seed of its own, so the pin was overwritten a moment
     * later by a fresh `Math.random()` — and `secondary-terrain`, which
     * needs a floor with water on it, was left playing the same lottery its
     * header said it had stopped playing (it lost three attempts on shard 4
     * of frontend-deploy run 35548849792).
     *
     * A pin has to survive the run start the UI itself makes, so it lives
     * here rather than in a spec, one-shot so a later run is random again.
     * Everything else about entry stays the real thing: the dungeon list,
     * the party panel, the scene, the tileset.
     */
    private _pinnedSeed: RunSeeds | null = null;

    /**
     * Is this a PARTY run (doc 10 §1: leader-only, no local allies)? A latch,
     * not a read of `peers()`: true when a party with peers was present as
     * the run started, or at any point during it, and it stays true until the
     * run ends. `peers()` is presence, which a link blip empties, and a floor
     * built in that gap used to field the saved party on one screen only
     * (doc 51 §3 E). Fed by `notePartyPresence`; read by `mayFieldLocalAllies`.
     */
    private readonly _partyRun = signal(false);
    readonly partyRun = this._partyRun.asReadonly();
    /** The session's last word on `notePartyPresence`, for the next run start. */
    private _partyPresent = false;

    readonly dungeon = this._dungeon.asReadonly();
    readonly onBossFloor = this._onBossFloor.asReadonly();
    readonly isActive = computed(() => this._dungeon() !== null);

    /** A run is being played (`RUN_IN_PLAY`): the cloud save's background checkpoint waits for its end. */
    inPlay(): boolean {
        return this.isActive();
    }
    readonly isPit = computed(() => this._pitFloor() > 0);
    /** A Daily Descent or a Weekly Trial (doc 87 §4.1, `startSeededRun`). */
    readonly isSeeded = computed(() => this._seeded() !== null);
    /**
     * The week's omen this run is played under (doc 95 §1.3, RM-2:
     * `seededModifier`), or null outside a Weekly Trial or before the first
     * omen week. The scene hands it to the engine as the floor starts.
     */
    readonly seededModifier = computed(() => seededModifier(this._seeded()));
    readonly isTutorial = computed(() => this._tutorial());
    readonly isRaid = computed(() => this._raidWeekKey() !== null);
    readonly isDojo = computed(() => this._dojoBoutId() !== null || this._sparring() !== null);
    /**
     * A story run (`story-runs.config.ts`, doc 68 §1.2): an authored chase
     * under its own id, never a registry dungeon. Read from the def's id, so
     * every run start (each sets the def) clears it with no flag to reset.
     */
    readonly isStoryRun = computed(() => isStoryRunId(this._dungeon()?.id));

    /**
     * Which entry rule governs this run's levels. Only an `'expedition'` —
     * a registry dungeon entered as itself, rescues and party runs included —
     * takes the first-clear cap (doc 02 §3.1); the other modes never take it.
     */
    capRunKind(): CapRunKind {
        if (this.isTutorial()) return 'tutorial';
        if (this.isStoryRun()) return 'story';
        if (this.isSeeded()) return 'seeded';
        if (this.isPit()) return 'pit';
        if (this.isRaid()) return 'raid';
        if (this.isDojo()) return 'dojo';
        return 'expedition';
    }

    /**
     * How fast the team heals by itself in this run: one rule for every
     * kind, the Pit, dojo bouts and spars included (owner 2026-12-29, "it
     * should be consistent").
     */
    naturalRegenRule(): NaturalRegenRule {
        return NATURAL_REGEN;
    }

    /**
     * `PartySessionService` reports whether a party with peers is present
     * (active, and at least one peer's presence heard). Present during a run
     * latches `partyRun`; the value is also kept for the next run start. An
     * absent report never clears the latch — only the run ending does.
     */
    notePartyPresence(present: boolean): void {
        this._partyPresent = present;
        if (present && this.isActive() && !this.isTutorial() && !this.isSeeded()) this._partyRun.set(true);
    }

    /**
     * Force the seed the next run started WITHOUT one will use: a mission
     * code's resolved seeds (`RescueCodeService.startMissionRun`), or a bare
     * number from e2e (`__pmdTestApi.pinNextRunSeed`), which is an OFFLINE
     * seed: its own layout seed, no request (doc 87 §9.2.3), so the e2e floor
     * seeds build what they always built. Pass null to drop an unused pin.
     */
    pinNextRunSeed(seed: number | RunSeeds | null): void {
        this._pinnedSeed = typeof seed === 'number' ? offlineSeeds(seed) : seed;
    }

    /** Is a seed pinned for the next seedless run start? The gate then asks for no fresh one. */
    hasPinnedSeed(): boolean {
        return this._pinnedSeed !== null;
    }

    /**
     * The seed a run start takes: an explicit one (a rescue replay, a
     * teammate's broadcast, a resumed quicksave) always wins, then a pin,
     * then a fresh roll. The pin is consumed either way.
     */
    private _runInstanceId = '';
    private _partyVotesEnabled = false;
    partyVotesEnabled(): boolean { return this._partyVotesEnabled; }
    setPartyVotesEnabled(enabled: boolean): void { this._partyVotesEnabled = enabled; }

    /** Allocated by the starter; shared by every follower independently of terrain seed. */
    runInstanceId(): string { return this._runInstanceId; }
    setRunInstanceId(id: string): void { this._runInstanceId = id; }

    /**
     * `contents` is whether the run rolls its items and shiny coats on a
     * salt of its own (`floor-contents.ts`): every run but the authored ones.
     *
     * A bare number is a layout seed played as given, offline (every mode
     * but a fresh expedition, and a run that knows only its layout seed);
     * `RunSeeds` carry the public seed beside it. Returns the layout seed.
     */
    private seedForNewRun(runSeed?: number | RunSeeds, contents: 'salted' | 'replayed' = 'salted'): number {
        this._runInstanceId = crypto.randomUUID();
        this._takenUpFrom = null;
        this._followingParty = false;
        this._lateToParty = false;
        this._arrivesInArena = false;
        this._contentsSalt = contents === 'salted' ? freshContentsSalt() : null;
        this.setCoatSalt(null);
        this._floorBoosts = NO_FLOOR_BOOSTS;
        this._coatsTaken = null;
        this._bossTakenFloor = null;
        this._shortcuts = null;
        this._shortcutWord = undefined;
        this._sentHome = [];
        this._recruitAsks = [];
        this._unaskedRecruits = [];
        this._shiniesJoined = [];
        this._floorTaken = null;
        this._partyVotesEnabled = false;
        const pinned = this._pinnedSeed;
        this._pinnedSeed = null;
        const given = typeof runSeed === 'number' ? offlineSeeds(runSeed) : runSeed;
        const seeds = given ?? pinned ?? offlineSeeds(freshSeed());
        this._publicSeed = seeds.publicSeed;
        this._layoutSource = seeds.layoutSource;
        return seeds.layoutSeed;
    }

    /**
     * Start an expedition (a registry dungeon entered as itself). `runSeed`
     * is the layout seed as a bare number (a party follower's, a board
     * rescue's: offline), or the run's `RunSeeds` (a fresh run's or a code's,
     * `LayoutSeedService`; a resume's, `runSeedsOf`).
     */
    startRun(def: DungeonDef, runSeed?: number | RunSeeds): void {
        this._missionPlan = null;
        this._sharedMissions = null;
        this._runMissions = null;
        this._hostFirstClear = false;
        this._partyStory = null;
        this._descent.set(null);
        this._dungeon.set(def);
        this._onBossFloor.set(false);
        this._tutorial.set(false);
        this._pitFloor.set(0);
        this.clearSeeded();
        this._raidWeekKey.set(null);
        this._dojoBoutId.set(null);
        this._sparring.set(null);
        this._runSeed.set(this.seedForNewRun(runSeed));
        this._partyRun.set(this._partyPresent);
        this.resetTownCarry(this.capRunKind() === 'expedition');
    }

    /**
     * Enter a Marowak Dojo bout (dojo-config) — the third run mode, and the
     * strictest. One symmetric arena, an authored opponent team, and every
     * write path gated off in the scene: no XP, no recruits, no belly, no
     * bag, no quicksave. Returns false for an unknown bout id.
     *
     * `unrestricted` is the OPEN MAT (doc 25 §5.1): no level sync, your own
     * bag on your hip, and — because it proves nothing — no belt, no
     * tickets and no first-clear prize. It is the mode for trying a build
     * out; the ladder above it still means what it meant.
     */
    startDojoBout(mazeId: string, runSeed?: number, unrestricted = false): boolean {
        const bout = getDojoBout(mazeId);
        if (!bout) return false;
        this._dungeon.set(dojoDungeonDef(bout));
        this._onBossFloor.set(false);
        this._tutorial.set(false);
        this._pitFloor.set(0);
        this.clearSeeded();
        this._raidWeekKey.set(null);
        this._dojoBoutId.set(bout.id);
        this._sparring.set(null);
        this._dojoUnrestricted.set(unrestricted);
        this._hostFirstClear = false;
        this._partyStory = null;
        this._descent.set(null);
        // An authored bout: its arena replays whole.
        this._runSeed.set(this.seedForNewRun(runSeed, 'replayed'));
        this._partyRun.set(this._partyPresent);
        this.resetTownCarry(false);
        return true;
    }

    /** Preserve the agreed lobby payload until the arena starts floor sync. */
    startSparring(payload: DojoStartPayload): void {
        this.endRun();
        this._joinFloor = null;
        this._missionPlan = null;
        this._sharedMissions = null;
        this._runMissions = null;
        this._dungeon.set(dojoDungeonDef());
        this._runSeed.set(payload.seed);
        this._publicSeed = payload.seed | 0;
        this._layoutSource = 'offline';
        this._contentsSalt = null;
        this._sparring.set(payload);
        this._partyRun.set(this._partyPresent);
        this.resetTownCarry(false);
    }

    /**
     * Arena geometry uses the solo dojo builder with the lobby's hazards, and
     * a `'kit'` spar hands every fighter `DOJO_KIT` — the one ruleset that
     * gives items rather than taking them away.
     */
    dojoArenaRules(): ArenaRuleset {
        const spar = this._sparring();
        if (!spar) return getDojoRuleset(this.dojoBout()?.ruleset ?? '');
        const { hazards, levelCap, items } = spar.ruleset;
        return {
            ...getDojoRuleset('bare'),
            levelCap,
            kit: items === 'kit' ? DOJO_KIT : [],
            pillars: hazards === 'terrain' || hazards === 'both',
            water: hazards === 'terrain' || hazards === 'both',
            traps: hazards === 'traps' || hazards === 'both',
        };
    }

    /** An own-bag spar copies inventory independently of its level-sync rule. */
    dojoUsesBag(): boolean {
        return this._sparring()?.ruleset.items === 'bag' || this.dojoUnrestricted();
    }

    /** Is the active bout an open-mat one (no sync, own bag, no prizes)? */
    dojoUnrestricted(): boolean {
        return this._dojoBoutId() !== null && this._dojoUnrestricted();
    }

    /**
     * The level every entrant copy is clamped to, or `null` on the open mat
     * where nothing is clamped. The one place the cap is resolved, so the
     * pre-bout brief and the copies cannot disagree about it.
     */
    dojoLevelCap(): number | null {
        const spar = this._sparring();
        if (spar) return spar.ruleset.levelSync ? spar.ruleset.levelCap : null;
        const bout = this.dojoBout();
        if (!bout || this.dojoUnrestricted()) return null;
        return getDojoRuleset(bout.ruleset).levelCap;
    }

    /** The bout being fought (null outside the dojo). */
    dojoBout(): DojoBout | null {
        const id = this._dojoBoutId();
        return id ? (getDojoBout(id) ?? null) : null;
    }

    /**
     * Enter a raid (raid-config): a RAID_FLOORS-deep expedition wearing the
     * source dungeon's skin, ending on the shiny legendary.
     *
     * The WEEK is passed in, never read from the clock here: which raid is
     * live is api-time's answer (RaidScheduleService), and taking it as an
     * argument is what keeps a skewed device from quietly starting a
     * different boss than the rest of the party. Returns false when the
     * week's source dungeon can't be resolved.
     */
    startRaidRun(week: ResolvedRaidWeek, runSeed?: number): boolean {
        const def = raidDungeonDef(week.raid);
        if (!def) return false;
        this._dungeon.set(def);
        this._onBossFloor.set(false);
        this._tutorial.set(false);
        this._pitFloor.set(0);
        this.clearSeeded();
        this._dojoBoutId.set(null);
        this._sparring.set(null);
        this._raidWeekKey.set(week.weekKey);
        this._hostFirstClear = false;
        this._partyStory = null;
        this._descent.set(null);
        this._runSeed.set(this.seedForNewRun(runSeed));
        this._partyRun.set(this._partyPresent);
        this.resetTownCarry(false);
        return true;
    }

    /** Enter the solo, authored tutorial without missions or an expedition cap. */
    startTutorialRun(runSeed?: number): void {
        this.endRun();
        this._joinFloor = null;
        this._dungeon.set(tutorialDungeonDef());
        this._tutorial.set(true);
        this._dojoUnrestricted.set(false);
        // Authored floors: the tutorial replays whole.
        this._runSeed.set(this.seedForNewRun(runSeed, 'replayed'));
        this._partyRun.set(false);
        this.resetTownCarry(false);
    }

    /**
     * Enter a story run (doc 68 §1.2: Team Rascal's chase): no missions, no
     * SOS, no first-clear, no Well rested. It quicksaves under its own id
     * like an expedition (R73), and a parked one comes back with its seed
     * here and its floor through `setResume`. False for an id
     * `story-runs.config.ts` does not declare.
     *
     * In a party (doc 68 §3.2 item 5b, §3.8) it is a party run like any
     * other: started with company it latches `partyRun`, the starter's run
     * start carries it (`startPartyRun`), a follower builds it from that
     * (`HubWorldScene.followPartyRun`) and a rejoiner from
     * `describeForParty`. The boss floor credits each follower's own save
     * (`BossFloor.guestOutcome`).
     */
    startStoryRun(id: string, runSeed?: number): boolean {
        const story = storyRun(id);
        if (!story) return false;
        this.endRun();
        this._joinFloor = null;
        this._dungeon.set(story.def);
        this._dojoUnrestricted.set(false);
        this._runSeed.set(this.seedForNewRun(runSeed));
        this._partyRun.set(this._partyPresent);
        this.resetTownCarry(false);
        return true;
    }

    /** The active story run's declaration, or undefined outside one. */
    storyRun(): StoryRunDef | undefined {
        return storyRun(this._dungeon()?.id);
    }

    /** The ISO week key of the active raid run (null outside a raid). */
    raidWeekKey(): string | null {
        return this._raidWeekKey();
    }

    /**
     * This run, described so a party member can build the identical one —
     * the answer to a rejoiner's "where are you?" (doc 10 §2).
     *
     * Shaped as a `RunStartPayload` on purpose: a follower already knows how
     * to obey one (`followPartyRun`), and a second wire shape for the same
     * fact is how two copies drift apart (the note on `RunStartPayload`).
     *
     * `null` for anything a peer must not be dragged into:
     * - no run at all (we're in town — the hub answer),
     * - a DOJO bout or a SPAR: both are authored, seated matches. A bout is
     *   a solo ladder fight and a spar's seats were agreed in the lobby, so
     *   neither has a seat for someone who just walked in,
     * - the solo, authored tutorial,
     * - a seeded run (doc 87 §4.1): solo by rule, so a seeded run never
     *   pulls a teammate in after it, and nobody follows one.
     *
     * A story run answers (doc 68 §3.2 item 5b) under its own id, so a
     * rejoiner lands in the chase the party is in. A member on a build from
     * before party story runs cannot build that id and sits it out as
     * `unknown-dungeon`.
     *
     * The mission plan is retained: a late joiner needs the same physical
     * objectives before the floor snapshot tells it which are already done.
     * So is the host's first-clear word: whoever answers, a rejoiner enters
     * under the same cap as the party it is rejoining.
     */
    describeForParty(floor: number): RunStartPayload | null {
        if (this.isDojo() || this.isTutorial() || this.isSeeded()) return null;
        const dungeonId = this.modeDungeonId();
        if (dungeonId === undefined) return null;
        const payload: RunStartPayload = { dungeonId, runSeed: this._runSeed(), runId: this.runInstanceId() };
        // A member still loading in has no floor in presence yet: the floor it is bound for.
        floor = Math.max(floor, this.peekResumeFloor());
        const inArena = this._onBossFloor() || this._arrivesInArena;
        // Latched before the store moves on to it (`BossFloor.enterBossFloor`)
        if (inArena) floor = Math.max(floor, this.isPit() ? this._pitFloor() : this.totalFloors() + 1);
        // The run's public seed, so a rejoiner's Share seed line is the party's.
        if (this.capRunKind() === 'expedition') Object.assign(payload, this.seedRecord());
        // A rejoiner rolls the same contents as the party it rejoins.
        if (this._contentsSalt !== null) payload.contentsSalt = this._contentsSalt;
        // …and the same coats, which a resume keeps apart from the items.
        const coatSalt = this.coatSalt(floor);
        if (coatSalt !== null && coatSalt !== this._contentsSalt) payload.coatSalt = coatSalt;
        // …under the run's number, which every member's own run names.
        const numberKey = this.numberKey(floor);
        if (numberKey !== null) payload.numberKey = numberKey;
        else Object.assign(payload, noRunNumberExtra(this._noNumberWhy));
        // …or the one it was given on its way, from its first floor on.
        Object.assign(payload, this.numberOnTheWay());
        // …and builds its floors with the same boosts (doc 88 §8, EX-6d).
        if (hasFloorBoosts(this._floorBoosts)) payload.floorBoosts = this._floorBoosts;
        // …and finds the resumed floor as short as the party did; what was
        // taken since is in the host's floor snapshot.
        const taken = this.floorTakenOn(inArena ? this.floorBehindArena(floor) : floor);
        if (taken) payload.floorTaken = taken;
        if (!inArena && this.miniBossDown(floor)) payload.miniBossDown = true;
        // …and lays the Pit's floors in the order the run began on (doc 106 §5.3).
        Object.assign(payload, this.pitOrder());
        if (this._missionPlan) payload.missionPlan = this._missionPlan;
        // A run set out on solo agreed no plan: its jobs, in its own order.
        else if (this._runMissions) payload.missions = [...this._runMissions];
        if (floor > 1) payload.floor = floor;
        if (inArena) payload.arena = true;
        const weekKey = this._raidWeekKey();
        if (weekKey !== null) payload.raidWeekKey = weekKey;
        if (this.hostFirstClear()) payload.hostFirstClear = true;
        if (this.partyVotesEnabled()) payload.partyVoteVersion = 1;
        // A rejoiner plays the same scene as the party it rejoins. A story
        // run's word rides along as its run start carried it, though the
        // boss floor credits a story run's follower by the run's own beat.
        const story = this.partyStory() ?? (this.isStoryRun() ? this._partyStory : null);
        if (story) payload.storyBeat = story.beat ?? '';
        if (story?.floors) payload.storyFloors = [...story.floors];
        // …and meets the same shortcuts, with as many floors skipped. A run set
        // out on alone names its scenes here too, without a beat: they keep a
        // shortcut above them (doc 105 §5), and nobody stages them.
        Object.assign(payload, this.shortcutsTold());
        if (payload.shortcuts && !payload.storyFloors) payload.storyFloors = [...this._shortcutWord!.storyBeats];
        // A solo descent a member joins late: the joiner caps the same way.
        const descent = this._descent();
        if (!story && descent) payload.storyBeat = descent.beat;
        return payload;
    }

    /**
     * Enter the Pit (endless mode): floor 1 wears the first dungeon of `order`,
     * which the run keeps to its end (doc 106 §5.3). Which one a run is on is
     * the town's to say (`HubWorldScene`): a new run's, a parked one's own, or
     * the party's. Without one it is the main quest's.
     */
    startPitRun(runSeed?: number, order: PitRunOrder = {}): void {
        this._pitOrder = order;
        this._dungeon.set(pitFloorDef(1, order));
        this._onBossFloor.set(false);
        this._tutorial.set(false);
        this._pitFloor.set(1);
        this.clearSeeded();
        this._raidWeekKey.set(null);
        this._dojoBoutId.set(null);
        this._sparring.set(null);
        this._hostFirstClear = false;
        this._partyStory = null;
        this._descent.set(null);
        this._runSeed.set(this.seedForNewRun(runSeed));
        this._partyRun.set(this._partyPresent);
        this.resetTownCarry(false);
    }

    /**
     * The order of a run that has not left town yet, taken again: the day may
     * have changed since it started, behind a message its player had open.
     */
    retakePitOrder(order: PitRunOrder): void {
        if (!this.isPit()) return;
        this._pitOrder = order;
        this.pitAdvanceTo(this._pitFloor());
    }

    /**
     * Pit floor bookkeeping — the scene calls this for every floor it
     * builds (including the boss arenas). Re-skins the run with the
     * segment's dungeon and clears any boss-floor latch so play continues
     * past beaten arenas.
     */
    pitAdvanceTo(floor: number): void {
        if (!this.isPit()) return;
        this._pitFloor.set(Math.max(1, floor));
        this._dungeon.set(pitFloorDef(floor, this._pitOrder));
        this._onBossFloor.set(false);
    }

    /**
     * The order this Pit run's dungeons come in, as its parked team, its party
     * and its prizes name it: nothing on the main quest's order, or outside
     * the Pit.
     */
    pitOrder(): PitRunOrder {
        return this.isPit() ? this._pitOrder : {};
    }

    /**
     * Enter a seeded run (doc 87 §4.1 and §4.3, SR-2): the Daily Descent
     * (`seededRunFor`, 50 floors) or the Weekly Trial (`seededWeekFor`, 99
     * floors; `run.floors` either way) in the Pit's shape, each 5-floor segment wearing the registry dungeon the
     * day drew for it (`seededSegmentDef`).
     *
     * Returns why this build refuses the run (`seededRunRefusal`: another
     * floor generator, or a segment this registry lacks), with nothing
     * changed, or null once the run is set. The caller says the refusal; it
     * is an i18n line (`dungeon.seeded.refuse.*`).
     *
     * What the mode is, and where each rule lives:
     * - **The day's floors.** The run seed is the day's (`run.seed`, signed
     *   as `seedFor` takes a code's), so every attempt and every player lays
     *   the same floors and the same wild Pokémon.
     * - **Contents per `run.contents`** (doc 87 §4.1, §7 Q6). `'rerolled'`
     *   (the daily): a fresh contents salt for this attempt, the owner's
     *   rule, so items and shiny coats roll again. `'pinned'` (the weekly):
     *   no salt, so a preset team meets the same items too. pmd-contracts
     *   decides which a run is; this only obeys it.
     * - **Solo.** It never latches `partyRun` (`notePartyPresence`), never
     *   answers a teammate's whereabouts (`describeForParty`), and starting
     *   it broadcasts nothing (the town's launch is the caller, and no run
     *   start is sent for it).
     * - **Nothing persists.** No Well rested or café meal (town carry is
     *   never armed), no move rank points (`moveRankLedger`), no first-clear
     *   cap (`capRunKind` is `'seeded'`), and the scene's writes are gated
     *   on `isSeeded` (`keepsNothing`): no recruits, levels, clear, money or
     *   items carried out, and no parked run.
     */
    startSeededRun(run: SeededRun, generatorVersion = GENERATOR_VERSION, attempt?: SeededRunAttempt): LogLine | null {
        const refusal = seededRunRefusal(run, generatorVersion);
        if (refusal) return refusal;
        const def = seededSegmentDef(run, 1);
        if (!def) return { key: SEEDED_REFUSAL_KEYS.unknownDungeon, params: { dungeon: run.segments[0]?.dungeonId ?? '' } };
        this.endRun();
        this._joinFloor = null;
        this._seeded.set(run);
        this._seededFloor.set(1);
        this._dungeon.set(def);
        this._dojoUnrestricted.set(false);
        const rerolled = run.contents === 'rerolled';
        this._runSeed.set(this.seedForNewRun(run.seed | 0, rerolled ? 'salted' : 'replayed'));
        this._partyRun.set(false);
        this.resetTownCarry(false);
        // An attempt the save already holds (SR-3, `seeded-records.ts`):
        // its own salt, so a reload rolls the same items it rolled before,
        // and its checkpoint, so the run comes back on the floor it reached.
        if (attempt) {
            if (rerolled && attempt.salt !== null) this._contentsSalt = attempt.salt;
            if (attempt.resume) {
                this.setResume(attempt.resume);
                this.seededAdvanceTo(attempt.resume.floor);
            }
        }
        this._seededClock = { baseMs: Math.max(0, attempt?.elapsedMs ?? 0), from: null };
        this._seededAttemptKey = attempt?.attemptKey ?? null;
        this._seededRewarded = !!attempt?.attemptKey && attempt.rewarded === true;
        this._seededPaidBefore = this._seededRewarded && attempt?.paidBefore === true;
        return null;
    }

    /**
     * The `attemptKey` this seeded run's reports name (doc 87 §5.2, SR-5),
     * or null outside one and for an attempt that is never recorded.
     */
    seededAttemptKey(): string | null {
        return this._seeded() ? this._seededAttemptKey : null;
    }

    /** Whether this seeded run is the week's one rewarded Weekly Trial attempt (doc 87 §10), which the boards rank. */
    seededRewarded(): boolean {
        return this._seeded() !== null && this._seededRewarded;
    }

    /** Whether its seals are paid: the rewarded attempt's are, unless the week had paid before it started again (§12). */
    seededPays(): boolean {
        return this.seededRewarded() && !this._seededPaidBefore;
    }

    /**
     * Start the seeded run's clock (doc 87 §4.4: "the time from the first
     * floor to the last"): the scene calls it once its first floor is up.
     * A second call is a no-op, so a floor rebuild never restarts it.
     */
    startSeededClock(now = performance.now()): void {
        if (this._seeded() && this._seededClock.from === null) this._seededClock = { ...this._seededClock, from: now };
    }

    /**
     * The seeded run's play time so far, in ms: what a resumed attempt had
     * banked plus the time since its first floor came up here. Zero outside
     * a seeded run.
     */
    seededElapsedMs(now = performance.now()): number {
        if (!this._seeded()) return 0;
        const { baseMs, from } = this._seededClock;
        return Math.max(0, Math.round(baseMs + (from === null ? 0 : now - from)));
    }

    /** The seeded run being played (doc 87 §4.1), or null outside one. */
    seededRun(): SeededRun | null {
        return this._seeded();
    }

    /**
     * Seeded floor bookkeeping, as `pitAdvanceTo` is the Pit's: the scene
     * calls it for every floor it advances to. Re-skins the run with that
     * floor's segment and moves the depth ramp (`dl`).
     */
    seededAdvanceTo(floor: number): void {
        const run = this._seeded();
        if (!run) return;
        const at = Math.min(run.floors, Math.max(1, Math.floor(floor)));
        this._seededFloor.set(at);
        const def = seededSegmentDef(run, at);
        if (def) this._dungeon.set(def);
    }

    /**
     * Do this floor's stairs END a seeded run (doc 87 §4.1: reaching its
     * last floor, `run.floors`, ends it: the daily's 50th, the weekly's
     * 99th)? The last floor has no boss arena and no floor below: its stairs
     * are the run's clear. The Pit's boss rule (`PIT_BOSS_INTERVAL`) is not
     * read here, so the daily's floor 50 is a plain floor too, not a trial.
     */
    endsSeededRun(currentFloor: number): boolean {
        const run = this._seeded();
        return run !== null && currentFloor >= run.floors;
    }

    /** The fixed kit a seeded run starts with (`seededKit`); none outside one. */
    seededKit(): readonly SeededKitItem[] {
        const run = this._seeded();
        return run ? seededKit(run) : [];
    }

    /**
     * Does this run write NOTHING home: no roster, bag, storage or wallet?
     * A dojo bout (its entrants are copies and its bag a kit or a copy) and
     * a seeded run (doc 87 §4.1: the bag stays in town and nothing comes
     * out). The scene's item and roster writes ask this rather than each
     * mode by name.
     */
    keepsNothing(): boolean {
        return this.isDojo() || this.isSeeded();
    }

    private clearSeeded(): void {
        this._seeded.set(null);
        this._seededFloor.set(0);
        this._seededClock = { baseMs: 0, from: null };
        this._seededAttemptKey = null;
        this._seededRewarded = false;
        this._seededPaidBefore = false;
    }

    runSeed(): number {
        return this._runSeed();
    }

    /** The run's public seed (doc 87 §9.2.1): what Share seed shows and a code carries. */
    publicSeed(): number {
        return this._publicSeed;
    }

    /** `'salted'` when api-time turned the public seed into the layout seed; `'offline'` when it is the layout seed. */
    layoutSource(): LayoutSource {
        return this._layoutSource;
    }

    /** The run's public seed, layout seed (`runSeed`) and how the one became the other. */
    runSeeds(): RunSeeds {
        return { publicSeed: this._publicSeed, layoutSeed: this._runSeed(), layoutSource: this._layoutSource };
    }

    /** The two fields a parked run and a run start carry beside `runSeed`. */
    seedRecord(): RunSeedRecord {
        return runSeedRecord(this.runSeeds());
    }

    /** Deterministic seed for a floor of the active run: its LAYOUT. */
    floorSeed(floor: number): number {
        return floorSeedFrom(this._runSeed(), floor);
    }

    /**
     * The seed a floor's CONTENTS roll from (`floor-contents.ts`): a sub-seed
     * of the floor seed and this visit's salt, so nobody holding the run
     * seed can read the items or the shiny coats off it. The floor seed
     * itself on an authored run (no salt).
     */
    floorContentsSeed(floor: number): number {
        return floorContentsSeed(this.floorSeed(floor), this._contentsSalt);
    }

    /**
     * The seed a floor's shiny COATS roll from (`contentsShinyRoll`): the
     * contents seed, under the coat salt a resume kept when there is one.
     */
    floorCoatSeed(floor: number): number {
        return floorContentsSeed(this.floorSeed(floor), this.coatSalt(floor));
    }

    /**
     * The run seed under `floor`'s COAT salt, for the one run-wide roll
     * that is a coat: a story boss's (`BossFloor`). A resume keeps it, so a
     * park on the floor before the boss cannot reroll the boss's coat (owner
     * 2026-12-19). The run seed itself when there is no salt.
     */
    contentsRunSeed(floor: number): number {
        return floorContentsSeed(this._runSeed(), this.coatSalt(floor));
    }

    /** This visit's contents salt, or null when the floors replay their contents. */
    contentsSalt(): number | null {
        return this._contentsSalt;
    }

    /**
     * The salt `floor`'s coats roll on, and the name of what is taken there:
     * the run's number or a resume's kept one, else the contents salt. From
     * the first floor of a number that came on the way on, that one.
     */
    coatSalt(floor: number): number | null {
        const late = this.lateNumberFor(floor);
        return late ? late.coatSalt : (this._coatSalt ?? this._contentsSalt);
    }

    /** What the team's exclusive items raise on this run's floors (doc 88 §8, EX-6d). */
    floorBoosts(): FloorBoosts {
        return this._floorBoosts;
    }

    /**
     * Settle the run's floor boosts, once, between the run start and the
     * first build: the starter's own reckoning, or for a follower the
     * starter's word (`RunStartPayload.floorBoosts`; absent is none).
     */
    setFloorBoosts(boosts: FloorBoosts): void {
        this._floorBoosts = boosts;
    }

    /**
     * The salt the run's coats roll on, before its first floor is built, and
     * the key it goes by when it is the server's number: the starter's own
     * number, or a follower's word from the starter (`RunStartPayload.coatSalt`
     * and `numberKey`). A null salt is the contents salt. The two are set
     * together, so a key never outlives the coats it names; with them goes
     * why there is no key, where the starter knows, and what came or may still
     * come on the way: from which game day on it may ask goes by why, unless
     * that is known already.
     */
    setCoatSalt(
        salt: number | null,
        numberKey: string | null = null,
        noNumberWhy: NoRunNumber | null = null,
        { lateNumber, numberAskDay }: { lateNumber?: LateNumber; numberAskDay?: string } = {},
    ): void {
        this._coatSalt = salt;
        this._numberKey = numberKey;
        this._noNumberWhy = numberKey === null ? noNumberWhy : null;
        this._lateNumber = numberKey === null ? (lateNumber ?? null) : null;
        const askDay = numberAskDay ?? (noNumberWhy === null ? undefined : askDayFor(noNumberWhy, this.gameClock.now()));
        this._numberAskDay = numberKey === null ? (askDay ?? null) : null;
    }

    /** The number this run was given on its way, or null. */
    lateNumber(): LateNumber | null {
        return this._lateNumber;
    }

    /** The run has a number for its floors from `number.fromFloor` on. The first one it is given stands. */
    setLateNumber(number: LateNumber): void {
        if (this._numberKey === null) this._lateNumber ??= number;
    }

    /** The first game day this run may ask for a number on its way, or null: never, or it has one. */
    numberAskDay(): string | null {
        return this._numberKey === null && this._lateNumber === null ? this._numberAskDay : null;
    }

    setNumberAskDay(day: string | null): void {
        this._numberAskDay = day;
    }

    /** What a parked row and a run start say of a number on the way: the one that came, or from when to ask. */
    numberOnTheWay(): { lateNumber?: LateNumber; numberAskDay?: string } {
        const day = this.numberAskDay();
        return {
            ...(this._lateNumber !== null ? { lateNumber: this._lateNumber } : {}),
            ...(day !== null ? { numberAskDay: day } : {}),
        };
    }

    private lateNumberFor(floor: number): LateNumber | null {
        return this._lateNumber !== null && floor >= this._lateNumber.fromFloor ? this._lateNumber : null;
    }

    /**
     * Why this run has no number, as its starter was told. Null for a run
     * that has one, and where it is not known: a resume (no row keeps it),
     * or a starter whose build does not say.
     */
    noNumberWhy(): NoRunNumber | null {
        return this._noNumberWhy;
    }

    /** The key of the server's number for `floor` of this run, or null when it has none. */
    numberKey(floor: number): string | null {
        return this.lateNumberFor(floor)?.numberKey ?? this._numberKey;
    }

    /**
     * A shiny on `floor` was knocked out: its coat draw (`EnemyEntity.coatDraw`)
     * is spent, and the next park of this floor records it. A new floor
     * starts a new list. Never more than a parked row can store: in a party
     * the draws can be the host's word, and one too many would refuse the save.
     */
    noteCoatTaken(floor: number, draw: number): void {
        if (this._coatsTaken?.floor !== floor) this._coatsTaken = { floor, draws: new Set() };
        if (this._coatsTaken.draws.size < RUN_COATS_TAKEN_MAX) this._coatsTaken.draws.add(draw);
    }

    /** The boss on `floor` joined this save, its Pit trial paid, or its mini boss fell; `taken` false takes it back. */
    noteBossTaken(floor: number, taken = true): void {
        this._bossTakenFloor = taken ? floor : null;
    }

    /** Has the boss on `floor` already joined this save, its Pit trial paid, or its mini boss fallen, on this run? */
    bossTakenOn(floor: number): boolean {
        return this._bossTakenFloor === floor;
    }

    /** Floors this run's shortcuts have skipped so far; 0 before the first (doc 105). */
    floorsSkipped(): number {
        return this._shortcuts?.skipped ?? 0;
    }

    /** The floor the run's last shortcut came out on, or null before the first. */
    shortcutLanding(): number | null {
        return this._shortcuts?.landing ?? null;
    }

    /** The floors the team walked to stand on `floor`, itself included: its number, less the ones skipped. */
    floorsWalked(floor: number): number {
        return floor - this.floorsSkipped();
    }

    /**
     * The team takes a shortcut at the stairs of `stairsFloor` and comes out
     * on `landing` (`rescueShortcutLanding`). Call it once, as the floor
     * number changes. The café meal's last floor moves as far down as the
     * team jumped, so its buff counts floors walked. The ordinary stairs skip
     * nothing and record nothing.
     */
    noteShortcut(stairsFloor: number, landing: number): void {
        const skipped = landing - stairsFloor - 1;
        if (skipped < 1) return;
        this._shortcuts = { skipped: this.floorsSkipped() + skipped, landing };
        this._cafeMeal.update(meal => meal && { ...meal, lastFloor: meal.lastFloor + skipped });
    }

    /** A member went home for the rest of this run (`send-home.ts`). */
    noteSentHome(rosterId: string): void {
        if (!this._sentHome.includes(rosterId)) this._sentHome = [...this._sentHome, rosterId];
    }

    /** The members sent home on this run, by the roster ids they had then. */
    sentHome(): readonly string[] {
        return this._sentHome;
    }

    /** What a park records of the run's shortcuts (`PmdRunState.shortcuts`): no field at all before the first. */
    shortcutRecord(): Pick<PmdRunState, 'shortcuts'> {
        return this._shortcuts ? { shortcuts: { ...this._shortcuts } } : {};
    }

    /** What the run's shortcuts are worked out from; undefined until somebody has said, null for a run that has none. */
    shortcutWord(): ShortcutWord | null | undefined {
        return this._shortcutWord;
    }

    /** This player set out: their rank and their story, for the whole run. */
    setShortcutWord(word: ShortcutWord): void {
        this._shortcutWord = word;
    }

    /**
     * A followed run's shortcuts, as its starter or whoever answered told them
     * (doc 105 §7): the floors skipped are the party's, also where our own
     * parked copy knows fewer. Call it after `setResume`. Nothing told is a
     * starter on an older build: no shortcuts, and our own count stands.
     */
    followShortcuts({ shortcuts, storyFloors }: Pick<RunStartPayload, 'shortcuts' | 'storyFloors'>): void {
        this._shortcutWord = shortcuts ? { rankTier: shortcuts.rankTier, storyBeats: storyFloors ?? [] } : null;
        if (shortcuts) this._shortcuts = partyShortcutRecord(shortcuts) ?? null;
    }

    /** The run start's and a rejoiner's word on the run's shortcuts: nothing for a run that can have none. */
    shortcutsTold(): Pick<RunStartPayload, 'shortcuts'> {
        if (!this._shortcutWord || this.capRunKind() !== 'expedition' || this._descent()) return {};
        return {
            shortcuts: { rankTier: this._shortcutWord.rankTier, skipped: this.floorsSkipped(), landing: this.shortcutLanding() ?? 0 },
        };
    }

    /**
     * A beaten shiny is about to ask to join: open until `closeRecruitAsk`,
     * whatever happens in between. `unasked`: no faint is about to raise the
     * question, so `takeUnaskedRecruits` hands it out.
     */
    openRecruitAsk(ask: PmdRecruitAsk, unasked = false): void {
        this._recruitAsks = withRecruitAsk(this._recruitAsks, ask);
        if (unasked) this._unaskedRecruits = withRecruitAsk(this._unaskedRecruits, ask);
    }

    /** Is a question open that this visit has not put to the player? */
    hasUnaskedRecruits(): boolean {
        return this._unaskedRecruits.length > 0;
    }

    /** Those questions, oldest first, for a caller that asks them now: each is handed out once a visit. */
    takeUnaskedRecruits(): PmdRecruitAsk[] {
        const asks = this._unaskedRecruits;
        this._unaskedRecruits = [];
        return asks;
    }

    /** The player answered that shiny, or it will not ask after all. */
    closeRecruitAsk(coat: ShinyCoat): void {
        this._recruitAsks = withoutRecruitAsk(this._recruitAsks, coat);
        this._unaskedRecruits = withoutRecruitAsk(this._unaskedRecruits, coat);
    }

    /** The beaten shinies still waiting for an answer, oldest first. */
    recruitAsks(): readonly PmdRecruitAsk[] {
        return this._recruitAsks;
    }

    /** What the save says of this run's shinies (`SaveService.shiniesTaken`), read once as the visit starts. */
    setShiniesJoined(coats: readonly ShinyCoat[]): void {
        this._shiniesJoined = coats;
    }

    /** A follower with no parked copy of the run takes the starter's record (`RunStartPayload.floorTaken`). */
    setFloorTaken(floor: number, taken: FloorTaken | null): void {
        this._floorTaken = taken && { floor, taken };
    }

    /** What the run had taken on `floor` when it was resumed there, or when the party left it for the arena; null on any other floor or run. */
    floorTakenOn(floor: number): FloorTaken | null {
        return this._floorTaken?.floor === floor ? this._floorTaken.taken : null;
    }

    /** The coat draws spent on `floor`, ascending; none for any other floor. */
    coatsTakenOn(floor: number): number[] {
        const draws = new Set(this._coatsTaken?.floor === floor ? this._coatsTaken.draws : []);
        for (const coat of this._shiniesJoined) if (coat.floor === floor) draws.add(coat.draw);
        return [...draws].sort((a, b) => a - b).slice(0, RUN_COATS_TAKEN_MAX);
    }

    /**
     * What a park of `floor` records of its coats (`PmdRunState.coatSalt`,
     * `coatsTaken`, and the run's `numberKey`, or the number that came on its
     * way beside the salt it had), so its resume rolls the same
     * ones under the same number: nothing of them on a run whose contents
     * replay (no salt). With it, salt or none, the boss
     * already taken (`bossTakenFloor`), until the run is past its floor, and
     * the beaten shinies still waiting for an answer (`recruitAsks`).
     */
    coatRecord(
        floor: number,
    ): Pick<PmdRunState, 'coatSalt' | 'numberKey' | 'lateNumber' | 'numberAskDay' | 'coatsTaken' | 'bossTakenFloor' | 'recruitAsks'> {
        const asks = this._recruitAsks.length > 0 ? { recruitAsks: [...this._recruitAsks] } : {};
        const boss = this._bossTakenFloor !== null && this._bossTakenFloor >= floor ? { bossTakenFloor: this._bossTakenFloor } : {};
        const salt = this._coatSalt ?? this._contentsSalt;
        if (salt === null) return { ...boss, ...asks };
        const number = this._numberKey !== null ? { numberKey: this._numberKey } : this.numberOnTheWay();
        return { coatSalt: salt, ...number, coatsTaken: this.coatsTakenOn(floor), ...boss, ...asks };
    }

    /**
     * Give this visit fresh contents (owner 2026-12-06): a parked run's
     * resume calls it after starting the run. Every run start already rolls
     * a fresh salt, so this only matters to a caller that wants one again;
     * it says so where it happens. In a party the caller is the run's
     * starter, and the run start carries the salt. The COATS are not
     * contents here (owner 2026-12-19): a resume keeps them (`setResume`).
     */
    rerollFloorContents(): void {
        this._contentsSalt = freshContentsSalt();
    }

    /** A follower takes the starter's salt (`RunStartPayload.contentsSalt`); absent is none. */
    setContentsSalt(salt: number | null): void {
        this._contentsSalt = salt;
    }

    /**
     * Party runs this session has LEFT, by `dungeonId:runSeed` (owner report
     * 2026-11-28: a guest who left after Bidoof's outro was pulled back
     * into a frozen copy of the fight by the party's whereabouts). A member
     * who walked out of a run (cleared it, rested, gave up) is never
     * followed back into that same run; a new run of the party's is a new
     * seed. In memory on purpose: a RELOAD (doc 52 §3.3), which starts with
     * this empty, and Resume on their own board (`ParkedRunParty`) are the
     * two ways back into it, both the player's own act.
     */
    private readonly leftRuns = new Set<string>();

    /**
     * This client joined the run as a follower of another member's start
     * (`HubWorldScene.followPartyRun`), not as its starter. Every run start
     * and `endRun` clear it.
     */
    private _followingParty = false;

    /**
     * The run just started is a teammate's, followed (`HubWorldScene.followPartyRun`).
     * `late`: the party had set out before, and this is not its own copy of
     * that run coming back. So this account may have been in it already.
     */
    markFollowingParty(late = false): void {
        this._followingParty = true;
        this._lateToParty = late;
    }

    private _lateToParty = false;

    /** Was the party already on its way when this client came along? Its run then has no name in the save (`save/runs-over.ts`). */
    isLateToParty(): boolean {
        return this._lateToParty && this.isFollowingParty();
    }

    /** Is this a party run this client followed another member into? */
    isFollowingParty(): boolean {
        return this._followingParty && this._partyRun();
    }

    /** Did this session leave that party run? (`HubWorldScene.followPartyRun`) */
    leftThisSession(dungeonId: string, runSeed: number): boolean {
        return this.leftRuns.has(`${dungeonId}:${runSeed}`);
    }

    endRun(): void {
        const leftId = this.modeDungeonId();
        if (leftId !== undefined && this._partyRun()) {
            this.leftRuns.add(`${leftId}:${this._runSeed()}`);
        }
        this._dungeon.set(null);
        this._descent.set(null);
        this._onBossFloor.set(false);
        this._tutorial.set(false);
        this._pitFloor.set(0);
        this._pitOrder = {};
        this.clearSeeded();
        this._raidWeekKey.set(null);
        this._dojoBoutId.set(null);
        this._sparring.set(null);
        this._partyRun.set(false);
        this._contentsSalt = null;
        this.setCoatSalt(null);
        this._floorBoosts = NO_FLOOR_BOOSTS;
        this._coatsTaken = null;
        this._bossTakenFloor = null;
        this._shortcuts = null;
        this._shortcutWord = undefined;
        this._sentHome = [];
        this._recruitAsks = [];
        this._unaskedRecruits = [];
        this._shiniesJoined = [];
        this._floorTaken = null;
        this._resume = null;
        this._followingParty = false;
        this._lateToParty = false;
        this._joiningInProgress = false;
        this._arrivesInArena = false;
        this._missionPlan = null;
        this._sharedMissions = null;
        this._runMissions = null;
        this._hostFirstClear = false;
        this._partyStory = null;
        this.resetTownCarry(false);
    }

    /**
     * The run was started in town and its dungeon never came up
     * (`HubWorldScene.dropUnenteredRun`): forget it. Nothing was saved for it
     * and nothing in the save changes, so a parked run keeps its row and its
     * bag. Unlike `endRun`, a party's run is not marked as LEFT: this player
     * never got in, and may still follow the party there.
     */
    dropUnentered(): void {
        const leftBefore = new Set(this.leftRuns);
        this.endRun();
        for (const left of [...this.leftRuns]) if (!leftBefore.has(left)) this.leftRuns.delete(left);
    }

    /**
     * Arm a quicksave resume before changing to the dungeon scene. The run
     * keeps the Well rested bonus it was parked with, and takes no new one.
     */
    setResume(resume: RunResume): void {
        this._resume = resume;
        // The parked floors' coats (owner 2026-12-19, epic #85): the salt
        // they were parked with, the number it is if it is one, and the shinies already knocked out on the
        // parked floor. A row parked before the field rolls the visit's own.
        if (resume.coatSalt !== undefined) this.setCoatSalt(resume.coatSalt, resume.numberKey, null, resume);
        this._coatsTaken = resume.coatsTaken?.length
            ? { floor: resume.floor, draws: new Set(resume.coatsTaken) }
            : null;
        this._bossTakenFloor = resume.bossTakenFloor ?? null;
        this._shortcuts = resume.shortcuts ?? null;
        this._sentHome = [...(resume.sentHome ?? [])];
        this._recruitAsks = [...(resume.recruitAsks ?? [])];
        this._unaskedRecruits = [...this._recruitAsks];
        // A row parked before the ledger says nothing, and so do we
        this.setFloorTaken(resume.floor, resume.lootedTiles || resume.trapUses ? sharedFloorTaken(resume) : null);
        this._doughEatenOn = null;
        this._restedArmed = false;
        this._mealArmed = false;
        const expedition = this.capRunKind() === 'expedition';
        this._restedBellyBonus = expedition ? (resume.restedBellyBonus ?? 0) : 0;
        const meal = expedition ? cafeMealRunOf(resume.cafeMeal) : undefined;
        this._cafeMeal.set(meal ? { dish: meal.dish, lastFloor: cafeMealLastFloor(resume.floor, meal.floorsLeft) } : null);
        // The rank points the run earned before it was parked and had not
        // banked yet come back with it (doc 87 §5).
        this._moveRanks = new MoveRankLedger({}, resume.moveRankPoints);
        this._tutorMoves = resume.pitParty?.[0]?.tutorMoves ?? 0;
        this._restockFloor = resume.pitParty?.[0]?.restockFloor ?? 0;
    }

    /**
     * The run's move rank ledger (doc 87 §4, §5): what the team's roster
     * Pokémon fight with and earn into. Null outside a run, and in a dojo
     * bout or a spar, where no body carries a rank or earns one. The Pit, a
     * raid, a story run and the tutorial all keep the team's ranks. A seeded
     * run (doc 87 §4.1) is null too: its team is synced copies or a preset
     * that own no ranks, and points earned there would be progression
     * carried out of a run that keeps nothing.
     */
    moveRankLedger(): MoveRankLedger | null {
        if (!this.isActive() || this.isDojo() || this.isSeeded()) return null;
        return this._moveRanks;
    }

    /**
     * Arm the resume of THIS run from its own saved state: Try again on a
     * dungeon whose build failed (`dungeon-load-recovery.ts`). The same
     * payload the expedition board's Resume arms (`parkedRunResume`, with
     * the run's Well rested bonus and café meal, and the Pit's copies), on
     * the saved floor, so the rebuild is the run as it was saved: same seed,
     * its bag already in it.
     */
    resumeSaved(state: PmdRunState): void {
        this.setResume({
            ...parkedRunResume(state, state.floorNumber),
            restedBellyBonus: state.restedBellyBonus,
            ...(state.cafeMeal ? { cafeMeal: state.cafeMeal } : {}),
            ...(state.pitParty ? { pitParty: state.pitParty } : {}),
        });
        this.returnToTrial();
    }

    /** Is a resume armed for the next build (`setResume`), not yet consumed? */
    hasResume(): boolean {
        return this._resume !== null;
    }

    /** A run started or ended: Well rested and the café meal start over, armed only for an expedition's start. */
    private resetTownCarry(armed: boolean): void {
        this._restedRun++;
        this._restedArmed = armed;
        this._restedBellyBonus = 0;
        this._mealArmed = armed;
        this._cafeMeal.set(null);
        this._doughEatenOn = null;
        this._moveRanks = new MoveRankLedger();
        this._tutorMoves = 0;
        this._restockFloor = 0;
    }

    /** Moves the Pit's relearner has taught this run (doc 97 §3), as a park records them. */
    tutorMovesBought(): number {
        return this._tutorMoves;
    }

    /** Moves he will still teach this player before the run is over (`BALANCE.pitRest.movesPerRun`). */
    tutorMovesLeft(): number {
        return Math.max(0, BALANCE.pitRest.movesPerRun - this._tutorMoves);
    }

    /** One was bought. The caller parks the run straight after. */
    noteTutorMove(): void {
        this._tutorMoves++;
    }

    /** The floor of the last refill from storage (doc 104 §6), 0 before the first, as a park records it. */
    restockedFloor(): number {
        return this._restockFloor;
    }

    /** Record a refill on `floor`, or put back what `restockedFloor` said before one that fell through. */
    noteRestock(floor: number): void {
        this._restockFloor = floor;
    }

    /**
     * May the player refill from storage on `floor`: it is a restock floor
     * (`isRestockFloor`) and this run has not used the one of its hundred.
     * By the hundred and not by the floor, because a change to where rest
     * floors fall can move a parked run's by a floor or two.
     */
    restockOpen(floor: number): boolean {
        return this.isRestockFloor(floor) && pitRestockStretch(this._restockFloor) !== pitRestockStretch(floor);
    }

    /**
     * A Dough Seed was eaten on `floor`, by us or (off its `itemUsed`) a
     * teammate: the next floor gets extra Poké piles. False, arming
     * nothing, in a dungeon where the seed does nothing (the Aegis Caves,
     * `doughSeedWorksIn`). A second seed before the floor is left adds
     * nothing: the flag is one bonus, not a count.
     */
    armDoughSeed(floor: number): boolean {
        if (!doughSeedWorksIn(this._dungeon()?.id)) return false;
        this._doughEatenOn = floor;
        return true;
    }

    /**
     * Spend the Dough Seed for the floor being built, `floor`: true, once,
     * when a seed was eaten on an earlier floor. The scene calls it on an
     * ordinary floor build only, so a detour floor (the treasure room, the
     * Secret Bazaar) leaves it for the ordinary floor after.
     */
    takeDoughSeed(floor: number): boolean {
        const eaten = this._doughEatenOn;
        if (eaten === null || floor <= eaten) return false;
        this._doughEatenOn = null;
        return true;
    }

    /**
     * The run's café meal as it stands on `floor`: the dish and its buff's
     * floors left there (0 once spent, while the belly bonus stays), or
     * `null` when this run took no meal.
     */
    cafeMealOn(floor: number): CafeMealRun | null {
        const meal = this._cafeMeal();
        return meal ? { dish: meal.dish, floorsLeft: cafeMealFloorsLeft(meal.lastFloor, floor) } : null;
    }

    /**
     * Settle the café meal for the run's first floor, `floor` (Well
     * rested's `takeRestedBellyBonus`): spend the stamp if `startRun` armed a
     * take, so the buff runs from this floor, and answer the meal on `floor`
     * either way. Spends at most once per run; a failed take is no meal.
     */
    async takeCafeMeal(floor: number): Promise<CafeMealRun | null> {
        if (!this._mealArmed) return this.cafeMealOn(floor);
        this._mealArmed = false;
        const run = this._restedRun;
        const dish = await this.meal
            .takeMeal()
            .catch((error: unknown) => {
                this.crashReports.reportRejection('dungeon-run/cafe-meal')(error);
                return null;
            });
        // The run this take was for has ended, or another has started
        if (run !== this._restedRun) return this.cafeMealOn(floor);
        this._cafeMeal.set(dish ? { dish, lastFloor: cafeMealLastFloor(floor, BALANCE.cafeMeal.floors) } : null);
        return this.cafeMealOn(floor);
    }

    /** This run's Well rested max-belly bonus (0 = not rested). */
    restedBellyBonus(): number {
        return this._restedBellyBonus;
    }

    /**
     * Settle Well rested for the run's first floor: spend the stamp if
     * `startRun` armed a take, and answer the run's bonus either way (a
     * resume's saved one, or 0). Spends at most once per run.
     *
     * A failed take counts as not rested — a run is never held up by it.
     */
    async takeRestedBellyBonus(): Promise<number> {
        if (!this._restedArmed) return this._restedBellyBonus;
        this._restedArmed = false;
        const run = this._restedRun;
        const rested = await this.rest
            .takeRested()
            .catch((error: unknown) => {
                this.crashReports.reportRejection('dungeon-run/rested')(error);
                return false;
            });
        // The run this take was for has ended, or another has started
        if (run !== this._restedRun) return this._restedBellyBonus;
        this._restedBellyBonus = rested ? BALANCE.home.restedMaxBellyBonus : 0;
        return this._restedBellyBonus;
    }

    /**
     * Follower join floor (doc 10 §2): a teammate resuming a parked run
     * broadcasts its floor; followers have no quicksave payload of their
     * own, so only the floor (never bag/belly) is overridden.
     */
    private _joinFloor: number | null = null;

    setJoinFloor(floor: number): void {
        this._joinFloor = floor;
    }

    consumeJoinFloor(): number | null {
        const floor = this._joinFloor;
        this._joinFloor = null;
        return floor;
    }

    /**
     * Did this run start UNDER WAY? (doc 10 §2 cold join.)
     *
     * A live `runStart` means the party is setting off now and every client
     * builds floor 1 together — there is nothing to catch up to. Following a
     * whereabouts ANSWER means the opposite: the party has been fighting on
     * that floor, enemies have moved and items have been taken, and the only
     * honest source for that floor is the host's snapshot rather than the
     * run seed (#462). The two cases are indistinguishable from the payload,
     * so the difference is carried rather than guessed.
     *
     * One-shot, like `consumeJoinFloor`: it describes the arrival, not the
     * run, and every floor after the first is entered with the party.
     */
    private _joiningInProgress = false;

    setJoiningInProgress(): void {
        this._joiningInProgress = true;
    }

    /** The same answer without spending it — for reads ahead of floor sync's. */
    isJoiningInProgress(): boolean {
        return this._joiningInProgress;
    }

    consumeJoiningInProgress(): boolean {
        const joining = this._joiningInProgress;
        this._joiningInProgress = false;
        return joining;
    }

    /**
     * Shared run missions (doc 10 §2): the run STARTER's accepted missions
     * for this dungeon become the whole party's mission list — every
     * client spawns the same objectives in the same order (which also
     * keeps the seeded rng stream aligned).
     */
    private _missionPlan: DungeonMissionPlan | null = null;
    private _sharedMissions: Mission[] | null = null;
    /** A run's jobs where no plan was agreed: what a joiner is told (`describeForParty`). */
    private _runMissions: readonly Mission[] | null = null;

    /** A party formed on a solo run: whoever joins it is told these jobs. */
    shareMissions(missions: readonly Mission[]): void {
        this._runMissions = missions.length > 0 ? missions : null;
    }

    setMissionPlan(plan: DungeonMissionPlan | null): void {
        this._missionPlan = plan;
    }

    missionPlan(): DungeonMissionPlan | null {
        return this._missionPlan;
    }

    /**
     * Some member of the run has not cleared this dungeon (`RunStartPayload.
     * hostFirstClear`, owner 2026-10-05, doc 55 §4.7): the whole party enters
     * under the first-clear cap. The starter sets it from its own record and
     * every member's answer as it broadcasts (`party-run-start.ts`); a
     * follower from the payload it obeyed. Every run start clears it, so it
     * can only ever describe the run it was set for.
     */
    private _hostFirstClear = false;

    setHostFirstClear(firstClear: boolean): void {
        this._hostFirstClear = firstClear;
    }

    /** Only an expedition carries it — the pit and a raid have their own entry rule. */
    hostFirstClear(): boolean {
        return this._hostFirstClear && this.capRunKind() === 'expedition';
    }

    /**
     * The starter's word on this run's story (doc 68 §3.8,
     * `RunStartPayload.storyBeat`): the boss beat the starter's save plays,
     * and whether this client IS the starter. Null solo, and for a follower
     * of a starter too old to say, where each save decides for itself. Every
     * run start clears it, like `hostFirstClear`.
     */
    private _partyStory: PartyStoryWord | null = null;

    setPartyStory(word: PartyStoryWord | null): Promise<void> {
        this._partyStory = word;
        // The starter's boss beat decides the descent for every member, so
        // a party walks the same number of floors (doc 71 §16.1). Whether its
        // dark band is lit is this member's own save (`applyStoryDescent`).
        return this.applyStoryDescent(word?.beat ?? null);
    }

    /**
     * Make this run a story descent (doc 68 §3.9) when `beat` is the boss
     * beat one is declared for, or the dungeon's full depth when it is not.
     * Only an expedition of a registry dungeon is ever capped; idempotent,
     * so the solo launch and the party word may both say it.
     *
     * The descent and its length are set before the first await, so a
     * caller that reads `totalFloors()` straight after needs no await. A
     * descent with a dark band (`StoryDescentDef.dark`, the Chasm's B30F to
     * B39F, doc 71 §8) starts dark and is swapped for the lit copy once this
     * save says the band's beat has played; await it before the floor build.
     * Each client reads its OWN save, the starter's word notwithstanding:
     * darkness is local presentation (the mask, exploration marking and the
     * Z-target list, `DungeonTurnState.floorDarkness`), nothing replicated
     * reads it, so a party's members may see the band differently.
     */
    async applyStoryDescent(beat: string | null): Promise<void> {
        const current = this._dungeon();
        if (!current || this.capRunKind() !== 'expedition') return;
        const source = getDungeonById(current.id);
        if (!source) return;
        const descent = storyDescentFor(source.id, beat) ?? null;
        this._descent.set(descent);
        this._dungeon.set(descent ? storyDescentDungeon(source, descent) : source);
        if (!descent?.dark) return;
        const lit = await this.playedBeats.hasBeat(descent.dark.litBy).catch((error: unknown) => {
            // An unreadable save is a team without the Lamp: dark, as unlit.
            this.crashReports.reportRejection('dungeon-run/descent-lit')(error);
            return false;
        });
        // A run started or re-applied meanwhile owns the dungeon now.
        if (!lit || this._descent() !== descent || this._dungeon()?.id !== source.id) return;
        this._dungeon.set(storyDescentDungeon(source, descent, true));
    }

    /** Only an expedition carries story: a raid, the pit, a dojo bout and a story run never do. */
    partyStory(): PartyStoryWord | null {
        return this.capRunKind() === 'expedition' ? this._partyStory : null;
    }

    /**
     * A mid-run story encounter was freed (or waved at) this run: drop it
     * from the starter's word, so a rejoiner (`describeForParty`) and a
     * same-floor rebuild never stage it again.
     */
    settleFloorBeat(beatId: string): void {
        const word = this._partyStory;
        if (!word?.floors?.includes(beatId)) return;
        this._partyStory = { ...word, floors: word.floors.filter(id => id !== beatId) };
    }

    /**
     * The floors this client has entered in this run (doc 68 §3.8): a guest's
     * story credit is its share of them. Keyed by the run's shared identity
     * (`runInstanceId`), NOT reset by a run start, so a guest who drops and
     * rejoins the same run keeps the floors it already did. `firstFloor` is
     * where this client met the run: the resume floor for a resumed run,
     * floor 1 for a fresh one, and floor 1 for a cold join too (a member who
     * walked in late did not do the floors before it). `skippedBefore` is how
     * many floors the run's shortcuts had skipped above `firstFloor`: those
     * are not in the tally's stretch, the later ones are.
     */
    private _floorTally: { runId: string; firstFloor: number; skippedBefore: number; floors: Set<number> } | null = null;

    /**
     * Where this member's own parked row stood, when they took the run up
     * again and went with a teammate already in it (`ParkedRunParty`): their
     * share is counted from there, as a resume's is, though they walk in like
     * a cold join.
     */
    private _takenUpFrom: { floor: number; skipped: number } | null = null;

    takeUpFrom(parked: { floorNumber: number; shortcuts?: { skipped: number } }): void {
        this._takenUpFrom = { floor: parked.floorNumber, skipped: parked.shortcuts?.skipped ?? 0 };
    }

    /** The scene entered a floor of this run (`DungeonScene.beginFloorEntry`). */
    notePresentOnFloor(floor: number): void {
        const runId = this._runInstanceId;
        if (!runId) return;
        if (this._floorTally?.runId !== runId) {
            const back = this._takenUpFrom;
            const firstFloor = back ? Math.min(floor, back.floor) : this._joiningInProgress ? 1 : Math.min(floor, this.peekResumeFloor());
            const skippedBefore = back ? back.skipped : firstFloor === 1 ? 0 : this.floorsSkipped();
            this._floorTally = { runId, firstFloor, skippedBefore, floors: new Set() };
        }
        this._floorTally.floors.add(floor);
    }

    /** This client's share of the run's floors up to `bossFloor` (`storyMissionTally`). */
    storyTally(bossFloor: number): StoryMissionTally {
        const tally = this._floorTally;
        if (!tally || tally.runId !== this._runInstanceId) return storyMissionTally(new Set(), 1, bossFloor);
        return storyMissionTally(tally.floors, tally.firstFloor, bossFloor, this.floorsSkipped() - tally.skippedBefore);
    }

    /** Mixed-build bridge; new party runs carry owner-aware missionPlan. */
    setSharedMissions(missions: Mission[] | null): void {
        this._sharedMissions = missions;
    }

    consumeSharedMissions(): Mission[] | null {
        const missions = this._sharedMissions;
        this._sharedMissions = null;
        return missions;
    }

    /** The floor the initial build should seed (1 unless a resume is armed). */
    peekResumeFloor(): number {
        return this._resume?.floor ?? this._joinFloor ?? 1;
    }

    /** One-shot: the scene consumes the resume payload on first floor entry. */
    consumeResume(): RunResume | null {
        const resume = this._resume;
        this._resume = null;
        return resume;
    }

    /**
     * Non-consuming peek at a pit resume's party snapshot — the scene needs
     * it during preload (leader copy) BEFORE consumeResume runs.
     */
    peekPitParty(): RunResume['pitParty'] | null {
        return this._resume?.pitParty ?? null;
    }

    /** Does the armed resume say what the roster's members hold (`save/parked-hands.ts`)? */
    resumesLiveHands(): boolean {
        return this._resume !== null && hasLiveHands(this._resume);
    }

    /**
     * Which `BALANCE.floorPropertyOverrides` row this run's floors carry
     * over the dungeon-level curve: the Pit's and a raid's mode id (their
     * floors wear a borrowed dungeon's skin, so the skin's id would be the
     * wrong key), otherwise the dungeon's own id. A job, a rescue and a
     * party run in a dungeon are that dungeon. The tutorial has none: its
     * floor brings its own settings (`tutorialFloorProperties`).
     */
    floorProfileId(): string | undefined {
        if (this.isTutorial()) return undefined;
        return this.modeDungeonId();
    }

    /**
     * The id a run goes by in the party room and in leftRuns: the mode's for
     * the Pit, a raid and a seeded run (whose floors wear borrowed skins),
     * else the dungeon's.
     */
    private modeDungeonId(): string | undefined {
        const def = this._dungeon();
        if (!def) return undefined;
        if (this.isSeeded()) return SEEDED_RUN_ID;
        return this.isPit() ? PIT_ID : this.isRaid() ? RAID_ID : def.id;
    }

    /** Dungeon level (DL) for the active run; the pit's scales with depth. */
    dl(): number {
        if (this.isPit()) return pitDungeonLevel(this._pitFloor());
        // A seeded run is the Pit's shape (doc 87 §4.1): its depth ramp too,
        // stretched over the run's own length (`seededRampFloor`), so a
        // daily's last floor is as deep as a weekly's.
        const seeded = this._seeded();
        if (seeded) return pitDungeonLevel(seededRampFloor(seeded, this._seededFloor()));
        // The dojo's "depth" is its ruleset level cap: it drives the AI's
        // base-power cap and nothing else, because a bout has no floors to
        // scale, no loot to weight and no penalty to compute. The open mat
        // keeps that number (the cast is still the cast — only the entrants
        // stop being clamped), which is why this reads the RULESET rather
        // than `dojoLevelCap()`.
        const bout = this.dojoBout();
        if (bout) return getDojoRuleset(bout.ruleset).levelCap;
        // Raids sit at a fixed endgame DL regardless of the week's skin, so
        // the mode stays a wall instead of tracking story progress.
        if (this.isRaid()) return RAID_DUNGEON_LEVEL;
        const descent = this._descent();
        if (descent) return storyDescentLevel(descent);
        const def = this._dungeon();
        return def ? dungeonLevel(def.index) : 1;
    }

    enemyLevelFor(floorNumber: number): number {
        if (this.isPit()) return pitEnemyLevel(floorNumber);
        const seeded = this._seeded();
        if (seeded) return pitEnemyLevel(seededRampFloor(seeded, floorNumber));
        if (this.isRaid()) return raidEnemyLevel(floorNumber);
        const ramp = enemyLevelForFloor(this.dl(), floorNumber, this.totalFloors());
        // The opening ease (`dungeonEnemyLevel`) belongs to the dungeon it
        // names, rescues and jobs there included; a story descent has a
        // level of its own and keeps the plain ramp.
        const def = this._dungeon();
        if (!def || this._descent()) return ramp;
        return Math.max(1, ramp - openingFloorLevelEase(def.id, floorNumber));
    }

    /**
     * The share of EoS's EXP award a kill on this run pays, or undefined for
     * the main games' formula (`BALANCE.expFormula`). An opening dungeon has
     * a share (`dungeonExpLadderScale`), rescues and jobs there included, as
     * the opening ease does; the Pit has its own (`BALANCE.pitExp.scale`) and
     * so has the tutorial (`BALANCE.eosExpLadderScale`). A raid, a seeded run
     * and a story descent pay the formula whichever dungeon they borrow.
     */
    expLadderScale(): number | undefined {
        if (this.isPit()) return BALANCE.pitExp.scale;
        if (this.isTutorial()) return BALANCE.eosExpLadderScale;
        const def = this._dungeon();
        if (!def || this.isRaid() || this.isSeeded() || this._descent()) return undefined;
        return dungeonExpLadderScale(def);
    }

    /**
     * Is this a Pit run in the order of the day (doc 106)? The floor, and not
     * the dungeon it wears, then says how strong its foes are (§2), and mini
     * bosses guard its tens (`miniBosses`). The main quest's order is played
     * as it was before either. The run's own order says which, and never the
     * switch: that is for new runs, and one under way when it turns keeps its
     * foes and its floors.
     */
    private inOrderOfTheDay(): boolean {
        return (this.pitOrder().pitRule ?? PIT_ORDER_FIXED) !== PIT_ORDER_FIXED;
    }

    /** What `floorNumber` makes of the wild Pokémon of its own `pool` (`buildEnemyPool`), or undefined to leave them as they are. */
    foeStrengthOn(floorNumber: number, pool: readonly (PokemonConfig & { weight?: number })[]): FoeStrength | undefined {
        if (!this.inOrderOfTheDay()) return undefined;
        return pitWildStrength(floorNumber, pool.map(({ name, weight }) => ({ species: name, weight: weight ?? 1 })));
    }

    /** What this trial makes of its guardian, whichever forme it is in, or undefined to leave it as it is. */
    guardianStrength(): FoeStrength | undefined {
        const def = this._dungeon();
        return def && this.inOrderOfTheDay() ? pitGuardianStrength(def.id, this._pitFloor()) : undefined;
    }

    /**
     * The catch-up a kill on this run pays a member below the foe's level
     * (`BALANCE.pitExp.catchUp`): the Pit's alone, where a level-5 entrant
     * meets foes that climb 0.8 levels a floor. Anywhere else, none.
     */
    expCatchUp(): ExperienceCatchUp | undefined {
        return this.isPit() ? BALANCE.pitExp.catchUp : undefined;
    }

    /** Run depth: tutorial floor plus room; the pit is endless with no ramp. */
    totalFloors(): number {
        if (this.isTutorial()) return 2;
        const seeded = this._seeded();
        if (seeded) return seeded.floors;
        return this._dungeon()?.floors ?? DEFAULT_RAMP_FLOORS;
    }

    bossLevel(): number {
        if (this.isPit()) return pitBossLevel(this._pitFloor());
        const seeded = this._seeded();
        if (seeded) return pitBossLevel(seededRampFloor(seeded, this._seededFloor()));
        if (this.isRaid()) return raidBossLevel();
        // The boss's opening ease (`dungeonBossLevel`) belongs to its
        // dungeon, as the floors' does; a story descent keeps the plain level.
        const def = this._dungeon();
        if (def && !this._descent()) return dungeonBossLevel(def);
        return bossLevel(this.dl());
    }

    /** Whether stepping on this floor's stairs leads to the boss arena. */
    stairsLeadToBoss(currentFloor: number): boolean {
        // Dojo arenas have no stairs; tutorial stairs lead to the authored room.
        if (this.isDojo() || this.isTutorial()) return false;
        if (this.isPit()) return isPitBossFloor(currentFloor + 1);
        // A seeded run has no arena: its last floor's stairs end it (`endsSeededRun`).
        if (this.isSeeded()) return false;
        const def = this._dungeon();
        return !!def && currentFloor >= def.floors;
    }

    enterBossFloor(): void {
        this._onBossFloor.set(true);
        if (this.isRaid()) this.guildNight.did('raid');
    }

    /**
     * The floor being built is an ordinary one. The latch may not outlive the
     * arena: with it on, a generated floor spawned the boss in its maze and
     * its stairs never led to the arena again (player report 2026-12-24).
     */
    leaveBossFloor(): void {
        this._onBossFloor.set(false);
    }

    /**
     * This visit's first floor is the boss arena: the party's (a rejoin or a
     * late join, `RunStartPayload.arena`), or the one our own Pit run was
     * parked in (`returnToTrial`). The scene builds the arena there, never a
     * generated floor of the same number.
     */
    private _arrivesInArena = false;

    /**
     * Arm it, once the join floor or the resume is set. What was taken "on
     * the arena's floor" belongs to the floor behind it, the only one of the
     * two a park comes back on.
     */
    arriveInArena(): void {
        this._arrivesInArena = true;
        const arena = this.peekResumeFloor();
        const behind = this.floorBehindArena(arena);
        if (this._floorTaken?.floor === arena) this._floorTaken = { ...this._floorTaken, floor: behind };
        if (this._coatsTaken?.floor === arena) this._coatsTaken = { ...this._coatsTaken, floor: behind };
    }

    /**
     * Does the Pit's `floor` still owe this run its trial? Not once it paid:
     * the resume then stands on an ordinary floor of that number, whose stairs
     * are the way on, since the arena has none.
     */
    owesTrial(floor: number): boolean {
        return this.isPit() && isPitBossFloor(floor) && !this.bossTakenOn(floor);
    }

    /**
     * Our own parked run comes back (`setResume` first): one parked on a trial
     * it is still owed comes back to the trial, its boss at full HP, or a
     * reload in the fight would cost the prize for good. Never for a run we
     * follow, whose party says where it stands (`RunStartPayload.arena`).
     */
    returnToTrial(): void {
        if (this.owesTrial(this.peekResumeFloor())) this.arriveInArena();
    }

    arrivesInArena(): boolean {
        return this._arrivesInArena;
    }

    /** One-shot, like `consumeJoinFloor`: it describes the arrival, not the run. */
    consumeArenaArrival(): boolean {
        const arrives = this._arrivesInArena;
        this._arrivesInArena = false;
        return arrives;
    }

    /**
     * Is `floor` the arena by its number alone? One past the last regular
     * floor. Never in the Pit, where a run whose trial has paid can stand on an
     * ordinary floor of the trial's number, nor in a run with no arena.
     */
    isArenaFloor(floor: number): boolean {
        if (!this.isActive() || this.isPit() || this.isDojo() || this.isTutorial() || this.isSeeded()) return false;
        return floor === this.totalFloors() + 1;
    }

    /** The floor a run parked in the arena on `arenaFloor` comes back on: the last regular one, or in the Pit the arena's own number. */
    floorBehindArena(arenaFloor: number): number {
        return this.isPit() ? arenaFloor : Math.min(arenaFloor - 1, this.totalFloors());
    }

    /**
     * The mini bosses of this run, whose floors the rest floors and the spawn
     * bands make room for. A run on the main quest's order has none, whatever
     * the switch says: it was parked before there were any, or somebody in its
     * party has a game without them (`PIT_ORDER_VERSION`). So the order a run
     * names is all its party and its parked row need to lay the same floors.
     */
    private miniBosses(): PitMiniBossRule {
        const { enabled, ...rule } = BALANCE.pitMiniBoss;
        return { ...rule, enabled: enabled && this.inOrderOfTheDay() };
    }

    /**
     * Whether `floor` of this run is a rest floor (doc 97 §1,
     * `isPitRestFloor`): the Pit's alone. A seeded run borrows the Pit's
     * shape and never this rule. Off while `BALANCE.pitRest.enabled` is.
     */
    isRestFloor(floor: number, rule: PitRestRule = BALANCE.pitRest): boolean {
        return this.isPit() && isPitRestFloor(this._runSeed(), floor, rule, this.miniBosses());
    }

    /**
     * Whether `floor` is the Pit's rest floor with a restock (doc 104 §6,
     * `isPitRestockFloor`). Never a seeded run, whose bag is a fixed kit, and
     * none while `BALANCE.bagLimits` is off.
     */
    isRestockFloor(floor: number): boolean {
        return BALANCE.bagLimits.enabled && this.isPit() && isPitRestockFloor(this._runSeed(), floor, undefined, undefined, this.miniBosses());
    }

    /**
     * Whether a mini boss guards the stairs of `floor` (doc 103 §2,
     * `isPitMiniBossFloor`): the Pit's alone, as the rest floors are, and
     * only on a run that has them (`miniBosses`).
     */
    isMiniBossFloor(floor: number): boolean {
        return this.isPit() && isPitMiniBossFloor(floor, this.miniBosses());
    }

    /**
     * Has the mini boss of `floor` fallen on this run (`bossTakenFloor`)?
     * What a member who joins there is told (`RunStartPayload.miniBossDown`).
     */
    miniBossDown(floor: number): boolean {
        return this.isMiniBossFloor(floor) && this.bossTakenOn(floor);
    }

    /** How many times over `floor` is stocked with wild Pokémon: more than once only in the Pit, below a rest floor (`pitFoeScale`). */
    foeScaleOn(floor: number, rule: PitRestRule = BALANCE.pitRest): number {
        return this.isPit() ? pitFoeScale(this._runSeed(), floor, rule, this.miniBosses()) : 1;
    }

    /**
     * The floor of the run's dungeon in that dungeon's OWN floor count. A raid
     * keeps its source's id (and so its bands and sections) at RAID_FLOORS
     * deep, and a story descent its own dungeon's at the descent's depth, so
     * both map the floor there (`bandFloorFor`); every other run is already
     * in it.
     */
    private sourceFloor(def: DungeonDef, floor: number): number {
        const source = this.isRaid() || this._descent() ? getDungeonById(def.id) : undefined;
        return source ? bandFloorFor(floor, def.floors, source.floors) : floor;
    }

    /**
     * The tileset floor `floor` of this run wears (#7034): the run's
     * dungeon's deeper section by then (`tilesetForFloor`), read at the
     * source floor as its spawn bands are. The Pit and a seeded run re-skin
     * by segment instead (`pitAdvanceTo`, `seededAdvanceTo`), so they wear
     * the segment dungeon's own tileset. Null outside a run.
     *
     * Every client of a party derives it from the same dungeon and floor,
     * so nothing about it crosses the wire.
     */
    floorTileset(floor: number): string | null {
        const def = this._dungeon();
        if (!def) return null;
        if (this.isPit() || this.isSeeded()) return def.tileset;
        const source = this.isRaid() || this._descent() ? getDungeonById(def.id) : def;
        return tilesetForFloor(source ?? def, this.sourceFloor(def, floor));
    }

    /**
     * Enemy pool for a floor (doc 16 unified format), as loader-ready configs
     * (sprite id = padded dex number): entries whose `floors` band includes
     * `floor` (or that are floorless) are eligible, each carrying its
     * EoS-authentic `level` when set. Omit `floor` for the whole-dungeon pool.
     * A raid or story descent reads its source's bands at the matching floor
     * (`bandFloorFor`); the Pit reads its segment dungeon's bands across the
     * segment's floors and keeps its own levels (`pitFloorInBand`), over its
     * fighting floors alone when one of them is a rest floor (`pitSegmentSlot`).
     *
     * Async because the generated tables load on demand (#4924). The load is
     * awaited FIRST, before the tutorial's and story run's early answers, so
     * every run kind fetches the chunk on its first floor and the service
     * worker has it cached for the next run, offline included. It draws no
     * RNG, so the floor's draws keep their order.
     */
    async buildEnemyPool(
        floor?: number,
        rest: PitRestRule = BALANCE.pitRest,
    ): Promise<WeightedPokemonConfig[]> {
        const tables = await this.spawnTables.load();
        if (this.isTutorial()) return [];
        const def = this._dungeon();
        if (!def) return [];
        // A story run has its own small pool; the generated tables are keyed by registry ids.
        const table = storyRun(def.id)?.pool ?? tables[def.id] ?? [];
        const band = floor === undefined ? undefined : this.sourceFloor(def, floor);
        // The Pit borrows a registry dungeon for a segment: its bands are read
        // across the segment's floors (`pitFloorInBand`), and its levels are
        // the Pit's depth ramp alone, so an entry's EoS `level` is dropped
        // (it would be fitted to the segment dungeon's curve, not the Pit's).
        // A seeded run's segments are the Pit's 5 floors (pmd-contracts'
        // `SEEDED_SEGMENT_FLOORS`), so the same reading fits them.
        const pit = this.isPit() || this.isSeeded();
        const slot = this.isPit() && floor !== undefined ? pitSegmentSlot(this._runSeed(), floor, rest, this.miniBosses()) : undefined;
        const inBand = (entry: SpawnEntry): boolean => {
            if (!entry.floors || floor === undefined) return true;
            if (pit) return pitFloorInBand(floor, entry.floors, def.floors, slot);
            return band !== undefined && band >= entry.floors[0] && band <= entry.floors[1];
        };
        return table
            .filter(entry => inBand(entry) && canLiveWild(entry.species))
            .map(entry => ({
                id: getPMDSpriteInfo(entry.species).spriteId,
                name: entry.species,
                weight: entry.weight,
                ...(entry.level !== undefined && !pit ? { level: entry.level } : {}),
            }));
    }

    /**
     * A live run just closed: replace the hub's copy with this one, bounded,
     * and write it through to the device. Called once per close by
     * `DungeonTurnStore.endDungeon()`, which knows which call is the close.
     */
    recordLastRun(
        run: { dungeonName: string | null; outcome: LastRunOutcome; floor: number },
        messages: readonly TurnMessage[],
    ): void {
        const log = captureLastRunLog(run, messages);
        this._lastRunLog.set(log);
        writeLastRunLog(defaultLastRunLogStorage(), log);
    }

    /** Forget the previous run's log — the e2e reset's save wipe. */
    clearLastRunLog(): void {
        this._lastRunLog.set(null);
        writeLastRunLog(defaultLastRunLogStorage(), null);
    }
}

/** The cloud save's checkpoint asks this run whether one is in play (`RUN_IN_PLAY`). Provided once, in `app.config.ts`. */
export function provideRunInPlay(): Provider {
    return { provide: RUN_IN_PLAY, useExisting: DungeonRunService };
}
