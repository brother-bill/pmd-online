import { TutorialSkipService } from '../../../features/story/services/tutorial-skip.service';
import { DatabaseService } from '../../../core/services/database/database.service';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { StoryTextDialogComponent } from '../../../features/story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { HomeArrivalService } from '../../../features/home/services/home-arrival.service';
import { effect, inject, Injector } from '@angular/core';
import type { EffectRef } from '@angular/core';
import { BaseScene } from '../../../core/scenes/base/base.scene';
import { MenuControllerService } from '../../../core/services/menu/menu-controller.service';
import { beachOwed } from '../../../features/story/scenes/beach-intro/intro-owed';
import { StoryStateService } from '../../../features/story/services/story-state.service';
import { Scenes } from '../../../shared/enums/scenes';
import { TranslationService } from '@singularity/ngx-utils';
import type { MenuOption } from '../../../shared/components/menu/menu-option.model';
import { AssetService } from '../../../core/services/asset.service';
import { SaveService } from '../../../core/services/save/save.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { DebugToolsService } from '../../../features/dev-tools/services/debug-tools.service';
import { SettingsDialogComponent } from '../../../features/settings/ui/dialog/settings-dialog/settings-dialog.component';
import { MusicService } from '../../../core/services/music/music.service';
import { GraphicsNoticeService } from '../../../core/services/graphics-notice/graphics-notice.service';
import { GiftService } from '../../../core/services/grant/gift.service';
import { phaserRendererInfo } from '../../../shared/lib/rendering/software-renderer';
import { BALANCE, SAVE_SYNC } from '../../../shared/config/balance.config';
import { SyncService, type PlaySaveState } from '../../../core/services/sync/sync.service';
import { MENU_BGM } from '../../../shared/config/music-registry';
import {
    MENU_BACKGROUND_KEY,
    pickMenuBackground,
} from '../../../shared/config/title-registry';
import { frontDoorSource } from '../../../core/boot/front-door-textures';
import { UiSfxService } from '../../../core/services/ui-sfx/ui-sfx.service';
import { UI_SFX_VOLUME } from '../../../shared/config/ui-sfx.config';
import { isPmdDexLoaded, loadPmdDex } from '../../../shared/lib/pokemon-data/pmd-generations';
import { ONLINE_FEATURES } from '../../../shared/lib/http/online-features';
import { openIssueReport } from '../../../core/dialogs/issue-report.dialog';
import type { ConfirmData } from '../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { isCodeDownloadFailure } from '../../../shared/lib/util/code-download-failure';
import { MenuWait } from './menu-wait';

/** What Play is on when it runs past `BALANCE.mainMenuPlay.limitMs`: named in the report. */
type PlayStep = 'dex' | 'recovery' | 'save-read' | 'scene';

/** Is the save, account and session the reads came from still the one here? */
type SaveWatch = () => boolean;

/** How one pass of Play ended. A pass only reads: `changeScene` acts on this. */
type PlayOutcome =
    /** The menu is gone, or a question about the save took over. */
    | { readonly kind: 'stop' }
    /** Go to this scene, while `owned` still holds. */
    | { readonly kind: 'enter'; readonly scene: string; readonly owned: () => boolean }
    /** No answer about the cloud save, and no game here to play instead: ask. `late` is the wait, if it still runs. */
    | { readonly kind: 'offline'; readonly local: 'new' | 'unreadable'; readonly late: Promise<PlaySaveState> | null }
    /** The tutorial skip could not be settled: say so. */
    | { readonly kind: 'unrecovered'; readonly unchanged: SaveWatch }
    /** The save, account or session moved under the reads. */
    | { readonly kind: 'moved' }
    /** Something did not load, or threw. Reported already. `download`: a code file (`isCodeDownloadFailure`). */
    | { readonly kind: 'failed'; readonly download: boolean }
    /** The player picked Try again. */
    | { readonly kind: 'again' }
    /** …after a code file failed to download, which only a reload fetches again. */
    | { readonly kind: 'reload' };

/** This device's save: a game to play, none yet, or one that could not be read. */
type LocalSave = 'played' | 'new' | { readonly unreadable: unknown };

