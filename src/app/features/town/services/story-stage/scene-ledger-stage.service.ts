import { Injectable, inject, signal } from '@angular/core';
import { heroNature } from '../../../../shared/lib/save-repair/hero-nature';
import type { Provider } from '@angular/core';
import { Scenes } from '../../../../shared/enums/scenes';
import { validNickname } from '../../../../shared/lib/team/pokemon-nickname';
import { rankForRp } from '../../../../shared/lib/rank/rank-engine';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { rosterLocalRow, type RosterLocalRow } from '../../../../core/services/save/roster-entry-doc';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { ProgressService } from '../../../../core/services/progress/progress.service';
import { UnlockLedgerStore } from '../../../../core/services/unlock-ledger/unlock-ledger.store';
import { MapPreviewStateService } from '../../../../core/services/dev-state/map-preview-state.service';
import { StoryDevStateService } from '../../../../core/services/dev-state/story-dev-state.service';
import { PartySessionService } from '../../../multiplayer/services/party-session.service';
import { DungeonRunService } from '../../../dungeon/services/dungeon-run.service';
import { ProgressionService } from '../../../story/services/progression.service';
import { StoryStateService } from '../../../story/services/story-state.service';
import { SCENE_LEDGER_STAGE } from '../../../story/services/scene-ledger.service';
import type { SceneLedgerStage, SceneStageBlock, SceneStageOutcome } from '../../../story/services/scene-ledger.service';
import { FeatureGateService } from '../feature-gate.service';
import { bossFloorDungeon } from '../../lib/story-stage/story-timeline';
import { DEFAULT_STAGE_TEAM, StoryStageService, UNWATCHED } from './story-stage.service';
import type { StageScene, StageTeam, StageWatch } from './story-stage.service';
import { mapPreviewEntry, mapPreviewRoute, mapStageOf } from '../../../../shared/config/maps/map-preview-registry';
import type { MapPreviewSceneKey } from '../../../../shared/config/maps/map-preview-registry';

/** The banner's title while a player's story holds the map stages (`SceneReplayStatus.story`). */
export const MAP_STAGE_TITLE_KEY = 'story.playerStories.player.mapStage.title';

/** How often the end of a replayed scene is looked for. */
export const REPLAY_POLL_MS = 250;
/** The scene is over once its beat is on the replay save and nothing has played for this long. */
export const REPLAY_QUIET_MS = 1_500;
/**
 * A replay whose scene never began (the walker free, nothing playing, the
 * beat not written) ends after this long: the scene did not come up here.
 */
export const REPLAY_IDLE_MS = 20_000;
/** The longest a replay may run, at a reader's pace: past it, the real save comes back. */
export const REPLAY_MAX_MS = 30 * 60_000;

/** Where the player stood when the replay began: the scene, its entry and the walker's spot. */
export interface ReplayOrigin {
    key: string;
    data: object;
    at: { x: number; y: number } | null;
}

/** A replay under way, as the banner shows it. */
export interface SceneReplayStatus {
    titleKey: string;
    phase: 'staging' | 'playing' | 'returning';
    /** A player's own story on a map stage (doc 90 §1.4, PS-6), not one of ours: the banner says so. */
    story?: true;
}

/** Why a player's story cannot stand a scene on a map now. */
export type MapStageRefusal = SceneStageBlock | 'backup';

/**
 * A player's story holding the map stages (doc 90 §1.4, PS-6): the real
 * save parked, every map entered in quiet, the save put back at the end.
 */
export interface MapStageVisit {
    /**
     * Stand on map stage `entryId` (a `MAP_STAGE_ENTRIES` row), entered as
     * the map browser enters it: no beat is handed out, the square skips its
     * entry flow, and a camp is drawn on that camp's ground. True once the
     * walker stands there free; false when it never came up, or Leave was
     * pressed.
     */
    goTo(entryId: string): Promise<boolean>;
    /** Leave was pressed on the banner: the sitting is over. */
    left(): boolean;
    /** The real save back exactly as parked, and the walk to where the player stood. Once. */
    close(): Promise<void>;
}

export type MapStageOpening = { readonly ok: true; readonly visit: MapStageVisit } | { readonly ok: false; readonly reason: MapStageRefusal };

