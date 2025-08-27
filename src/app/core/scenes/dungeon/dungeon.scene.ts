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
import { DialogPokemonSelectorComponent } from '../../../shared/components/dialog/pokemon-selector-dialog/pokemon-selector-dialog.component';
import { inject } from '@angular/core';
import { MenuControllerService } from '../../services/menu/menu-controller.service';
import { BaseScene } from '../index';
import { Scenes } from '../../../shared/enums/scenes';
import { DungeonGenerationResult } from '../../../shared/types/dungeon-generation';
import { AssetService } from '../../services/asset.service';
import { PokemonSpriteManager } from '../../../shared/lib/dungeon/dungeon-player/pokemon-sprite-manager';
import { PMDAnimationDriver } from '../../../shared/lib/dungeon/dungeon-player/pmd-animation-driver';
import {
    allPokemonList,
    availablePokemon,
} from '../../../shared/config/pokemon.config';
import { PokemonLoaderService } from '../../../shared/lib/dungeon/dungeon-player/pokemon-loader.service';

export class DungeonScene extends BaseScene {
    private readonly menuController = inject(MenuControllerService);
    private readonly assetService = inject(AssetService);
    private readonly dialogService = inject(DialogService);
    private readonly pokemonLoader = inject(PokemonLoaderService);

    background!: GameObjects.Image;
    private objectManager!: DungeonObjectManager;
    private itemManager!: DungeonItemManager;
    private dungeonDebugger!: DungeonDebugger;
    dungeonGenerationResult!: DungeonGenerationResult;
    private dungeonRenderer!: SimpleDungeonRenderer;
    private player?: DungeonPlayer;
    private pokemonManagers: Map<string, PokemonSpriteManager> = new Map();
    private currentPokemonId = '0000'; // Debug pokemon

    mapName = 'MagmaCavern2';
    private tilesetNames: any;
    private dungeonState!: DungeonStateManager;

    constructor() {
        super(Scenes.Dungeon);
    }

    override onPreload() {
        // Preload Pokemon sprites
        availablePokemon.forEach(config => {
            const manager = new PokemonSpriteManager(this, config.id, {
                resolveUrl: rel => this.assetService.getAssetUrl(rel),
            });
            manager.preloadManifest();
            this.pokemonManagers.set(config.id, manager);
        });

        this.tilesetNames = this.cache.json.get('dungeon-tileset');

        this.load.image(
            'tiles',
            this.assetService.getAssetUrl(
                `tilesets/${this.mapName}/dungeon-atlas.png`,
            ),
        );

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

        // Load atlas
        this.load.atlas(
            `${this.mapName}-atlas`,
            this.assetService.getAssetUrl(
                `tilesets/${this.mapName}/dungeon-atlas.png`,
            ),
            this.assetService.getAssetUrl(
                `tilesets/${this.mapName}/dungeon-atlas.json`,
            ),
        );
    }

    override onInit() {}

