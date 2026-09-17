import { UserService } from '../../services/user/user.service';
import { inject } from '@angular/core';
import { BaseScene } from '../index';
import { MenuControllerService } from '../../services/menu/menu-controller.service';
import { HubWorldScene } from '../index';
import { PersonalityQuizScene } from '../index';
import { Scenes } from '../../../shared/enums/scenes';
import { TranslationService } from '@singularity/ngx-utils';
import type { MenuOption } from '../../../shared/components/menu/menu-option.model';
import { AssetService } from '../../services/asset.service';
import { SaveService } from '../../services/save/save.service';
import { DialogService } from '../../services/dialog/dialog.service';
import { SignInDialogComponent } from '../../../shared/components/dialog/sign-in-dialog/sign-in-dialog.component';
import { AudioSettingsDialogComponent } from '../../../shared/components/dialog/audio-settings-dialog/audio-settings-dialog.component';
import { MusicService } from '../../services/music/music.service';
import { MENU_BGM } from '../../../shared/config/music-registry';

export class MainMenuScene extends BaseScene {
    private readonly menuController = inject(MenuControllerService);
    private readonly userService = inject(UserService);
    private readonly trans = inject(TranslationService);
    private readonly assetService = inject(AssetService);
    private readonly saveService = inject(SaveService);
    private readonly dialogService = inject(DialogService);
    private readonly music = inject(MusicService);

    constructor() {
        super(Scenes.MainMenu);
    }

    override onInit() {}

    override onPreload() {
        const num = Math.floor(Math.random() * 6) + 1;
        this.load.image(
            'menuBackground',
            this.assetService.getAssetUrl(`feature/main-menu/${num}.png`),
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
                description: 'Adjust audio, video, and control settings.',
                submenu: [
                    {
                        label: 'Audio',
                        description: 'Change volume, music, and sound effects.',
                        action: () => {
                            this.playSfx('menuClick');
                            this.dialogService.open(AudioSettingsDialogComponent);
                        },
                    },
                    {
                        label: 'Video',
                        description: 'Set resolution, brightness, etc.',
                        action: () => {
                            console.info('Video settings selected');
                        },
                    },
                    {
                        label: 'Controls',
                        description: 'Customize key bindings and gamepad layout.',
                        action: () => {
                            console.info('Control settings selected');
                        },
                    },
                    {
                        label: 'Back',
                        description: 'Return to the main menu.',
                        action: () => {
                            this.menuController.back();
                        },
                    },
                ],
            },
        ];
        // Keyboard + gamepad navigation is now driven by the ngx-ui
        // <lib-game-menu> component via LibGamepadService, so we no longer
        // need to wire up the Phaser-bound InputManagerService here.
        this.menuController.openMenu(mainMenuOptions);

        const bg = this.add.image(
            this.cameras.main.centerX,
            this.cameras.main.centerY,
            'menuBackground',
        );
        const scaleX = this.cameras.main.width / bg.width;
        const scaleY = this.cameras.main.height / bg.height;
        bg.setScale(Math.max(scaleX, scaleY));

        // The theme goes through MusicService so it follows the master/music
        // sliders like every other BGM (it used to bypass the mixer at a
        // hardcoded whisper); autoplay-blocked playback parks until the
        // first user gesture inside the service
        this.music.play(MENU_BGM, { fadeInMs: 400 });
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
        const nextSceneKey = quizDone || this.userService.hasPokemon()
            ? await this.addInjectableSceneIfNotExists(Scenes.HubWorld, HubWorldScene)
            : await this.addInjectableSceneIfNotExists(
                  Scenes.PersonalityQuiz,
                  PersonalityQuizScene,
              );

        this.transitionToKey(nextSceneKey);
    }
}
