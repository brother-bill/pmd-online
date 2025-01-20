import { GameObjects, Scene } from 'phaser';
import { AppEvents, EventBus } from '../../shared/events';
import { Subject } from 'rxjs';

export class HubWorldScene extends Scene {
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

        EventBus.emit(AppEvents.CURRENT_SCENE_READY, this);
    }

    destroy() {
        console.log('HubWorld Destroy');
        this.destroy$.next();
        this.destroy$.complete();
    }

    changeScene() {
        this.scene.start('DungeonScene');
    }
}
