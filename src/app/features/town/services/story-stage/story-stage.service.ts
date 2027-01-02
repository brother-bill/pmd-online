import { Injectable, inject } from '@angular/core';
import { RANK_TIERS } from '../../../../shared/config/rank.config';
import { DUNGEON_REGISTRY, getDungeonById, recommendedLevel } from '../../../../shared/config/dungeon-registry';
import { BOSS_ENCOUNTERS, GUARDIAN_TEMPLATE, GUARDIAN_TEMPLATE_SHORT, bossFirstMetFlag } from '../../../dungeon/config/boss-encounters.config';
import { BALANCE } from '../../../../shared/config/balance.config';
import { Scenes } from '../../../../shared/enums/scenes';
import { EventBus } from '../../../../shared/events/event-bus';
import { AppEvents } from '../../../../shared/events/event-types';
import { evaluateUnlocks } from '../../../story/lib/progression/unlock';
import { xpForLevel } from '../../../../shared/lib/xp-engine/xp-engine';
import { TEAM_NAMED_FLAG } from '../../../../shared/lib/team/team-name';
import { storyCampaigns } from '../../../story/lib/campaign-registry';
import '../../../story/lib/campaigns';
import { DungeonTurnStore } from '../../../dungeon/lib/turn-system/dungeon-turn.store';
import { runDungeonDevAction } from '../../../dungeon/services/dungeon-dev-actions';
import type { DungeonDevRefusal } from '../../../dungeon/services/dungeon-dev-actions';
import { STORY_BEAT_TRIGGERS, storyBeatEffects, storyQuestBeats, storySittings } from '../../lib/story-stage/story-stage-catalog';
import { buildStoryTimeline, stateBefore } from '../../lib/story-stage/story-timeline';
import type { StoryPointState, StoryStep, StoryTimeline, StoryTimelineInput } from '../../lib/story-stage/story-timeline';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { DatabaseService } from '../../../../core/services/database/database.service';
import { DungeonRunService } from '../../../dungeon/services/dungeon-run.service';
import { ProgressService } from '../../../../core/services/progress/progress.service';
import { ProgressionService } from '../../../story/services/progression.service';
import { HomeDeedsService } from '../../../home/services/home-deeds.service';
import { StoryStateService } from '../../../story/services/story-state.service';
import type { StoryNameRole } from '../../../story/lib/story-names';
import { SceneService } from '../../../../core/services/scene/scene.service';
import type { MapPreviewSceneKey } from '../../../../shared/config/maps/map-preview-registry';

/** Polls, bounded: travel waits on scene state that has no event to await. */
export const STAGE_POLL_MS = 100;
export const STAGE_SCENE_WAIT_MS = 60_000;
/**
 * How long a boss win waits for the leader's first turn on the boss floor.
 * The intro is read in the real story box first, at the reader's pace, so
 * this is a reader's bound, not a scene's; a cancel ends it sooner.
 */
export const STAGE_BOSS_INTRO_WAIT_MS = 10 * 60_000;
/** `defeatAll` refusals that mean "not yet" on a boss floor: the intro still holds the prompt, or the swarm is not up. */
const WIN_NOT_YET: ReadonlySet<DungeonDevRefusal> = new Set<DungeonDevRefusal>(['not-your-turn', 'no-enemies']);

/**
 * How a caller follows one staging: what ends its waits early, and what it
 * hears while the stage waits for the walker.
 */
export interface StageWatch {
    /** Read at every poll: true ends the wait under way (as a failure). */
    cancelled(): boolean;
    /**
     * The scene a map's arrival is playing while control is awaited (a beat
     * id), each time it changes; null when a wait for control begins.
     */
    onArrivalScene?(beat: string | null): void;
}

/** A watch that is never cancelled and hears nothing. */
export const UNWATCHED: StageWatch = { cancelled: () => false };

/** Who a staged save's team is: the real save's leader, nature and Partner. */
export interface StageTeam {
    nature: string;
    leader: string;
    partner: string;
    teamName: string;
    /** What the story calls the two (`StoryStateService.storyNames`); absent or null: by their species. */
    storyNames?: Readonly<Record<StoryNameRole, string | null>>;
}

export const DEFAULT_STAGE_TEAM: StageTeam = { nature: 'Docile', leader: 'Charmander', partner: 'Pikachu', teamName: 'Dev Team' };

/** The two members a staging keeps, by role. */
export type TeamRole = 'hero' | 'partner';

