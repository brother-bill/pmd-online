import { Injectable, inject, signal } from '@angular/core';
import { heroNature, type NatureProfile, type NatureRosterEntry } from '../../../../shared/lib/save-repair/hero-nature';
import { buildGameOverview } from './game-overview';
import type { OverviewSection } from './game-overview';
import { TranslationService } from '@singularity/ngx-utils';
import { DUNGEON_REGISTRY, getDungeonById, recommendedLevel } from '../../../../shared/config/dungeon-registry';
import { bossFirstMetFlag } from '../../../dungeon/config/boss-encounters.config';
import { STORY_QUESTS, getStoryQuest, storyQuestToMission } from '../../../story/config/story-quests';
import type { StoryQuestDef } from '../../../story/config/story-quests';
import { TOWN_FEATURES } from '../../../../shared/config/town/town-features';
import { BALANCE } from '../../../../shared/config/balance.config';
import { Scenes } from '../../../../shared/enums/scenes';
import { evaluateUnlocks } from '../../../story/lib/progression/unlock';
import { rankForRp } from '../../../../shared/lib/rank/rank-engine';
import { emptyGateSnapshot } from '../../../../shared/lib/progression-gate/gate';
import type { GateSnapshot } from '../../../../shared/lib/progression-gate/gate';
import { storyCampaigns } from '../../../story/lib/campaign-registry';
import '../../../story/lib/campaigns';
import { STORY_BEAT_DEV_INFO, buildDialogCatalog, prettyId, questChain, storyPointRows } from '../../lib/story-dev/story-dev-catalog';
import type { DialogGroup, StoryPointRow } from '../../lib/story-dev/story-dev-catalog';
import { arrivalExpectation, bossOutroArrival, storyMapName } from '../../lib/story-dev/story-dev-arrival';
import type { ArrivalExpectation } from '../../lib/story-dev/story-dev-arrival';
import { describeStoryDevDiff, diffStoryDevRecords } from '../../lib/story-dev/story-dev-diff';
import type { StoryDevDiff, StoryDevRecord } from '../../lib/story-dev/story-dev-diff';
import { bossFloorDungeon, clearPathTo, stateAfterAll, stateBefore } from '../../../town/lib/story-stage/story-timeline';
import type { StoryPointState, StoryStep, StoryTimeline, StoryTimelineInput } from '../../../town/lib/story-stage/story-timeline';
import { DEFAULT_STAGE_TEAM, StoryStageService, carriedLevel, storyBossDungeons } from '../../../town/services/story-stage/story-stage.service';
import type { StageScene, StageTeam, StageWatch, TeamLevels, TeamRole } from '../../../town/services/story-stage/story-stage.service';
import { StoryTextDialogComponent } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryTextData } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { DEV_TOOLS } from '../../../../core/services/dev-state/dev-tools';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { DungeonRunService } from '../../../dungeon/services/dungeon-run.service';
import { ProgressService } from '../../../../core/services/progress/progress.service';
import { ProgressionService } from '../../../story/services/progression.service';
import { FeatureGateService } from '../../../town/services/feature-gate.service';
import { StoryStateService } from '../../../story/services/story-state.service';
import { StoryDirectorService } from '../../../story/services/story-director.service';
import { JIRACHI_WEEK_LENGTH, jirachiDayBeat, previousGameDay } from '../../../story/lib/jirachi-week';
import type { JirachiWeekState } from '../../../story/lib/jirachi-week';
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