const STOP: PlayOutcome = { kind: 'stop' };
const MOVED: PlayOutcome = { kind: 'moved' };
const FAILED: PlayOutcome = { kind: 'failed', download: false };
const DOWNLOAD_FAILED: PlayOutcome = { kind: 'failed', download: true };
const AGAIN: PlayOutcome = { kind: 'again' };
const RELOAD: PlayOutcome = { kind: 'reload' };

export class MainMenuScene extends BaseScene {
    private readonly menuController = inject(MenuControllerService);
    private readonly trans = inject(TranslationService);
    private readonly assetService = inject(AssetService);
    private readonly saveService = inject(SaveService);
    private readonly dialogService = inject(DialogService);
    private readonly devTools = inject(DebugToolsService);
    private readonly music = inject(MusicService);
    private readonly storyState = inject(StoryStateService);
    private readonly homeArrival = inject(HomeArrivalService);
    private readonly graphicsNotice = inject(GraphicsNoticeService);
    private readonly gifts = inject(GiftService);
    private readonly uiSfx = inject(UiSfxService);
    /** Whether this build has api-time behind it (the community build has none). */
    private readonly online = inject(ONLINE_FEATURES);

    private readonly skipRecovery = inject(TutorialSkipService);
    private readonly recoveryDb = inject(DatabaseService);
    private readonly recoveryAuth = inject(PmdAuthService);
    private readonly recoveryInjector = inject(Injector);
    /** The cloud save Play waits for on a signed-in device (`readyForPlay`). */
    private readonly cloudSave = inject(SyncService);
    /** Try again's way past a code file that failed to download. Only ever on that press. */
    private readonly reloadPage = inject(PAGE_RELOAD);
    private releaseRecoveryFailure?: () => void;
    private playAttempt?: object;
    /** Settings is waiting for the dex: gives that press up. */
    private dropSettingsWait?: () => void;

    constructor() {
        super(Scenes.MainMenu);
    }

    override onInit() {}

    override onPreload() {
        // Normally already in the texture cache: the preloader picks the
        // painting and loads it while the loading bar is up (doc 40 §1), so
        // the menu's first paint is not a cold CDN fetch. The fetch stays
        // here for a return to the menu: the painting is released once the
        // game is entered (front-door-textures.ts), and comes back as the
        // same one this session picked, under the scene curtain.
        if (this.textures.exists(MENU_BACKGROUND_KEY)) return;
        this.load.image(
            MENU_BACKGROUND_KEY,
            this.assetService.getAssetUrl(frontDoorSource(this.textures, MENU_BACKGROUND_KEY) ?? pickMenuBackground()),
        );
    }

    override onCreate() {
        const mainMenuOptions: MenuOption[] = [
            {
                label: this.trans.instant('common_play'),
                description: this.trans.instant('title.menu.play_hint'),
                action: () => {
                    this.playSfx('menuClick');
                    this.changeScene().catch(this.crashReports.reportRejection('main-menu/play'));
                },
            },
            {
                label: this.trans.instant('title.menu.wiki'),
                description: this.trans.instant('title.menu.wiki_hint'),
                action: () => {
                    window.location.assign('/wiki');
                },
            },
            {
                label: this.trans.instant('common_settings'),
                // Settings opens on the account (owner, 2026-11-28): the player
                // card, signing in and out, and the linked accounts. The menu's
                // own Account row went then.
                description: this.trans.instant('title.menu.settings_hint'),
                action: () => {
                    this.playSfx('menuClick');
                    this.openSettings().catch(this.crashReports.reportRejection('main-menu/settings'));
                },
            },
        ];
        // Report a bug (#6342): the one report dialog, for a guest too. Only
        // where api-time is: the community build has nowhere to send it.
        if (this.online) {
            mainMenuOptions.push({
                label: this.trans.instant('bugReport.menu.label'),
                description: this.trans.instant('bugReport.menu.hint'),
                action: () => {
                    this.playSfx('menuClick');
                    openIssueReport(this.dialogService);
                },
            });
        }
        // Dev tools (owner 2026-11-14): the touch and pad way to the hub from
        // here (F3 is the keyboard's), behind the developer gate. Read once,
        // at the menu's build: a production admin whose grant lands after it
        // uses F3, or the Tab menu's row once in town.
        if (this.devTools.canUseDevTools()) {
            mainMenuOptions.push({
                label: this.trans.instant('devTools.open'),
                description: this.trans.instant('devTools.openHint'),
                action: () => {
                    this.playSfx('menuClick');
                    this.devTools.openHub();
                },
            });
        }
        // Keyboard + gamepad navigation is now driven by the ngx-ui
        // <lib-game-menu> component via LibGamepadService, so we no longer
        // need to wire up the Phaser-bound InputManagerService here.
        this.menuController.openMenu(mainMenuOptions);

        const bg = this.add.image(
            this.cameras.main.centerX,
            this.cameras.main.centerY,
            MENU_BACKGROUND_KEY,
        );
        const scaleX = this.cameras.main.width / bg.width;
        const scaleY = this.cameras.main.height / bg.height;
        bg.setScale(Math.max(scaleX, scaleY));

        // The theme goes through MusicService so it follows the master/music
        // sliders like every other BGM (it used to bypass the mixer at a
        // hardcoded whisper); autoplay-blocked playback parks until the
        // first user gesture inside the service.
        //
        // Reached from the title screen, audio is already unlocked (doc 40
        // §2) and the title loop is 400ms into its own fade-out, so these
        // two cross rather than stack.
        this.music.play(MENU_BGM, { fadeInMs: BALANCE.titleSequence.fadeMs });

        // First visit in this browser: the graphics acceleration notice
        // (stronger wording when the renderer looks CPU-drawn).
        this.graphicsNotice.showOnce(phaserRendererInfo(this.game.renderer));

        // A pending gift or message, signed in: one mailbox read a session,
        // and a prompt over the menu when something waits (app-gift-prompt).
        // A gift can be a Pokémon, which the prompt builds from the dex.
        this.afterDex('main-menu/gifts', () => this.gifts.promptOnMenu());
    }

