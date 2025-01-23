import { GameObjects, Scene } from 'phaser';
import { AppEvents, EventBus } from '../../shared/events';
import {
    DungeonGenerationResult,
    DungeonGenerator,
} from './dungeon-generator/dungeon-generator';
import { DungeonDebugger } from './dungeon-debugger';
import { DungeonConfig } from './dungeon.config';
import { DungeonPlayer } from './dungeon-player/dungeon-player';
import { SimpleDungeonRenderer } from './dungeon-renderer/simple-dungeon-renderer';
import { Subject } from 'rxjs';
import { DungeonObjectManager } from './dungeon-object-manager/dungeon-object-manager';
import { DungeonItemManager } from './dungeon-item-manager/dungeon-item-manager';
import { DungeonStateManager } from './dungeon-state';
import { DialogService } from '../../core/services/dialog/dialog.service';
import { DialogDungeonGeneratorComponent } from './ui/dialog-dungeon-generator/dialog-dungeon-generator.component';
import { inject } from '@angular/core';
import { MenuController } from '../../core/services/input/input-manager/menu-controller';
import { BaseScene } from '../../core/components/phaser-game/scenes/base-scene';
import { takeUntil } from 'rxjs/operators';

// interface DungeonTilesetNames {
//     [key: string]: string[];
// }

export class DungeonScene extends BaseScene {
    private readonly menuController = inject(MenuController);

    background!: GameObjects.Image;
    private objectManager!: DungeonObjectManager;
    private itemManager!: DungeonItemManager;

    private dungeonDebugger!: DungeonDebugger;
    dungeonGenerationResult!: DungeonGenerationResult;
    private dungeonRenderer!: SimpleDungeonRenderer;
    private player!: DungeonPlayer;
    mapName = 'MagmaCavern2';
    private tilesetNames: any;
    private dungeonState!: DungeonStateManager;

    private readonly dialogService = inject(DialogService);

    constructor() {
        super('DungeonScene');
    }

    override preload() {
        console.log('DungeonMenu preload');
        super.preload();

        this.load.xml('animData_0001', 'assets/sprites/0001/AnimData.xml');

        this.tilesetNames = this.cache.json.get('dungeon-tileset');

        // const mapIndex = 180;
        // this.mapName = Object.keys(this.tilesetNames)[mapIndex];
        // this.mapFileNames = this.tilesetNames[this.mapName];
        // Load all tileset images
        // this.mapFileNames.forEach(filename => {
        //     const key = this.mapName + '-' + filename;
        //     this.load.image(key, `assets/tilesets/${this.mapName}/${filename}`);
        // });

        // todo-bt hmm
        this.load.image(
            'tiles',
            `assets/tilesets/${this.mapName}/dungeon-atlas.png`,
        );

        // todo preload other managers
        this.itemManager = new DungeonItemManager(this);
        this.itemManager.preloadItemTextures();

        // todo test objects
        this.load.image(
            'Stairs_Down.None',
            'assets/objects/Stairs_Down.None.png',
        );
        this.load.spritesheet(
            'Portal_Small.None',
            'assets/objects/Portal_Small.None.png',
            {
                frameWidth: 64,
                frameHeight: 64,
            },
        );

        // todo optimize this
        this.load.atlas(
            `${this.mapName}-atlas`,
            `assets/tilesets/${this.mapName}/dungeon-atlas.png`,
            `assets/tilesets/${this.mapName}/dungeon-atlas.json`,
        );

        // player
        this.load.atlas(
            'Walk-Anim',
            'assets/sprites/0001/Walk-Anim.png',
            'assets/sprites/0001/Walk-Anim.json',
        );
        this.load.atlas(
            'Walk-Shadow',
            'assets/sprites/0001/Walk-Shadow.png',
            'assets/sprites/0001/Walk-Shadow.json',
        );
        this.load.atlas(
            'Attack-Anim',
            'assets/sprites/0001/Attack-Anim.png',
            'assets/sprites/0001/Attack-Anim.json',
        );
        this.load.atlas(
            'Attack-Shadow',
            'assets/sprites/0001/Attack-Shadow.png',
            'assets/sprites/0001/Attack-Shadow.json',
        );
        this.load.xml('animData_0001', 'assets/sprites/0001/AnimData.xml');
        this.load.json(
            'Walk-Offsets-Data',
            'assets/sprites/0001/Walk-Offsets-Data.json',
        );
        this.load.json(
            'Attack-Offsets-Data',
            'assets/sprites/0001/Attack-Offsets-Data.json',
        );
    }

    override init() {
        console.log('DungeonMenu init');
        super.init();
    }

