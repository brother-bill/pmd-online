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
import { AudioSettingsDialogComponent } from '../../../features/settings/ui/dialog/audio-settings-dialog/audio-settings-dialog.component';
import { MusicService } from '../../../core/services/music/music.service';
import { GraphicsNoticeService } from '../../../core/services/graphics-notice/graphics-notice.service';
import { GiftService } from '../../../core/services/grant/gift.service';
import { phaserRendererInfo } from '../../../shared/lib/rendering/software-renderer';
import { BALANCE } from '../../../shared/config/balance.config';
import { MENU_BGM } from '../../../shared/config/music-registry';
import {
    MENU_BACKGROUND_KEY,
    pickMenuBackground,
} from '../../../shared/config/title-registry';
import { frontDoorSource } from '../../../core/boot/front-door-textures';
import { UiSfxService } from '../../../core/services/ui-sfx/ui-sfx.service';
import { UI_SFX_VOLUME } from '../../../shared/config/ui-sfx.config';
import { isPmdDexLoaded, loadPmdDex } from '../../../shared/lib/pokemon-data/pmd-generations';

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

    private readonly skipRecovery = inject(TutorialSkipService);
    private readonly recoveryDb = inject(DatabaseService);
    private readonly recoveryAuth = inject(PmdAuthService);
    private readonly recoveryInjector = inject(Injector);
    private releaseRecoveryFailure?: () => void;
    private playAttempt?: object;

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
                    this.changeScene();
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
                // own Account row went then, so three rows remain.
                description: this.trans.instant('title.menu.settings_hint'),
                action: () => {
                    this.playSfx('menuClick');
                    // The account tab's player card shows the leader's portrait.
                    this.afterDex('main-menu/settings', () => this.dialogService.open(AudioSettingsDialogComponent));
                },
            },
        ];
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
     * started fetching while the title was up, `warmPmdDex`). Every row that
     * leaves the front door for code that reads the dex goes through here.
     * A late one is skipped when the menu has gone meanwhile; a failed fetch
     * is reported, and the next press fetches again.
     */
    private afterDex(where: string, action: () => void): void {
        if (isPmdDexLoaded()) {
            action();
            return;
        }
        const visit = this.debugLifecycleVisit;
        loadPmdDex().then(
            () => {
                if (this.debugLifecycleVisit === visit && this.scene.isActive()) action();
            },
            (error: unknown) => this.crashReports.reportRejection(where)(error),
        );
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

    private async changeScene(): Promise<void> {
        if (this.playAttempt) return;
        this.releaseRecoveryFailure?.();
        const visit = this.debugLifecycleVisit;
        const attempt = {};
        this.playAttempt = attempt;
        const events = this.events;
        const generation = this.recoveryDb.saveGeneration, account = this.recoveryAuth.accountVersion;
        const signedIn = this.recoveryAuth.isSignedIn();
        let retired = false;
        const retire = () => { retired = true; if (this.playAttempt === attempt) this.playAttempt = undefined; };
        events.once('shutdown', retire); events.once('destroy', retire);
        const owned = () => !retired && this.playAttempt === attempt && this.debugLifecycleVisit === visit && this.scene.isActive() &&
            generation === this.recoveryDb.saveGeneration && account === this.recoveryAuth.accountVersion &&
            signedIn === this.recoveryAuth.isSignedIn();
        try {
            // Every scene Play leads to reads the Pokémon dex (PMD-04: a chunk
            // the preloader started fetching while the title was up).
            if (!isPmdDexLoaded()) {
                try { await loadPmdDex(); } catch (error) {
                    this.crashReports.reportRejection('main-menu/play-dex')(error);
                    return;
                }
                if (!owned()) return;
            }
            let recovered = false;
            try { recovered = await this.skipRecovery.recoverPending(); } catch { /* Retry through Play. */ }
            if (!owned()) return;
            if (!recovered) {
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
                    if (retired || this.debugLifecycleVisit !== visit || !this.scene.isActive() ||
                        generation !== this.recoveryDb.saveGeneration || account !== this.recoveryAuth.accountVersion ||
                        signedIn !== this.recoveryAuth.isSignedIn()) close();
                }, { injector: this.recoveryInjector, manualCleanup: true });
                notice.closed.subscribe(() => {
                    lifetime.watcher?.destroy();
                    events.off('shutdown', close); events.off('destroy', close);
                    if (this.releaseRecoveryFailure === close) this.releaseRecoveryFailure = undefined;
                });
                return;
            }
            // Quiz is skipped whenever quizCompletedAt exists (doc 09 §4)
            let quizDone = await this.saveService.isQuizCompleted();
            if (!owned()) return;
            // …but not while the quiz still owes the starter or the Partner:
            // a reload on the reveal or the partner pick, or a save already
            // left in the square without a Partner by one, goes back to the
            // quiz scene, which resumes there (`onboarding-owed.ts`).
            if (quizDone && (await this.saveService.onboardingOwed()) !== null) quizDone = false;
            if (!owned()) return;
            const owesIntro = quizDone ? (await beachOwed(this.storyState, this.saveService)) !== null : false;
            if (!owned()) return;
            const atHome = !owesIntro && quizDone ? await this.homeArrival.coldStartAtHome() : false;
            if (!owned()) return;
            let nextSceneKey: string;
            if (!quizDone) {
                nextSceneKey = await this.ensureScene(Scenes.PersonalityQuiz);
            } else if (owesIntro) {
                // Quiz done, the beach not: a first run that closed the tab on
                // the beach (the cold open or the plea), or a save from the old
                // order that met the plea in the square, goes back to the beach,
                // not past it.
                nextSceneKey = await this.ensureScene(Scenes.BeachIntro);
            } else if (atHome) {
                nextSceneKey = await this.ensureCampScene();
            } else {
                nextSceneKey = await this.ensureScene(Scenes.HubWorld);
            }

            if (!owned()) return;
            this.transitionToKey(nextSceneKey, nextSceneKey === Scenes.HubWorld ? { from: 'plaza' } : {});
        } finally {
            events.off('shutdown', retire); events.off('destroy', retire);
            if (this.playAttempt === attempt) this.playAttempt = undefined;
        }
    }
}
