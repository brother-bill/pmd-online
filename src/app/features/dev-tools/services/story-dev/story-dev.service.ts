import { Injectable, inject, signal } from '@angular/core';
import { buildGameOverview } from './game-overview';
import type { OverviewSection } from './game-overview';
import { TranslationService } from '@singularity/ngx-utils';
import { RANK_TIERS } from '../../../../shared/config/rank.config';
import { DUNGEON_REGISTRY, getDungeonById, recommendedLevel } from '../../../../shared/config/dungeon-registry';
import { BOSS_ENCOUNTERS, GUARDIAN_TEMPLATE, GUARDIAN_TEMPLATE_SHORT, bossFirstMetFlag } from '../../../dungeon/config/boss-encounters.config';
import { STORY_QUESTS, getStoryQuest, storyQuestToMission } from '../../../story/config/story-quests';
import type { StoryQuestDef } from '../../../story/config/story-quests';
import { TOWN_FEATURES } from '../../../../shared/config/town/town-features';
import { BALANCE } from '../../../../shared/config/balance.config';
import { Scenes } from '../../../../shared/enums/scenes';
import { EventBus } from '../../../../shared/events/event-bus';
import { AppEvents } from '../../../../shared/events/event-types';
import { evaluateUnlocks } from '../../../story/lib/progression/unlock';
import { xpForLevel } from '../../../../shared/lib/xp-engine/xp-engine';
import { rankForRp } from '../../../../shared/lib/rank/rank-engine';
import { emptyGateSnapshot } from '../../../../shared/lib/progression-gate/gate';
import type { GateSnapshot } from '../../../../shared/lib/progression-gate/gate';
import { TEAM_NAMED_FLAG } from '../../../../shared/lib/team/team-name';
import { storyCampaigns } from '../../../story/lib/campaign-registry';
import '../../../story/lib/campaigns';
import { DungeonTurnStore } from '../../../dungeon/lib/turn-system/dungeon-turn.store';
import { runDungeonDevAction } from '../../../dungeon/services/dungeon-dev-actions';
import type { DungeonDevRefusal } from '../../../dungeon/services/dungeon-dev-actions';
import {
    STORY_BEAT_DEV_INFO,
    STORY_BEAT_TRIGGERS,
    buildDialogCatalog,
    prettyId,
    questChain,
    storyBeatEffects,
    storySittings,
    storyPointRows,
} from '../../lib/story-dev/story-dev-catalog';
import type { DialogGroup, StoryPointRow } from '../../lib/story-dev/story-dev-catalog';
import { arrivalExpectation, bossOutroArrival, storyMapName } from '../../lib/story-dev/story-dev-arrival';
import type { ArrivalExpectation } from '../../lib/story-dev/story-dev-arrival';
import { describeStoryDevDiff, diffStoryDevRecords } from '../../lib/story-dev/story-dev-diff';
import type { StoryDevDiff, StoryDevRecord } from '../../lib/story-dev/story-dev-diff';
import { bossFloorDungeon, buildStoryTimeline, clearPathTo, stateAfterAll, stateBefore } from '../../lib/story-dev/story-timeline';
import type {
    StoryPointState,
    StoryStep,
    StoryTimeline,
    StoryTimelineInput,
} from '../../lib/story-dev/story-timeline';
import { StoryTextDialogComponent } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryTextData } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { DEV_TOOLS } from '../../../../core/services/dev-state/dev-tools';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { DatabaseService } from '../../../../core/services/database/database.service';
import { DungeonRunService } from '../../../dungeon/services/dungeon-run.service';
import { ProgressService } from '../../../../core/services/progress/progress.service';
import { ProgressionService } from '../../../story/services/progression.service';
import { FeatureGateService } from '../../../town/services/feature-gate.service';
import { HomeDeedsService } from '../../../home/services/home-deeds.service';
import { StoryStateService } from '../../../story/services/story-state.service';
import { StoryDirectorService } from '../../../story/services/story-director.service';
import { JIRACHI_WEEK_LENGTH, jirachiDayBeat, previousGameDay } from '../../../story/lib/jirachi-week';
import type { JirachiWeekState } from '../../../story/lib/jirachi-week';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { UnlockLedgerStore } from '../../../../core/services/unlock-ledger/unlock-ledger.store';
import { MapPreviewStateService } from '../../../../core/services/dev-state/map-preview-state.service';
import type { MapPreviewSceneKey } from '../../../../shared/config/maps/map-preview-registry';
import { StoryDevStateService } from '../../../../core/services/dev-state/story-dev-state.service';

/** Why an action was refused, as the panel says it. */
export type StoryDevRefusal =
    | 'gate'
    | 'backup'
    | 'busy'
    | 'no-scene'
    | 'preview'
    | 'no-point'
    | 'travel'
    | 'failed'
    | 'cancelled'
    | 'no-win';

export const STORY_DEV_REFUSALS: Readonly<Record<StoryDevRefusal, string>> = {
    gate: 'The story browser needs ?dev (or ?debug) and an admin account.',
    backup: 'Could not park your real save in this browser (storage full or blocked), so the dev slot was not opened.',
    busy: 'Still working on the last action.',
    'no-scene': 'No scene is up yet.',
    preview: 'Leave the map preview first (Return on its banner).',
    'no-point': 'That story point is not on the line.',
    travel: 'The save is written, but the scene did not come up in time. Use the banner to try again.',
    failed: 'The jump threw before the scene could play it; the console and the crash report say where. Use the banner to try again.',
    cancelled: 'Canceled before the scene came up. The save is written as the point; Retry goes there again.',
    'no-win':
        'The boss floor came up, but the fight was not won for its outro: the leader\'s turn never opened ' +
        '(the intro is given 10 minutes to be read), or the floor refused the win (a party guest\'s floor). Use the banner to try again.',
};

/** A long action under way, as the panel's and the banner's strip show it. */
export interface StoryDevProgress {
    /** "Writing the save to just before point 12: A1-6 The evening bell", "Traveling to Mt. Thunder 3F". */
    label: string;
    phase: 'writing' | 'travelling';
    startedAt: number;
}

/** How the last jump ended when it did not land, for the strip's Retry. */
export interface StoryDevOutcome {
    /** What did not come up: the travel's label. */
    label: string;
    refusal: StoryDevRefusal;
}

/** What one write changed, as the panel's status area and the banner read it out. */
export interface StoryDevChangeReport {
    /** The jump: "point 12: A1-6 The evening bell", "quest "Echoes in the Frost"", "beat act1.bidoof set". */
    label: string;
    lines: readonly string[];
    diff: StoryDevDiff;
}

/**
 * A travel: where it goes (the strip's label) and how. `go` resolves true on
 * arrival, false when the scene never came up (the `travel` refusal), or a
 * refusal of its own when it came up and what it was for did not happen.
 */
interface Travel {
    label: string;
    go: () => Promise<boolean | StoryDevRefusal>;
    /** The banner's line once it landed (a travel with no write before it). */
    arrival?: () => ArrivalExpectation | null;
}

interface ApplyOptions {
    /** The level the point recommends: the floor under each member's level (`teamLevels`). */
    level: number;
    rankTier?: number;
    /** The point of the line the slot stands at afterwards, or the quest. */
    at: { point: number | null } | { quest: string };
    writeLabel: string;
    changeLabel: string;
    /** A write after the state, inside the same sleep (a quest accepted). */
    afterWrite?: () => Promise<void>;
    travel: Travel | null;
    /** The banner's arrival line, from the record as written. */
    arrival?: (written: StoryDevRecord) => ArrivalExpectation;
}