    override create() {
        console.log('DungeonMenu create');
        super.create();
        this.menuController.initialize(this, 3, 0.2);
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

        this.dungeonDebugger = new DungeonDebugger(this);
        this.objectManager = new DungeonObjectManager(this);
        this.dungeonState = new DungeonStateManager();

        this.dungeonGenerationResult = DungeonGenerator.generateDungeonSync({
            storeAllSteps: false,
        });
        this.dungeonRenderer = new SimpleDungeonRenderer(
            this,
            DungeonConfig.TILE.PATCHED.FLOOR_MAX_X,
            DungeonConfig.TILE.PATCHED.FLOOR_MAX_Y,
        );

        const lastStep =
            this.dungeonGenerationResult.generationSteps[
                this.dungeonGenerationResult.generationSteps.length - 1
            ];
        this.dungeonRenderer.renderTiles(lastStep.dungeon_data.list_tiles);

        this.dungeonState.processGenerationResult(
            lastStep.dungeon_data.list_tiles,
        );
        this.itemManager.renderItems(this.dungeonState.getItemLocations());
        const stairLocations = this.dungeonState.getStairLocations();
        stairLocations.forEach(stair => {
            this.objectManager.placeStairs(stair.x, stair.y, stair.direction);
        });

        this.player = new DungeonPlayer(
            this,
            lastStep.dungeon_generation_info.player_spawn_x,
            lastStep.dungeon_generation_info.player_spawn_y,
            this.dungeonRenderer.getDataManager(),
        );

        // Camera setup
        this.cameras.main.startFollow(this.player.sprite, true, 0.1, 0.1, 0, 0);
        this.cameras.main.setZoom(5);
        this.cameras.main.roundPixels = true;

        this.input.on(
            'wheel',
            (pointer: any, gameObjects: any, deltaX: any, deltaY: number) => {
                const camera = this.cameras.main;
                let newZoom = camera.zoom;

                if (deltaY < 0) {
                    // Zoom in
                    newZoom = Math.min(newZoom + 1, 10); // example max = 10
                } else if (deltaY > 0) {
                    // Zoom out
                    newZoom = Math.max(newZoom - 1, 1); // example min = 0.5
                }

                camera.setZoom(newZoom);
            },
        );

        this.setupEventHandlers();
        this.verifyViewportSetup();
    }

    private setupEventHandlers() {
        // ESC to open dungeon dialog
        this.input.keyboard?.on('keydown-ESC', () => {
            this.dialogService.open(DialogDungeonGeneratorComponent, {
                data: { dungeon: this.dungeonGenerationResult },
            });
        });

        // Handle new dungeon generation
        EventBus.on(AppEvents.DUNGEON_GENERATED, data => {
            this.dungeonGenerationResult = data.dungeon;
            this.dungeonRenderer?.renderTiles(
                data.dungeon.generationSteps[
                    data.dungeon.generationSteps.length - 1
                ].dungeon_data.list_tiles,
            );
        });
    }

    private verifyViewportSetup() {
        const worldWidth =
            DungeonConfig.TILE.PATCHED.FLOOR_MAX_X *
            DungeonConfig.TILE.TILE_SIZE;
        const worldHeight =
            DungeonConfig.TILE.PATCHED.FLOOR_MAX_Y *
            DungeonConfig.TILE.TILE_SIZE;

        console.log('Viewport Verification:', {
            camera: {
                main: this.cameras.main,
                bounds: this.cameras.main.getBounds(),
                worldView: {
                    x: this.cameras.main.worldView.x,
                    y: this.cameras.main.worldView.y,
                    width: this.cameras.main.worldView.width,
                    height: this.cameras.main.worldView.height,
                },
            },
            world: {
                width: worldWidth,
                height: worldHeight,
                config: {
                    maxX: DungeonConfig.TILE.PATCHED.FLOOR_MAX_X,
                    maxY: DungeonConfig.TILE.PATCHED.FLOOR_MAX_Y,
                    tileSize: DungeonConfig.TILE.TILE_SIZE,
                },
            },
            game: {
                width: this.scale.width,
                height: this.scale.height,
                canvas: {
                    width: this.game.canvas.width,
                    height: this.game.canvas.height,
                },
            },
        });
    }

    protected override onShutdown(): void {
        console.log('DungeonMenu onShutdown');
        // Cleanup menu controller first
        this.menuController.clear();
        this.dungeonDebugger?.destroy();
        this.dungeonRenderer?.destroy();
        this.player?.destroy();
        // Then base cleanup
        super.onShutdown();
    }

    changeScene() {
        this.scene.start('HubWorld');
    }

    private updateMenuUI(index: number): void {
        // Update menu visuals if needed
    }
}
