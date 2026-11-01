import { Injectable, inject, signal } from '@angular/core';
import { buildGameOverview } from './game-overview';
import type { OverviewSection } from './game-overview';
import { TranslationService } from '@singularity/ngx-utils';
import { RANK_TIERS } from '../../../shared/config/rank.config';
import { DUNGEON_REGISTRY, getDungeonById, recommendedLevel } from '../../../shared/config/dungeon-registry';
import { BOSS_ENCOUNTERS, GUARDIAN_TEMPLATE, bossFirstMetFlag } from '../../../shared/config/boss-encounters.config';
import { STORY_QUESTS } from '../../../shared/config/story-quests';
import { BALANCE } from '../../../shared/config/balance.config';
import { Scenes } from '../../../shared/enums/scenes';
import { EventBus } from '../../../shared/events/event-bus';
import { AppEvents } from '../../../shared/events/event-types';
import { evaluateUnlocks } from '../../../shared/lib/progression/unlock';
import { xpForLevel } from '../../../shared/lib/dungeon/progression/xp-engine';
import { TEAM_NAMED_FLAG } from '../../../shared/lib/team/team-name';
import { storyCampaigns } from '../../../shared/lib/story/campaign-registry';
import '../../../shared/lib/story/campaigns';
import { DungeonTurnStore } from '../../../shared/lib/dungeon/turn-system/dungeon-turn.store';
import {
    STORY_BEAT_DEV_INFO,
    buildDialogCatalog,
    questChain,
    storyBeatEffects,
    storyPointRows,
} from '../../../shared/lib/story-dev/story-dev-catalog';
import type { DialogGroup, StoryPointRow } from '../../../shared/lib/story-dev/story-dev-catalog';
import { buildStoryTimeline, clearPathTo, stateAfterAll, stateBefore } from '../../../shared/lib/story-dev/story-timeline';
import type {
    StoryPointState,
    StoryStep,
    StoryTimeline,
    StoryTimelineInput,
} from '../../../shared/lib/story-dev/story-timeline';
import { StoryTextDialogComponent } from '../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryTextData } from '../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import { CrashReportService } from '../crash-report/crash-report.service';
import { DebugToolsService } from '../debug-tools/debug-tools.service';
import { DialogService } from '../dialog/dialog.service';
import { SaveService } from '../save/save.service';
import { SyncService } from '../sync/sync.service';
import { DatabaseService } from '../database/database.service';
import { DungeonRunService } from '../dungeon-run/dungeon-run.service';
import { ProgressService } from '../progress/progress.service';
import { ProgressionService } from '../progression/progression.service';
import { FeatureGateService } from '../town/feature-gate.service';
import { HomeDeedsService } from '../home/home-deeds.service';
import { StoryStateService } from '../story/story-state.service';
import { SceneService } from '../scene/scene.service';
import { UnlockLedgerStore } from '../unlock-ledger/unlock-ledger.store';
import { MAP_PREVIEW_SCENE_LOADER } from '../map-preview/map-preview.service';
import { MapPreviewStateService } from '../map-preview/map-preview-state.service';
import type { MapPreviewSceneKey } from '../../../shared/config/map-preview-registry';
import { StoryDevStateService } from './story-dev-state.service';

/** Why an action was refused, as the panel says it. */
export type StoryDevRefusal = 'gate' | 'backup' | 'busy' | 'no-scene' | 'preview' | 'no-point' | 'travel' | 'failed';

export const STORY_DEV_REFUSALS: Readonly<Record<StoryDevRefusal, string>> = {
    gate: 'The story browser needs ?dev and an admin account.',
    backup: 'Could not park your real save in this browser (storage full or blocked), so the dev slot was not opened.',
    busy: 'Still working on the last action.',
    'no-scene': 'No scene is up yet.',
    preview: 'Leave the map preview first (Return on its banner).',
    'no-point': 'That story point is not on the line.',
    travel: 'The save is written, but the scene did not come up in time. Use the banner to try again.',
    failed: 'The jump threw before the scene could play it; the console and the crash report say where. Use the banner to try again.',
};

