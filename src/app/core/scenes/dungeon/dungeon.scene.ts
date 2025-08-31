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
import { DungeonLoaderService } from '../../../shared/lib/dungeon/dungeon-renderer/dungeon-loader.service';
import { ITEM_CONFIGS } from '../../../shared/types/dungeon-item-types';
import { ParticleLoaderService } from '../../../shared/lib/dungeon/particle/particle-loader.service';

export class DungeonScene extends BaseScene {
    private readonly menuController = inject(MenuControllerService);
    private readonly assetService = inject(AssetService);
    private readonly dialogService = inject(DialogService);
    private readonly pokemonLoader = inject(PokemonLoaderService);
    private readonly dungeonLoader = inject(DungeonLoaderService);

    background!: GameObjects.Image;
    private objectManager!: DungeonObjectManager;
    private itemManager!: DungeonItemManager;
    private dungeonDebugger!: DungeonDebugger;
    private dungeonGenerationResult!: DungeonGenerationResult;
    private dungeonRenderer!: SimpleDungeonRenderer;
    private player?: DungeonPlayer;
    private pokemonManagers: Map<string, PokemonSpriteManager> = new Map();
    private currentPokemonId = '0000'; // Debug pokemon

    private particleLoader = inject(ParticleLoaderService);

    currentMapName = 'DeepDuskForest1';
    private dungeonState!: DungeonStateManager;

    constructor() {
        super(Scenes.Dungeon);
    }

    override async onPreload() {
        // 1) queue items/objects first
        this.itemManager = this.injectableService.createInjectableClass(
            DungeonItemManager,
            [this],
        );
        this.itemManager.preloadItemTextures();
        this.particleLoader.preloadManifest(this);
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

        // 2) queue pokemon manifests (optional – also fine to load here)
        availablePokemon.forEach(cfg => {
            const mgr = new PokemonSpriteManager(this, cfg.id, {
                resolveUrl: r => this.assetService.getAssetUrl(r),
            });
            mgr.preloadManifest();
            this.pokemonManagers.set(cfg.id, mgr);
        });

        // 3) finally queue + START tileset load (this starts the single loader pass)
        await this.dungeonLoader.load(this, this.currentMapName);
    }

    override onInit() {}

    override async onCreate() {
        this.dungeonDebugger = new DungeonDebugger(this);
        this.objectManager = new DungeonObjectManager(this);
        this.dungeonState = new DungeonStateManager();

        // Build the initial dungeon with whatever is loaded now
        await this.buildDungeon(this.currentMapName);

        // Create (or lazy-load) the initial Pokémon (unchanged from your flow)
        let activeManager = this.pokemonManagers.get(this.currentPokemonId);
        if (!activeManager) {
            const initial = availablePokemon.find(
                p => p.id === this.currentPokemonId,
            )!;
            activeManager = await this.pokemonLoader.loadPokemon(
                this,
                this.currentPokemonId,
                initial.name,
            );
            if (!activeManager) return;
            this.pokemonManagers.set(this.currentPokemonId, activeManager);
        } else {
            await activeManager.initialize();
        }
        this.particleLoader.initFromCache(this);

        // Spawn player at the generated spawn
        const steps = this.dungeonGenerationResult.generationSteps;
        const lastStep = this.last(steps)!;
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

        // Camera
        this.cameras.main.startFollow(this.player.sprite, true, 0.1, 0.1);
        this.cameras.main.setZoom(5);
        this.cameras.main.roundPixels = true;

        // Mouse wheel zoom (unchanged)
        this.input.on('wheel', (_p: any, _go: any, _dx: any, dy: number) => {
            const cam = this.cameras.main;
            let z = cam.zoom;
            z = dy < 0 ? Math.min(z + 1, 10) : Math.max(z - 1, 1);
            cam.setZoom(z);
        });

        this.setupEventHandlers();
    }

