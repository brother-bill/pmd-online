import { GameObjects } from 'phaser';
import { inject } from '@angular/core';
import { BaseScene } from '@core/components/phaser-game/scenes/base-scene';
import { MenuControllerService } from '@core/services/input/input-manager/menu-controller.service';
import { takeUntil } from 'rxjs/operators';
import { DungeonScene } from './dungeon-scene';
import { Scenes } from '@shared/enums/scenes';

export class HubWorldScene extends BaseScene {
    private readonly menuController = inject(MenuControllerService);

    background!: GameObjects.Image;
    camera!: Phaser.Cameras.Scene2D.Camera;
    gameText!: Phaser.GameObjects.Text;

    constructor() {
        super(Scenes.HubWorld);
    }

    override onPreload() {}

    override onInit() {}

    override onCreate() {
        this.menuController.initialize(this, 3, 0.2);

        this.camera = this.cameras.main;
        this.camera.setBackgroundColor(0xffffff);

        this.gameText = this.add
            .text(
                this.cameras.main.centerX,
                this.cameras.main.centerY,
                'HUBWORLD',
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

        // Handle menu selection
        this.menuController
            .getSelectionEvents()
            .pipe(takeUntil(this.shutdown$))
            .subscribe(() => this.changeScene());
    }

    protected override onShutdown(): void {}

    changeScene() {
        this.scene.transition({
            target: this.addInjectableSceneIfNotExists(
                Scenes.Dungeon,
                DungeonScene,
            ),
            duration: 0,
            moveAbove: true,
            remove: false,
        });
    }
}
