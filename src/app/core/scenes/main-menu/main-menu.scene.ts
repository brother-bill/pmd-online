import { HOME_ARRIVAL_BEAT } from '../../../shared/lib/story/home-arrival';
import { HomeArrivalService } from '../../services/home/home-arrival.service';
import { PlotScene } from '../plot/plot.scene';
import { UserService } from '../../services/user/user.service';
import { inject } from '@angular/core';
import { BaseScene } from '../index';
import { MenuControllerService } from '../../services/menu/menu-controller.service';
import { HubWorldScene } from '../index';
import { PersonalityQuizScene } from '../index';
import { BeachIntroScene } from '../beach-intro/beach-intro.scene';
import { introOwed } from '../beach-intro/intro-owed';
import { StoryStateService } from '../../services/story/story-state.service';
import { Scenes } from '../../../shared/enums/scenes';
import { TranslationService } from '@singularity/ngx-utils';
import type { MenuOption } from '../../../shared/components/menu/menu-option.model';
import { AssetService } from '../../services/asset.service';
import { SaveService } from '../../services/save/save.service';
import { DialogService } from '../../services/dialog/dialog.service';
import { SignInDialogComponent } from '../../../shared/components/dialog/sign-in-dialog/sign-in-dialog.component';
import { AudioSettingsDialogComponent } from '../../../shared/components/dialog/audio-settings-dialog/audio-settings-dialog.component';
import { MusicService } from '../../services/music/music.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { MENU_BGM } from '../../../shared/config/music-registry';
import {
    MENU_BACKGROUND_KEY,
    pickMenuBackground,
} from '../../../shared/config/title-registry';

export class MainMenuScene extends BaseScene {
    private readonly menuController = inject(MenuControllerService);
    private readonly userService = inject(UserService);
    private readonly trans = inject(TranslationService);
    private readonly assetService = inject(AssetService);
    private readonly saveService = inject(SaveService);
    private readonly dialogService = inject(DialogService);
    private readonly music = inject(MusicService);
    private readonly storyState = inject(StoryStateService);
    private readonly homeArrival = inject(HomeArrivalService);

    constructor() {
        super(Scenes.MainMenu);
    }

    override onInit() {}

    override onPreload() {
        // Normally already in the texture cache: the preloader picks the
        // painting and loads it while the loading bar is up (doc 40 §1), so
        // the menu's first paint is not a cold CDN fetch. The fetch stays
        // here for the one path that skips the preloader's step — a scene
        // restart after the texture was evicted.
        if (this.textures.exists(MENU_BACKGROUND_KEY)) return;
        this.load.image(
            MENU_BACKGROUND_KEY,
            this.assetService.getAssetUrl(pickMenuBackground()),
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
                    'Volume, interface size, motion, daylight, chat, your Twitch link, and the controls to view or remap.',
                action: () => {
                    this.playSfx('menuClick');
                    this.dialogService.open(AudioSettingsDialogComponent);
                },
            },
        ];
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
        // Quiz is skipped whenever quizCompletedAt exists (doc 09 §4)
        const quizDone = await this.saveService.isQuizCompleted();
        let nextSceneKey: string;
        let arrival: { from: string } | undefined;
        if (!quizDone && !this.userService.hasPokemon()) {
            nextSceneKey = await this.addInjectableSceneIfNotExists(
                Scenes.PersonalityQuiz,
                PersonalityQuizScene,
            );
        } else if (await introOwed(this.storyState)) {
            // Quiz done, cold open not: a first run that closed the tab on
            // the beach goes back to the beach, not past it.
            nextSceneKey = await this.addInjectableSceneIfNotExists(
                Scenes.BeachIntro,
                BeachIntroScene,
            );
        } else if (await this.storyState.hasBeat(HOME_ARRIVAL_BEAT)) {
            if (await this.homeArrival.startAtHome()) {
                nextSceneKey = await this.addInjectableSceneIfNotExists(Scenes.Plot, PlotScene);
            } else {
                nextSceneKey = await this.addInjectableSceneIfNotExists(Scenes.HubWorld, HubWorldScene);
                arrival = { from: 'plaza' };
            }
        } else {
            nextSceneKey = await this.addInjectableSceneIfNotExists(Scenes.HubWorld, HubWorldScene);
        }

        if (arrival) this.transitionToKey(nextSceneKey, arrival);
        else this.transitionToKey(nextSceneKey);
    }
}