/** The slice of a live scene the replay reads beyond the stage's own. */
interface ReplayScene extends StageScene {
    /** A dungeon floor's run-end settlement is still writing (`DungeonScene.settlingRun`). */
    settlingRun?: boolean;
    sys?: { settings?: { data?: unknown } };
    player?: StageScene['player'] & { sprite?: { x?: number; y?: number; body?: { reset?: (x: number, y: number) => void } | null } };
}

interface ParkedReplay {
    save?: unknown;
    ledgerQueued?: unknown;
    /**
     * What the save blob does not carry of the roster (`rosterLocalRow`: the
     * quiz natures): an import alone would drop it. A park from before
     * 2026-12-26 has the move links and IQ switches here too, which its blob
     * leaves out, and they go back the same way.
     */
    rosterLocal?: unknown;
    /** The quiz natures by id, in a park from before `rosterLocal`. */
    rosterNatures?: unknown;
}

/**
 * The Team Log's scene ledger, replayed on a stage (owner playtest
 * 2026-11-29: "the scenes should replay the entire cutscene the same way the
 * dev scene editor panel does it. it shouldn't just play the dialog without
 * recreating the entire cutscene").
 *
 * A replay is the story browser's Play on a throwaway save:
 *
 * 1. **Park** the real save (`SyncService.buildSaveBlob`, the blob the cloud
 *    stores) in localStorage through `StoryDevStateService`, as
 *    `kind: 'replay'`. While it is parked the cloud push, the unlock ledger
 *    and the Guild Register hold, as they do for the dev slot, so nothing
 *    of the throwaway save leaves the device.
 * 2. **Write** the save to just before the scene's point of the story line
 *    (`StoryStageService.writeState`), with the player's own leader, Partner,
 *    team name and rank, and travel where the point plays: its map, station,
 *    floor or arena. The real scene code then plays it with its actors,
 *    camera, effects, weather and music. A boss scene is read on its arena,
 *    and on the leader's first turn every enemy falls (`winBossFight`, which
 *    `DungeonScene.devAction` lets through on a replay), so the outro plays
 *    without a fight.
 * 3. **Put back** once the scene's beat is on the throwaway save and the
 *    scene has gone quiet, or the player leaves (the banner's Leave replay):
 *    the parked blob is imported whole (`keepPlaytime`, so time played is
 *    the one thing a replay may add), rows the throwaway queued in the
 *    unlock ledger are settled unsent, and the player is walked back to the
 *    scene, entry and spot they left from.
 *
 * Nothing the scene writes survives: its beat, choices, flags, rewards and
 * clear all landed on the throwaway save. A reload mid-replay finds the
 * parked save at boot and puts it back before anything plays (`start`).
 *
 * Never in company: in a party or in Zosma a replay would walk this player
 * away from the others and broadcast a throwaway save's town, so the ledger
 * reads the lines there instead (`SceneLedgerService`). Never from a dungeon
 * floor either: it stages from town and comes back there.
 */
@Injectable({ providedIn: 'root' })
export class SceneLedgerStageService implements SceneLedgerStage {
    private readonly stage = inject(StoryStageService);
    private readonly parked = inject(StoryDevStateService);
    private readonly mapPreview = inject(MapPreviewStateService);
    private readonly session = inject(PartySessionService);
    private readonly run = inject(DungeonRunService);
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly progress = inject(ProgressService);
    private readonly progression = inject(ProgressionService);
    private readonly featureGates = inject(FeatureGateService);
    private readonly storyState = inject(StoryStateService);
    private readonly ledger = inject(UnlockLedgerStore);
    private readonly dialogs = inject(DialogService);
    private readonly crashReports = inject(CrashReportService);

    private readonly _status = signal<SceneReplayStatus | null>(null);
    /** The replay under way, or null. */
    readonly status = this._status.asReadonly();

    private leaving = false;
    private started = false;
    private readonly watch: StageWatch = { cancelled: () => this.leaving };

    /** A replay's parked save found at boot goes straight back: nobody chose to stay on a throwaway. */
    start(): void {
        if (this.started) return;
        this.started = true;
        if (!this.parked.replaying()) return;
        void this.restoreParked().catch(this.crashReports.reportRejection('scene-replay/boot-restore'));
    }

    blocker(): SceneStageBlock | null {
        if (this.session.hasCompany()) return 'company';
        if (this._status() || this.parked.active() || this.mapPreview.active()) return 'busy';
        const scene = this.currentScene();
        if (!scene) return 'busy';
        if (scene.scene.key === Scenes.Dungeon || this.run.isActive()) return 'dungeon';
        if (!scene.player) return 'busy';
        return null;
    }

