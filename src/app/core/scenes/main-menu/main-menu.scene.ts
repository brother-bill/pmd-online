import { TutorialSkipService } from '../../../features/story/services/tutorial-skip.service';
import { DatabaseService } from '../../services/database/database.service';
import { PmdAuthService } from '../../services/auth/pmd-auth.service';
import { StoryTextDialogComponent } from '../../../features/story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { PlotScene } from '../../../features/home/scenes/plot.scene';
import { HomeArrivalService } from '../../../features/home/services/home-arrival.service';
import { UserService } from '../../services/user/user.service';
import { effect, inject, Injector } from '@angular/core';
import type { EffectRef } from '@angular/core';
import { BaseScene } from '../index';
import { MenuControllerService } from '../../services/menu/menu-controller.service';
import { HubWorldScene } from '../index';
import { PersonalityQuizScene } from '../index';
import { BeachIntroScene } from '../../../features/story/scenes/beach-intro/beach-intro.scene';
import { beachOwed } from '../../../features/story/scenes/beach-intro/intro-owed';
import { StoryStateService } from '../../../features/story/services/story-state.service';
import { Scenes } from '../../../shared/enums/scenes';
import { TranslationService } from '@singularity/ngx-utils';
import type { MenuOption } from '../../../shared/components/menu/menu-option.model';
import { AssetService } from '../../services/asset.service';
import { SaveService } from '../../services/save/save.service';
import { DialogService } from '../../services/dialog/dialog.service';
import { SignInDialogComponent } from '../../../shared/components/dialog/sign-in-dialog/sign-in-dialog.component';
import { DebugToolsService } from '../../../features/dev-tools/services/debug-tools.service';
import { AudioSettingsDialogComponent } from '../../../shared/components/dialog/audio-settings-dialog/audio-settings-dialog.component';
import { MusicService } from '../../services/music/music.service';
import { GraphicsNoticeService } from '../../services/graphics-notice/graphics-notice.service';
import { GiftService } from '../../services/grant/gift.service';
import { phaserRendererInfo } from '../../../shared/lib/rendering/software-renderer';
import { BALANCE } from '../../../shared/config/balance.config';
import { MENU_BGM } from '../../../shared/config/music-registry';
import {
    MENU_BACKGROUND_KEY,
    pickMenuBackground,
} from '../../../shared/config/title-registry';
import { frontDoorSource } from '../../boot/front-door-textures';

export class MainMenuScene extends BaseScene {
    private readonly menuController = inject(MenuControllerService);
    private readonly userService = inject(UserService);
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
                description: 'Start your adventure.',
                action: () => {
                    this.playSfx('menuClick');
                    this.changeScene();
                },
            },
            {
                label: 'Player Wiki',
                description: 'Read the game guide, battle rules, and credits (English).',
                action: () => {
                    window.location.assign('/wiki');
                },
            },
            {
                label: 'Account',
                description: 'Sign in with Google to back up your team and enable rescues.',
                action: () => {
                    this.playSfx('menuClick');
                    this.dialogService.open(SignInDialogComponent);
                },
            },
            {
                label: this.trans.instant('common_settings'),
                description:
                    'Volume, interface size, motion, daylight, chat, your Twitch and Minecraft links, and the controls to view or remap.',
                action: () => {
                    this.playSfx('menuClick');
                    this.dialogService.open(AudioSettingsDialogComponent);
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
        this.gifts.promptOnMenu();
    }

    // shutdown is not guaranteed. onDestroy isnt either
    override onShutdown(): void {
        this.sound.stopAll();
    }

    override onDestroy(): void {}

    /** Play a UI sound only when its load actually succeeded. */
    private playSfx(key: string): void {
        if (this.cache.audio.exists(key)) {
            this.sound.play(key, { volume: 0.33 });
        }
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
            const quizDone = await this.saveService.isQuizCompleted();
            if (!owned()) return;
            const owesIntro = quizDone || this.userService.hasPokemon() ? (await beachOwed(this.storyState, this.saveService)) !== null : false;
            if (!owned()) return;
            const atHome = !owesIntro && (quizDone || this.userService.hasPokemon()) ? await this.homeArrival.coldStartAtHome() : false;
            if (!owned()) return;
            let nextSceneKey: string;
            if (!quizDone && !this.userService.hasPokemon()) {
                nextSceneKey = await this.addInjectableSceneIfNotExists(
                    Scenes.PersonalityQuiz,
                    PersonalityQuizScene,
                );
            } else if (owesIntro) {
                // Quiz done, the beach not: a first run that closed the tab on
                // the beach (the cold open or the plea), or a save from the old
                // order that met the plea in the square, goes back to the beach,
                // not past it.
                nextSceneKey = await this.addInjectableSceneIfNotExists(
                    Scenes.BeachIntro,
                    BeachIntroScene,
                );
            } else if (atHome) {
                // District exits and party follow handoffs expect the square registered.
                await this.addInjectableSceneIfNotExists(Scenes.HubWorld, HubWorldScene);
                if (!owned()) return;
                nextSceneKey = await this.addInjectableSceneIfNotExists(Scenes.Plot, PlotScene);
            } else {
                nextSceneKey = await this.addInjectableSceneIfNotExists(Scenes.HubWorld, HubWorldScene);
            }

            if (!owned()) return;
            this.transitionToKey(nextSceneKey, nextSceneKey === Scenes.HubWorld ? { from: 'plaza' } : {});
        } finally {
            events.off('shutdown', retire); events.off('destroy', retire);
            if (this.playAttempt === attempt) this.playAttempt = undefined;
        }
    }
}