/** One member's level after a staging, and where it came from (the story browser's change report says which). */
export interface MemberLevel {
    level: number;
    /** The save's level before the wipe; null when it had no one in that role. */
    held: number | null;
    recommended: number;
}

export type TeamLevels = Record<TeamRole, MemberLevel>;

/**
 * Each member keeps the higher of the save's level and the point's
 * recommendation (owner R75, 2026-11-28: levels raised in Dev tools →
 * Progress were reset to 5 by the next jump).
 */
export function carriedLevel(held: number | null, recommended: number): MemberLevel {
    return { level: Math.max(held ?? 0, recommended), held, recommended };
}

/** The slice of a live scene the stage uses (`BaseScene` and friends). */
export interface StageScene {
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

/**
 * The stage a story point is played on: the save written to just before
 * the point, then a walk to where the point plays, and the REAL scene code
 * plays it. Nothing is staged by hand.
 *
 * Two callers share it (owner playtest 2026-11-29: a Team Log replay should
 * "replay the entire cutscene the same way the dev scene editor panel does
 * it"):
 * - Dev tools → Story → Story browser (`StoryDevService`), on its dev slot;
 * - the Team Log's scene ledger (`SceneLedgerStageService`), on a replay
 *   save it parks and puts back whole.
 *
 * Neither the parking nor the putting back is here: this writes whatever
 * save is open and walks the live scenes. The caller decides whose save
 * that is.
 *
 * ## A write (`writeState`)
 *
 * The state BEFORE a point (`stateBefore`), exactly as a player who got
 * there would hold it: the save is wiped, the team is the caller's leader
 * and Partner at the level the next dungeon recommends, or at the level each
 * held before the wipe when that is higher (owner R75), every earlier beat
 * is marked, every earlier clear recorded through
 * `ProgressionService.recordClear` (so the unlock web opens the same doors),
 * the scene-owned flags and plot deeds written, and the camp ledger run over
 * the finished roster (owner R77).
 *
 * ## A travel (`travelTo`)
 *
 * Where the step lives: the square, a district, a station, or the right
 * floor of the right dungeon, each entered as in play.
 */
@Injectable({ providedIn: 'root' })
export class StoryStageService {
    private readonly save = inject(SaveService);
    private readonly db = inject(DatabaseService);
    private readonly run = inject(DungeonRunService);
    private readonly progressStore = inject(ProgressService);
    private readonly progression = inject(ProgressionService);
    private readonly homeDeeds = inject(HomeDeedsService);
    private readonly storyState = inject(StoryStateService);
    private readonly scenes = inject(SceneService);
    private readonly dialogs = inject(DialogService);
    private readonly turnStore = inject(DungeonTurnStore);

    private cachedTimeline: StoryTimeline | null = null;