/** The slice of a live scene the travel uses (`BaseScene` and friends). */
interface LiveScene {
    scene: { key: string; isActive?: () => boolean; restart(data?: object): void };
    game?: { loop?: { sleep(): void; wake(): void } };
    transitionTo(key: Scenes, data?: object): Promise<void>;
    player?: { inputLocked?: boolean };
    cutsceneActive?: boolean;
    openStation?: (key: string) => Promise<void>;
    openDebugStation?: (key: string) => Promise<void>;
    openDebugRun?: (dungeonId: string) => Promise<boolean>;
    leaveDebugRun?: () => void;
    /** `DungeonScene.floorLiveForDebug`: built as `floor` (when named), the engine at the leader's prompt. */
    floorLiveForDebug?: (floor?: number) => boolean;
    /** `BaseScene.rebuildDebugScene`: restart this scene and resolve once the new visit's `onCreate` has settled. */
    rebuildDebugScene?: () => Promise<void>;
    /** `DistrictScene.arrivalStoryForDebug`: the arrival moment answered and its scene over; the beat it was handed. */
    arrivalStoryForDebug?: () => { settled: boolean; beat: string | null };
    /** `DungeonScene.devAction`: a Dev tools → Dungeon button, pressed through `runDungeonDevAction`. */
    devAction?: (action: 'defeatAll') => DungeonDevRefusal | null;
}

/** Who the dev slot's team is: the real save's leader, nature and Partner when it has them. */
interface DevTeam {
    nature: string;
    leader: string;
    partner: string;
    teamName: string;
}

const DEFAULT_TEAM: DevTeam = { nature: 'Docile', leader: 'Charmander', partner: 'Pikachu', teamName: 'Dev Team' };

/** The two members a jump keeps, by role. */
type TeamRole = 'hero' | 'partner';

/** One member's level after a jump, and where it came from (the change report says which). */
interface MemberLevel {
    level: number;
    /** The slot's level before the wipe; null when the slot had no one in that role. */
    held: number | null;
    recommended: number;
}

type TeamLevels = Record<TeamRole, MemberLevel>;

/**
 * Each member keeps the higher of the slot's level and the point's
 * recommendation (owner R75, 2026-11-28: levels raised in Dev tools →
 * Progress were reset to 5 by the next jump).
 */
export function carriedLevel(held: number | null, recommended: number): MemberLevel {
    return { level: Math.max(held ?? 0, recommended), held, recommended };
}

/** The change report's team line: which level each member got and why. */
export function describeTeamLevels(levels: TeamLevels, names: Record<TeamRole, string>): string {
    const one = (role: TeamRole) => {
        const { level, held, recommended } = levels[role];
        if (held !== null && held > recommended) return `${names[role]} Lv. ${level} (kept from the slot; the point recommends Lv. ${recommended})`;
        if (held !== null && held === recommended) return `${names[role]} Lv. ${level} (the slot's level, also the point's recommendation)`;
        const was = held === null ? '' : `; the slot had Lv. ${held}`;
        return `${names[role]} Lv. ${level} (the level the point recommends${was})`;
    };
    return `Team levels: ${one('hero')}, ${one('partner')}.`;
}

/** Polls, bounded: travel waits on scene state that has no event to await. */
const POLL_MS = 100;
const SCENE_WAIT_MS = 60_000;
/**
 * How long "Play the outro" waits for the leader's first turn on the boss
 * floor. The intro is read in the real story box first, at the reader's
 * pace, so this is a reader's bound, not a scene's; Cancel ends it sooner.
 */
const BOSS_INTRO_WAIT_MS = 10 * 60_000;
/** `defeatAll` refusals that mean "not yet" on a boss floor: the intro still holds the prompt, or the swarm is not up. */
const WIN_NOT_YET: ReadonlySet<DungeonDevRefusal> = new Set<DungeonDevRefusal>(['not-your-turn', 'no-enemies']);
/** How often `elapsedMs` moves under a strip. */
const ELAPSED_TICK_MS = 1_000;

/**
 * Dev tools → Story → Story browser (owner, 2026-10-26): play any
 * cutscene or dialog, jump to any story point, step a beat at a time and edit
 * the flags, all on a throwaway dev slot.
 *
 * ## The dev slot
 *
 * The first action that writes anything parks the real save
 * (`SyncService.buildSaveBlob`, the blob the cloud stores) in localStorage
 * through `StoryDevStateService`, and every write after that lands on the
 * slot. While it is up the cloud push, the unlock ledger and the register
 * outbox hold (see that service). `restoreRealSave` imports the parked blob
 * back, settles any unlock-ledger rows the slot queued so they are never
 * sent, and walks to the square.
 *
 * ## A jump
 *
 * `jumpTo(i)` writes the state BEFORE story point i (`stateBefore`), exactly
 * as a player who got there would hold it: the save is wiped, the team is the
 * real save's leader and Partner at the level the next dungeon recommends, or
 * at the level each held in the slot before the wipe when that is higher
 * (owner R75), every earlier beat is marked, every earlier clear recorded through
 * `ProgressionService.recordClear` (so the unlock web opens the same doors),
 * the scene-owned flags and plot deeds written, the camp ledger run over the
 * finished roster (owner R77), and the town's feature gates
 * refreshed. With `travel`, it then goes where step i lives — the square, a
 * district, a station, or the right floor of the right dungeon — and the
 * real scene code plays it. Nothing is staged by hand.
 *
 * ## What the panel and the banner read (owner, 2026-11-01: "the Play
 * buttons get greyed out ... and nothing happens")
 *
 * One long action at a time, and every state of it is a signal:
 * - `progress`: the action under way, with its label and phase, and
 *   `elapsedMs` ticking beside it. A `cancel()` ends the next poll; the
 *   write itself is never cut short (a half-written save would be worse).
 * - `outcome`: how the last jump ended when it did not land (`travel`,
 *   `failed`, `cancelled`), with what did not come up; `retry()` runs the
 *   same jump again.
 * - `lastChange`: what the last write changed (`story-dev-diff.ts`): the
 *   record is snapshotted before and after every write, points, quests and
 *   Flags-tab edits alike.
 * - `arrival`: once a travel has landed, what the point is waiting for, or
 *   why nothing will fire from here (`story-dev-arrival.ts`).
 * - `blocker()`: why no jump can start right now, before one is tried.
 */
@Injectable({ providedIn: 'root' })
export class StoryDevService {
    private readonly tools = inject(DEV_TOOLS);
    private readonly crashReports = inject(CrashReportService);
    private readonly state = inject(StoryDevStateService);
    private readonly mapPreview = inject(MapPreviewStateService);
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly db = inject(DatabaseService);
    private readonly run = inject(DungeonRunService);
    private readonly progressStore = inject(ProgressService);
    private readonly progression = inject(ProgressionService);
    private readonly featureGates = inject(FeatureGateService);
    private readonly homeDeeds = inject(HomeDeedsService);
    private readonly storyState = inject(StoryStateService);
    private readonly scenes = inject(SceneService);
    private readonly dialogs = inject(DialogService);
    private readonly trans = inject(TranslationService);
    private readonly ledger = inject(UnlockLedgerStore);
    private readonly turnStore = inject(DungeonTurnStore);
    /** The director, resolved lazily: only the Week controls read it. */
    private readonly director = inject(StoryDirectorService);

