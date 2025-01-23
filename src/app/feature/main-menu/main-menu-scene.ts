import { UserService } from '../../core/services/user/user.service';
import { inject } from '@angular/core';
import { BaseScene } from '../../core/components/phaser-game/scenes/base-scene';
import { MenuController } from '../../core/services/input/input-manager/menu-controller';
import { takeUntil } from 'rxjs/operators';

export class MainMenuScene extends BaseScene {
    private readonly menuController = inject(MenuController);
    private readonly userService = inject(UserService);

    constructor() {
        super('MainMenu');
    }

    override init() {
        console.log('MainMenu init');
        super.init();
    }

    override preload() {
        super.preload();
        this.load.image(
            'menuBackground',
            'assets/background/main-menu-bg/2.jpg',
        );
        this.load.audio('menuTheme', 'assets/music/bg/002-TopMenuTheme.mp3');
    }

    override create() {
        super.create();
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
            .pipe(takeUntil(this.destroy$))
            .subscribe(() => this.changeScene());

        // Update UI based on current selection
        this.menuController
            .getCurrentIndex()
            .pipe(takeUntil(this.destroy$))
            .subscribe(index => this.updateMenuUI(index));
    }

    protected override onShutdown(): void {
        // First cleanup menu controller
        this.menuController.clear();
        // Stop all sounds
        this.sound.stopAll();
        // Then let base scene cleanup
        super.onShutdown();
    }

    private changeScene(): void {
        const nextScene = this.userService.hasPokemon()
            ? 'HubWorld'
            : 'PersonalityQuiz';
        this.scene.start(nextScene);
    }

    private updateMenuUI(index: number): void {
        // Update menu visuals
    }
}