    /**
     * Run `action` once the Pokémon dex is in: at once when it is, which is
     * the usual case (PMD-04: a chunk off the boot path that the preloader
     * started fetching while the title was up, `warmPmdDex`). For what the
     * player did not press: it waits and fails without a word. A late one is
     * skipped when the menu has gone meanwhile; a failed fetch is reported.
     */
    private afterDex(where: string, action: () => void): void {
        if (this.dexLoaded()) {
            action();
            return;
        }
        const visit = this.debugLifecycleVisit;
        this.loadDex().then(
            () => {
                if (this.debugLifecycleVisit === visit && this.scene.isActive()) action();
            },
            (error: unknown) => this.crashReports.reportRejection(where)(error),
        );
    }

    /** The dex, behind methods so a spec can hold or fail its fetch (Node has it at once). */
    private dexLoaded(): boolean { return isPmdDexLoaded(); }
    private loadDex(): Promise<void> { return loadPmdDex(); }

    /**
     * The Settings row, which needs the dex too: the account tab's player
     * card shows the leader's portrait. The press is answered while the dex
     * is on its way (the waiting line) and when it does not come (Try again,
     * which reloads the page when the dex's file failed to download, as Play's).
     *
     * One row waits at a time, since there is one line: pressed while Play
     * is waiting it starts nothing, and Play pressed meanwhile replaces it.
     */
    private async openSettings(): Promise<void> {
        if (this.dexLoaded()) {
            this.dialogService.open(SettingsDialogComponent);
            return;
        }
        if (this.playAttempt || this.dropSettingsWait) return;
        const visit = this.debugLifecycleVisit, events = this.events, wait = this.menuWait();
        const end = () => {
            events.off('shutdown', end); events.off('destroy', end);
            if (this.dropSettingsWait === end) this.dropSettingsWait = undefined;
            wait.end();
        };
        this.dropSettingsWait = end;
        events.once('shutdown', end); events.once('destroy', end);
        const live = () => this.dropSettingsWait === end && this.debugLifecycleVisit === visit && this.scene.isActive();
        try {
            while (live()) {
                wait.begin();
                let loaded = true, download = false;
                try { await this.loadDex(); } catch (error) {
                    this.crashReports.reportRejection('main-menu/settings')(error);
                    loaded = false;
                    download = isCodeDownloadFailure(error);
                }
                if (!live()) return;
                wait.end();
                if (loaded) {
                    this.dialogService.open(SettingsDialogComponent);
                    return;
                }
                if (!(await this.askOnMenu(this.tryAgainQuestion('title.play.settingsFailedTitle', 'title.play.settingsFailedBody')))) return;
                if (download && live()) {
                    this.reloadPage();
                    return;
                }
            }
        } finally { end(); }
    }