    canStage(beatId: string): boolean {
        return this.stage.stepOfBeat(beatId) !== null;
    }

    /** End the replay under way: its next wait gives up, and the real save comes back. */
    leave(): void {
        if (this._status()) this.leaving = true;
    }

    async replay(beatId: string, titleKey: string): Promise<SceneStageOutcome> {
        const step = this.stage.stepOfBeat(beatId);
        if (!step) return 'no-stage';
        if (this.blocker()) return 'no-stage';
        const origin = this.origin();
        if (!origin) return 'no-stage';
        this.leaving = false;
        this._status.set({ titleKey, phase: 'staging' });
        try {
            const team = await this.realTeam();
            const profile = await this.save.getProfile();
            const rankTier = rankForRp(profile.rankPoints ?? 0).tier;
            const levels = await this.stage.teamLevels(this.stage.levelFor(step));
            if (!this.parked.writeBackup(await this.parkedRecord(), new Date(), 'replay')) return 'backup';
            let outcome: SceneStageOutcome = 'failed';
            try {
                this.dialogs.closeAll();
                this.parked.setApplying(true);
                try {
                    await this.stage.withLoopAsleep(() => this.stage.writeState(this.stage.stateBefore(step.index), team, levels, rankTier));
                    await this.progression.refresh();
                    await this.featureGates.refresh();
                } finally {
                    this.parked.setApplying(false);
                }
                const arrived = await this.stage.travelTo(step, this.watch);
                if (!arrived) {
                    outcome = this.leaving ? 'left' : 'travel';
                } else {
                    this._status.set({ titleKey, phase: 'playing' });
                    // A boss scene: the intro is read on the arena, then the
                    // fight is won on the leader's first turn for the outro.
                    if (bossFloorDungeon(step)) await this.stage.winBossFight(this.watch);
                    outcome = await this.sceneEnd(beatId);
                }
            } catch (error) {
                this.crashReports.reportRejection('scene-replay/stage')(error);
                outcome = 'failed';
            } finally {
                this._status.set({ titleKey, phase: 'returning' });
                await this.putBack(origin);
            }
            return outcome;
        } finally {
            this._status.set(null);
            this.leaving = false;
        }
    }

    /**
     * Hold the map stages for a player's story (doc 90 §1.4 and §2, PS-6):
     * the ledger replay's park and put back, around a sitting rather than
     * one of our scenes.
     *
     * The real save is parked whole (`kind: 'replay'`, so a reload puts it
     * back at boot and the cloud push, the unlock ledger and the Register
     * hold meanwhile), and nothing is written over it: the story plays on
     * the player's own save, and whatever a map writes on arrival, or a
     * station, a day roll or a gift writes while it stands there, lands on
     * that copy. `close` imports the parked blob as it was, play time
     * included, so the real save comes back byte for byte, and the quiet the
     * maps were entered in (`MapPreviewStateService`) ends only after it.
     *
     * Refused in company (§9: a map stage would walk this player away from
     * the others), on a dungeon floor, and over anything already parked or
     * previewed.
     */
    async openMapStage(): Promise<MapStageOpening> {
        const blocked = this.blocker();
        if (blocked) return { ok: false, reason: blocked };
        const origin = this.origin();
        if (!origin) return { ok: false, reason: 'busy' };
        this.leaving = false;
        this._status.set({ titleKey: MAP_STAGE_TITLE_KEY, phase: 'staging', story: true });
        let parked = false;
        try {
            parked = this.parked.writeBackup(await this.parkedRecord(), new Date(), 'replay');
        } finally {
            if (!parked) {
                this._status.set(null);
                this.leaving = false;
            }
        }
        if (!parked) return { ok: false, reason: 'backup' };
        let closed = false;
        const visit: MapStageVisit = {
            goTo: async entryId => {
                if (closed || this.leaving) return false;
                const entry = mapPreviewEntry(entryId);
                if (!entry?.target || !mapStageOf(entry)) return false;
                this._status.set({ titleKey: MAP_STAGE_TITLE_KEY, phase: 'staging', story: true });
                const route = mapPreviewRoute(entry.target);
                // A camp stands on its own ground; any other stop keeps the
                // ground already up, as the map browser does
                // (`MapPreviewService.preview`): dropped before the handoff,
                // it restarted the plot being left onto the save's ground.
                this.mapPreview.begin(entry.id, route.terrain ?? this.mapPreview.terrain());
                try {
                    this.dialogs.closeAll();
                    if (!(await this.stage.enterScene(route.scene, this.watch, route.data))) return false;
                    return await this.stage.waitForControl(this.watch);
                } catch (error) {
                    this.crashReports.reportRejection('map-stage/travel')(error);
                    return false;
                } finally {
                    if (!closed) this._status.set({ titleKey: MAP_STAGE_TITLE_KEY, phase: 'playing', story: true });
                }
            },
            left: () => this.leaving,
            close: async () => {
                if (closed) return;
                closed = true;
                this._status.set({ titleKey: MAP_STAGE_TITLE_KEY, phase: 'returning', story: true });
                try {
                    await this.putBack(origin, { keepPlaytime: false, afterRestore: () => this.mapPreview.end() });
                } catch (error) {
                    this.crashReports.reportRejection('map-stage/put-back')(error);
                } finally {
                    // Whatever happened above, the quiet ends with the visit.
                    if (this.mapPreview.active()) this.mapPreview.end();
                    this._status.set(null);
                    this.leaving = false;
                }
            },
        };
        this._status.set({ titleKey: MAP_STAGE_TITLE_KEY, phase: 'playing', story: true });
        return { ok: true, visit };
    }

