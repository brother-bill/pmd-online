import { GameObjects } from 'phaser';
import { inject } from '@angular/core';
import { BaseScene } from '../../core/components/phaser-game/scenes/base-scene';
import { MenuController } from '../../core/services/input/input-manager/menu-controller';
import { takeUntil } from 'rxjs/operators';

export class HubWorldScene extends BaseScene {
    private readonly menuController = inject(MenuController);

    background!: GameObjects.Image;
    camera!: Phaser.Cameras.Scene2D.Camera;
    gameText!: Phaser.GameObjects.Text;

    constructor() {
        super('HubWorld');
    }

    override preload() {
        super.preload();
        console.log('HubWorld preload');
    }

    override init() {
        console.log('HubWorld init');
        super.init();
    }

    override create() {
        console.log('HubWorld create');
        super.create();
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
            .pipe(takeUntil(this.destroy$))
            .subscribe(() => this.changeScene());

        // Update UI based on current selection
        this.menuController
            .getCurrentIndex()
            .pipe(takeUntil(this.destroy$))
            .subscribe(index => this.updateMenuUI(index));
    }

    protected override onShutdown(): void {
        // Cleanup menu controller first
        this.menuController.clear();
        // Then base cleanup
        super.onShutdown();
    }

    changeScene() {
        this.scene.start('DungeonScene');
    }

    private updateMenuUI(index: number): void {
        // Update menu visuals if needed
    }
}
