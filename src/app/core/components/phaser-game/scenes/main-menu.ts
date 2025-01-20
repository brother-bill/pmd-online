import { Scene } from 'phaser';
import { AppEvents, EventBus } from '../../../../shared/events';
import { UserService } from '../../../services/user/user.service';
import { Subject } from 'rxjs';
import { PhaserInputManager } from '../../../../shared/input-manager/input-manager';

export class MainMenu extends Scene {
    private background!: Phaser.GameObjects.Image;
    private readonly destroy$ = new Subject<void>();
    private inputManager!: PhaserInputManager;

    constructor(private userService: UserService) {
        super('MainMenu');
    }

    preload() {
        this.load.image(
            'menuBackground',
            'assets/background/main-menu-bg/8.jpeg',
        );
        this.load.audio('menuTheme', 'assets/music/bg/002-TopMenuTheme.mp3');
    }

    create() {
        this.inputManager = new PhaserInputManager(this);
        console.log('Gamepad status:', {
            available: this.inputManager.isGamepadAvailable(),
            activeGamepad: this.inputManager.getActiveGamepad(),
        });

        this.events.on('update', () => {
            const input = this.inputManager.getGameInput();

            // Use Phaser's gamepad features directly when needed
            const gamepad = this.input.gamepad?.pad1;
            if (gamepad) {
                // console.log('gamepad detected', gamepad);
                // console.log('input detected', input);
            }
        });

        this.background = this.add.image(
            this.cameras.main.centerX,
            this.cameras.main.centerY,
            'menuBackground',
        );

        this.sound.play('menuTheme', {
            loop: true,
            volume: 0.05,
        });

        EventBus.emit(AppEvents.CURRENT_SCENE_READY, this);
    }

    getInputManager(): PhaserInputManager {
        return this.inputManager;
    }

    destroy() {
        this.destroy$.next();
        this.destroy$.complete();
    }

    changeScene(): void {
        this.destroy();
        // Check if user has a Pokemon before deciding next scene
        const hasPokemon = this.userService.hasPokemon();

        this.sound.stopAll();
        this.scene.start(hasPokemon ? 'HubWorld' : 'PersonalityQuiz');
    }
}
