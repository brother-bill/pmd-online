import type { DialogRef } from '@angular/cdk/dialog';
import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, Injector, effect, inject, untracked } from '@angular/core';
import { AppUpdateService } from '../../core/services/app-update/app-update.service';
import { CrashReportService } from '../../core/services/crash-report/crash-report.service';
import { DatabaseService } from '../../core/services/database/database.service';
import { SaveDatabaseClosedService } from '../../core/services/database/save-database-closed';
import { StoryDevStateService } from '../../core/services/dev-state/story-dev-state.service';
import { DialogService } from '../../core/services/dialog/dialog.service';
import { UI_TEXT } from '../../core/services/i18n/ui-text';
import { PlaytimeService } from '../../core/services/playtime/playtime.service';
import { SaveService } from '../../core/services/save/save.service';
import { SceneLoadingService } from '../../core/services/scene/scene-loading.service';
import { SceneService } from '../../core/services/scene/scene.service';
import { HubMenuService } from '../../core/services/town-menu/hub-menu.service';
import { injectActivityBusy } from '../../features/multiplayer/services/activity-busy';
import { TradeSessionService } from '../../features/multiplayer/services/trade-session.service';
import { GatheringLineService } from '../../features/town/services/gathering-line.service';
import { BALANCE } from '../../shared/config/balance.config';
import { Scenes } from '../../shared/enums/scenes';
import { acceptsTypedText } from '../../shared/lib/input/typed-text';
import { within } from '../../shared/lib/util/within';

/**
 * What the update may do on a scene:
 * - `ask`: the window may go up, in a quiet moment.
 * - `play`: a reload would spoil what is played here. No window, and no
 *   reload over a missing chunk.
 * - `pass`: on the way to somewhere. No window, and nothing to spoil.
 */
type SceneMoment = 'ask' | 'play' | 'pass';

/** Every scene answers, so a new one cannot be forgotten. */
export const UPDATE_MOMENTS: Readonly<Record<Scenes, SceneMoment>> = {
    [Scenes.Boot]: 'pass',
    [Scenes.Preloader]: 'pass',
    [Scenes.Intro]: 'pass',
    [Scenes.Title]: 'pass',
    [Scenes.MapPreview]: 'pass',

    [Scenes.PersonalityQuiz]: 'play',
    [Scenes.BeachIntro]: 'play',
    [Scenes.Dungeon]: 'play',
    [Scenes.Colosseum]: 'play',
    // Its songs run on the clock, a shared one on the party's.
    [Scenes.Club]: 'play',
    // The story sets: a story brings the player here, and takes them back.
    [Scenes.SetHideout]: 'play',
    [Scenes.SetTemporalSummit]: 'play',

    [Scenes.MainMenu]: 'ask',
    [Scenes.HubWorld]: 'ask',
    [Scenes.Plot]: 'ask',
    [Scenes.HomeRoom]: 'ask',
    [Scenes.Zone]: 'ask',
    [Scenes.DistrictNorth]: 'ask',
    [Scenes.DistrictSouth]: 'ask',
    // Between shifts; a shift is `injectActivityBusy`'s.
    [Scenes.Restaurant]: 'ask',
    [Scenes.GuildHall]: 'ask',
    [Scenes.PostOffice]: 'ask',
    [Scenes.RegionSaltlight]: 'ask',
    [Scenes.RegionSkyreach]: 'ask',
    [Scenes.RegionHalfturn]: 'ask',
    [Scenes.RegionObservatory]: 'ask',
    [Scenes.RegionHarrowfield]: 'ask',
    [Scenes.RegionLastlight]: 'ask',
    [Scenes.RegionEvensong]: 'ask',
};

