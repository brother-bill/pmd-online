import { inject } from '@angular/core';
import { takeUntil } from 'rxjs/operators';
import { BaseScene } from '@core/components/phaser-game/scenes/base-scene';
import { MenuControllerService } from '@core/services/input/menu/menu-controller.service';
import { HubWorldScene } from './hub-world-scene';
import { Scenes } from '@shared/enums/scenes';

export class PersonalityQuizScene extends BaseScene {
    private readonly menuController = inject(MenuControllerService);

    constructor() {
        super(Scenes.PersonalityQuiz);
    }

    override onInit() {}

    override onPreload() {
        this.load.audio(
            'quizTheme',
            'assets/feature/personality-quiz/quiz-music.ogg',
        );
    }

    override onCreate() {
        this.sound.play('quizTheme', {
            loop: true,
            volume: 0.05,
        });
        // Setup menu
        this.menuController.initialize(this, 4, 0.2);

        // Handle menu selection
        // this.menuController
        //     .getSelectionEvents()
        //     .pipe(takeUntil(this.shutdown$))
        //     .subscribe(() => this.changeScene());
    }

    override onUpdate(time: number, delta: number): void {}

    override onShutdown(): void {
        this.sound.stopAll();
    }

    override onDestroy(): void {}

    private changeScene(): void {
        this.scene.transition({
            target: this.addInjectableSceneIfNotExists(
                Scenes.HubWorld,
                HubWorldScene,
            ),
            duration: 0,
            moveAbove: true,
            remove: false,
        });
    }
}