    private readonly _busy = signal(false);
    private readonly _progress = signal<StoryDevProgress | null>(null);
    private readonly _elapsedMs = signal(0);
    private readonly _outcome = signal<StoryDevOutcome | null>(null);
    private readonly _arrival = signal<ArrivalExpectation | null>(null);
    private readonly _lastChange = signal<StoryDevChangeReport | null>(null);
    readonly busy = this._busy.asReadonly();
    readonly progress = this._progress.asReadonly();
    readonly elapsedMs = this._elapsedMs.asReadonly();
    readonly outcome = this._outcome.asReadonly();
    readonly arrival = this._arrival.asReadonly();
    readonly lastChange = this._lastChange.asReadonly();
    readonly active = this.state.active;
    readonly point = this.state.point;
    readonly quest = this.state.quest;

    /** Set by `cancel()`; read by every bounded wait. Reset when an action begins. */
    private cancelled = false;
    /** The arrival scene the last `waitForControl` sat through (a beat id), or null. */
    private arrivalScene: string | null = null;
    private ticker: ReturnType<typeof setInterval> | null = null;
    /** The last jump asked for, for `retry()`. */
    private lastJump: (() => Promise<StoryDevRefusal | null>) | null = null;

    private cachedTimeline: StoryTimeline | null = null;

    /** The developer gate (`DebugToolsService.canUseDevTools`). */
    available(): boolean {
        return this.tools.canUseDevTools();
    }

    /** Why no jump can start right now (the panel says it beside the action), or null. */
    blocker(): StoryDevRefusal | null {
        if (!this.available()) return 'gate';
        if (this._busy()) return 'busy';
        if (this.mapPreview.active()) return 'preview';
        if (!this.currentScene()) return 'no-scene';
        return null;
    }

    /** End the action under way at its next poll. The save write itself is never cut short. */
    cancel(): void {
        if (this._progress()) this.cancelled = true;
    }

    /** Run the last jump again (after a `travel`, `failed` or `cancelled` outcome). Null when there is none. */
    async retry(): Promise<StoryDevRefusal | null> {
        const run = this.lastJump;
        return run ? run() : null;
    }

    /** A point's row label: "point 12: A1-6 The evening bell". */
    pointLabel(index: number): string {
        const row = this.points()[index];
        return row ? `point ${index + 1}: ${row.chapter} ${row.title}` : `point ${index + 1}`;
    }

    /** A quest's title, for the banner and the strips. */
    questTitle(questId: string): string {
        return getStoryQuest(questId)?.title ?? questId;
    }

    // ─── what there is ───

    /** The registries the line is built from. */
    timelineInput(): StoryTimelineInput {
        return {
            campaigns: storyCampaigns(),
            dungeons: DUNGEON_REGISTRY,
            unlocked: snapshot => evaluateUnlocks(snapshot).dungeons,
            storyBossDungeons: storyBossDungeons(),
            effects: storyBeatEffects(),
            clearFlags: id => [bossFirstMetFlag(id)],
            sittings: storySittings(),
        };
    }

    timeline(): StoryTimeline {
        this.cachedTimeline ??= buildStoryTimeline(this.timelineInput());
        return this.cachedTimeline;
    }

    points(): StoryPointRow[] {
        return storyPointRows(this.timeline().steps, DUNGEON_REGISTRY, bossSpecies);
    }

    /** Every dialog in the live English-or-current pack's `story` subtree. */
    dialogCatalog(): DialogGroup[] {
        return buildDialogCatalog(this.trans.instant('story'));
    }

    /** "What the game has to offer": the Overview tab, from the same registries. */
    overview(): OverviewSection[] {
        return buildGameOverview({
            campaigns: storyCampaigns(),
            points: this.points(),
            dialogs: this.dialogCatalog(),
            t: key => {
                const value: unknown = this.trans.instant(key);
                return typeof value === 'string' ? value : key;
            },
        });
    }

    // ─── the slot ───

    /**
     * Park the real save, once. Null when the slot is up (already or now);
     * a refusal when it cannot be parked safely.
     */
    async enterSlot(): Promise<StoryDevRefusal | null> {
        if (!this.available()) return 'gate';
        if (this.state.active()) return null;
        if (this.mapPreview.active()) return 'preview';
        const blob = await this.sync.buildSaveBlob();
        const queued = (await this.ledger.queued(Number.MAX_SAFE_INTEGER)).map(row => row.id);
        return this.state.writeBackup({ save: blob, ledgerQueued: queued }) ? null : 'backup';
    }

    /**
     * Put the real save back and stand in the square. False when no slot is
     * up or the parked save cannot be read (the backup is then kept).
     */
    async restoreRealSave(): Promise<boolean> {
        const backup = this.state.readBackup();
        const parked = backup?.blob as { save?: unknown; ledgerQueued?: unknown } | undefined;
        if (!parked?.save || this._busy()) return false;
        this._busy.set(true);
        this.beginProgress('Restoring your real save', 'writing');
        try {
            await this.leaveDungeonIfIn();
            await this.withLoopAsleep(async () => {
                await this.save.importBlob(parked.save as Parameters<SaveService['importBlob']>[0]);
                // Rows the slot queued describe a save nobody played: settle
                // them so the ledger never sends them.
                const kept = new Set(Array.isArray(parked.ledgerQueued) ? (parked.ledgerQueued as string[]) : []);
                const queued = await this.ledger.queued(Number.MAX_SAFE_INTEGER);
                await this.ledger.settle(queued.filter(row => !kept.has(row.id)).map(row => row.id));
                await this.progression.refresh();
                await this.featureGates.refresh();
            });
            this.state.clearBackup();
            this._lastChange.set(null);
            this._arrival.set(null);
            this._outcome.set(null);
            this.lastJump = null;
            this.progressTo('Traveling to the square', 'travelling');
            await this.enterScene(Scenes.HubWorld);
            return true;
        } finally {
            this.endProgress();
            this._busy.set(false);
        }
    }

    // ─── jumps ───

    /**
     * Write the state before story point `index` into the dev slot and, with
     * `travel`, go where that point plays.
     */
    async jumpTo(index: number, opts: { travel: boolean }): Promise<StoryDevRefusal | null> {
        const step = this.timeline().steps[index];
        if (!step) return 'no-point';
        const run = () =>
            this.applyState(stateBefore(this.timeline(), index), {
                level: this.levelFor(step),
                at: { point: index },
                writeLabel: `Writing the save to just before ${this.pointLabel(index)}`,
                changeLabel: this.pointLabel(index),
                travel: opts.travel ? { label: `Traveling to ${this.destinationOf(step)}`, go: () => this.travelTo(step) } : null,
                arrival: written =>
                    arrivalExpectation(step, storyCampaigns(), this.gateSnapshotOf(written), { dungeon: id => this.dungeonName(id) }),
            });
        this.lastJump = run;
        return run();
    }

