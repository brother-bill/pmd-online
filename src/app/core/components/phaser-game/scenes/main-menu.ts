import { GameObjects, Scene } from 'phaser';
import { AppEvents, EventBus } from '../../../../shared/events';
import { UserService } from '../../../services/user/user.service';
import { Subject } from 'rxjs';

export class MainMenu extends Scene {
    background!: GameObjects.Image;
    private readonly destroy$ = new Subject<void>();

    constructor(private userService: UserService) {
        console.log('MainMenu Constructor');
        super('MainMenu');
    }

    preload() {
        console.log('MainMenu preload');
        this.load.audio('menuTheme', 'assets/music/bg/002-TopMenuTheme.mp3');
    }

    init() {
        console.log('MainMenu init');
    }

    async create() {
        console.log('MainMenu create');
        this.sound.play('menuTheme', {
            loop: true,
            volume: 0.05,
        });
        this.setupEventHandlers();
    }

    private setupEventHandlers() {
        EventBus.emit(AppEvents.CURRENT_SCENE_READY, this);
    }

    destroy() {
        console.log('MainMenu Destroy');
        this.destroy$.next();
        this.destroy$.complete();
    }

    changeScene() {
        // todo if pokemon loaded, load hub world, else personality quiz
        this.destroy();
        this.scene.start('PersonalityQuiz');
    }
}