    // shutdown is not guaranteed. onDestroy isnt either
    override onShutdown(): void {
        this.sound.stopAll();
    }

    override onDestroy(): void {}

    /** A UI blip, through the one guard (never throws, loads a missing key late). */
    private playSfx(key: string): void {
        this.uiSfx.play(key, { volume: UI_SFX_VOLUME.menuNav }, this);
    }

    /** The waiting line for one press of a row (`MenuWait`). */
    private menuWait(): MenuWait {
        return new MenuWait(
            text => this.menuController.setBusy(text),
            () => String(this.trans.instant('title.play.loading')),
            BALANCE.mainMenuPlay.waitLineDelayMs,
        );
    }

    /**
     * Play. Every press is answered (report #7220, "i put the button and
     * nothing happen"): the game opens, or a line says it is on its way, or
     * a question says it did not open. Only leaving the menu ends it quietly.
     *
     * `playPass` reads the save and says where to go; this acts on it.
     *
     * - The save, account or session moved under the reads (a cloud restore
     *   landing late): nothing is routed from them. Play starts again from
     *   the top, cloud-save wait included, `restarts` times at most.
     * - A fetch or a read failed, the handoff was refused, or the restarts
     *   ran out: Try again (the same Play, from the top) or Close. After a
     *   code file that failed to download, Try again reloads the page
     *   instead: the browser would not ask for the file again. Nothing
     *   reloads without that press.
     * - Slow (`boundedPass`): the same question, with the work going on.
     */
    private async changeScene(): Promise<void> {
        if (this.playAttempt) return;
        this.releaseRecoveryFailure?.();
        this.dropSettingsWait?.();
        const attempt = {}, visit = this.debugLifecycleVisit, events = this.events, wait = this.menuWait();
        this.playAttempt = attempt;
        let leave!: (outcome: PlayOutcome) => void;
        const left = new Promise<PlayOutcome>(resolve => { leave = resolve; });
        const end = () => {
            events.off('shutdown', end); events.off('destroy', end);
            if (this.playAttempt === attempt) this.playAttempt = undefined;
            wait.end();
            leave(STOP);
        };
        events.once('shutdown', end); events.once('destroy', end);
        const live = () => this.playAttempt === attempt && this.debugLifecycleVisit === visit && this.scene.isActive();
        try {
            let from: 'top' | 'save' = 'top', restarts = 0, pass = 0;
            while (live()) {
                wait.begin();
                const mine = ++pass;
                let outcome = await this.boundedPass(from, () => live() && mine === pass, wait, left);
                from = 'top';
                if (outcome.kind === 'enter') outcome = this.enter(outcome.scene, outcome.owned);
                if (outcome.kind === 'moved') {
                    if (++restarts <= BALANCE.mainMenuPlay.restarts) continue;
                    outcome = FAILED;
                }
                wait.end();
                if (!live()) return;
                if (outcome.kind === 'offline') {
                    const answer = outcome.local === 'unreadable'
                        ? await this.askSaveUnreadable(outcome.late)
                        : await this.askPlayOffline(outcome.late);
                    if (answer === 'stop' || !live()) return;
                    if (answer === 'reload') {
                        this.reloadPage();
                        return;
                    }
                    if (answer === 'route') from = 'save';
                    else restarts = 0;
                    continue;
                }
                if (outcome.kind === 'failed') {
                    if (!(await this.askOnMenu(this.playFailedQuestion())) || !live()) return;
                    outcome = outcome.download ? RELOAD : AGAIN;
                }
                if (outcome.kind === 'reload') this.reloadPage();
                if (outcome.kind === 'unrecovered') this.showRecoveryFailed(outcome.unchanged);
                if (outcome.kind !== 'again') return;
                restarts = 0;
            }
        } finally { end(); }
    }

