import { Scene } from 'phaser';
import { AppEvents, EventBus } from '../../../../shared/events';
import { UserService } from '../../../services/user/user.service';
import { Subject } from 'rxjs';

export class MainMenu extends Scene {
    private background!: Phaser.GameObjects.Image;
    private readonly destroy$ = new Subject<void>();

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
