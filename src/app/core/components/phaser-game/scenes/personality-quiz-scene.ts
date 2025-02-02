import { inject } from '@angular/core';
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
        this.menuController.initialize(this, 4, 0.2);
    }

    override onUpdate(time: number, delta: number): void {}

    override onShutdown(): void {
        this.sound.stopAll();
    }

    override onDestroy(): void {}

    public async changeScene(): Promise<void> {
        const nextSceneKey = await this.addInjectableSceneIfNotExists(
            Scenes.HubWorld,
            HubWorldScene,
        );
        this.scene.transition({
            target: nextSceneKey,
            duration: 0,
            moveAbove: true,
            remove: false,
        });
    }
}