    private setupEventHandlers() {
        this.input.keyboard?.on('keydown-ESC', () => {
            this.dialogService.open(DialogDungeonGeneratorComponent, {
                data: { dungeon: this.dungeonGenerationResult },
            });
        });

        this.input.keyboard?.on('keydown-P', () => this.openPokemonSelector());

        EventBus.on(AppEvents.DUNGEON_GENERATED, data => {
            this.dungeonGenerationResult = data.dungeon;
            const steps = data.dungeon.generationSteps;
            const lastStep = this.last(steps)!;
            this.dungeonRenderer?.renderTiles(
                lastStep?.dungeon_data.list_tiles || [],
            );
        });

        EventBus.on(AppEvents.POKEMON_CHANGED, async data => {
            await this.switchPokemon(data.pokemonId);
            if (data.variantId) {
                const mgr = this.pokemonManagers.get(data.pokemonId);
                if (mgr) await mgr.switchVariant(data.variantId);
            }
        });

        // NEW: dungeon switch requests from dialog
        EventBus.on(
            AppEvents.DUNGEON_CHANGED,
            async (data: { mapName: string }) => {
                if (!data?.mapName || data.mapName === this.currentMapName)
                    return;
                await this.switchDungeon(data.mapName);
            },
        );

        EventBus.on(AppEvents.PLAY_ANIMATION, data => {
            if (!this.player?.sprite) return;
            if (data.direction)
                (this.player as any).animationDriver?.setDirection?.(
                    data.direction,
                );
            this.player.useMove(data.animationName);
        });

        EventBus.on(
            AppEvents.PLAY_PARTICLE,
            async (data: {
                key: string;
                mode?: 'once' | 'for' | 'to';
                durationMs?: number;
                distanceTiles?: number;
                direction?:
                    | 'down'
                    | 'down-right'
                    | 'right'
                    | 'up-right'
                    | 'up'
                    | 'up-left'
                    | 'left'
                    | 'down-left';
            }) => {
                if (!this.player?.sprite) return;

                const dir = data.direction ?? 'down';
                const pos = this.player.sprite.getCenter();

                switch (data.mode) {
                    case 'once':
                        await this.particleLoader.playOnceAt(
                            this,
                            data.key,
                            pos.x,
                            pos.y,
                            dir,
                        );
                        break;

                    case 'for': {
                        const ms = Math.max(0, data.durationMs ?? 2000);
                        await this.particleLoader.playForAt(
                            this,
                            data.key,
                            pos.x,
                            pos.y,
                            ms,
                            dir,
                        );
                        break;
                    }

                    case 'to': {
                        const tiles = data.distanceTiles ?? 3;
                        const tile = this.getTileSize();
                        const v = this.dirToVec(dir);
                        const targetX = pos.x + v.x * tiles * tile;
                        const targetY = pos.y + v.y * tiles * tile;

                        await this.particleLoader.playTo(
                            this,
                            data.key,
                            pos.x,
                            pos.y,
                            targetX,
                            targetY,
                            {
                                dir,
                                speed: 220, // px/sec; tweak as desired
                            },
                        );
                        break;
                    }

                    default:
                        // legacy: loop until manually stopped
                        await this.particleLoader.playAt(
                            this,
                            data.key,
                            pos.x,
                            pos.y,
                            dir,
                        );
                        break;
                }
            },
        );
    }

    private getTileSize(): number {
        // Try to read from your config/renderer; fallback to 16
        const cfg: any = DungeonConfig as any;
        return cfg?.TILE?.SIZE ?? cfg?.TILE?.W ?? cfg?.TILE?.WIDTH ?? 16;
    }

    private dirToVec(d: string): { x: number; y: number } {
        switch (d) {
            case 'down':
                return { x: 0, y: 1 };
            case 'down-right':
                return { x: 1, y: 1 };
            case 'right':
                return { x: 1, y: 0 };
            case 'up-right':
                return { x: 1, y: -1 };
            case 'up':
                return { x: 0, y: -1 };
            case 'up-left':
                return { x: -1, y: -1 };
            case 'left':
                return { x: -1, y: 0 };
            case 'down-left':
                return { x: -1, y: 1 };
            default:
                return { x: 0, y: 1 };
        }
    }