/** The slice of a live scene the travel uses (`BaseScene` and friends). */
interface LiveScene {
    scene: { key: string; isActive?: () => boolean; restart(data?: object): void };
    game?: { loop?: { sleep(): void; wake(): void } };
    transitionTo(key: Scenes, SceneClass: new (...args: never[]) => unknown, data?: object): Promise<void>;
    player?: { inputLocked?: boolean };
    cutsceneActive?: boolean;
    openStation?: (key: string) => Promise<void>;
    openDebugStation?: (key: string) => Promise<void>;
    openDebugRun?: (dungeonId: string) => Promise<boolean>;
    leaveDebugRun?: () => void;
    /** `DungeonScene.floorLiveForDebug`: built as `floor` (when named), the engine at the leader's prompt. */
    floorLiveForDebug?: (floor?: number) => boolean;
}

/** Who the dev slot's team is: the real save's leader, nature and Partner when it has them. */
interface DevTeam {
    nature: string;
    leader: string;
    partner: string;
    teamName: string;
}

const DEFAULT_TEAM: DevTeam = { nature: 'Docile', leader: 'Charmander', partner: 'Pikachu', teamName: 'Dev Team' };

/** Polls, bounded: travel waits on scene state that has no event to await. */
const POLL_MS = 100;
const SCENE_WAIT_MS = 60_000;

/**
 * Settings → Developer → Story browser (owner, 2026-10-26): play any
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
 * real save's leader and Partner at the level the next dungeon recommends,
 * every earlier beat is marked, every earlier clear recorded through
 * `ProgressionService.recordClear` (so the unlock web opens the same doors),
 * the scene-owned flags and plot deeds written, and the town's feature gates
 * refreshed. With `travel`, it then goes where step i lives — the square, a
 * district, a station, or the right floor of the right dungeon — and the
 * real scene code plays it. Nothing is staged by hand.
 */
@Injectable({ providedIn: 'root' })
export class StoryDevService {
    private readonly tools = inject(DebugToolsService);
    private readonly crashReports = inject(CrashReportService);
    private readonly state = inject(StoryDevStateService);
    private readonly mapPreview = inject(MapPreviewStateService);
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly db = inject(DatabaseService);
    private readonly run = inject(DungeonRunService);
    private readonly progress = inject(ProgressService);
    private readonly progression = inject(ProgressionService);
    private readonly featureGates = inject(FeatureGateService);
    private readonly homeDeeds = inject(HomeDeedsService);
    private readonly storyState = inject(StoryStateService);
    private readonly scenes = inject(SceneService);
    private readonly dialogs = inject(DialogService);
    private readonly trans = inject(TranslationService);
    private readonly ledger = inject(UnlockLedgerStore);
    private readonly turnStore = inject(DungeonTurnStore);
    private readonly loadScene = inject(MAP_PREVIEW_SCENE_LOADER);

    private readonly _busy = signal(false);
    readonly busy = this._busy.asReadonly();
    readonly active = this.state.active;
    readonly point = this.state.point;

    private cachedTimeline: StoryTimeline | null = null;

    /** The developer-settings gate (`DebugToolsService.canUseDevSettings`). */
    available(): boolean {
        return this.tools.canUseDevSettings();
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
            await this.enterScene(Scenes.HubWorld);
            return true;
        } finally {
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
        return this.applyState(stateBefore(this.timeline(), index), {
            level: this.levelFor(step),
            point: index,
            travel: opts.travel ? () => this.travelTo(step) : null,
        });
    }