    // ─── the end of the scene ───

    /**
     * Wait for the replayed scene to end: its beat on the throwaway save and
     * the scene quiet (no cutscene, no story box; on a dungeon floor, where
     * the run's results follow the outro, no cutscene; or the walker free
     * again) for `REPLAY_QUIET_MS`. While it waits after the beat, the director
     * hands out nothing more, so the next due scene does not start.
     */
    private async sceneEnd(beatId: string): Promise<SceneStageOutcome> {
        const startedAt = Date.now();
        let quietSince: number | null = null;
        let idleSince: number | null = null;
        let played = false;
        try {
            while (Date.now() - startedAt < REPLAY_MAX_MS) {
                if (this.leaving) return 'left';
                if (!played && (await this.storyState.hasBeat(beatId))) {
                    played = true;
                    this.parked.setApplying(true);
                }
                const scene = this.currentScene();
                const inDungeon = scene?.scene.key === Scenes.Dungeon;
                // A floor still settling its run is not quiet, whatever else
                // is: its writes belong on the throwaway save, and its results
                // dialog must be up before `putBack` closes the dialogs.
                const settling = inDungeon && scene?.settlingRun === true;
                const quiet = !settling && !scene?.cutsceneActive && (inDungeon || !this.dialogs.hasOpenDialogs());
                const now = Date.now();
                if (played) {
                    // The walker free counts as quiet, but the scene still
                    // gets the quiet window: its last writes (a flag, a
                    // milestone stamp) land on the throwaway save, never on
                    // the real one put back under them.
                    quietSince = !settling && (quiet || this.stage.hasControl()) ? (quietSince ?? now) : null;
                    if (quietSince !== null && now - quietSince >= REPLAY_QUIET_MS) return 'replayed';
                } else {
                    idleSince = this.stage.hasControl() ? (idleSince ?? now) : null;
                    if (idleSince !== null && now - idleSince >= REPLAY_IDLE_MS) return 'travel';
                }
                await new Promise(resolve => setTimeout(resolve, REPLAY_POLL_MS));
            }
            return played ? 'replayed' : 'travel';
        } finally {
            this.parked.setApplying(false);
        }
    }

    // ─── putting it back ───

    /**
     * The real save back, then the walk to where the player stood.
     * `afterRestore` runs once the save is back and before the walk (a map
     * stage's quiet ends there, so the origin is entered as in play).
     */
    private async putBack(origin: ReplayOrigin, opts: { keepPlaytime?: boolean; afterRestore?: () => void } = {}): Promise<void> {
        this.dialogs.closeAll();
        await this.stage.leaveDungeonIfIn();
        this.dialogs.closeAll();
        this.parked.setApplying(true);
        try {
            const restored = await this.stage.withLoopAsleep(() => this.restoreParked(opts.keepPlaytime ?? true));
            if (!restored) return;
        } finally {
            this.parked.setApplying(false);
        }
        opts.afterRestore?.();
        if (!(await this.stage.enterScene(origin.key as MapPreviewSceneKey, UNWATCHED, origin.data))) return;
        if (!(await this.stage.waitForControl())) return;
        if (origin.at) this.currentScene()?.player?.sprite?.body?.reset?.(origin.at.x, origin.at.y);
    }

