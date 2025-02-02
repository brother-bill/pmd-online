import { UserService } from '@core/services/user/user.service';
import { inject } from '@angular/core';
import { BaseScene } from '@core/components/phaser-game/scenes/base-scene';
import { MenuControllerService } from '@core/services/input/menu/menu-controller.service';
import { takeUntil } from 'rxjs/operators';
import { HubWorldScene } from './hub-world-scene';
import { PersonalityQuizScene } from './personality-quiz-scene';
import { Scenes } from '@shared/enums/scenes';
import { TranslocoService } from '@jsverse/transloco';
import { MenuOption } from '@shared/components/menu/menu-option.model';

export class MainMenuScene extends BaseScene {
    private readonly menuController = inject(MenuControllerService);
    private readonly userService = inject(UserService);
    private readonly trans = inject(TranslocoService);

    constructor() {
        super(Scenes.MainMenu);
    }

    override onInit() {}

    override onPreload() {
        const num = Math.floor(Math.random() * 6) + 1;
        this.load.image(
            'menuBackground',
            `assets/feature/main-menu/${num}.png`,
        );

        this.load.audio(
            'menuTheme',
            'assets/feature/main-menu/002-TopMenuTheme.mp3',
        );
    }

    override onCreate() {
        const mainMenuOptions: MenuOption[] = [
            {
                label: this.trans.translate('common_play'),
                description: 'Start your adventure.',
                action: () => {
                    this.sound.play('menuClick', { volume: 0.1 });
                    this.changeScene();
                },
            },
            {
                label: this.trans.translate('common_settings'),
                description: 'Adjust audio, video, and control settings.',
                submenu: [
                    {
                        label: 'Audio',
                        description: 'Change volume, music, and sound effects.',
                        action: () => {
                            console.log('Audio settings selected');
                        },
                    },
                    {
                        label: 'Video',
                        description: 'Set resolution, brightness, etc.',
                        action: () => {
                            console.log('Video settings selected');
                        },
                    },
                    {
                        label: 'Controls',
                        description:
                            'Customize key bindings and gamepad layout.',
                        action: () => {
                            console.log('Control settings selected');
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
        this.menuController.initialize(this, mainMenuOptions.length, 0.2);
        this.menuController.openMenu(mainMenuOptions);

        const bg = this.add.image(
            this.cameras.main.centerX,
            this.cameras.main.centerY,
            'menuBackground',
        );
        const scaleX = this.cameras.main.width / bg.width;
        const scaleY = this.cameras.main.height / bg.height;
        bg.setScale(Math.max(scaleX, scaleY));

        this.sound.play('menuTheme', { loop: true, volume: 0.05 });
    }

    // shutdown is not guaranteed. onDestroy isnt either
    override onShutdown(): void {
        this.sound.stopAll();
    }

    override onDestroy(): void {}

    private async changeScene(): Promise<void> {
        const nextSceneKey = this.userService.hasPokemon()
            ? await this.addInjectableSceneIfNotExists(
                  Scenes.HubWorld,
                  HubWorldScene,
              )
            : await this.addInjectableSceneIfNotExists(
                  Scenes.PersonalityQuiz,
                  PersonalityQuizScene,
              );

        this.scene.transition({
            target: nextSceneKey,
            duration: 0,
            moveAbove: true,
            remove: false,
        });
    }
}