    /**
     * "Play the outro" on a boss point (R78, owner: "not sure if the dev
     * scene dialogue isn't letting us see post battle dialogues because I
     * have seen none when I go to the next scene"). A boss's post-battle
     * scene is its own script (`BOSS_ENCOUNTERS[id].first.outro`), played
     * only by the win (`runBossOutroCinematic`, through the engine's
     * annihilation hook), and the next point's jump writes the save past it.
     *
     * So this is Play, then the win: the save written to just before the
     * point, the boss floor entered as Play enters it, its intro read in the
     * real box, and on the leader's first open prompt Dev tools → Dungeon →
     * "Defeat every enemy" pressed (`runDungeonDevAction`, R79). Every enemy
     * falls through the real defeat path, so the real outro plays and records
     * what play records (the beat, the choices, `bossFirstMetFlag`, the
     * clear). A boss fought in phases (Deoxys's formes) falls whole, every
     * forme in turn, its forme-change scenes skipped unless Dev tools →
     * Dungeon's Boss phase scenes switch is on (`BossFloor.resolveWholeFightForDev`,
     * owner playtest 2026-11-29). Pressed again, it writes the same save and
     * plays it again.
     */
    async playBossOutro(index: number): Promise<StoryDevRefusal | null> {
        const step = this.timeline().steps[index];
        const dungeonId = step ? bossFloorDungeon(step) : null;
        if (!step || !dungeonId) return 'no-point';
        const dungeon = this.dungeonName(dungeonId);
        const run = () =>
            this.applyState(stateBefore(this.timeline(), index), {
                level: this.levelFor(step),
                at: { point: index },
                writeLabel: `Writing the save to just before ${this.pointLabel(index)}`,
                changeLabel: `${this.pointLabel(index)}, for its outro`,
                travel: { label: `Traveling to ${dungeon} boss floor for the outro`, go: () => this.travelToOutro(step, dungeon) },
                arrival: () => bossOutroArrival(dungeon),
            });
        this.lastJump = run;
        return run();
    }

    /** The boss floor as Play reaches it, then the win once the intro has handed the leader the prompt. */
    private async travelToOutro(step: StoryStep, dungeon: string): Promise<boolean | StoryDevRefusal> {
        if (!(await this.travelTo(step))) return false;
        this.progressTo(`Reading the intro on ${dungeon} boss floor; the fight is won for you on the first turn`, 'travelling');
        return this.winBossFight();
    }

    /**
     * Press "Defeat every enemy" on the leader's first open prompt of the
     * boss floor: no cutscene, no dialog, the floor live. Until then the
     * button says "not yet" (`WIN_NOT_YET`), and any other refusal is final.
     * True once it acted; `no-win` when it never could.
     */
    private async winBossFight(): Promise<true | StoryDevRefusal> {
        let refusal = 'not-your-turn' as DungeonDevRefusal | null;
        const pressed = await this.waitFor(() => {
            const scene = this.currentScene();
            if (scene?.scene.key !== Scenes.Dungeon || !this.run.onBossFloor()) return false;
            if (scene.cutsceneActive || this.dialogs.hasOpenDialogs() || !scene.floorLiveForDebug?.()) return false;
            refusal = runDungeonDevAction(scene, 'defeatAll');
            return refusal === null || !WIN_NOT_YET.has(refusal);
        }, BOSS_INTRO_WAIT_MS);
        if (this.cancelled) return 'cancelled';
        return pressed && refusal === null ? true : 'no-win';
    }

    /** The whole line played: every beat, every clear, standing in the square. */
    async jumpToEnd(): Promise<StoryDevRefusal | null> {
        const timeline = this.timeline();
        const after = stateAfterAll(timeline);
        const last = after.clears[after.clears.length - 1];
        const run = () =>
            this.applyState(after, {
                level: last ? recommendedLevel(getDungeonById(last)?.index ?? 1) : BALANCE.starterLevel,
                at: { point: timeline.steps.length },
                writeLabel: 'Writing the save with the whole line played',
                changeLabel: 'the whole line played',
                travel: { label: 'Traveling to the square', go: () => this.enterScene(Scenes.HubWorld) },
                arrival: () => ({ canFire: true, text: 'The whole line is played: nothing more is due. Standing in the square.' }),
            });
        this.lastJump = run;
        return run();
    }

    /**
     * A story quest (owner, 2026-11-01: "start any quest immediately / reset
     * progress to that quest, and then see what unlocks"). Both modes write
     * the save to just before the quest: its chain's flags, the clears it
     * needs (the line's first point that has them, else the line's end plus
     * the natural clear path on) and its rank.
     *
     * - `set`: the save written, nothing travels; the panel stays.
     * - `start`: the quest is accepted in the same write (`acceptMission`,
     *   as the board would), then the square, its intro in the real story
     *   box, and the first floor of its dungeon.
     */
    async jumpToQuest(questId: string, opts: { mode: 'start' | 'set' }): Promise<StoryDevRefusal | null> {
        const quest = getStoryQuest(questId);
        const base = quest ? this.questBaseState(questId) : null;
        if (!quest || !base) return 'no-point';
        const state: StoryPointState = { ...base.state, flags: [...base.state.flags, ...base.chain.flags] };
        const highest = Math.max(1, ...state.clears.map(id => getDungeonById(id)?.index ?? 1));
        const dungeon = this.dungeonName(quest.mission.dungeonId);
        const start = opts.mode === 'start';
        const run = () =>
            this.applyState(state, {
                level: recommendedLevel(highest + 1),
                rankTier: base.chain.rankTier,
                at: { quest: questId },
                writeLabel: start ? `Starting quest "${quest.title}"` : `Setting progress to just before quest "${quest.title}"`,
                changeLabel: `quest "${quest.title}"`,
                afterWrite: start ? () => this.acceptQuest(quest) : undefined,
                travel: start ? { label: `Reading the intro of "${quest.title}", then into ${dungeon} 1F`, go: () => this.travelIntoQuest(quest) } : null,
                arrival: () => ({
                    canFire: true,
                    text: `On floor 1 of ${dungeon}: "${quest.title}" is accepted (${quest.mission.type} on floor ${quest.mission.targetFloor}). Its outro plays when the reward is claimed at the board.`,
                }),
            });
        this.lastJump = run;
        return run();
    }

    /** The quest accepted as the board would, inside the jump's write. */
    private async acceptQuest(quest: StoryQuestDef): Promise<void> {
        const result = await this.save.acceptMission(storyQuestToMission(quest));
        if (result !== 'accepted') throw new Error(`story-dev: quest ${quest.id} not accepted (${result})`);
    }

    /** The square, the quest's intro in the real story box, then the first floor of its dungeon. */
    private async travelIntoQuest(quest: StoryQuestDef): Promise<boolean> {
        if (!(await this.enterScene(Scenes.HubWorld))) return false;
        if (!(await this.waitForControl())) return false;
        await this.playDialog(quest.intro);
        if (this.cancelled) return false;
        return this.enterDungeonFloor(quest.mission.dungeonId, 1);
    }