/**
 * "A new version of PMD Online is ready" on screen (owner 2027-01-02, #8125).
 *
 * `AppUpdateService.prompting` says an update waits. This says it to the
 * player, in a window whose one answer is Reload now: no Later, and Escape,
 * the pad's B and a click outside do nothing.
 *
 * - **Only where a reload spoils nothing** ({@link quiet}): in town, at home
 *   and on the main menu. Never in a dungeon, a cutscene, a trade, the
 *   Colosseum, at a table or on a café shift ({@link spoils}), nor over an
 *   open dialog (a home being decorated is one) or while the player types.
 *   Each member of a party is asked on their own, once their run is over.
 * - **Never offline**: the server has to answer first
 *   (`AppUpdateService.worthReloading`).
 * - **The save first.** Nothing reloads until what is only in memory is in
 *   the save ({@link storeSave}). When it cannot be stored the window says
 *   so, nothing reloads, and Later lets the player go on.
 * - **Later** is there otherwise only once a reload came back on the same
 *   build (`AppUpdateService.mayPutOff`).
 * - A window something else took away (a scene handoff closes every dialog)
 *   was not answered: it comes back at the next quiet moment.
 *
 * Started by `PhaserGameComponent`, since it is the game's moments it reads.
 */
@Injectable({ providedIn: 'root' })
export class AppUpdateWindowService {
    private readonly updates = inject(AppUpdateService);
    private readonly dialogs = inject(DialogService);
    private readonly scenes = inject(SceneService);
    private readonly loading = inject(SceneLoadingService);
    private readonly hubMenu = inject(HubMenuService);
    private readonly trade = inject(TradeSessionService);
    private readonly gathering = inject(GatheringLineService);
    private readonly storySlot = inject(StoryDevStateService);
    private readonly isBusy = injectActivityBusy();
    private readonly db = inject(DatabaseService);
    private readonly closedSave = inject(SaveDatabaseClosedService);
    private readonly save = inject(SaveService);
    private readonly playtime = inject(PlaytimeService);
    private readonly crashReports = inject(CrashReportService);
    private readonly text = inject(UI_TEXT);
    private readonly document = inject(DOCUMENT);
    private readonly injector = inject(Injector);
    private readonly destroyRef = inject(DestroyRef);

    private started = false;
    private timer: ReturnType<typeof setInterval> | undefined;
    private window: Pick<DialogRef<boolean>, 'close'> | null = null;
    private wasQuiet = false;
    /** Asking the server, or storing the save: nothing else starts meanwhile. */
    private working = false;
    /** Reload now was pressed and the save could not be stored: the next window says so. */
    private unsaved = false;
    /** Not before this (epoch ms): the last look found no connection. */
    private notBefore = 0;

    /** Start watching. Idempotent; building this service arms nothing. */
    start(): void {
        if (this.started) return;
        this.started = true;
        // `AppComponent` armed this knowing only of a run; the game knows the rest.
        this.updates.reloadForStaleChunksWith({
            held: () => this.spoils() || this.decorating(),
            save: () => this.playtime.saveNow(),
        });
        effect(
            () => {
                const waiting = this.updates.prompting();
                untracked(() => (waiting ? this.look() : this.stop()));
            },
            { injector: this.injector },
        );
        this.destroyRef.onDestroy(() => this.stop());
    }

    /** Polled, not derived: a kitchen shift and a scene's own state are no signals. */
    private look(): void {
        this.timer ??= setInterval(() => this.tick(), BALANCE.appUpdate.quietCheckMs);
    }

    private stop(): void {
        clearInterval(this.timer);
        this.timer = undefined;
        this.wasQuiet = false;
        this.window?.close();
    }

    private tick(): void {
        if (this.working) return;
        if (this.window) {
            // A party's trade or its run started over it, or the connection went.
            if (this.spoils() || this.document.defaultView?.navigator.onLine === false) this.window.close();
            return;
        }
        const quiet = this.quiet();
        if (quiet && this.wasQuiet && Date.now() >= this.notBefore) {
            this.raise().catch(this.crashReports.reportRejection('AppUpdateWindow.raise'));
        }
        this.wasQuiet = quiet;
    }