    /**
     * Import the parked save and drop the backup. Rows the throwaway save
     * queued in the unlock ledger describe a save nobody played, and are
     * settled so they are never sent. False (the backup kept) when the
     * parked save cannot be read. `keepPlaytime` keeps the time played on
     * the throwaway (a ledger replay); a map stage's restore is exact.
     */
    private async restoreParked(keepPlaytime = true): Promise<boolean> {
        const backup = this.parked.readBackup();
        const parked = backup?.blob as ParkedReplay | undefined;
        if (backup?.kind !== 'replay' || !parked?.save) return false;
        await this.progress.whenLoaded();
        await this.save.importBlob(parked.save as Parameters<SaveService['importBlob']>[0], {
            ...(keepPlaytime ? { keepPlaytime: true } : {}),
            ...(Array.isArray(parked.rosterLocal) ? { rosterLocal: parked.rosterLocal as RosterLocalRow[] } : {}),
        });
        await this.putBackRosterNatures(parked.rosterNatures);
        const kept = new Set(Array.isArray(parked.ledgerQueued) ? (parked.ledgerQueued as string[]) : []);
        const queued = await this.ledger.queued(Number.MAX_SAFE_INTEGER);
        await this.ledger.settle(queued.filter(row => !kept.has(row.id)).map(row => row.id));
        await this.progression.refresh();
        await this.featureGates.refresh();
        this.parked.clearBackup();
        return true;
    }

    // ─── plumbing ───

    /** What a park holds: the save blob, the ledger rows already queued, and what the blob cannot carry. */
    private async parkedRecord(): Promise<ParkedReplay> {
        const blob = await this.sync.buildSaveBlob();
        const queued = (await this.ledger.queued(Number.MAX_SAFE_INTEGER)).map(row => row.id);
        const rosterLocal = (await this.save.getRoster()).map(rosterLocalRow).filter(row => row !== null);
        return { save: blob, ledgerQueued: queued, ...(rosterLocal.length > 0 ? { rosterLocal } : {}) };
    }

    /** An older park's quiz natures back on their entries, once the blob is in. */
    private async putBackRosterNatures(natures: unknown): Promise<void> {
        if (!natures || typeof natures !== 'object' || Array.isArray(natures)) return;
        const roster = await this.save.getRoster();
        for (const entry of roster) {
            const nature = (natures as Record<string, unknown>)[entry.id];
            if (typeof nature === 'string' && entry.quizNature !== nature) await this.save.updateRosterEntry(entry.id, { quizNature: nature });
        }
    }

    private origin(): ReplayOrigin | null {
        const scene = this.currentScene();
        if (!scene) return null;
        const data = scene.sys?.settings?.data;
        const sprite = scene.player?.sprite;
        const at = typeof sprite?.x === 'number' && typeof sprite.y === 'number' ? { x: sprite.x, y: sprite.y } : null;
        return { key: scene.scene.key, data: data && typeof data === 'object' ? { ...data } : {}, at };
    }

    /**
     * The real save's leader, nature, Partner, team name and story names,
     * read before the throwaway is written: a replay calls the two what the
     * scene would. A species too long for a name is the default there too.
     */
    private async realTeam(): Promise<StageTeam> {
        const profile = await this.save.getProfile();
        const roster = await this.save.getRoster();
        const names = await this.storyState.storyNames();
        const species = (id: string | null | undefined) => (id ? roster.find(entry => entry.id === id)?.species : undefined);
        return {
            // The HERO's nature, never the latest retake's (`hero-nature.ts`).
            nature: heroNature(profile, roster) ?? DEFAULT_STAGE_TEAM.nature,
            leader: species(profile.heroRosterId) ?? DEFAULT_STAGE_TEAM.leader,
            partner: species(profile.partnerRosterId) ?? DEFAULT_STAGE_TEAM.partner,
            teamName: profile.teamName || DEFAULT_STAGE_TEAM.teamName,
            ...(names ? { storyNames: { player: validNickname(names.player.name), partner: validNickname(names.partner.name) } } : {}),
        };
    }

    private currentScene(): ReplayScene | undefined {
        return this.stage.currentScene() as ReplayScene | undefined;
    }
}

/** The ledger's stage is this service; called once in `app.config.ts`. */
export function provideSceneLedgerStage(): Provider {
    return { provide: SCENE_LEDGER_STAGE, useExisting: SceneLedgerStageService };
}