/** The shared stage's pieces, re-exported where the panel and its specs have always read them. */
export { carriedLevel, storyBossDungeons };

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
    private readonly run = inject(DungeonRunService);
    private readonly progressStore = inject(ProgressService);
    private readonly progression = inject(ProgressionService);
    private readonly featureGates = inject(FeatureGateService);
    private readonly storyState = inject(StoryStateService);
    private readonly dialogs = inject(DialogService);
    private readonly trans = inject(TranslationService);
    private readonly ledger = inject(UnlockLedgerStore);
    /** The write and the travel, shared with the Team Log's scene ledger. */
    private readonly stage = inject(StoryStageService);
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
    /** The dev slot is up (a scene ledger replay's parked save is not the slot). */
    readonly active = this.state.devSlot;
    readonly point = this.state.point;
    readonly quest = this.state.quest;

    /** Set by `cancel()`; read by every bounded wait. Reset when an action begins. */
    private cancelled = false;
    /** The arrival scene the last `waitForControl` sat through (a beat id), or null. */
    private arrivalScene: string | null = null;
    private ticker: ReturnType<typeof setInterval> | null = null;
    /** The last jump asked for, for `retry()`. */
    private lastJump: (() => Promise<StoryDevRefusal | null>) | null = null;

    /** Every stage wait ends at the next poll after `cancel()`, and an arrival scene it sits through is named on the strip. */
    private readonly watch: StageWatch = {
        cancelled: () => this.cancelled,
        onArrivalScene: beat => {
            this.arrivalScene = beat;
            const label = this._progress()?.label;
            if (beat && label) this.progressTo(`${label}, after ${this.beatName(beat)}: due on this save, it plays on arrival first`, 'travelling');
        },
    };

    /** The developer gate (`DebugToolsService.canUseDevTools`). */
    available(): boolean {
        return this.tools.canUseDevTools();
    }

    /** Why no jump can start right now (the panel says it beside the action), or null. */
    blocker(): StoryDevRefusal | null {
        if (!this.available()) return 'gate';
        if (this._busy() || this.state.replaying()) return 'busy';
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
        const quest = getStoryQuest(questId);
        return quest ? String(this.trans.instant(quest.titleKey)) : questId;
    }

    // ─── what there is ───

    /** The registries the line is built from. */
    timelineInput(): StoryTimelineInput {
        return this.stage.timelineInput();
    }

    timeline(): StoryTimeline {
        return this.stage.timeline();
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
        if (this.state.replaying()) return 'busy';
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
            await this.stage.withLoopAsleep(async () => {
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
        const won = await this.stage.winBossFight(this.watch);
        if (this.cancelled) return 'cancelled';
        return won ? true : 'no-win';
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
     * the save to just before the quest: its chain's flags and beats, the
     * clears it needs (the line's first point that has them, else the line's
     * end plus the natural clear path on) and its rank.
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
        // The chain's flags and beats stamped over the point: the beats a
        // `requires.beat` asks for and the ones its prerequisites' claims left.
        const state: StoryPointState = {
            ...base.state,
            beats: [...new Set([...base.state.beats, ...base.chain.beats])],
            flags: [...base.state.flags, ...base.chain.flags],
        };
        const highest = Math.max(1, ...state.clears.map(id => getDungeonById(id)?.index ?? 1));
        const dungeon = this.dungeonName(quest.mission.dungeonId);
        const start = opts.mode === 'start';
        const run = () =>
            this.applyState(state, {
                level: recommendedLevel(highest + 1),
                rankTier: base.chain.rankTier,
                at: { quest: questId },
                writeLabel: start ? `Starting quest "${this.questTitle(quest.id)}"` : `Setting progress to just before quest "${this.questTitle(quest.id)}"`,
                changeLabel: `quest "${this.questTitle(quest.id)}"`,
                afterWrite: start ? () => this.acceptQuest(quest) : undefined,
                travel: start ? { label: `Reading the intro of "${this.questTitle(quest.id)}", then into ${dungeon} 1F`, go: () => this.travelIntoQuest(quest) } : null,
                arrival: () => ({
                    canFire: true,
                    text: `On floor 1 of ${dungeon}: "${this.questTitle(quest.id)}" is accepted (${quest.mission.type} on floor ${quest.mission.targetFloor}). Its outro plays when the reward is claimed at the board.`,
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
        return this.stage.levelFor(step);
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
            const levels = await this.stage.teamLevels(opts.level);
            const before = await this.snapshotRecord();
            this.state.setApplying(true);
            try {
                await this.stage.withLoopAsleep(async () => {
                    await this.stage.writeState(target, team, levels, opts.rankTier ?? 1);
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

    /** The real save's leader, nature, Partner and team name, from the parked blob. */
    private devTeam(): StageTeam {
        const parked = this.state.readBackup()?.blob as { save?: SaveBlobSlice } | undefined;
        const blob = parked?.save;
        if (!blob?.profile || !Array.isArray(blob.roster)) return DEFAULT_STAGE_TEAM;
        const species = (id: unknown) => blob.roster!.find(entry => entry.id === id)?.species;
        return {
            // The HERO's nature, never the latest retake's (`hero-nature.ts`).
            nature: heroNature(blob.profile, blob.roster) ?? DEFAULT_STAGE_TEAM.nature,
            leader: species(blob.profile.heroRosterId) ?? DEFAULT_STAGE_TEAM.leader,
            partner: species(blob.profile.partnerRosterId) ?? DEFAULT_STAGE_TEAM.partner,
            teamName: blob.profile.teamName || DEFAULT_STAGE_TEAM.teamName,
        };
    }

    // ─── travel ───

    /** Go where a step plays; false when the scene never came up. */
    private travelTo(step: StoryStep): Promise<boolean> {
        return this.stage.travelTo(step, this.watch);
    }

    /** Stand in `key`, entered as in play (a restart when it is already up). */
    enterScene(key: MapPreviewSceneKey): Promise<boolean> {
        return this.stage.enterScene(key, this.watch);
    }

    /** Into `dungeonId` from the square, then to `floor` (or the boss floor), as `StoryStageService.enterDungeonFloor`. */
    enterDungeonFloor(dungeonId: string, floor: number | 'boss'): Promise<boolean> {
        return this.stage.enterDungeonFloor(dungeonId, floor, this.watch);
    }

    /** Abandon a dungeon floor without parking it (`DungeonScene.leaveDebugRun`). */
    leaveDungeonIfIn(): Promise<void> {
        return this.stage.leaveDungeonIfIn(this.watch);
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
    private goToStation(scene: MapPreviewSceneKey, key: string): Promise<boolean> {
        return this.stage.goToStation(scene, key, this.watch);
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

    private currentScene(): StageScene | undefined {
        return this.stage.currentScene();
    }

    /** The walker is standing and free (`StoryStageService.waitForControl`). */
    private waitForControl(): Promise<boolean> {
        return this.stage.waitForControl(this.watch);
    }

    /** "A2-2a A legendary customer", or the id prettied when the catalog has no row. */
    private beatName(beat: string): string {
        const info = STORY_BEAT_DEV_INFO[beat];
        return info ? `${info.chapter} ${info.title}` : prettyId(beat);
    }
}

interface SaveBlobSlice {
    profile?: NatureProfile & { heroRosterId?: string; partnerRosterId?: string; teamName?: string };
    roster?: NatureRosterEntry[];
}

function bossSpecies(dungeonId: string): string {
    return getDungeonById(dungeonId)?.boss.species ?? dungeonId;
}

/** Re-exported for the panel: the beat names. */
export { STORY_BEAT_DEV_INFO };