    /**
     * One pass, under the time limit. The clock starts at the first step
     * after the cloud-save wait (which has its own, `SAVE_SYNC.playWaitMs`)
     * and no pass holds a question, so a player reading one is not on it.
     *
     * Past the limit the player is asked, and the pass goes on behind the
     * question: if it gets somewhere first, the question is taken down and
     * Play goes on from there. One that then fails leaves the question up.
     */
    private async boundedPass(
        from: 'top' | 'save',
        live: () => boolean,
        wait: MenuWait,
        left: Promise<PlayOutcome>,
    ): Promise<PlayOutcome> {
        const { limitMs } = BALANCE.mainMenuPlay;
        let at: PlayStep | undefined, timer: ReturnType<typeof setTimeout> | undefined;
        let expire!: (slow: 'slow') => void;
        const slow = new Promise<'slow'>(resolve => { expire = resolve; });
        const work = this.playPass(from, live, wait, step => {
            at = step;
            timer ??= setTimeout(() => expire('slow'), limitMs);
        });
        const first = await Promise.race([work, slow, left]);
        clearTimeout(timer);
        if (first !== 'slow') return first;
        this.crashReports.captureDegradation('main-menu/play-slow', `Play still waiting after ${limitMs / 1000} s: ${at}`, { 'play.step': String(at) });
        wait.end();
        let again = AGAIN;
        const late = work.then(outcome => {
            if (outcome.kind !== 'failed') return outcome;
            if (outcome.download) again = RELOAD;
            return null;
        });
        const pick = await this.askOnMenu(this.playFailedQuestion(), late);
        if (typeof pick !== 'boolean') return pick;
        return pick ? again : STOP;
    }

    /**
     * Read where Play goes. It opens nothing and routes nothing itself, so a
     * pass the player gave up on ends unseen at its next step. Never rejects.
     */
    private async playPass(
        from: 'top' | 'save',
        live: () => boolean,
        wait: MenuWait,
        onStep: (step: PlayStep) => void,
    ): Promise<PlayOutcome> {
        let unchanged: SaveWatch = () => true;
        const owned = () => live() && unchanged();
        /** What a pass that no longer owns the save, or that broke, ends as. */
        const cut = () => (live() ? MOVED : STOP);
        const fail = (where: string, error: unknown) => {
            this.crashReports.reportRejection(where)(error);
            if (!owned()) return cut();
            return isCodeDownloadFailure(error) ? DOWNLOAD_FAILED : FAILED;
        };
        try {
            // A signed-in device routes from its account's save, never from
            // the empty one a second device starts with (Discord #feedback,
            // 2026-12-04: the quiz instead of the player's save).
            if (from === 'top') {
                const { state, late } = await this.waitForCloudSave(wait);
                if (!live() || state === 'asking') return STOP;
                if (state === 'unanswered') {
                    onStep('save-read');
                    const local = await this.readLocalSave();
                    if (!live()) return STOP;
                    // The server did answer: the read is all that failed.
                    if (typeof local === 'object' && this.cloudSave.serverAnswered()) return fail('main-menu/play-save', local.unreadable);
                    if (local !== 'played') return { kind: 'offline', local: local === 'new' ? 'new' : 'unreadable', late };
                }
            }
            // Read after the wait: the restore it waited on is a new save,
            // and it is the one this Play routes from.
            unchanged = this.watchSave();
            // Every scene Play leads to reads the Pokémon dex (PMD-04: a chunk
            // the preloader started fetching while the title was up).
            if (!this.dexLoaded()) {
                onStep('dex');
                try { await this.loadDex(); } catch (error) { return fail('main-menu/play-dex', error); }
                if (!owned()) return cut();
            }
            onStep('recovery');
            let recovered = false;
            try { recovered = await this.skipRecovery.recoverPending(); } catch { /* Retry through Play. */ }
            if (!owned()) return cut();
            if (!recovered) return { kind: 'unrecovered', unchanged };
            onStep('save-read');
            // Quiz is skipped whenever quizCompletedAt exists (doc 09 §4)
            let quizDone = await this.saveService.isQuizCompleted();
            if (!owned()) return cut();
            // …but not while the quiz still owes the starter or the Partner:
            // a reload on the reveal or the partner pick, or a save already
            // left in the square without a Partner by one, goes back to the
            // quiz scene, which resumes there (`onboarding-owed.ts`).
            if (quizDone && (await this.saveService.onboardingOwed()) !== null) quizDone = false;
            if (!owned()) return cut();
            const owesIntro = quizDone ? (await beachOwed(this.storyState, this.saveService)) !== null : false;
            if (!owned()) return cut();
            const atHome = !owesIntro && quizDone ? await this.homeArrival.coldStartAtHome() : false;
            if (!owned()) return cut();
            // Every scene Play leads to is in the world chunk, which the
            // preloader started fetching while the title was up
            // (`warmWorldScenes`): normally in by now. A failed fetch is
            // reported like the dex's, and Try again reloads the page for it.
            onStep('scene');
            let scene: string;
            try {
                if (!quizDone) {
                    scene = await this.ensureScene(Scenes.PersonalityQuiz);
                } else if (owesIntro) {
                    // Quiz done, the beach not: a first run that closed the tab on
                    // the beach (the cold open or the plea), or a save from the old
                    // order that met the plea in the square, goes back to the beach,
                    // not past it.
                    scene = await this.ensureScene(Scenes.BeachIntro);
                } else if (atHome) {
                    scene = await this.ensureCampScene();
                } else {
                    scene = await this.ensureScene(Scenes.HubWorld);
                }
            } catch (error) { return fail('main-menu/play-scene', error); }
            return { kind: 'enter', scene, owned };
        } catch (error) {
            return fail('main-menu/play', error);
        }
    }