    /** The save just before a quest: see `jumpToQuest`. Null when its chain names a door nothing opens. */
    private questBaseState(questId: string): { state: StoryPointState; chain: ReturnType<typeof questChain> } | null {
        const chain = questChain(questId, STORY_QUESTS);
        if (chain.missing.length) return null;
        const timeline = this.timeline();
        // The first point on the line with the tutorial settled (no quest is
        // offered before it), the chain's clears made and its dungeons open…
        let base: StoryPointState | null = null;
        for (let i = 0; i <= timeline.steps.length && !base; i++) {
            const state = stateBefore(timeline, i);
            if (!state.beats.includes('act1.tutorial')) continue;
            if (chain.clears.every(id => state.clears.includes(id)) && this.opensAll(state, chain.opens)) base = state;
        }
        // …else the line's end, cleared on in chain order until they are.
        if (!base) {
            const end = stateAfterAll(timeline);
            const path = clearPathTo(chain.clears, this.timelineInput(), end);
            if (!path) return null;
            let state: StoryPointState = { ...end, clears: [...end.clears, ...path] };
            for (let guard = 0; guard < DUNGEON_REGISTRY.length && !this.opensAll(state, chain.opens); guard++) {
                const more = this.nextClear(state);
                if (!more) return null;
                state = { ...state, clears: [...state.clears, more] };
            }
            const added = state.clears.slice(end.clears.length);
            base = { ...state, flags: [...end.flags, ...added.map(bossFirstMetFlag)] };
        }
        return { state: base, chain };
    }

    /** The lowest-index open dungeon this state has not cleared. */
    private nextClear(state: StoryPointState): string | null {
        const open = evaluateUnlocks(this.snapshotOf(state)).dungeons;
        return DUNGEON_REGISTRY.find(d => open.has(d.id) && !state.clears.includes(d.id))?.id ?? null;
    }

    private snapshotOf(state: StoryPointState) {
        return {
            beats: new Set(state.beats),
            choices: {},
            clearedCounts: Object.fromEntries(state.clears.map(id => [id, 1])),
            rankTier: 1,
            tokens: {},
            keys: new Set<string>(),
            regions: new Set<string>(),
        };
    }

    private opensAll(state: StoryPointState, ids: readonly string[]): boolean {
        const open = evaluateUnlocks(this.snapshotOf(state)).dungeons;
        return ids.every(id => open.has(id));
    }

    /** The level the next fight recommends: the step's dungeon, else the one after the last clear. */
    private levelFor(step: StoryStep): number {
        const dungeon = step.kind === 'beat' ? step.dungeonId : step.dungeonId;
        if (dungeon) return Math.max(BALANCE.starterLevel, recommendedLevel(getDungeonById(dungeon)?.index ?? 1));
        const before = stateBefore(this.timeline(), step.index);
        const highest = Math.max(0, ...before.clears.map(id => getDungeonById(id)?.index ?? 0));
        return Math.max(BALANCE.starterLevel, recommendedLevel(highest + 1));
    }

    private async applyState(target: StoryPointState, opts: ApplyOptions): Promise<StoryDevRefusal | null> {
        const blocked = this.blocker();
        if (blocked) return blocked;
        const entered = await this.enterSlot();
        if (entered) return entered;
        this._busy.set(true);
        this.beginProgress(opts.writeLabel, 'writing');
        this._arrival.set(null);
        try {
            await this.leaveDungeonIfIn();
            const team = this.devTeam();
            const levels = await this.teamLevels(opts.level);
            const before = await this.snapshotRecord();
            this.state.setApplying(true);
            try {
                await this.withLoopAsleep(async () => {
                    await this.writeState(target, team, levels, opts.rankTier ?? 1);
                    await opts.afterWrite?.();
                });
            } finally {
                this.state.setApplying(false);
            }
            const written = await this.snapshotRecord();
            const report = this.changeReport(opts.changeLabel, before, written);
            const teamLine = describeTeamLevels(levels, { hero: team.leader, partner: team.partner });
            this._lastChange.set({ ...report, lines: [...report.lines, teamLine] });
            if ('quest' in opts.at) this.state.setQuest(opts.at.quest);
            else this.state.setPoint(opts.at.point);
            if (opts.travel) {
                this.progressTo(opts.travel.label, 'travelling');
                const arrived = await opts.travel.go();
                if (this.cancelled) return this.ended(opts.travel.label, 'cancelled');
                if (arrived !== true) return this.ended(opts.travel.label, arrived || 'travel');
                this._arrival.set(opts.arrival?.(written) ?? null);
            }
            return null;
        } catch (error) {
            // The panel has closed for the travel by now: a throw that only
            // reached the console looked like a Play that did nothing. It is
            // reported, and the banner's strip says so, with Retry.
            this.crashReports.reportRejection('story-dev/jump')(error);
            return this.ended(opts.travel?.label ?? opts.writeLabel, 'failed');
        } finally {
            this.endProgress();
            this._busy.set(false);
        }
    }

    /** A travel with no write before it (a dungeon's first floor, a station): the same strip and outcome. */
    private async travelOnly(travel: Travel): Promise<StoryDevRefusal | null> {
        const blocked = this.blocker();
        if (blocked) return blocked;
        const entered = await this.enterSlot();
        if (entered) return entered;
        this._busy.set(true);
        this.beginProgress(travel.label, 'travelling');
        this._arrival.set(null);
        try {
            const arrived = await travel.go();
            if (this.cancelled) return this.ended(travel.label, 'cancelled');
            if (arrived !== true) return this.ended(travel.label, arrived || 'travel');
            this._arrival.set(travel.arrival?.() ?? null);
            return null;
        } catch (error) {
            this.crashReports.reportRejection('story-dev/travel')(error);
            return this.ended(travel.label, 'failed');
        } finally {
            this.endProgress();
            this._busy.set(false);
        }
    }

    private ended(label: string, refusal: StoryDevRefusal): StoryDevRefusal {
        this._outcome.set({ label, refusal });
        return refusal;
    }

    private beginProgress(label: string, phase: StoryDevProgress['phase']): void {
        this.cancelled = false;
        this._outcome.set(null);
        this._elapsedMs.set(0);
        this._progress.set({ label, phase, startedAt: Date.now() });
        this.ticker ??= setInterval(() => {
            const progress = this._progress();
            if (progress) this._elapsedMs.set(Date.now() - progress.startedAt);
        }, ELAPSED_TICK_MS);
    }

    private progressTo(label: string, phase: StoryDevProgress['phase']): void {
        const progress = this._progress();
        if (progress) this._progress.set({ ...progress, label, phase });
    }

    private endProgress(): void {
        if (this.ticker) clearInterval(this.ticker);
        this.ticker = null;
        this._progress.set(null);
        this._elapsedMs.set(0);
    }

    // ─── what changed ───

    /**
     * The save's record now: beats, true flags, clears, the dungeons the
     * unlock web has open and the town features remembered, both freshly
     * evaluated. Taken before and after every write for `lastChange`.
     */
    private async snapshotRecord(): Promise<StoryDevRecord> {
        const profile = await this.save.getProfile();
        const story = profile.story as { beats?: Record<string, boolean> } | undefined;
        const strip = (key: string) => (key.startsWith('spine.') ? key.slice('spine.'.length) : key);
        const unlocks = await this.progression.refresh();
        const gates = await this.featureGates.refresh();
        return {
            beats: Object.entries(story?.beats ?? {}).filter(([, on]) => on === true).map(([key]) => strip(key)),
            flags: Object.entries(profile.storyFlags ?? {}).filter(([, on]) => on === true).map(([key]) => key),
            clears: [...this.progressStore.clearedIds()],
            dungeons: [...unlocks.dungeons],
            gates: Object.entries(gates).filter(([, on]) => on).map(([id]) => id),
            rankTier: rankForRp(profile.rankPoints ?? 0).tier,
        };
    }