    private openPokemonSelector() {
        this.dialogService.open(DialogPokemonSelectorComponent, {
            data: {
                currentPokemonId: this.currentPokemonId,
                allPokemonList,
                loader: this.pokemonLoader,
                scene: this,
                // NEW: pass dungeon props
                currentMapName: this.currentMapName,
            },
            width: '900px',
            height: '650px',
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

    /** Build or rebuild a dungeon using a given tileset */
    private async buildDungeon(mapName: string) {
        // Ensure tileset is loaded
        const loaded = await this.dungeonLoader.load(this, mapName);
        if (!loaded) throw new Error(`Tileset not found: ${mapName}`);

        // (Re)generate dungeon data
        this.dungeonGenerationResult = DungeonGenerator.generateDungeonSync({
            storeAllSteps: false,
        });
        const steps = this.dungeonGenerationResult.generationSteps;
        const lastStep = this.last(steps)!;
        // (Re)create renderer with the correct atlas key
        if (this.dungeonRenderer) this.dungeonRenderer.destroy();
        this.dungeonRenderer = new SimpleDungeonRenderer(
            this,
            DungeonConfig.TILE.PATCHED.FLOOR_MAX_X,
            DungeonConfig.TILE.PATCHED.FLOOR_MAX_Y,
            mapName,
            this.dungeonLoader.atlasKey(mapName),
        );

        this.dungeonRenderer.renderTiles(lastStep.dungeon_data.list_tiles);

        // Rebuild state + objects
        this.dungeonState.processGenerationResult(
            lastStep.dungeon_data.list_tiles,
        );

        if (this.itemManager) {
            await this.itemManager.ensureItemTexturesLoaded();
            this.itemManager.clear();
            console.log(
                '[Items] exists?',
                Object.values(ITEM_CONFIGS).map(c => ({
                    key: c.texture,
                    ok: this.textures.exists(c.texture),
                })),
            );
            this.itemManager.renderItems(this.dungeonState.getItemLocations());
        }

        if (this.objectManager) {
            this.objectManager.clear();
            this.dungeonState
                .getStairLocations()
                .forEach(s =>
                    this.objectManager.placeStairs(s.x, s.y, s.direction),
                );
        }

        this.currentMapName = mapName;
        // Optionally free memory from other tilesets
        this.dungeonLoader.unloadAllExcept(this, this.currentMapName);
    }

    private last<T>(arr: T[] | undefined | null): T | undefined {
        return arr && arr.length ? arr[arr.length - 1] : undefined;
    }

    /** Switch dungeon: load tiles, rebuild, respawn at new spawn */
    private async switchDungeon(mapName: string) {
        // Keep current pokemon manager
        const activeMgr = this.pokemonManagers.get(this.currentPokemonId);
        // Destroy old player so their sprites are not bound to removed textures
        this.player?.destroy();

        await this.buildDungeon(mapName);

        // New spawn from new generation
        const steps = this.dungeonGenerationResult.generationSteps;
        const lastStep = this.last(steps)!;
        const spawnX = lastStep.dungeon_generation_info.player_spawn_x;
        const spawnY = lastStep.dungeon_generation_info.player_spawn_y;

        const driver = new PMDAnimationDriver(this, activeMgr!);
        this.player = new DungeonPlayer(
            this,
            spawnX,
            spawnY,
            this.dungeonRenderer.getDataManager(),
            driver,
        );
        this.cameras.main.startFollow(this.player.sprite, true, 0.1, 0.1);
    }

    protected override onShutdown(): void {
        this.dungeonDebugger?.destroy();
        this.dungeonRenderer?.destroy();
        this.player?.destroy();
        EventBus.removeAllListeners(AppEvents.DUNGEON_GENERATED);
        EventBus.removeAllListeners(AppEvents.POKEMON_CHANGED);
        EventBus.removeAllListeners(AppEvents.PLAY_ANIMATION);
        EventBus.removeAllListeners(AppEvents.DUNGEON_CHANGED); // NEW
        // Free textures for current map (optional)
        if (this.currentMapName)
            this.dungeonLoader.unload(this, this.currentMapName);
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