    /** Hand the menu over to `scene`: `stop` once the handoff is made. */
    private enter(scene: string, owned: () => boolean): PlayOutcome {
        if (!owned()) return MOVED;
        // Something else is already taking the player off the menu.
        if (this.handingOff) return STOP;
        try {
            const started = this.transitionToKey(scene, scene === Scenes.HubWorld ? { from: 'plaza' } : {});
            // Refused, and reported there: the player is still on the menu.
            return started === false ? FAILED : STOP;
        } catch (error) {
            this.crashReports.reportRejection('main-menu/play')(error);
            return FAILED;
        }
    }

    /** Whether the save, the account and the session are still the ones of this moment. */
    private watchSave(): SaveWatch {
        const generation = this.recoveryDb.saveGeneration, account = this.recoveryAuth.accountVersion;
        const signedIn = this.recoveryAuth.isSignedIn();
        return () => generation === this.recoveryDb.saveGeneration && account === this.recoveryAuth.accountVersion &&
            signedIn === this.recoveryAuth.isSignedIn();
    }

    /** The tutorial skip could not be settled. The next Play closes this and tries again. */
    private showRecoveryFailed(unchanged: SaveWatch): void {
        const visit = this.debugLifecycleVisit, events = this.events;
        const notice = this.dialogService.open(StoryTextDialogComponent, {
            data: { lines: [String(this.trans.instant('story.tutorial.skip.recoveryFailed'))] },
            restoreFocus: false,
        });
        const lifetime: { watcher?: EffectRef } = {};
        const close = () => { lifetime.watcher?.destroy(); notice.close(); };
        this.releaseRecoveryFailure = close;
        events.once('shutdown', close); events.once('destroy', close);
        // The error outlives the Play attempt, but never its menu/account/save.
        lifetime.watcher = effect(() => {
            if (this.debugLifecycleVisit !== visit || !this.scene.isActive() || !unchanged()) close();
        }, { injector: this.recoveryInjector, manualCleanup: true });
        notice.closed.subscribe(() => {
            lifetime.watcher?.destroy();
            events.off('shutdown', close); events.off('destroy', close);
            if (this.releaseRecoveryFailure === close) this.releaseRecoveryFailure = undefined;
        });
    }

    /**
     * Play's wait for the cloud save, before anything reads the local one.
     *
     * - `guest`, or `ready` (the session's reconcile has had the server's
     *   answer, a restore included): Play routes from the save as it now
     *   reads.
     * - `asking`: a question about the save went up (restore or keep, another
     *   account's save). The prompt is on screen; Play is pressed again after
     *   the answer.
     * - `unanswered`: no answer from the server, or none within
     *   `SAVE_SYNC.playWaitMs` (then `late` is the wait, which goes on). A
     *   device with a game of its own plays it, as before; nothing pushes it
     *   until a reconcile answers. A device with a new save is asked
     *   (`askPlayOffline`), because routing it starts the quiz. One whose
     *   save cannot be read is told so (`askSaveUnreadable`), unless the
     *   server did answer and only the read failed (`serverAnswered`): that
     *   Play did not open, like any other failed read.
     *
     * "Loading your save…" shows, with a spinner, only while there is
     * something to wait for (`playMayWait`), so a guest's Play does not
     * flash it.
     */
    private async waitForCloudSave(wait: MenuWait): Promise<{ state: PlaySaveState; late: Promise<PlaySaveState> | null }> {
        const gate = this.cloudSave.readyForPlay().catch((): PlaySaveState => 'unanswered');
        if (this.cloudSave.playMayWait()) wait.say(String(this.trans.instant('title.save.loading')));
        let timer: ReturnType<typeof setTimeout> | undefined;
        const timedOut = new Promise<'timeout'>(resolve => {
            timer = setTimeout(() => resolve('timeout'), SAVE_SYNC.playWaitMs);
        });
        const state = await Promise.race([gate, timedOut]);
        clearTimeout(timer);
        wait.say(null);
        return state === 'timeout' ? { state: 'unanswered', late: gate } : { state, late: null };
    }

