import { GameObjects, Scene } from 'phaser';
import { AppEvents, EventBus } from '../EventBus';
import { UserService } from '../../app/core/services/user/user.service';
import { Subject } from 'rxjs';

export class HubWorld extends Scene {
    private readonly destroy$ = new Subject<void>();

    background!: GameObjects.Image;
    camera!: Phaser.Cameras.Scene2D.Camera;
    gameText!: Phaser.GameObjects.Text;

    constructor() {
        super('HubWorld');
    }

    preload() {
        console.log('HubWorld preload');
    }

    init() {
        console.log('HubWorld init');
    }

    async create() {
        console.log('HubWorld create');
        this.camera = this.cameras.main;
        this.camera.setBackgroundColor(0x00ff00);

        this.background = this.add.image(512, 384, 'background');
        this.background.setAlpha(0.5);

        this.gameText = this.add
            .text(
                512,
                384,
                'Make something fun!\nand share it with us:\nsupport@phaser.io',
                {
                    fontFamily: 'Arial Black',
                    fontSize: 38,
                    color: '#ffffff',
                    stroke: '#000000',
                    strokeThickness: 8,
                    align: 'center',
                },
            )
            .setOrigin(0.5)
            .setDepth(100);
        this.setupEventHandlers();
    }

    private setupEventHandlers() {
        EventBus.emit(AppEvents.CURRENT_SCENE_READY, this);
    }

    destroy() {
        console.log('HubWorld Destroy');
        this.destroy$.next();
        this.destroy$.complete();
    }

    changeScene() {
        this.scene.start('DungeonMenuUnleashed');
    }
}