    private changeReport(label: string, before: StoryDevRecord, after: StoryDevRecord): StoryDevChangeReport {
        const diff = diffStoryDevRecords(before, after);
        const names = { dungeon: (id: string) => this.dungeonName(id), gate: (id: string) => this.featureName(id) };
        return { label, lines: describeStoryDevDiff(diff, names), diff };
    }

    /** A Flags-tab edit: the slot entered, the write, and what it changed reported. */
    private async recorded(label: string, write: () => Promise<void>): Promise<StoryDevRefusal | null> {
        const entered = await this.enterSlot();
        if (entered) return entered;
        const before = await this.snapshotRecord();
        await write();
        const after = await this.snapshotRecord();
        this._lastChange.set(this.changeReport(label, before, after));
        return null;
    }

    private gateSnapshotOf(record: StoryDevRecord): GateSnapshot {
        return {
            ...emptyGateSnapshot(),
            beats: new Set(record.beats),
            clearedCounts: Object.fromEntries(record.clears.map(id => [id, 1])),
            rankTier: record.rankTier,
        };
    }

    private dungeonName(id: string): string {
        return getDungeonById(id)?.displayName ?? id;
    }

    private featureName(id: string): string {
        const def = TOWN_FEATURES.find(feature => feature.id === id);
        const name: unknown = def ? this.trans.instant(`${def.keyBase}.name`) : null;
        return typeof name === 'string' && name !== `${def?.keyBase}.name` ? name : id;
    }

    /** Where a step's travel ends, as the strip names it. */
    private destinationOf(step: StoryStep): string {
        if (step.kind !== 'beat') return `${this.dungeonName(step.dungeonId)} boss floor`;
        const home = step.beat.home;
        switch (home.kind) {
            case 'hub':
                return 'the square';
            case 'district':
                return storyMapName(home.id);
            case 'station':
                return `the ${home.id} station`;
            case 'board':
                return 'the job board';
            case 'boss':
                return `${this.dungeonName(home.dungeonId)} boss floor`;
            case 'floor':
                return `${this.dungeonName(home.dungeonId)} ${home.floor}F`;
        }
    }

    /**
     * The level each surviving member gets: the slot's hero and Partner are
     * read BEFORE the wipe, and keep their level when it is above the
     * point's recommendation.
     */
    private async teamLevels(recommended: number): Promise<TeamLevels> {
        const profile = await this.save.getProfile();
        const roster = await this.save.getRoster();
        const held = (id: string | null | undefined) => {
            const level = id ? roster.find(entry => entry.id === id)?.level : undefined;
            return typeof level === 'number' && Number.isFinite(level) ? level : null;
        };
        return {
            hero: carriedLevel(held(profile.heroRosterId), recommended),
            partner: carriedLevel(held(profile.partnerRosterId), recommended),
        };
    }

    /** The whole write, in `resetGame`'s order: wipe, then the stores, then the story. */
    private async writeState(target: StoryPointState, team: DevTeam, levels: TeamLevels, rankTier: number): Promise<void> {
        await this.db.clearRunState();
        await this.save.resetSave();
        this.run.clearLastRunLog();
        await this.progressStore.reset();
        await this.storyState.resetStory();
        const hero = await this.save.completeQuiz(team.nature, team.leader);
        const partner = await this.save.recruitPartner(team.partner);
        await this.save.updateProfile({
            teamName: team.teamName,
            rankPoints: RANK_TIERS[Math.max(1, Math.min(rankTier, RANK_TIERS.length)) - 1].rpNeeded,
        });
        await this.save.setStoryFlag(TEAM_NAMED_FLAG);
        const levelOf = (id: string) => (id === hero.id ? levels.hero.level : id === partner.id ? levels.partner.level : levels.hero.recommended);
        for (const member of await this.save.getRoster()) {
            const level = levelOf(member.id);
            await this.save.updateRosterEntry(member.id, { level, xp: xpForLevel(level) });
        }
        for (const beat of target.beats) await this.storyState.markBeat(beat);
        for (const id of target.clears) {
            const def = getDungeonById(id);
            if (def) await this.progression.recordClear(def);
        }
        for (const flag of target.flags) await this.save.setStoryFlag(flag);
        for (const grant of target.grants) {
            if (grant === 'tutorial-plot') await this.homeDeeds.grantTutorialPlot();
            else await this.homeDeeds.grantPlot();
        }
        // The camp ledger as a player's save holds it (owner R77): the
        // Partner's recruit ran its pass with only the hero on the roster,
        // so the Partner's camp would otherwise wait for the next square
        // entry, and every jump after one reported its flag as cleared.
        await this.save.ensureCampLedger();
        // The unlock web and the gates are re-evaluated by the record
        // snapshot that follows every write (`snapshotRecord`).
    }

    /** The real save's leader, nature, Partner and team name, from the parked blob. */
    private devTeam(): DevTeam {
        const parked = this.state.readBackup()?.blob as { save?: SaveBlobSlice } | undefined;
        const blob = parked?.save;
        if (!blob?.profile || !Array.isArray(blob.roster)) return DEFAULT_TEAM;
        const species = (id: unknown) => blob.roster!.find(entry => entry.id === id)?.species;
        return {
            nature: blob.profile.quizNature || DEFAULT_TEAM.nature,
            leader: species(blob.profile.heroRosterId) ?? DEFAULT_TEAM.leader,
            partner: species(blob.profile.partnerRosterId) ?? DEFAULT_TEAM.partner,
            teamName: blob.profile.teamName || DEFAULT_TEAM.teamName,
        };
    }

    // ─── travel ───

    /** Go where a step plays; false when the scene never came up. */
    private async travelTo(step: StoryStep): Promise<boolean> {
        if (step.kind !== 'beat') return this.enterDungeonFloor(step.dungeonId, 'boss');
        const home = step.beat.home;
        switch (home.kind) {
            case 'hub':
                return this.enterScene(Scenes.HubWorld);
            case 'district': {
                // A map beat that plays at one of its stations (the Play
                // Yard's table, the Trade Post counter) is walked up to, as
                // a player sets it off: entering the map alone plays nothing
                // (R76, S-5: "Nothing plays here").
                const station = STORY_BEAT_TRIGGERS[step.beat.id]?.station;
                const scene = home.id as MapPreviewSceneKey;
                return station ? this.goToStation(scene, station) : this.enterScene(scene);
            }
            case 'station':
            case 'board': {
                if (!(await this.enterScene(Scenes.HubWorld))) return false;
                if (!(await this.waitForControl())) return false;
                await this.currentScene()?.openStation?.(home.kind === 'board' ? 'board' : home.id);
                return true;
            }
            case 'boss':
                return this.enterDungeonFloor(home.dungeonId, 'boss');
            case 'floor':
                return this.enterDungeonFloor(home.dungeonId, home.floor);
        }
    }

    /** Stand in `key`, entered as in play (a restart when it is already up). */
    async enterScene(key: MapPreviewSceneKey): Promise<boolean> {
        const current = this.currentScene();
        if (!current) return false;
        // A restart keeps the key and the instance, so polling either says
        // "arrived" while the old visit is still standing, and a station
        // opened then belongs to a visit about to end: the board's posting
        // showed and its beat was never written (build-sites 41583704764).
        // Wait for the NEW visit's create instead, as `resetGame` does, and
        // no longer than any other arrival: an old visit whose work never
        // settles is the `travel` refusal, not a panel left busy forever.
        if (current.scene.key === key) {
            if (current.rebuildDebugScene) {
                if (!(await this.within(current.rebuildDebugScene()))) return false;
            } else current.scene.restart({});
        } else await current.transitionTo(key as Scenes, {});
        return this.waitFor(() => this.currentScene()?.scene.key === key);
    }