    // ─── the line ───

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
            questBeats: storyQuestBeats(),
        };
    }

    timeline(): StoryTimeline {
        this.cachedTimeline ??= buildStoryTimeline(this.timelineInput());
        return this.cachedTimeline;
    }

    /**
     * The step a beat plays in: its own, or the step of the beat whose
     * sitting plays it (`alsoPlays`). Null for a beat the line never reaches.
     */
    stepOfBeat(beatId: string): StoryStep | null {
        return (
            this.timeline().steps.find(
                step => step.kind === 'beat' && (step.beat.id === beatId || (step.alsoPlays ?? []).includes(beatId)),
            ) ?? null
        );
    }

    /** The save just before step `index`. */
    stateBefore(index: number): StoryPointState {
        return stateBefore(this.timeline(), index);
    }

    /** The level the next fight recommends: the step's dungeon, else the one after the last clear. */
    levelFor(step: StoryStep): number {
        const dungeon = step.dungeonId;
        if (dungeon) return Math.max(BALANCE.starterLevel, recommendedLevel(getDungeonById(dungeon)?.index ?? 1));
        const before = stateBefore(this.timeline(), step.index);
        const highest = Math.max(0, ...before.clears.map(id => getDungeonById(id)?.index ?? 0));
        return Math.max(BALANCE.starterLevel, recommendedLevel(highest + 1));
    }

    // ─── the write ───

    /**
     * The level each surviving member gets: the save's hero and Partner are
     * read BEFORE the wipe, and keep their level when it is above the
     * point's recommendation.
     */
    async teamLevels(recommended: number): Promise<TeamLevels> {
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
    async writeState(target: StoryPointState, team: StageTeam, levels: TeamLevels, rankTier: number): Promise<void> {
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
        if (team.storyNames) await this.storyState.setStoryNames(team.storyNames);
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
        // The unlock web and the gates are re-evaluated by whoever reads
        // the record next (the story browser's snapshot, the ledger's
        // refresh before the travel).
    }

    /**
     * Run save writes with Phaser's loop asleep (`__pmdTestApi.arrange`'s
     * reason: a write on a standing scene costs ~550ms against 3ms).
     */
    async withLoopAsleep<T>(work: () => Promise<T>): Promise<T> {
        const loop = this.currentScene()?.game?.loop;
        loop?.sleep();
        try {
            return await work();
        } finally {
            loop?.wake();
        }
    }

    // ─── travel ───

    /** Go where a step plays; false when the scene never came up. */
    async travelTo(step: StoryStep, watch: StageWatch = UNWATCHED): Promise<boolean> {
        if (step.kind !== 'beat') return this.enterDungeonFloor(step.dungeonId, 'boss', watch);
        const home = step.beat.home;
        switch (home.kind) {
            case 'hub':
                return this.enterScene(Scenes.HubWorld, watch);
            case 'district': {
                // A map beat that plays at one of its stations (the Play
                // Yard's table, the Trade Post counter) is walked up to, as
                // a player sets it off: entering the map alone plays nothing
                // (R76, S-5: "Nothing plays here").
                const station = STORY_BEAT_TRIGGERS[step.beat.id]?.station;
                const scene = home.id as MapPreviewSceneKey;
                return station ? this.goToStation(scene, station, watch) : this.enterScene(scene, watch);
            }
            case 'station':
            case 'board': {
                if (!(await this.enterScene(Scenes.HubWorld, watch))) return false;
                if (!(await this.waitForControl(watch))) return false;
                await this.currentScene()?.openStation?.(home.kind === 'board' ? 'board' : home.id);
                return true;
            }
            case 'boss':
                return this.enterDungeonFloor(home.dungeonId, 'boss', watch);
            case 'floor':
                return this.enterDungeonFloor(home.dungeonId, home.floor, watch);
        }
    }

    /** Stand in `key`, entered as in play (a restart when it is already up), with `data` as its entry. */
    async enterScene(key: MapPreviewSceneKey | Scenes, watch: StageWatch = UNWATCHED, data: object = {}): Promise<boolean> {
        const current = this.currentScene();
        if (!current) return false;
        // A restart keeps the key and the instance, so polling either says
        // "arrived" while the old visit is still standing, and a station
        // opened then belongs to a visit about to end: the board's posting
        // showed and its beat was never written (build-sites 41583704764).
        // Wait for the NEW visit's create instead, as `resetGame` does, and
        // no longer than any other arrival: an old visit whose work never
        // settles is a failed travel, not a caller left busy forever.
        if (current.scene.key === key) {
            if (current.rebuildDebugScene) {
                if (!(await this.within(current.rebuildDebugScene()))) return false;
            } else current.scene.restart({ ...data });
        } else await current.transitionTo(key as Scenes, { ...data });
        return this.waitFor(() => this.currentScene()?.scene.key === key, watch);
    }

    /**
     * Into `dungeonId` from the square, then to `floor` (or the boss floor)
     * the way `__pmdTestApi.jumpToFloor` does: the store's floor moved and
     * `FLOOR_ADVANCED` raised, so the scene builds the floor as in play.
     * False when the run never went live or the floor never came, never a
     * silent stand on the wrong floor.
     */
    async enterDungeonFloor(dungeonId: string, floor: number | 'boss', watch: StageWatch = UNWATCHED): Promise<boolean> {
        const def = getDungeonById(dungeonId);
        if (!def) return false;
        if (this.currentScene()?.scene.key !== Scenes.HubWorld) {
            if (!(await this.enterScene(Scenes.HubWorld, watch))) return false;
        }
        if (!(await this.waitForControl(watch))) return false;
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
        if (!(await this.waitFor(() => floorLive(), watch, STAGE_SCENE_WAIT_MS, () => this.dialogs.hasOpenDialogs()))) return false;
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
            ? this.waitFor(() => this.run.onBossFloor(), watch)
            : this.waitFor(() => this.turnStore.floorNumber() === target && floorLive(target), watch);
    }

    /** The live run's regular floors when it is a run of `dungeonId` (a story descent's capped count). */
    private runFloors(dungeonId: string): number | null {
        const run = this.run.dungeon();
        return run?.id === dungeonId ? run.floors : null;
    }

    /** Abandon a dungeon floor without parking it (`DungeonScene.leaveDebugRun`). */
    async leaveDungeonIfIn(watch: StageWatch = UNWATCHED): Promise<void> {
        const current = this.currentScene();
        if (current?.scene.key !== Scenes.Dungeon || !current.leaveDebugRun) return;
        this.dialogs.closeAll();
        current.leaveDebugRun();
        await this.waitFor(() => this.currentScene()?.scene.key === Scenes.HubWorld, watch);
    }

    /** Stand in `scene` with control, then open its `key` station as a walk-up does. */
    async goToStation(scene: MapPreviewSceneKey, key: string, watch: StageWatch = UNWATCHED): Promise<boolean> {
        if (!(await this.enterScene(scene, watch))) return false;
        if (!(await this.waitForControl(watch))) return false;
        const current = this.currentScene();
        if (current?.openDebugStation) await current.openDebugStation(key);
        else await current?.openStation?.(key);
        return true;
    }

    /**
     * Press "Defeat every enemy" on the leader's first open prompt of the
     * boss floor: no cutscene, no dialog, the floor live. Until then the
     * button says "not yet" (`WIN_NOT_YET`), and any other refusal is final.
     * True once it acted; false when it never could (or the watch ended it).
     *
     * `DungeonScene.devAction` lets it through behind the developer gate, or
     * on the scene ledger's replay save (`SceneReplayStateService`), where
     * the win, like everything else the replay writes, is put back.
     */
    async winBossFight(watch: StageWatch = UNWATCHED): Promise<boolean> {
        let refusal = 'not-your-turn' as DungeonDevRefusal | null;
        const pressed = await this.waitFor(
            () => {
                const scene = this.currentScene();
                if (scene?.scene.key !== Scenes.Dungeon || !this.run.onBossFloor()) return false;
                if (scene.cutsceneActive || this.dialogs.hasOpenDialogs() || !scene.floorLiveForDebug?.()) return false;
                refusal = runDungeonDevAction(scene, 'defeatAll');
                return refusal === null || !WIN_NOT_YET.has(refusal);
            },
            watch,
            STAGE_BOSS_INTRO_WAIT_MS,
        );
        return pressed && refusal === null;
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
     * it lasts as long as the reader takes; the watch hears which scene it
     * is, and a cancel still ends the wait.
     */
    waitForControl(watch: StageWatch = UNWATCHED): Promise<boolean> {
        watch.onArrivalScene?.(null);
        let heard: string | null = null;
        const playing = (): string | null => {
            const scene = this.currentScene();
            const arrival = scene?.arrivalStoryForDebug?.();
            return arrival && !arrival.settled && arrival.beat && scene?.cutsceneActive ? arrival.beat : null;
        };
        return this.waitFor(
            () => {
                const beat = playing();
                if (beat && beat !== heard) {
                    heard = beat;
                    watch.onArrivalScene?.(beat);
                }
                return this.hasControl();
            },
            watch,
            STAGE_SCENE_WAIT_MS,
            () => playing() !== null,
        );
    }

    /** The walker has the controls this frame (see `waitForControl`). */
    hasControl(): boolean {
        const scene = this.currentScene();
        return (
            !!scene?.player &&
            !scene.player.inputLocked &&
            !scene.cutsceneActive &&
            !this.dialogs.hasOpenDialogs() &&
            scene.arrivalStoryForDebug?.().settled !== false
        );
    }

    // ─── plumbing ───

    currentScene(): StageScene | undefined {
        return this.scenes.getCurrentScene() as unknown as StageScene | undefined;
    }

    /** True once `work` settles within `ms`; false at the bound (the work is left to finish on its own). */
    async within(work: Promise<void>, ms = STAGE_SCENE_WAIT_MS): Promise<boolean> {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
            return await Promise.race([
                work.then(() => true),
                new Promise<boolean>(resolve => {
                    timer = setTimeout(() => resolve(false), ms);
                }),
            ]);
        } finally {
            clearTimeout(timer);
        }
    }

    /** True once `test` passes within `ms`; while `hold` is true the bound starts over. False once the watch is cancelled. */
    async waitFor(test: () => boolean, watch: StageWatch = UNWATCHED, ms = STAGE_SCENE_WAIT_MS, hold?: () => boolean): Promise<boolean> {
        let until = Date.now() + ms;
        while (Date.now() < until) {
            if (test()) return true;
            if (watch.cancelled()) return false;
            await new Promise(resolve => setTimeout(resolve, STAGE_POLL_MS));
            if (hold?.()) until = Date.now() + ms;
        }
        return test();
    }
}
