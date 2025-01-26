import { UserService } from '@core/services/user/user.service';
import { inject } from '@angular/core';
import { BaseScene } from '@core/components/phaser-game/scenes/base-scene';
import { MenuControllerService } from '@core/services/input/input-manager/menu-controller.service';
import { takeUntil } from 'rxjs/operators';
import { HubWorldScene } from './hub-world-scene';
import { PersonalityQuizScene } from './personality-quiz-scene';
import { Scenes } from '@shared/enums/scenes';

export class MainMenuScene extends BaseScene {
    private readonly menuController = inject(MenuControllerService);
    private readonly userService = inject(UserService);

    constructor() {
        super(Scenes.MainMenu);
    }

    override onInit() {}

    override onPreload() {
        this.load.image(
            'menuBackground',
            'assets/background/main-menu-bg/2.jpg',
        );
        this.load.audio('menuTheme', 'assets/music/bg/002-TopMenuTheme.mp3');
    }

    override onCreate() {
        this.menuController.initialize(this, 3, 0.2);

        this.add.image(
            this.cameras.main.centerX,
            this.cameras.main.centerY,
            'menuBackground',
        );

        this.sound.play('menuTheme', {
            loop: true,
            volume: 0.05,
        });

        // Handle menu selection
        this.menuController
            .getSelectionEvents()
            .pipe(takeUntil(this.shutdown$))
            .subscribe(() => this.changeScene());
    }

    // shutdown is not guaranteed. onDestroy isnt either
    override onShutdown(): void {
        // Stop all sounds
        this.sound.stopAll();
    }

    override onDestroy(): void {}

    private changeScene(): void {
        const nextSceneKey = this.userService.hasPokemon()
            ? this.addInjectableSceneIfNotExists(Scenes.HubWorld, HubWorldScene)
            : this.addInjectableSceneIfNotExists(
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
