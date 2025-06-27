import { GameObjects } from 'phaser';
import { AppEvents, EventBus } from '../../../shared/events';
import { DungeonGenerator } from '../../../shared/lib/dungeon/dungeon-generator/dungeon-generator';
import { DungeonDebugger } from '../../../shared/lib/dungeon/dungeon-debugger';
import { DungeonConfig } from '../../../shared/config/dungeon.config';
import { DungeonPlayer } from '../../../shared/lib/dungeon/dungeon-player/dungeon-player';
import { SimpleDungeonRenderer } from '../../../shared/lib/dungeon/dungeon-renderer/simple-dungeon-renderer';
import { DungeonObjectManager } from '../../../shared/lib/dungeon/dungeon-object-manager/dungeon-object-manager';
import { DungeonItemManager } from '../../../shared/lib/dungeon/dungeon-item-manager/dungeon-item-manager';
import { DungeonStateManager } from '../../../shared/lib/dungeon/dungeon-state';
import { DialogService } from '../../services/dialog/dialog.service';
import { DialogDungeonGeneratorComponent } from '../../../shared/components/dialog/dialog-dungeon-generator/dialog-dungeon-generator.component';
import { inject } from '@angular/core';
import { MenuControllerService } from '../../services/menu/menu-controller.service';
import { BaseScene } from '../index';
import { Scenes } from '../../../shared/enums/scenes';
import { DungeonGenerationResult } from '../../../shared/types/dungeon-generation';
import { AssetService } from '../../services/asset.service';

export class DungeonScene extends BaseScene {
    private readonly menuController = inject(MenuControllerService);
    private readonly assetService = inject(AssetService);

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
        super(Scenes.Dungeon);
    }

    override onPreload() {
        this.load.xml(
            'animData_0001',
            this.assetService.getAssetUrl('sprites/0001/AnimData.xml'),
        );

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
            this.assetService.getAssetUrl(
                `tilesets/${this.mapName}/dungeon-atlas.png`,
            ),
        );

        // todo preload other managers

        this.itemManager = this.injectableService.createInjectableClass(
            DungeonItemManager,
            [this],
        );
        this.itemManager.preloadItemTextures();

        // todo test objects
        this.load.image(
            'Stairs_Down.None',
            this.assetService.getAssetUrl('objects/Stairs_Down.None.png'),
        );
        this.load.spritesheet(
            'Portal_Small.None',
            this.assetService.getAssetUrl('objects/Portal_Small.None.png'),
            {
                frameWidth: 64,
                frameHeight: 64,
            },
        );

        // todo optimize this
        this.load.atlas(
            `${this.mapName}-atlas`,
            this.assetService.getAssetUrl(
                `tilesets/${this.mapName}/dungeon-atlas.png`,
            ),
            this.assetService.getAssetUrl(
                `tilesets/${this.mapName}/dungeon-atlas.json`,
            ),
        );

        // player
        this.load.atlas(
            'Walk-Anim',
            this.assetService.getAssetUrl('sprites/0001/Walk-Anim.png'),
            this.assetService.getAssetUrl('sprites/0001/Walk-Anim.json'),
        );
        this.load.atlas(
            'Walk-Shadow',
            this.assetService.getAssetUrl('sprites/0001/Walk-Shadow.png'),
            this.assetService.getAssetUrl('sprites/0001/Walk-Shadow.json'),
        );
        this.load.atlas(
            'Attack-Anim',
            this.assetService.getAssetUrl('sprites/0001/Attack-Anim.png'),
            this.assetService.getAssetUrl('sprites/0001/Attack-Anim.json'),
        );
        this.load.atlas(
            'Attack-Shadow',
            this.assetService.getAssetUrl('sprites/0001/Attack-Shadow.png'),
            this.assetService.getAssetUrl('sprites/0001/Attack-Shadow.json'),
        );
        this.load.xml(
            'animData_0001',
            this.assetService.getAssetUrl('sprites/0001/AnimData.xml'),
        );
        this.load.json(
            'Walk-Offsets-Data',
            this.assetService.getAssetUrl(
                'sprites/0001/Walk-Offsets-Data.json',
            ),
        );
        this.load.json(
            'Attack-Offsets-Data',
            this.assetService.getAssetUrl(
                'sprites/0001/Attack-Offsets-Data.json',
            ),
        );
    }

    override onInit() {}

    override onCreate() {
        // this.menuController.initialize(this, 3, 0.2);
        // Handle menu selection
        // this.menuController
        //     .getSelectionEvents()
        //     .pipe(takeUntil(this.shutdown$))
        //     .subscribe(() => this.changeScene());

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
            (
                pointer: never,
                gameObjects: never,
                deltaX: never,
                deltaY: number,
            ) => {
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

    protected override onShutdown(): void {
        this.dungeonDebugger?.destroy();
        this.dungeonRenderer?.destroy();
        this.player?.destroy();
    }

    changeScene() {
        this.scene.transition({
            target: Scenes.HubWorld,
            duration: 0, // or whatever duration you want
            moveAbove: true,
            remove: false, // "false" will trigger the scene shutdown event
        });
    }
}
