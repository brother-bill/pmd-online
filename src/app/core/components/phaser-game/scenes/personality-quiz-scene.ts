import { inject } from '@angular/core';
import { takeUntil } from 'rxjs/operators';
import { BaseScene } from '@core/components/phaser-game/scenes/base-scene';
import { MenuControllerService } from '@core/services/input/input-manager/menu-controller.service';
import { HubWorldScene } from './hub-world-scene';
import { Scenes } from '@shared/enums/scenes';

export class PersonalityQuizScene extends BaseScene {
    private readonly menuController = inject(MenuControllerService);
    private camera!: Phaser.Cameras.Scene2D.Camera;

    constructor() {
        super(Scenes.PersonalityQuiz);
    }

    override onInit() {}

    override onPreload() {}

    override onCreate() {
        // Setup menu with same config as MainMenu
        this.menuController.initialize(this, 3, 0.2);

        // Handle menu selection
        this.menuController
            .getSelectionEvents()
            .pipe(takeUntil(this.shutdown$))
            .subscribe(() => this.changeScene());

        // Setup scene visuals
        this.camera = this.cameras.main;
        this.camera.setBackgroundColor(0x00ff00);

        this.add
            .text(
                this.cameras.main.centerX,
                this.cameras.main.centerY,
                'Make something fun!\nand share it with us:\nsupport@phaser.io',
                {
                    fontFamily: 'Arial Black',
                    fontSize: 32,
                    color: '#ffffff',
                    stroke: '#000000',
                    strokeThickness: 8,
                    align: 'center',
                },
            )
            .setOrigin(0.5)
            .setDepth(100);
    }

    override onShutdown(): void {}

    override onDestroy(): void {}

    private changeScene(): void {
        this.scene.transition({
            target: this.addInjectableSceneIfNotExists(
                Scenes.HubWorld,
                HubWorldScene,
            ),
            duration: 0, // or whatever duration you want
            moveAbove: true,
            remove: false, // this will properly shut down the current scene
        });
    }
}