    /** The whole line played: every beat, every clear, standing in the square. */
    async jumpToEnd(): Promise<StoryDevRefusal | null> {
        const timeline = this.timeline();
        const after = stateAfterAll(timeline);
        const last = after.clears[after.clears.length - 1];
        return this.applyState(after, {
            level: last ? recommendedLevel(getDungeonById(last)?.index ?? 1) : BALANCE.starterLevel,
            point: timeline.steps.length,
            travel: () => this.enterScene(Scenes.HubWorld),
        });
    }

    /**
     * A story quest made available: its chain's flags, the clears it needs
     * (the line's first point that has them, else the line's end plus the
     * natural clear path on), its rank, and the square to pick it up in.
     */
    async jumpToQuest(questId: string): Promise<StoryDevRefusal | null> {
        const chain = questChain(questId, STORY_QUESTS);
        if (chain.missing.length) return 'no-point';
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
            if (!path) return 'no-point';
            let state: StoryPointState = { ...end, clears: [...end.clears, ...path] };
            for (let guard = 0; guard < DUNGEON_REGISTRY.length && !this.opensAll(state, chain.opens); guard++) {
                const more = this.nextClear(state);
                if (!more) return 'no-point';
                state = { ...state, clears: [...state.clears, more] };
            }
            const added = state.clears.slice(end.clears.length);
            base = { ...state, flags: [...end.flags, ...added.map(bossFirstMetFlag)] };
        }
        const state: StoryPointState = { ...base, flags: [...base.flags, ...chain.flags] };
        const highest = Math.max(1, ...state.clears.map(id => getDungeonById(id)?.index ?? 1));
        return this.applyState(state, {
            level: recommendedLevel(highest + 1),
            rankTier: chain.rankTier,
            point: null,
            travel: () => this.enterScene(Scenes.HubWorld),
        });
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

    private async applyState(
        target: StoryPointState,
        opts: { level: number; rankTier?: number; point: number | null; travel: (() => Promise<boolean | void>) | null },
    ): Promise<StoryDevRefusal | null> {
        if (this._busy()) return 'busy';
        const entered = await this.enterSlot();
        if (entered) return entered;
        if (!this.currentScene()) return 'no-scene';
        this._busy.set(true);
        try {
            await this.leaveDungeonIfIn();
            const team = this.devTeam();
            this.state.setApplying(true);
            try {
                await this.withLoopAsleep(() => this.writeState(target, team, opts.level, opts.rankTier ?? 1));
            } finally {
                this.state.setApplying(false);
            }
            this.state.setPoint(opts.point);
            if (opts.travel) {
                const arrived = await opts.travel();
                if (arrived === false) return 'travel';
            }
            return null;
        } catch (error) {
            // The panel has closed for the travel by now: a throw that only
            // reached the console looked like a Play that did nothing. It is
            // reported, and the panel comes back saying so.
            this.crashReports.reportRejection('story-dev/jump')(error);
            return 'failed';
        } finally {
            this._busy.set(false);
        }
    }