    private async readLocalSave(): Promise<LocalSave> {
        try {
            return (await this.saveService.isFreshInstall()) ? 'new' : 'played';
        } catch (error) {
            return { unreadable: error };
        }
    }

    /**
     * The server has not answered, and this device's save is a new one:
     * say so, and offer Play offline (a new game here, which stays this
     * device's and is never pushed over a cloud save: `freshOverMature`) or
     * Try again. A wait that was cut short (`late`) still runs: if it ends
     * with an answer while the question is up, the question is taken down
     * and Play goes on from the save as it then reads.
     */
    private async askPlayOffline(late: Promise<PlaySaveState> | null): Promise<'route' | 'stop' | 'retry'> {
        const pick = await this.askWithoutServer('title.save.offlineTitle', 'title.save.offlineBody', 'title.save.playOffline', late);
        if (pick === 'asking') return 'stop';
        return pick === false ? 'retry' : 'route';
    }

    /**
     * The server has not answered, and this device's save could not be read
     * either (owner's words, 2027-01-01): Reload or Try again. No Play
     * offline, which would start a new game over a save that may still be
     * there. An answer landing meanwhile goes on as in `askPlayOffline`.
     */
    private async askSaveUnreadable(late: Promise<PlaySaveState> | null): Promise<'reload' | 'route' | 'stop' | 'retry'> {
        const pick = await this.askWithoutServer('title.save.unreadableTitle', 'title.save.unreadableBody', 'title.save.reload', late);
        if (pick === 'asking') return 'stop';
        if (pick === true) return 'reload';
        return pick === false ? 'retry' : 'route';
    }

    /** A question with Try again as its second answer, up until it is answered or the server is heard from. */
    private askWithoutServer(title: string, body: string, confirm: string, late: Promise<PlaySaveState> | null): Promise<boolean | PlaySaveState> {
        const t = (key: string) => String(this.trans.instant(key));
        return this.askOnMenu({
            title: t(title),
            body: t(body),
            confirmLabel: t(confirm),
            cancelLabel: t('title.save.tryAgain'),
        // `unanswered`: the cut-short wait gave up too, and the question stands.
        }, late?.then(state => (state === 'unanswered' ? null : state)));
    }

    private playFailedQuestion(): ConfirmData {
        return this.tryAgainQuestion('title.play.failedTitle', 'title.play.failedBody');
    }

    /** Something did not open: Try again (true) or Close. */
    private tryAgainQuestion(title: string, body: string): ConfirmData {
        const t = (key: string) => String(this.trans.instant(key));
        return { title: t(title), body: t(body), confirmLabel: t('title.save.tryAgain'), cancelLabel: t('title.play.close') };
    }

    /**
     * A yes/no over the menu, taken down (as No) when the menu goes. If
     * `late` settles with a value first, the question is taken down and that
     * is the answer; with null, the question stands.
     */
    private async askOnMenu<T extends object | string = never>(data: ConfirmData, late?: Promise<T | null>): Promise<boolean | T> {
        const { ref, answer } = this.dialogService.ask(data);
        const events = this.events, leave = () => ref.close();
        events.once('shutdown', leave); events.once('destroy', leave);
        try {
            const first = await (late ? Promise.race([answer, late]) : answer);
            if (first === null) return await answer;
            if (typeof first !== 'boolean') ref.close();
            return first;
        } finally {
            events.off('shutdown', leave); events.off('destroy', leave);
        }
    }
}
