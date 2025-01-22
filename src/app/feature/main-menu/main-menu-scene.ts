import { Scene } from 'phaser';
import { AppEvents, EventBus } from '../../shared/events';
import { UserService } from '../../core/services/user/user.service';
import { Subject } from 'rxjs';
import { InputService } from '../../core/services/input/input-manager/input.service';
import { MenuInputService } from '../../core/services/input/input-manager/menu-input.service';

export class MainMenuScene extends Scene {
    private readonly destroy$ = new Subject<void>();
    private menuItemSelectedHandler: (index: number) => void;

    constructor(
        private inputService: InputService,
        private menuInputService: MenuInputService,
        private userService: UserService,
    ) {
        super('MainMenu');
        this.menuItemSelectedHandler = (index: number) => {
            this.changeScene();
        };
    }

    preload() {
        this.load.image(
            'menuBackground',
            'assets/background/main-menu-bg/4.jpeg',
        );
        this.load.audio('menuTheme', 'assets/music/bg/002-TopMenuTheme.mp3');
    }

    create() {
        // Setup menu input
        this.menuInputService.setupMenuInput(this, {
            menuLength: 3,
            axisThreshold: 0.2,
        });
        EventBus.on(AppEvents.MENU_ITEM_SELECTED, this.menuItemSelectedHandler);

        this.add.image(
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
        console.log('MainMenu Destroy');
        EventBus.off(
            AppEvents.MENU_ITEM_SELECTED,
            this.menuItemSelectedHandler,
        );
        this.menuInputService.cleanup(this);
        this.destroy$.next();
        this.destroy$.complete();
    }

    changeScene(): void {
        this.destroy();
        const hasPokemon = this.userService.hasPokemon();
        this.sound.stopAll();
        // todo
        this.scene.start(hasPokemon ? 'HubWorld' : 'PersonalityQuiz');
    }
}
