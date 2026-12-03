import { Injectable, inject, signal } from '@angular/core';
import { heroNature } from '../../../../shared/lib/save-repair/hero-nature';
import type { Provider } from '@angular/core';
import { Scenes } from '../../../../shared/enums/scenes';
import { rankForRp } from '../../../../shared/lib/rank/rank-engine';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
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
import type { MapPreviewSceneKey } from '../../../../shared/config/maps/map-preview-registry';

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
}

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
            const blob = await this.sync.buildSaveBlob();
            const queued = (await this.ledger.queued(Number.MAX_SAFE_INTEGER)).map(row => row.id);
            if (!this.parked.writeBackup({ save: blob, ledgerQueued: queued }, new Date(), 'replay')) return 'backup';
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

    /** The real save back, then the walk to where the player stood. */
    private async putBack(origin: ReplayOrigin): Promise<void> {
        this.dialogs.closeAll();
        await this.stage.leaveDungeonIfIn();
        this.dialogs.closeAll();
        this.parked.setApplying(true);
        try {
            const restored = await this.stage.withLoopAsleep(() => this.restoreParked());
            if (!restored) return;
        } finally {
            this.parked.setApplying(false);
        }
        if (!(await this.stage.enterScene(origin.key as MapPreviewSceneKey, UNWATCHED, origin.data))) return;
        if (!(await this.stage.waitForControl())) return;
        if (origin.at) this.currentScene()?.player?.sprite?.body?.reset?.(origin.at.x, origin.at.y);
    }

    /**
     * Import the parked save and drop the backup. Rows the throwaway save
     * queued in the unlock ledger describe a save nobody played, and are
     * settled so they are never sent. False (the backup kept) when the
     * parked save cannot be read.
     */
    private async restoreParked(): Promise<boolean> {
        const backup = this.parked.readBackup();
        const parked = backup?.blob as ParkedReplay | undefined;
        if (backup?.kind !== 'replay' || !parked?.save) return false;
        await this.progress.whenLoaded();
        await this.save.importBlob(parked.save as Parameters<SaveService['importBlob']>[0], { keepPlaytime: true });
        const kept = new Set(Array.isArray(parked.ledgerQueued) ? (parked.ledgerQueued as string[]) : []);
        const queued = await this.ledger.queued(Number.MAX_SAFE_INTEGER);
        await this.ledger.settle(queued.filter(row => !kept.has(row.id)).map(row => row.id));
        await this.progression.refresh();
        await this.featureGates.refresh();
        this.parked.clearBackup();
        return true;
    }

    // ─── plumbing ───

    private origin(): ReplayOrigin | null {
        const scene = this.currentScene();
        if (!scene) return null;
        const data = scene.sys?.settings?.data;
        const sprite = scene.player?.sprite;
        const at = typeof sprite?.x === 'number' && typeof sprite.y === 'number' ? { x: sprite.x, y: sprite.y } : null;
        return { key: scene.scene.key, data: data && typeof data === 'object' ? { ...data } : {}, at };
    }

    /** The real save's leader, nature, Partner and team name, read before the throwaway is written. */
    private async realTeam(): Promise<StageTeam> {
        const profile = await this.save.getProfile();
        const roster = await this.save.getRoster();
        const species = (id: string | null | undefined) => (id ? roster.find(entry => entry.id === id)?.species : undefined);
        return {
            // The HERO's nature, never the latest retake's (`hero-nature.ts`).
            nature: heroNature(profile, roster) ?? DEFAULT_STAGE_TEAM.nature,
            leader: species(profile.heroRosterId) ?? DEFAULT_STAGE_TEAM.leader,
            partner: species(profile.partnerRosterId) ?? DEFAULT_STAGE_TEAM.partner,
            teamName: profile.teamName || DEFAULT_STAGE_TEAM.teamName,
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