    /** The whole write, in `resetGame`'s order: wipe, then the stores, then the story. */
    private async writeState(target: StoryPointState, team: DevTeam, level: number, rankTier: number): Promise<void> {
        await this.db.clearRunState();
        await this.save.resetSave();
        this.run.clearLastRunLog();
        await this.progress.reset();
        await this.storyState.resetStory();
        await this.save.completeQuiz(team.nature, team.leader);
        await this.save.recruitPartner(team.partner);
        await this.save.updateProfile({
            teamName: team.teamName,
            rankPoints: RANK_TIERS[Math.max(1, Math.min(rankTier, RANK_TIERS.length)) - 1].rpNeeded,
        });
        await this.save.setStoryFlag(TEAM_NAMED_FLAG);
        const xp = xpForLevel(level);
        for (const member of await this.save.getRoster()) {
            await this.save.updateRosterEntry(member.id, { level, xp });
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
        await this.progression.refresh();
        await this.featureGates.refresh();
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
            case 'district':
                return this.enterScene(home.id as MapPreviewSceneKey);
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
        if (current.scene.key === key) current.scene.restart({});
        else await current.transitionTo(key as Scenes, await this.loadScene(key), {});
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
        if (!(await this.waitFor(() => floorLive()))) return false;
        const target = floor === 'boss' ? def.floors + 1 : Math.max(1, Math.min(floor, def.floors));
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

    /** Abandon a dungeon floor without parking it (`DungeonScene.leaveDebugRun`). */
    async leaveDungeonIfIn(): Promise<void> {
        const current = this.currentScene();
        if (current?.scene.key !== Scenes.Dungeon || !current.leaveDebugRun) return;
        this.dialogs.closeAll();
        current.leaveDebugRun();
        await this.waitFor(() => this.currentScene()?.scene.key === Scenes.HubWorld);
    }

    /** Open a district or square station for real (`openDebugStation`, gates and all). */
    async openStationIn(scene: MapPreviewSceneKey, key: string): Promise<boolean> {
        const entered = await this.enterSlot();
        if (entered) return false;
        if (!(await this.enterScene(scene))) return false;
        if (!(await this.waitForControl())) return false;
        const current = this.currentScene();
        if (current?.openDebugStation) await current.openDebugStation(key);
        else await current?.openStation?.(key);
        return true;
    }

    /** Into a dungeon's first floor, on the dev slot. */
    async playDungeon(dungeonId: string): Promise<StoryDevRefusal | null> {
        const entered = await this.enterSlot();
        if (entered) return entered;
        return (await this.enterDungeonFloor(dungeonId, 1)) ? null : 'travel';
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
            clears: [...this.progress.clearedIds()].sort(),
            rankPoints: profile.rankPoints,
        };
    }

    async setFlag(flag: string, on: boolean): Promise<StoryDevRefusal | null> {
        const entered = await this.enterSlot();
        if (entered) return entered;
        await this.save.setStoryFlag(flag, on);
        return null;
    }

    async setBeat(beat: string, on: boolean): Promise<StoryDevRefusal | null> {
        const entered = await this.enterSlot();
        if (entered) return entered;
        if (on) await this.storyState.markBeat(beat);
        else await this.storyState.unmarkBeat(beat);
        await this.progression.refresh();
        await this.featureGates.refresh();
        return null;
    }

    async addClear(dungeonId: string): Promise<StoryDevRefusal | null> {
        const def = getDungeonById(dungeonId);
        if (!def) return 'no-point';
        const entered = await this.enterSlot();
        if (entered) return entered;
        await this.progression.recordClear(def);
        await this.featureGates.refresh();
        return null;
    }

    // ─── plumbing ───

    private currentScene(): LiveScene | undefined {
        return this.scenes.getCurrentScene() as unknown as LiveScene | undefined;
    }

    /** The walker is standing and free: no cutscene, no lock, no dialog. */
    private waitForControl(): Promise<boolean> {
        return this.waitFor(() => {
            const scene = this.currentScene();
            return !!scene?.player && !scene.player.inputLocked && !scene.cutsceneActive && !this.dialogs.hasOpenDialogs();
        });
    }

    private async waitFor(test: () => boolean, ms = SCENE_WAIT_MS): Promise<boolean> {
        const until = Date.now() + ms;
        while (Date.now() < until) {
            if (test()) return true;
            await new Promise(resolve => setTimeout(resolve, POLL_MS));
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

/** Dungeons whose FIRST boss visit plays its own story scene (not the guardian template). */
export function storyBossDungeons(): Set<string> {
    const ids = new Set<string>();
    for (const [id, encounter] of Object.entries(BOSS_ENCOUNTERS)) {
        if (encounter.first !== GUARDIAN_TEMPLATE || encounter.firstWithStory) ids.add(id);
    }
    return ids;
}

function bossSpecies(dungeonId: string): string {
    return getDungeonById(dungeonId)?.boss.species ?? dungeonId;
}

/** Re-exported for the panel: the beat names. */
export { STORY_BEAT_DEV_INFO };
