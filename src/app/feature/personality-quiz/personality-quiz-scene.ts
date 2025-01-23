import { inject } from '@angular/core';
import { takeUntil } from 'rxjs/operators';
import { BaseScene } from '../../core/components/phaser-game/scenes/base-scene';
import { MenuController } from '../../core/services/input/input-manager/menu-controller';

export class PersonalityQuizScene extends BaseScene {
    private readonly menuController = inject(MenuController);

    private camera!: Phaser.Cameras.Scene2D.Camera;
    private gameText!: Phaser.GameObjects.Text;

    constructor() {
        super('PersonalityQuiz');
    }

    override preload() {
        console.log('PersonalityQuiz preload');
        super.preload();
        // Load any assets here
    }

    override init() {
        console.log('MainMenu init');
        super.init();
    }

    override create() {
        console.log('PersonalityQuiz create');
        super.create();

        // Setup menu with same config as MainMenu
        this.menuController.initialize(this, 3, 0.2);

        // Setup scene visuals
        this.camera = this.cameras.main;
        this.camera.setBackgroundColor(0x00ff00);

        this.gameText = this.add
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

    private changeScene(): void {
        this.scene.start('HubWorld');
    }

    private updateMenuUI(index: number): void {
        // Update menu visuals if needed
    }
}