    /**
     * Into `dungeonId` from the square, then to `floor` (or the boss floor)
     * the way `__pmdTestApi.jumpToFloor` does: the store's floor moved and
     * `FLOOR_ADVANCED` raised, so the scene builds the floor as in play.
     * False when the run never went live or the floor never came (the
     * `travel` refusal), never a silent stand on the wrong floor.
     */
    async enterDungeonFloor(dungeonId: string, floor: number | 'boss'): Promise<boolean> {
        const def = getDungeonById(dungeonId);
        if (!def) return false;
        if (this.currentScene()?.scene.key !== Scenes.HubWorld) {
            if (!(await this.enterScene(Scenes.HubWorld))) return false;
        }
        if (!(await this.waitForControl())) return false;
        const launched = (await this.currentScene()?.openDebugRun?.(dungeonId)) ?? false;
        if (!launched) return false;
        // The floor is LIVE, not merely started: the engine at the leader's
        // prompt (`DungeonScene.floorLiveForDebug`). The store's phase reads
        // 'player' from `startDungeon` on, through the floor card's hold,
        // and the scene wires `FLOOR_ADVANCED` only after that: a jump raised
        // in the window was lost, the store said floor 2 with the scene on
        // floor 1, and the graypatch room (A1-5) never armed (2026-11-01).
        const floorLive = (built?: number) => {
            const scene = this.currentScene();
            return scene?.scene.key === Scenes.Dungeon && this.run.isActive() && !!scene.floorLiveForDebug?.(built);
        };
        // A story guest joins on floor 1 as in play (Chime on Northern Range
        // and Sky Tower): its scene holds the floor until it is read, and the
        // wait with it, so the guest comes down the stairs with the team and
        // its box never follows the jump into the Keeper's room (2026-11-29).
        if (!(await this.waitFor(() => floorLive(), SCENE_WAIT_MS, () => this.dialogs.hasOpenDialogs()))) return false;
        // The RUN's depth, not the registry's: a story descent is the capped
        // copy (`applyStoryDescent`), so Munkidori's point lands on its
        // Keeper at B15F, not on B77F, Side Path's full depth (R59).
        const floors = this.runFloors(dungeonId) ?? def.floors;
        const target = floor === 'boss' ? floors + 1 : Math.max(1, Math.min(floor, floors));
        if (target <= 1) return true;
        this.turnStore.jumpToFloor(target - 1);
        EventBus.emit(AppEvents.FLOOR_ADVANCED, { floor: target });
        // Arrived, or a refusal: the boss floor is reported the moment the
        // run hands over to it (its intro owns the prompt), a regular floor
        // once the store and the built floor both say `target` and the
        // prompt is open there again.
        return floor === 'boss'
            ? this.waitFor(() => this.run.onBossFloor())
            : this.waitFor(() => this.turnStore.floorNumber() === target && floorLive(target));
    }

    /** The live run's regular floors when it is a run of `dungeonId` (a story descent's capped count). */
    private runFloors(dungeonId: string): number | null {
        const run = this.run.dungeon();
        return run?.id === dungeonId ? run.floors : null;
    }

    /** Abandon a dungeon floor without parking it (`DungeonScene.leaveDebugRun`). */
    async leaveDungeonIfIn(): Promise<void> {
        const current = this.currentScene();
        if (current?.scene.key !== Scenes.Dungeon || !current.leaveDebugRun) return;
        this.dialogs.closeAll();
        current.leaveDebugRun();
        await this.waitFor(() => this.currentScene()?.scene.key === Scenes.HubWorld);
    }

    /** Open a district or square station for real (`openDebugStation`, gates and all). */
    openStationIn(scene: MapPreviewSceneKey, key: string): Promise<StoryDevRefusal | null> {
        return this.travelOnly({
            label: `Opening the ${key} station`,
            // The map's arrival scene played before the station opened: said,
            // so a scene the save still owes reads as the save's, not the
            // station's (R80, Spinda's café on every Guild Grounds row).
            arrival: () => {
                const beat = this.arrivalScene;
                if (!beat) return null;
                return {
                    canFire: true,
                    text: `${this.beatName(beat)} (${beat}) is due on this save, so it played on arrival before the ${key} station opened. Mark it played on the Flags tab to skip it.`,
                };
            },
            go: () => this.goToStation(scene, key),
        });
    }

    /** Stand in `scene` with control, then open its `key` station as a walk-up does. */
    private async goToStation(scene: MapPreviewSceneKey, key: string): Promise<boolean> {
        if (!(await this.enterScene(scene))) return false;
        if (!(await this.waitForControl())) return false;
        const current = this.currentScene();
        if (current?.openDebugStation) await current.openDebugStation(key);
        else await current?.openStation?.(key);
        return true;
    }

    /** Into a dungeon's first floor, on the dev slot. */
    playDungeon(dungeonId: string): Promise<StoryDevRefusal | null> {
        return this.travelOnly({
            label: `Traveling to ${this.dungeonName(dungeonId)} 1F`,
            go: () => this.enterDungeonFloor(dungeonId, 1),
        });
    }

    // ─── dialogs ───

    /**
     * Show a dialog's lines in the real story box, resolved with the slot's
     * cast names for `{{player}}`/`{{partner}}`. Resolves when the box closes.
     */
    async playDialog(lineKeys: readonly string[]): Promise<void> {
        const cast = await this.storyState.cast().catch(() => null);
        const params = {
            player: cast?.current.hero.name ?? 'Hero',
            partner: cast?.current.partner.name ?? 'Partner',
            team: 'Team',
        };
        const lines = lineKeys.map(key => {
            const text = this.trans.instant(key, params);
            return typeof text === 'string' ? text : key;
        });
        const ref = this.dialogs.open<StoryTextDialogComponent, StoryTextData>(StoryTextDialogComponent, {
            data: { lines },
        });
        await new Promise<void>(resolve => ref.closed.subscribe({ complete: resolve, next: () => resolve() }));
    }

    // ─── flags ───

    async readRecord(): Promise<{
        flags: Record<string, boolean>;
        beats: string[];
        choices: Record<string, string>;
        clears: string[];
        rankPoints: number;
    }> {
        const profile = await this.save.getProfile();
        const story = profile.story as { beats?: Record<string, boolean>; choices?: Record<string, string> } | undefined;
        const strip = (key: string) => (key.startsWith('spine.') ? key.slice('spine.'.length) : key);
        return {
            flags: { ...profile.storyFlags },
            beats: Object.entries(story?.beats ?? {}).filter(([, on]) => on === true).map(([key]) => strip(key)).sort(),
            choices: Object.fromEntries(Object.entries(story?.choices ?? {}).map(([key, value]) => [strip(key), value])),
            clears: [...this.progressStore.clearedIds()].sort(),
            rankPoints: profile.rankPoints,
        };
    }

    setFlag(flag: string, on: boolean): Promise<StoryDevRefusal | null> {
        return this.recorded(`flag ${flag} ${on ? 'set' : 'cleared'}`, () => this.save.setStoryFlag(flag, on));
    }