    /** Would a reload take something from the player right now? */
    private spoils(): boolean {
        return (
            this.moment() === 'play' ||
            this.isBusy({ cutscene: true }) ||
            this.hubMenu.cutscene() ||
            this.trade.live() !== null ||
            this.gathering.line() === 'party' ||
            this.storySlot.replaying()
        );
    }

    /** A dialog open at home may be a room being furnished, which is not in the save until it is kept. */
    private decorating(): boolean {
        const key = this.sceneKey();
        return (key === Scenes.Plot || key === Scenes.HomeRoom) && this.dialogs.hasOpenDialogs();
    }

    /** Standing somewhere the window may go up, with nothing under way and nothing else on screen. */
    private quiet(): boolean {
        return (
            this.moment() === 'ask' &&
            !this.spoils() &&
            this.loading.curtain() === null &&
            this.hubMenu.sceneAllows() &&
            !this.dialogs.hasOpenDialogs() &&
            !acceptsTypedText(this.document.activeElement)
        );
    }

    private sceneKey(): string | undefined {
        return this.scenes.getCurrentScene()?.scene?.key;
    }

    private moment(): SceneMoment {
        const moments: Readonly<Record<string, SceneMoment | undefined>> = UPDATE_MOMENTS;
        return moments[this.sceneKey() ?? ''] ?? 'pass';
    }

    private async raise(): Promise<void> {
        this.working = true;
        try {
            if (!(await this.updates.worthReloading())) {
                this.notBefore = Date.now() + BALANCE.appUpdate.offlineRetryMs;
                return;
            }
        } finally {
            this.working = false;
        }
        this.open();
    }

    private open(): void {
        if (this.window || !this.updates.prompting() || !this.quiet()) return;
        const t = this.text;
        const mayPutOff = this.unsaved || this.updates.mayPutOff();
        // `ask` opens with `disableClose`: only its buttons answer it.
        const { ref } = this.dialogs.ask({
            title: t('app_update.title'),
            body: t(this.unsaved ? 'app_update.save_failed' : 'app_update.description'),
            confirmLabel: t('app_update.reload'),
            cancelLabel: t('app_update.later'),
            notice: !mayPutOff,
        });
        this.window = ref;
        ref.closed.subscribe(answer => {
            this.window = null;
            this.wasQuiet = false;
            // Taken away unread: it says the same when it comes back.
            if (answer === undefined) return;
            this.unsaved = false;
            if (answer) this.reload().catch(this.crashReports.reportRejection('AppUpdateWindow.reload'));
            else this.updates.later();
        });
    }

    private async reload(): Promise<void> {
        this.working = true;
        // The game takes no input between the press and the reload.
        const release = this.dialogs.holdModal();
        let leaving = false;
        try {
            this.unsaved = !(await within(this.storeSave(), BALANCE.appUpdate.windowSaveMs, false));
            // The connection may have gone, or the party set off, since the window went up.
            if (this.unsaved || !(await this.updates.worthReloading()) || this.spoils()) return;
            leaving = true;
            await this.updates.reload();
        } finally {
            // A page on its way out stays held, so nothing is started on it.
            if (!leaving) {
                release();
                this.working = false;
                if (this.unsaved) this.open();
            }
        }
    }

    /**
     * Everything this page holds is in the save: the play time counted since
     * its last write, every town write made before this one, and the writes a
     * restore queued. False when one of them failed, or the save is closed.
     */
    private async storeSave(): Promise<boolean> {
        if (this.db.openFailure() || this.closedSave.isLost()) return false;
        try {
            const counted = await this.playtime.saveNow();
            // Writes nothing: it waits its turn behind the writes before it, and reads the save.
            await this.save.mutateTownRecords(() => ({ patch: {}, result: null }));
            await this.db.saveSettled();
            return counted && !this.closedSave.isLost();
        } catch (error) {
            this.crashReports.reportRejection('AppUpdateWindow.storeSave')(error);
            return false;
        }
    }
}