    override async onCreate() {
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

        // Only initialize the current Pokemon
        let activeManager = this.pokemonManagers.get(this.currentPokemonId);
        if (!activeManager) {
            // Load the initial Pokemon through the service
            const initialPokemon = availablePokemon.find(
                p => p.id === this.currentPokemonId,
            );
            if (!initialPokemon) {
                console.error('Initial Pokemon not found');
                return;
            }

            activeManager = await this.pokemonLoader.loadPokemon(
                this,
                this.currentPokemonId,
                initialPokemon.name,
            );

            if (!activeManager) {
                console.error('Failed to load initial Pokemon');
                return;
            }

            this.pokemonManagers.set(this.currentPokemonId, activeManager);
        } else {
            // Initialize the preloaded manager
            await activeManager.initialize();
        }

        // Create player
        const spawnX = lastStep.dungeon_generation_info.player_spawn_x;
        const spawnY = lastStep.dungeon_generation_info.player_spawn_y;

        const driver = new PMDAnimationDriver(this, activeManager);
        this.player = new DungeonPlayer(
            this,
            spawnX,
            spawnY,
            this.dungeonRenderer.getDataManager(),
            driver,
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
                    newZoom = Math.min(newZoom + 1, 10);
                } else if (deltaY > 0) {
                    newZoom = Math.max(newZoom - 1, 1);
                }
                camera.setZoom(newZoom);
            },
        );

        this.setupEventHandlers();
    }

    private setupEventHandlers() {
        // ESC to open dungeon generator dialog
        this.input.keyboard?.on('keydown-ESC', () => {
            this.dialogService.open(DialogDungeonGeneratorComponent, {
                data: { dungeon: this.dungeonGenerationResult },
            });
        });

        // P key to open Pokemon selector dialog
        this.input.keyboard?.on('keydown-P', () => {
            this.openPokemonSelector();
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

        // Handle Pokemon changes from dialog
        EventBus.on(AppEvents.POKEMON_CHANGED, async data => {
            await this.switchPokemon(data.pokemonId);
            if (data.variantId) {
                const manager = this.pokemonManagers.get(data.pokemonId);
                if (manager) {
                    await manager.switchVariant(data.variantId);
                }
            }
        });

        // Handle animation preview requests
        EventBus.on(AppEvents.PLAY_ANIMATION, data => {
            if (this.player && this.player.sprite) {
                // Set the player's direction first if specified
                if (data.direction) {
                    const driver = (this.player as any).animationDriver;
                    if (driver && driver.setDirection) {
                        driver.setDirection(data.direction);
                    }
                }
                // Then play the animation
                this.player.useMove(data.animationName);
            }
        });
    }

    private openPokemonSelector() {
        this.dialogService.open(DialogPokemonSelectorComponent, {
            data: {
                currentPokemonId: this.currentPokemonId,
                allPokemonList, // <-- full roster
                loader: this.pokemonLoader, // <-- service for lazy loading
                scene: this, // <-- to let the loader load into this scene
            },
            width: '900px',
            height: '600px',
        });
    }

    private async switchPokemon(pokemonId: string): Promise<void> {
        if (pokemonId === this.currentPokemonId) return;

        const startX = this.player?.currentGridPosition.x ?? 0;
        const startY = this.player?.currentGridPosition.y ?? 0;

        // 1) try scene cache
        let newManager = this.pokemonManagers.get(pokemonId);

        // 2) try loader cache (lazy-loaded by dialog)
        if (!newManager) {
            const loaded = this.pokemonLoader.getLoadedPokemon(pokemonId);
            if (loaded?.manager) {
                newManager = loaded.manager;
                if (newManager instanceof PokemonSpriteManager) {
                    this.pokemonManagers.set(pokemonId, newManager);
                }
            }
        }

        // 3) last resort: create & load fresh
        if (!newManager) {
            const cfg = allPokemonList.find(p => p.id === pokemonId);
            if (!cfg) return;

            newManager = await this.pokemonLoader.loadPokemon(
                this,
                cfg.id,
                cfg.name,
            );
            if (!newManager) return;
            this.pokemonManagers.set(pokemonId, newManager);
        }

        if (!newManager.getCurrentVariant()) {
            await newManager.initialize();
        }

        this.player?.destroy();
        const driver = new PMDAnimationDriver(this, newManager);
        this.player = new DungeonPlayer(
            this,
            startX,
            startY,
            this.dungeonRenderer.getDataManager(),
            driver,
        );
        this.currentPokemonId = pokemonId;
        this.cameras.main.startFollow(this.player.sprite, true, 0.1, 0.1);
    }

    protected override onShutdown(): void {
        this.dungeonDebugger?.destroy();
        this.dungeonRenderer?.destroy();
        this.player?.destroy();
        EventBus.removeAllListeners(AppEvents.DUNGEON_GENERATED);
        EventBus.removeAllListeners(AppEvents.POKEMON_CHANGED);
        EventBus.removeAllListeners(AppEvents.PLAY_ANIMATION);
    }

    changeScene() {
        this.scene.transition({
            target: Scenes.HubWorld,
            duration: 0,
            moveAbove: true,
            remove: false, // "false" will trigger the scene shutdown event
        });
    }
}