    setBeat(beat: string, on: boolean): Promise<StoryDevRefusal | null> {
        return this.recorded(`beat ${beat} ${on ? 'marked played' : 'unmarked'}`, () =>
            on ? this.storyState.markBeat(beat) : this.storyState.unmarkBeat(beat),
        );
    }

    async addClear(dungeonId: string): Promise<StoryDevRefusal | null> {
        const def = getDungeonById(dungeonId);
        if (!def) return 'no-point';
        return this.recorded(`${this.dungeonName(dungeonId)} recorded as cleared`, () => this.progression.recordClear(def));
    }

    // ─── Jirachi's Week (doc 68 §2.6) ───

    /** The Week as the save has it: day played, next day, and why it waits. */
    jirachiWeek(): Promise<JirachiWeekState | null> {
        return this.director.jirachiWeek();
    }

    /**
     * Put the Week on day `day` (1–7): days before it played (and
     * witnessed), the last of them on yesterday's game day, so `day` is due
     * on the next square entry; days from `day` on unplayed. Act 1 is
     * marked complete so Act 2 is open, and for day 7, Sky Tower is marked
     * too. With `travel`, then go to the square, where the day plays.
     */
    async forceJirachiDay(day: number, opts: { travel: boolean }): Promise<StoryDevRefusal | null> {
        if (!Number.isInteger(day) || day < 1 || day > JIRACHI_WEEK_LENGTH) return 'no-point';
        const director = this.director;
        const refused = await this.recorded(`Jirachi's Week set to day ${day}`, async () => {
            const yesterday = previousGameDay(director.clockReading().today);
            await this.storyState.markBeat('act1.complete');
            if (day === JIRACHI_WEEK_LENGTH) await this.storyState.markBeat('act2.rayquaza');
            for (let n = 1; n <= JIRACHI_WEEK_LENGTH; n++) {
                const beat = jirachiDayBeat(n);
                if (n < day) {
                    await this.storyState.markBeat(beat);
                    await this.storyState.markWitnessed(beat);
                    await this.storyState.setClockDay(beat, yesterday, { overwrite: true });
                } else {
                    await this.storyState.unmarkBeat(beat);
                    await this.storyState.setClockDay(beat, null);
                }
            }
        });
        if (refused || !opts.travel) return refused;
        return this.travelOnly({ label: 'Traveling to the square', go: () => this.enterScene(Scenes.HubWorld) });
    }

    /**
     * Skip the wait for tomorrow: the last day played is re-stamped as
     * yesterday's game day, so the next one is due now. The order of the
     * days is untouched; a day 4 or 7 that is not built still waits.
     */
    async unlockNextJirachiDay(): Promise<StoryDevRefusal | null> {
        const week = await this.jirachiWeek();
        if (!week || week.played === 0 || week.finished) return 'no-point';
        const director = this.director;
        const yesterday = previousGameDay(director.clockReading().today);
        return this.recorded(`Jirachi day ${week.next} unlocked today`, () =>
            this.storyState.setClockDay(jirachiDayBeat(week.played), yesterday, { overwrite: true }),
        );
    }

    // ─── plumbing ───

    private currentScene(): LiveScene | undefined {
        return this.scenes.getCurrentScene() as unknown as LiveScene | undefined;
    }

    /**
     * The walker is standing and free: no cutscene, no lock, no dialog, and
     * the map's arrival story settled (`DistrictScene.arrivalStoryForDebug`).
     *
     * The arrival is part of it because the walker is free from a map's first
     * frame while its arrival moment is still being asked: a station opened
     * in that gap went under, or over, the scene the arrival then started,
     * and cut it short (R80: Spinda's café, A2-2a, on every Guild Grounds
     * station row). A scene the arrival is playing holds the bound open, since
     * it lasts as long as the reader takes; the strip says which scene it is,
     * and Cancel still ends the wait.
     */
    private waitForControl(): Promise<boolean> {
        this.arrivalScene = null;
        const label = this._progress()?.label;
        const playing = (): string | null => {
            const scene = this.currentScene();
            const arrival = scene?.arrivalStoryForDebug?.();
            return arrival && !arrival.settled && arrival.beat && scene?.cutsceneActive ? arrival.beat : null;
        };
        return this.waitFor(
            () => {
                const scene = this.currentScene();
                const beat = playing();
                if (beat && beat !== this.arrivalScene) {
                    this.arrivalScene = beat;
                    if (label) this.progressTo(`${label}, after ${this.beatName(beat)}: due on this save, it plays on arrival first`, 'travelling');
                }
                return (
                    !!scene?.player &&
                    !scene.player.inputLocked &&
                    !scene.cutsceneActive &&
                    !this.dialogs.hasOpenDialogs() &&
                    scene.arrivalStoryForDebug?.().settled !== false
                );
            },
            SCENE_WAIT_MS,
            () => playing() !== null,
        );
    }

    /** "A2-2a A legendary customer", or the id prettied when the catalog has no row. */
    private beatName(beat: string): string {
        const info = STORY_BEAT_DEV_INFO[beat];
        return info ? `${info.chapter} ${info.title}` : prettyId(beat);
    }

    /** True once `work` settles within `ms`; false at the bound (the work is left to finish on its own). */
    private async within(work: Promise<void>, ms = SCENE_WAIT_MS): Promise<boolean> {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
            return await Promise.race([
                work.then(() => true),
                new Promise<boolean>(resolve => { timer = setTimeout(() => resolve(false), ms); }),
            ]);
        } finally {
            clearTimeout(timer);
        }
    }

    /** True once `test` passes within `ms`; while `hold` is true the bound starts over. */
    private async waitFor(test: () => boolean, ms = SCENE_WAIT_MS, hold?: () => boolean): Promise<boolean> {
        let until = Date.now() + ms;
        while (Date.now() < until) {
            if (test()) return true;
            if (this.cancelled) return false;
            await new Promise(resolve => setTimeout(resolve, POLL_MS));
            if (hold?.()) until = Date.now() + ms;
        }
        return test();
    }

    /**
     * Run save writes with Phaser's loop asleep (`__pmdTestApi.arrange`'s
     * reason: a write on a standing scene costs ~550ms against 3ms).
     */
    private async withLoopAsleep<T>(work: () => Promise<T>): Promise<T> {
        const loop = this.currentScene()?.game?.loop;
        loop?.sleep();
        try {
            return await work();
        } finally {
            loop?.wake();
        }
    }
}

interface SaveBlobSlice {
    profile?: { quizNature?: string; heroRosterId?: string; partnerRosterId?: string; teamName?: string };
    roster?: { id: string; species: string }[];
}

/**
 * Dungeons whose FIRST boss visit plays its own story scene, not the plain
 * guardian template. A boss saying the template in its own voice
 * (`GUARDIAN_VOICES`, #5072 R55) counts: its point is a cutscene too.
 */
export function storyBossDungeons(): Set<string> {
    const ids = new Set<string>();
    for (const [id, encounter] of Object.entries(BOSS_ENCOUNTERS)) {
        if ((encounter.first !== GUARDIAN_TEMPLATE && encounter.first !== GUARDIAN_TEMPLATE_SHORT) || encounter.firstWithStory) ids.add(id);
    }
    return ids;
}

function bossSpecies(dungeonId: string): string {
    return getDungeonById(dungeonId)?.boss.species ?? dungeonId;
}

/** Re-exported for the panel: the beat names. */
export { STORY_BEAT_DEV_INFO };
