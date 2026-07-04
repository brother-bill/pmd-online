import type { GameObjects } from 'phaser';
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
import type { DungeonGenerationResult } from '../../../shared/types/dungeon-generation';
import { AssetService } from '../../services/asset.service';
import { PokemonSpriteManager } from '../../../shared/lib/dungeon/dungeon-player/pokemon-sprite-manager';
import { PMDAnimationDriver } from '../../../shared/lib/dungeon/dungeon-player/pmd-animation-driver';
import { allPokemonList, availablePokemon } from '../../../shared/config/pokemon.config';
import { PokemonLoaderService } from '../../../shared/lib/dungeon/dungeon-player/pokemon-loader.service';
import { DungeonLoaderService } from '../../../shared/lib/dungeon/dungeon-renderer/dungeon-loader.service';
import { ITEM_CONFIGS } from '../../../shared/types/dungeon-item-types';
import { ParticleLoaderService } from '../../../shared/lib/dungeon/particle/particle-loader.service';
import {
    EntityGrid,
    PlayerEntityAdapter,
    EnemySpawner,
    TurnEngine,
    DungeonTurnStore,
    EnemyEntity,
    createEntityStats,
    getDefaultMoveset,
} from '../../../shared/lib/dungeon/turn-system';
import type { EntityStats, GridPosition } from '../../../shared/lib/dungeon/turn-system';
import { bossRecruitChance, firstClearRp, rankForRp } from '../../../shared/lib/dungeon/progression';
import { getItemDef } from '../../../shared/config/item-registry';
import { resetGameplayRng, seedGameplayRng } from '../../../shared/lib/dungeon/rng';
import type { Mission } from '@singularity/pmd-contracts';
import type { PmdMissionDoc } from '../../services/database/database.service';
import type { DungeonDef } from '../../../shared/config/dungeon-registry';
import { DungeonActionService } from '../../services/dungeon-action/dungeon-action.service';
import { DungeonRunService } from '../../services/dungeon-run/dungeon-run.service';
import { ProgressService } from '../../services/progress/progress.service';
import { SaveService } from '../../services/save/save.service';
import { SyncService } from '../../services/sync/sync.service';
import { PartySessionService } from '../../services/party/party-session.service';
import type { PmdRosterEntry } from '../../services/database/database.service';
import { buildBossArena } from '../../../shared/lib/dungeon/boss/boss-arena-builder';
import type { BossArena } from '../../../shared/lib/dungeon/boss/boss-arena-builder';
import { BALANCE } from '../../../shared/config/balance.config';
import { getPMDSpriteInfo, DEFAULT_PMD_STAT_STAGES } from '../../../shared/lib/pokemon-data';
import { StoryTextDialogComponent } from '../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryTextData } from '../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import { firstValueFrom } from 'rxjs';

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
    private pokemonManagers = new Map<string, PokemonSpriteManager>();
    private currentPokemonId = '0001'; // Bulbasaur

    private particleLoader = inject(ParticleLoaderService);
    private readonly dungeonTurnStore = inject(DungeonTurnStore);
    private readonly dungeonActionService = inject(DungeonActionService);
    private readonly run = inject(DungeonRunService);
    private readonly progress = inject(ProgressService);
    private readonly saveService = inject(SaveService);
    private readonly syncService = inject(SyncService);
    private readonly session = inject(PartySessionService);

    /** Same-floor party ghosts (doc 10 §2 presence), keyed by peer id. */
    private ghostSprites = new Map<
        string,
        { sprite: Phaser.GameObjects.Sprite; shadow: Phaser.GameObjects.Sprite; species: string }
    >();
    private ghostsLoading = new Set<string>();
    private lastPresenceSync = 0;

    /** The saved roster leader driving species/level/xp/moves this run. */
    private leaderEntry?: PmdRosterEntry;
    /** Roster entries backing the active allies, keyed by entity/roster id. */
    private allyRoster = new Map<string, PmdRosterEntry>();
    /** Ally stats carried across floor rebuilds (fainted allies drop out). */
    private allyCarry = new Map<string, { stats: EntityStats; moves: string[] }>();

    private bossArena?: BossArena;
    /** Accepted missions targeting the active dungeon (doc 05). */
    private activeMissions: { doc: PmdMissionDoc; mission: Mission }[] = [];
    /** Mission-client sprites to destroy on floor teardown, by mission id. */
    private missionClientSprites = new Map<string, { destroy(): void }>();
    /** Player stats/moves carried across floor rebuilds (stages reset per floor). */
    private carryOver?: { stats: EntityStats; moves: string[] };

    currentMapName = 'DeepDuskForest1';
    private dungeonState!: DungeonStateManager;

    // Turn system
    private entityGrid?: EntityGrid;
    private turnEngine?: TurnEngine;
    private playerAdapter?: PlayerEntityAdapter;
    private enemies: EnemyEntity[] = [];

    constructor() {
        super(Scenes.Dungeon);
    }

    override async onPreload() {
        // Active main-quest run drives the tileset (doc 02); fallback = debug map
        this.currentMapName = this.run.dungeon()?.tileset ?? this.currentMapName;

        // The saved leader decides which sprite/species the player runs as
        try {
            this.leaderEntry = await this.saveService.getLeader();
            if (this.leaderEntry) {
                this.currentPokemonId = String(this.leaderEntry.dexNo).padStart(4, '0');
            }
        } catch {
            /* fresh install without a roster — keep the debug default */
        }

        // 1) queue items/objects first
        this.itemManager = this.injectableService.createInjectableClass(DungeonItemManager, [this]);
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

        // Trap textures
        const trapTypes = ['Warp', 'Spin', 'Poison', 'Trip', 'Hunger'];
        for (const trap of trapTypes) {
            const key = `Trap_${trap}.None`;
            this.load.image(key, this.assetService.getAssetUrl(`objects/${key}.png`));
        }

        // 2) queue pokemon manifests (optional – also fine to load here)
        availablePokemon.forEach(cfg => {
            const mgr = new PokemonSpriteManager(this, cfg.id, {
                resolveUrl: r => this.assetService.getAssetUrl(r),
            });
            mgr.preloadManifest();
            this.pokemonManagers.set(cfg.id, mgr);
        });

        // HUD sounds
        this.load.audio('textSpeak', this.assetService.getAssetUrl('sound/menu/Speak.ogg'));
        this.load.audio('menuCancel', this.assetService.getAssetUrl('sound/menu/Cancel.ogg'));
        this.load.audio('menuSelect', this.assetService.getAssetUrl('sound/menu/Select.ogg'));
        this.load.audio('menuConfirm', this.assetService.getAssetUrl('sound/menu/Confirm.ogg'));
        this.load.audio('fanfareItem', this.assetService.getAssetUrl('sound/fanfare/Item.ogg'));
        this.load.audio('fanfareFloor', this.assetService.getAssetUrl('sound/fanfare/NewArea.ogg'));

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
            const leaderName =
                this.leaderEntry?.species ??
                availablePokemon.find(p => p.id === this.currentPokemonId)?.name ??
                'Bulbasaur';
            activeManager = await this.pokemonLoader.loadPokemon(
                this,
                this.currentPokemonId,
                leaderName,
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

        // Turn system setup
        await this.initTurnSystem(spawnX, spawnY);

        this.setupEventHandlers();

        // Party presence sync + ghost reconciliation (throttled)
        this.events.on('update', () => this.syncPartyPresence());
    }

    /** Broadcast our floor/HP/position and mirror same-floor peers as ghosts. */
    private syncPartyPresence(): void {
        if (!this.session.isActive()) return;
        const now = Date.now();
        if (now - this.lastPresenceSync < 200) return;
        this.lastPresenceSync = now;

        const adapter = this.playerAdapter;
        if (adapter) {
            this.session.updateLocalStatus({
                floor: this.dungeonTurnStore.floorNumber(),
                hp: adapter.stats.hp,
                maxHp: adapter.stats.maxHp,
                x: adapter.position.x,
                y: adapter.position.y,
            });
        }
        this.reconcileGhosts();
    }

    private reconcileGhosts(): void {
        const TILE = DungeonConfig.TILE.TILE_SIZE;
        const floor = this.dungeonTurnStore.floorNumber();
        const onFloor = this.session.peersOnFloor(floor);
        const present = new Set(onFloor.map(p => p.peerId));

        // Remove ghosts that left the floor/party
        for (const [peerId, ghost] of this.ghostSprites) {
            if (!present.has(peerId)) {
                ghost.sprite.destroy();
                ghost.shadow.destroy();
                this.ghostSprites.delete(peerId);
            }
        }

        for (const peer of onFloor) {
            const existing = this.ghostSprites.get(peer.peerId);
            if (existing) {
                existing.sprite.setPosition((peer.x + 0.5) * TILE, (peer.y + 0.5) * TILE);
                existing.shadow.setPosition((peer.x + 0.5) * TILE, (peer.y + 0.5) * TILE);
                continue;
            }
            if (this.ghostsLoading.has(peer.peerId)) continue;
            this.ghostsLoading.add(peer.peerId);
            void this.spawnGhost(peer.peerId, peer.species, peer.x, peer.y);
        }
    }

    private async spawnGhost(peerId: string, species: string, x: number, y: number): Promise<void> {
        try {
            const TILE = DungeonConfig.TILE.TILE_SIZE;
            const spriteInfo = getPMDSpriteInfo(species);
            const manager = await this.pokemonLoader.loadPokemon(this, spriteInfo.spriteId, species);
            if (!manager || this.ghostSprites.has(peerId)) return;
            const driver = new PMDAnimationDriver(this, manager);
            const sprites = driver.initSprites((x + 0.5) * TILE, (y + 0.5) * TILE);
            driver.ensureAnimations();
            driver.setIdle('down');
            // Translucent so teammates never read as targetable entities
            sprites.sprite.setAlpha(0.55);
            sprites.shadow.setAlpha(0.3);
            this.ghostSprites.set(peerId, {
                sprite: sprites.sprite,
                shadow: sprites.shadow,
                species,
            });
        } finally {
            this.ghostsLoading.delete(peerId);
        }
    }

    private destroyGhosts(): void {
        for (const ghost of this.ghostSprites.values()) {
            ghost.sprite.destroy();
            ghost.shadow.destroy();
        }
        this.ghostSprites.clear();
        this.ghostsLoading.clear();
    }

    private async initTurnSystem(
        _playerSpawnX: number,
        _playerSpawnY: number,
        freshEntry = true,
    ): Promise<void> {
        if (!this.player) return;

        // Only a fresh entry resets floor/belly/inventory — floor advances keep them
        if (freshEntry) {
            this.dungeonTurnStore.startDungeon();
            // Carry the persisted bag into the run (doc 08 §3/§4)
            try {
                for (const entry of await this.saveService.getBag()) {
                    this.dungeonTurnStore.addToInventory(entry.itemId, entry.qty);
                }
            } catch {
                /* no bag yet */
            }
        }

        const bossFloor = this.run.isActive() && this.run.onBossFloor() && !!this.bossArena;

        // Create entity grid and register player
        this.entityGrid = new EntityGrid();
        const pokemonCfg = availablePokemon.find(p => p.id === this.currentPokemonId);
        this.playerAdapter = new PlayerEntityAdapter(
            this.player,
            this.leaderEntry?.species ?? pokemonCfg?.name ?? 'Unknown',
            this.currentPokemonId,
            this.leaderEntry?.level ?? 5,
            this.dungeonActionService,
        );
        if (this.leaderEntry && this.leaderEntry.xp > 0) {
            this.playerAdapter.stats.xp = this.leaderEntry.xp;
        }
        this.playerAdapter.heldItem = this.leaderEntry?.heldItem ?? null;
        this.applyHeldBonuses(this.playerAdapter);
        if (this.carryOver) {
            // Carry stats/XP/moves across the floor rebuild; stages reset per floor
            this.playerAdapter.stats = {
                ...this.carryOver.stats,
                statStages: { ...DEFAULT_PMD_STAT_STAGES },
            };
            this.playerAdapter.moves = [...this.carryOver.moves];
            this.player.defaultMoveName = this.playerAdapter.moves[0] ?? 'Tackle';
            this.carryOver = undefined;
        } else if (this.leaderEntry && this.leaderEntry.moves.length > 0) {
            this.playerAdapter.moves = [...this.leaderEntry.moves];
            this.player.defaultMoveName = this.playerAdapter.moves[0] ?? 'Tackle';
        } else {
            await this.playerAdapter.initMoves();
        }
        this.playerAdapter.wireEntityGrid(this.entityGrid);
        this.entityGrid.add(this.playerAdapter);

        // Party of leader + up to 2 (doc 03 §4)
        await this.spawnPartyAllies();

        // Tiles: boss floors use the fixed arena, everything else the PIGO output
        const tiles = bossFloor
            ? this.bossArena!.tiles
            : this.last(this.dungeonGenerationResult.generationSteps)!.dungeon_data.list_tiles;

        // Registry-driven pool + per-floor level; debug pool in free-roam mode
        const runActive = this.run.isActive();
        const enemyPool = runActive
            ? this.run.buildEnemyPool()
            : availablePokemon.filter(p => p.id !== '0000' && p.id !== this.currentPokemonId);
        const floorLevel = this.run.enemyLevelFor(this.dungeonTurnStore.floorNumber());
        const spawnOptions = runActive
            ? { levelMin: floorLevel, levelMax: floorLevel }
            : undefined;

        // Create the turn engine before spawning so boss spawns can use it
        this.turnEngine = new TurnEngine(
            this.dungeonTurnStore,
            this.entityGrid,
            this.dungeonRenderer.getDataManager(),
            this.playerAdapter,
            this.dungeonState,
        );
        if (runActive) {
            this.turnEngine.setDungeonLevel(this.run.dl());
        }

        if (bossFloor) {
            this.enemies = await this.spawnBosses();
            this.turnEngine.setAnnihilationVictory(true);
            // No reinforcements on a boss floor — spawner context not set
        } else {
            this.enemies = await EnemySpawner.spawnEnemies(
                this,
                tiles,
                this.entityGrid,
                this.pokemonLoader,
                enemyPool,
                spawnOptions,
            );
            this.turnEngine.setSpawnerContext(
                this,
                tiles,
                this.pokemonLoader,
                enemyPool,
                spawnOptions,
            );
        }
        this.turnEngine.setEnemies(this.enemies);

        this.turnEngine.onWildRecruit = async recruit => {
            const entry = await this.saveService.addToRoster(recruit.species, recruit.level, {
                moves: recruit.moves,
            });
            if (entry.partySlot > 0 && this.entityGrid) {
                const spawned = await this.spawnAllyEntity(entry, recruit.position);
                if (spawned) return 'party';
                // Couldn't materialize the sprite — demote to storage
                await this.saveService.updateRosterEntry(entry.id, { partySlot: -1 });
                return 'storage';
            }
            return entry.partySlot > 0 ? 'party' : 'storage';
        };

        // Build terrain data for minimap (2D array of terrain_type)
        const terrainData: number[][] = [];
        for (let x = 0; x < tiles.length; x++) {
            terrainData[x] = [];
            for (let y = 0; y < tiles[x].length; y++) {
                terrainData[x][y] = tiles[x][y].terrain_flags.terrain_type;
            }
        }
        this.dungeonTurnStore.setTerrainData(terrainData);

        // Lock player input until turn engine grants it
        this.player.turnLocked = true;

        // Rank recruit bonus (doc 04) + leader's Friend Bow (doc 06) on wild rolls;
        // bag cap follows the rank tier (doc 04)
        try {
            const profile = await this.saveService.getProfile();
            const tier = rankForRp(profile.rankPoints);
            const friendBow =
                getItemDef(this.playerAdapter.heldItem ?? '')?.held?.recruitBonus ?? 0;
            this.turnEngine.recruitMods = {
                rankBonus: tier.recruitBonus,
                friendBowBonus: friendBow,
            };
            this.dungeonTurnStore.setBagCap(tier.bagSlots);
        } catch {
            /* fresh profile */
        }

        // Mission objectives on this floor (doc 05 §1)
        if (runActive && !bossFloor) {
            if (freshEntry) {
                await this.loadActiveMissions();
            }
            await this.spawnMissionObjectives();
        }

        // Boss floors open with the scripted interaction (doc 03 §1)
        if (bossFloor) {
            await this.showBossIntro();
        }

        // Fire-and-forget: the turn loop runs until dungeon ends
        this.turnEngine.run();
    }

    private cleanupTurnSystem(): void {
        this.destroyGhosts();
        this.turnEngine?.stop();
        this.turnEngine = undefined;
        this.playerAdapter?.destroy();
        this.playerAdapter = undefined;
        for (const ally of this.entityGrid?.getAllAllies() ?? []) {
            ally.destroy();
        }
        for (const enemy of this.enemies) {
            enemy.destroy();
        }
        this.enemies = [];
        this.entityGrid?.clear();
        this.entityGrid = undefined;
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
            this.dungeonRenderer?.renderTiles(lastStep?.dungeon_data.list_tiles || []);
        });

        EventBus.on(AppEvents.POKEMON_CHANGED, async data => {
            await this.switchPokemon(data.pokemonId);
            if (data.variantId) {
                const mgr = this.pokemonManagers.get(data.pokemonId);
                if (mgr) await mgr.switchVariant(data.variantId);
            }
        });

        // NEW: dungeon switch requests from dialog
        EventBus.on(AppEvents.DUNGEON_CHANGED, async (data: { mapName: string }) => {
            if (!data?.mapName || data.mapName === this.currentMapName) return;
            await this.switchDungeon(data.mapName);
        });

        // Dungeon mechanic events
        EventBus.on(AppEvents.ITEM_PICKED_UP, data => {
            this.itemManager?.removeItem(data.x, data.y);
        });

        EventBus.on(AppEvents.TRAP_TRIGGERED, data => {
            const trapKey = `trap_${data.trapType.toLowerCase()}`;
            this.objectManager?.createObjectFromConfig(data.x, data.y, trapKey);
        });

        EventBus.on(AppEvents.FLOOR_ADVANCED, async () => {
            // Floor 5's stairs lead to the fixed boss arena (doc 03 §1)
            if (
                this.run.isActive() &&
                !this.run.onBossFloor() &&
                this.run.stairsLeadToBoss(this.dungeonTurnStore.floorNumber())
            ) {
                await this.enterBossFloor();
            } else {
                await this.advanceFloor();
            }
        });

        EventBus.on(AppEvents.RETURN_TO_HUB, async () => {
            void this.persistLeader();
            const def = this.run.dungeon();
            const endReason = this.dungeonTurnStore.endReason();
            let inventory = this.dungeonTurnStore
                .inventory()
                .map(i => ({ itemId: i.itemKey, qty: i.count }));
            if (def && endReason === 'clear') {
                // Revisit status must be read BEFORE the clear is recorded
                const revisit = this.progress.isCleared(def.id);
                void this.progress.markCleared(def.index, def.id);
                // Victory rewards (doc 03 §1): money scales with dungeon level
                void this.saveService.earnMoney(50 + this.run.dl() * 25);
                if (!revisit) {
                    // First clear grants a little RP (doc 04) — ceremony in the hub
                    void this.saveService.awardRp(firstClearRp(this.run.dl()));
                }
                if (revisit) {
                    await this.maybeRecruitBoss(def);
                }
            } else if (endReason === 'defeat') {
                void this.applyCollapsePenalty();
                // Collapse loses a fraction of carried items (doc 03 §4)
                inventory = inventory
                    .map(entry => ({
                        ...entry,
                        qty: Math.floor(entry.qty * (1 - BALANCE.collapseItemLossPct)),
                    }))
                    .filter(entry => entry.qty > 0);
            }
            // find-item missions complete on ANY exit except a collapse (doc 05 §1)
            if (endReason !== 'defeat') {
                for (const { doc, mission } of this.activeMissions) {
                    if (mission.type === 'find-item' && doc.status === 'accepted') {
                        void (async () => {
                            const fresh = (await this.saveService.getMissions()).find(
                                m => m.id === mission.id,
                            );
                            if (fresh?.progress['found']) {
                                await this.saveService.setMissionStatus(mission.id, 'completed');
                            }
                        })();
                    }
                }
            }
            this.activeMissions = [];
            for (const sprite of this.missionClientSprites.values()) sprite.destroy();
            this.missionClientSprites.clear();
            void this.saveService.setBag(inventory);
            // Checkpoint sync (doc 09 §2) — validated no-op until login lands
            void this.syncService.pushSnapshot();
            this.run.endRun();
            this.cleanupTurnSystem();
            this.changeScene();
        });

        // Mission objective events (doc 05 §1)
        EventBus.on(AppEvents.ENTITY_DEFEATED, data => {
            if (!data.entityId.startsWith('outlaw-')) return;
            const missionId = data.entityId.slice('outlaw-'.length);
            this.dungeonTurnStore.addMessage('The outlaw was defeated! Mission complete!');
            void this.saveService.updateMissionProgress(missionId, { defeated: true });
            void this.saveService.setMissionStatus(missionId, 'completed');
        });

        EventBus.on(AppEvents.MISSION_CLIENT_REACHED, data => {
            if (!data.satisfied) return;
            this.missionClientSprites.get(data.missionId)?.destroy();
            this.missionClientSprites.delete(data.missionId);
            this.dungeonTurnStore.addMessage('Mission complete! Claim your reward at the bulletin board.');
            void this.saveService.updateMissionProgress(data.missionId, { reached: true });
            void this.saveService.setMissionStatus(data.missionId, 'completed');
        });

        EventBus.on(AppEvents.ITEM_PICKED_UP, data => {
            for (const { mission } of this.activeMissions) {
                if (mission.type === 'find-item' && mission.target === data.itemKey) {
                    this.dungeonTurnStore.addMessage(
                        'That looks like the requested item! Bring it out of the dungeon.',
                    );
                    void this.saveService.updateMissionProgress(mission.id, { found: true });
                }
            }
        });

        EventBus.on(AppEvents.LEADER_CHANGED, async data => {
            // Faint cascade: the successor's roster doc now drives persistence
            const entry = this.allyRoster.get(data.rosterId);
            if (entry) {
                this.leaderEntry = entry;
                this.allyRoster.delete(data.rosterId);
            }
            await this.switchPokemon(data.pokemonId);
        });

        EventBus.on(AppEvents.PLAY_ANIMATION, data => {
            if (!this.player?.sprite) return;
            if (data.direction)
                (this.player as any).animationDriver?.setDirection?.(data.direction);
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
                worldX?: number;
                worldY?: number;
                targetWorldX?: number;
                targetWorldY?: number;
            }) => {
                if (!this.player?.sprite) return;

                // Resolve all particle layers (multi-part moves like Petal Dance)
                const allKeys = this.particleLoader.resolveAllParticleKeys(data.key);
                // Fall back to single-key resolution for simple particles
                const keys =
                    allKeys.length > 0
                        ? allKeys
                        : (() => {
                              const k = this.particleLoader.resolveParticleKey(data.key);
                              return k ? [k] : [];
                          })();

                if (keys.length === 0) {
                    console.debug(`[Particle] No manifest match for key "${data.key}", skipping`);
                    return;
                }

                const dir = data.direction ?? 'down';
                const playerCenter = this.player.sprite.getCenter();
                const posX = data.worldX ?? playerCenter.x;
                const posY = data.worldY ?? playerCenter.y;

                // Play all particle layers in parallel
                const playLayer = async (resolvedKey: string) => {
                    switch (data.mode) {
                        case 'once':
                            await this.particleLoader.playOnceAt(
                                this,
                                resolvedKey,
                                posX,
                                posY,
                                dir,
                            );
                            break;

                        case 'for': {
                            const ms = Math.max(0, data.durationMs ?? 2000);
                            await this.particleLoader.playForAt(
                                this,
                                resolvedKey,
                                posX,
                                posY,
                                ms,
                                dir,
                            );
                            break;
                        }

                        case 'to': {
                            let targetX: number;
                            let targetY: number;

                            if (data.targetWorldX != null && data.targetWorldY != null) {
                                targetX = data.targetWorldX;
                                targetY = data.targetWorldY;
                            } else {
                                const tiles = data.distanceTiles ?? 3;
                                const tile = this.getTileSize();
                                const v = this.dirToVec(dir);
                                targetX = posX + v.x * tiles * tile;
                                targetY = posY + v.y * tiles * tile;
                            }

                            await this.particleLoader.playTo(
                                this,
                                resolvedKey,
                                posX,
                                posY,
                                targetX,
                                targetY,
                                {
                                    dir,
                                    speed: 220,
                                },
                            );
                            break;
                        }

                        default:
                            await this.particleLoader.playAt(this, resolvedKey, posX, posY, dir);
                            break;
                    }
                };

                await Promise.all(keys.map(k => playLayer(k)));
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

        // Clean up turn system before switching pokemon
        this.cleanupTurnSystem();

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

            newManager = await this.pokemonLoader.loadPokemon(this, cfg.id, cfg.name);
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

        // Re-initialize turn system with new player
        await this.initTurnSystem(startX, startY);
    }

    /** Build or rebuild a dungeon using a given tileset */
    private async buildDungeon(mapName: string, floorNumber = 1) {
        // Ensure tileset is loaded
        const loaded = await this.dungeonLoader.load(this, mapName);
        if (!loaded) throw new Error(`Tileset not found: ${mapName}`);

        // Seeded runs are fully deterministic per floor (doc 10 §2):
        // layout AND every gameplay roll replay from the same run seed
        const seeded = this.run.isActive();
        const floorSeed = seeded ? this.run.floorSeed(floorNumber) : undefined;
        if (floorSeed !== undefined) {
            seedGameplayRng(floorSeed ^ 0x9e3779b9);
        } else {
            resetGameplayRng();
        }

        // (Re)generate dungeon data
        this.dungeonGenerationResult = DungeonGenerator.generateDungeonSync({
            storeAllSteps: false,
            seed: floorSeed,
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
        this.dungeonState.processGenerationResult(lastStep.dungeon_data.list_tiles);

        if (this.itemManager) {
            await this.itemManager.ensureItemTexturesLoaded();
            this.itemManager.clear();
            console.info(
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
                .forEach(s => this.objectManager.placeStairs(s.x, s.y, s.direction));
        }

        this.currentMapName = mapName;
        // Optionally free memory from other tilesets
        this.dungeonLoader.unloadAllExcept(this, this.currentMapName);
    }

    private last<T>(arr: T[] | undefined | null): T | undefined {
        return arr && arr.length ? arr[arr.length - 1] : undefined;
    }

    /** Snapshot the party's stats/moves so floor rebuilds don't wipe progress. */
    private captureCarryOver(): void {
        if (!this.playerAdapter) return;
        this.carryOver = {
            stats: { ...this.playerAdapter.stats },
            moves: [...this.playerAdapter.moves],
        };
        this.allyCarry.clear();
        for (const ally of this.entityGrid?.getAllAllies() ?? []) {
            // Fainted allies sit out the rest of the run (PMD rule)
            if (ally.stats.hp > 0) {
                this.allyCarry.set(ally.id, {
                    stats: { ...ally.stats },
                    moves: [...ally.moves],
                });
            }
        }
    }

    /** Spawn the saved party (slots 1-2) around the leader. */
    private async spawnPartyAllies(): Promise<void> {
        if (!this.entityGrid || !this.playerAdapter) return;
        this.allyRoster.clear();
        const party = (await this.saveService.getParty()).filter(m => m.partySlot > 0);
        for (const member of party) {
            // Mid-run: only allies that survived the previous floor return
            if (this.allyCarry.size > 0 || this.carryOver) {
                if (!this.allyCarry.has(member.id) && this.dungeonTurnStore.floorNumber() > 1) {
                    continue;
                }
            }
            const pos = this.findAdjacentFreeTile(this.playerAdapter.position);
            if (!pos) continue;
            await this.spawnAllyEntity(member, pos);
        }
    }

    private async spawnAllyEntity(
        entry: PmdRosterEntry,
        position: GridPosition,
    ): Promise<boolean> {
        if (!this.entityGrid) return false;
        const spriteId = String(entry.dexNo).padStart(4, '0');
        const manager = await this.pokemonLoader.loadPokemon(this, spriteId, entry.species);
        if (!manager) return false;

        const carry = this.allyCarry.get(entry.id);
        const stats = carry
            ? { ...carry.stats, statStages: { ...DEFAULT_PMD_STAT_STAGES } }
            : createEntityStats(entry.species, entry.level);
        if (!carry && entry.xp > 0) {
            stats.xp = entry.xp;
        }
        const moves = carry
            ? [...carry.moves]
            : entry.moves.length > 0
              ? [...entry.moves]
              : await getDefaultMoveset(entry.species, entry.level);

        const driver = new PMDAnimationDriver(this, manager);
        const ally = new EnemyEntity(
            entry.id,
            entry.species,
            spriteId,
            { ...position },
            this,
            driver,
            stats,
            moves,
        );
        ally.isAlly = true;
        ally.heldItem = entry.heldItem ?? null;
        this.applyHeldBonuses(ally);
        this.entityGrid.add(ally);
        this.allyRoster.set(entry.id, entry);
        return true;
    }

    /** Flat held-item stat bonuses (Power Band etc., doc 06 §3.5). */
    private applyHeldBonuses(entity: { heldItem?: string | null; stats: EntityStats }): void {
        const held = getItemDef(entity.heldItem ?? '')?.held;
        if (!held) return;
        entity.stats.atk += held.atk ?? 0;
        entity.stats.def += held.def ?? 0;
        entity.stats.spAtk += held.spAtk ?? 0;
        entity.stats.spDef += held.spDef ?? 0;
    }

    private findAdjacentFreeTile(center: GridPosition): GridPosition | null {
        const offsets = [
            [0, 1],
            [1, 0],
            [-1, 0],
            [0, -1],
            [1, 1],
            [-1, 1],
            [1, -1],
            [-1, -1],
        ];
        for (const [dx, dy] of offsets) {
            const pos = { x: center.x + dx, y: center.y + dy };
            const tile = this.dungeonRenderer.getDataManager().getTileAt(pos.x, pos.y);
            if (tile && tile.type !== 0 && !this.entityGrid?.getAt(pos)) {
                return pos;
            }
        }
        return null;
    }

    /** Boss revisit recruitment (doc 03 §2): 20% base, unique per species. */
    private async maybeRecruitBoss(def: DungeonDef): Promise<void> {
        if ((def.boss.count ?? 1) > 1) return; // swarm gimmicks aren't recruitable
        if (await this.saveService.hasBossRecruit(def.boss.species)) return;
        const profile = await this.saveService.getProfile();
        const leader = await this.saveService.getLeader();
        const mods = {
            rankBonus: rankForRp(profile.rankPoints).recruitBonus,
            friendBowBonus: getItemDef(leader?.heldItem ?? '')?.held?.recruitBonus ?? 0,
        };
        if (Math.random() >= bossRecruitChance(mods)) return;

        const level = this.run.bossLevel();
        const moves = await getDefaultMoveset(def.boss.species, level);
        await this.saveService.addToRoster(def.boss.species, level, {
            moves,
            isBossRecruit: true,
        });
        const ref = this.dialogService.open<StoryTextDialogComponent, StoryTextData>(
            StoryTextDialogComponent,
            {
                data: {
                    lines: [
                        `Woah! ${def.boss.species} wants to join your team!`,
                        `${def.boss.species} was added to the roster!`,
                    ],
                },
            },
        );
        await firstValueFrom(ref.closed);
    }

    /** Team collapse penalty (doc 03 §4); item loss lands with the doc 06 bag. */
    private async applyCollapsePenalty(): Promise<void> {
        const profile = await this.saveService.getProfile();
        const moneyLost = Math.floor(profile.money * BALANCE.collapseMoneyLossPct);
        if (moneyLost > 0) {
            await this.saveService.updateProfile({ money: profile.money - moneyLost });
        }
    }

    /** Load accepted missions that target the active dungeon. */
    private async loadActiveMissions(): Promise<void> {
        const def = this.run.dungeon();
        this.activeMissions = [];
        if (!def) return;
        const docs = await this.saveService.getMissions();
        for (const doc of docs) {
            if (doc.status !== 'accepted') continue;
            const mission = doc.missionJson as unknown as Mission;
            if (mission.dungeonId === def.id) {
                this.activeMissions.push({ doc, mission });
            }
        }
    }

    /** Spawn outlaws / clients / mission items on the target floor (doc 05 §1). */
    private async spawnMissionObjectives(): Promise<void> {
        const floor = this.dungeonTurnStore.floorNumber();
        for (const { mission } of this.activeMissions) {
            if (mission.targetFloor !== floor) continue;

            if (mission.type === 'defeat-outlaw' && mission.target) {
                await this.spawnOutlaw(mission);
            } else if (
                (mission.type === 'rescue' || mission.type === 'escort') &&
                mission.target
            ) {
                await this.spawnMissionClient(mission, 'rescue', mission.target);
            } else if (mission.type === 'deliver-item' && mission.target) {
                await this.spawnMissionClient(mission, 'deliver', mission.client, mission.target);
            } else if (mission.type === 'find-item' && mission.target) {
                const pos = this.findFreeMissionTile();
                if (pos) {
                    this.dungeonState.setItemAt(pos.x, pos.y, mission.target);
                    this.itemManager?.clear();
                    this.itemManager?.renderItems(this.dungeonState.getItemLocations());
                }
            }
        }
    }

    private async spawnOutlaw(mission: Mission): Promise<void> {
        if (!this.entityGrid || !mission.target) return;
        const pos = this.findFreeMissionTile();
        if (!pos) return;
        const sprite = getPMDSpriteInfo(mission.target);
        const manager = await this.pokemonLoader.loadPokemon(this, sprite.spriteId, mission.target);
        if (!manager) return;

        // Outlaws run +3 levels with a slight stat edge (doc 05 §1)
        const level = this.run.enemyLevelFor(this.dungeonTurnStore.floorNumber()) + 3;
        const stats = createEntityStats(mission.target, level);
        stats.atk = Math.round(stats.atk * 1.1);
        stats.def = Math.round(stats.def * 1.1);
        const moves = await getDefaultMoveset(mission.target, level);

        const driver = new PMDAnimationDriver(this, manager);
        const outlaw = new EnemyEntity(
            `outlaw-${mission.id}`,
            mission.target,
            sprite.spriteId,
            pos,
            this,
            driver,
            stats,
            moves,
        );
        this.entityGrid.add(outlaw);
        this.enemies.push(outlaw);
        this.turnEngine?.setEnemies(this.enemies);
        this.dungeonTurnStore.addMessage(`A menacing presence lurks on this floor... (WANTED: ${mission.target})`);
    }

    private async spawnMissionClient(
        mission: Mission,
        kind: 'rescue' | 'deliver',
        species: string,
        wants?: string,
    ): Promise<void> {
        const pos = this.findFreeMissionTile();
        if (!pos) return;
        this.dungeonState.setMissionClient(pos.x, pos.y, {
            missionId: mission.id,
            species,
            kind,
            wants,
        });
        try {
            const sprite = getPMDSpriteInfo(species);
            const manager = await this.pokemonLoader.loadPokemon(this, sprite.spriteId, species);
            if (manager) {
                const driver = new PMDAnimationDriver(this, manager);
                const TILE = DungeonConfig.TILE.TILE_SIZE;
                const sprites = driver.initSprites((pos.x + 0.5) * TILE, (pos.y + 0.5) * TILE);
                driver.ensureAnimations();
                driver.setIdle('down');
                this.missionClientSprites.set(mission.id, {
                    destroy: () => {
                        sprites.sprite.destroy();
                        sprites.shadow.destroy();
                    },
                });
            }
        } catch {
            /* tile state alone still completes the mission */
        }
    }

    /** Random walkable, unoccupied, feature-free tile away from the player. */
    private findFreeMissionTile(): GridPosition | null {
        const tiles = this.last(this.dungeonGenerationResult.generationSteps)!.dungeon_data
            .list_tiles;
        const playerPos = this.playerAdapter?.position ?? { x: 0, y: 0 };
        for (let attempt = 0; attempt < 200; attempt++) {
            const x = Math.floor(Math.random() * tiles.length);
            const y = Math.floor(Math.random() * tiles[0].length);
            const tile = tiles[x]?.[y];
            if (!tile || tile.terrain_flags.terrain_type === 0) continue;
            if (Math.abs(x - playerPos.x) + Math.abs(y - playerPos.y) < 8) continue;
            if (this.entityGrid?.getAt({ x, y })) continue;
            const state = this.dungeonState.getTileStateAt(x, y);
            if (state?.hasStairs || state?.hasItem || state?.hasTrap || state?.hasMissionClient) {
                continue;
            }
            return { x, y };
        }
        return null;
    }

    /** Auto-save checkpoint (doc 09 §1): party level/xp/moves back to the roster. */
    private async persistLeader(): Promise<void> {
        if (this.leaderEntry && this.playerAdapter) {
            await this.saveService.updateRosterEntry(this.leaderEntry.id, {
                level: this.playerAdapter.stats.level,
                xp: this.playerAdapter.stats.xp ?? 0,
                moves: [...this.playerAdapter.moves],
            });
        }
        for (const ally of this.entityGrid?.getAllAllies() ?? []) {
            if (!this.allyRoster.has(ally.id)) continue;
            await this.saveService.updateRosterEntry(ally.id, {
                level: ally.stats.level,
                xp: ally.stats.xp ?? 0,
                moves: [...ally.moves],
            });
        }
    }

    /** Advance to the next floor (same tileset, new layout) */
    private async advanceFloor(): Promise<void> {
        void this.persistLeader();
        this.captureCarryOver();
        // Clean up turn system
        this.cleanupTurnSystem();

        // Keep current pokemon manager
        const activeMgr = this.pokemonManagers.get(this.currentPokemonId);

        this.player?.destroy();

        // Rebuild dungeon with same tileset (seeded by the NEXT floor number)
        await this.buildDungeon(this.currentMapName, this.dungeonTurnStore.floorNumber() + 1);

        // Advance floor in store
        this.dungeonTurnStore.advanceFloor();
        this.dungeonTurnStore.resetForNewFloor();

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

        // Re-initialize turn system
        await this.initTurnSystem(spawnX, spawnY, false);
    }

    /** Enter the fixed boss arena after floor 5's stairs (doc 03 §1). */
    private async enterBossFloor(): Promise<void> {
        const def = this.run.dungeon();
        if (!def) return;

        this.captureCarryOver();
        this.run.enterBossFloor();
        this.cleanupTurnSystem();

        const activeMgr = this.pokemonManagers.get(this.currentPokemonId);
        this.player?.destroy();

        // Fixed arena replaces PIGO generation for this floor
        this.bossArena = buildBossArena(def.boss.count ?? 1);
        if (this.dungeonRenderer) this.dungeonRenderer.destroy();
        this.dungeonRenderer = new SimpleDungeonRenderer(
            this,
            DungeonConfig.TILE.PATCHED.FLOOR_MAX_X,
            DungeonConfig.TILE.PATCHED.FLOOR_MAX_Y,
            this.currentMapName,
            this.dungeonLoader.atlasKey(this.currentMapName),
        );
        this.dungeonRenderer.renderTiles(this.bossArena.tiles);
        this.dungeonState.processGenerationResult(this.bossArena.tiles);
        this.itemManager?.clear();
        this.objectManager?.clear();

        this.dungeonTurnStore.advanceFloor();
        this.dungeonTurnStore.resetForNewFloor();

        const spawn = this.bossArena.playerSpawn;
        const driver = new PMDAnimationDriver(this, activeMgr!);
        this.player = new DungeonPlayer(
            this,
            spawn.x,
            spawn.y,
            this.dungeonRenderer.getDataManager(),
            driver,
        );
        this.cameras.main.startFollow(this.player.sprite, true, 0.1, 0.1);

        await this.initTurnSystem(spawn.x, spawn.y, false);
    }

    /** Spawn the boss (or swarm) at the arena's north positions. */
    private async spawnBosses(): Promise<EnemyEntity[]> {
        const def = this.run.dungeon();
        const arena = this.bossArena;
        if (!def || !arena || !this.entityGrid) return [];

        const level = this.run.bossLevel();
        const isSwarm = (def.boss.count ?? 1) > 1;
        // Swarm gimmicks (Bidoof/Meltan ×4) rely on numbers, not stat walls
        const hpMultiplier = isSwarm ? 1 : BALANCE.bossHpMultiplier;
        const sprite = getPMDSpriteInfo(def.boss.species);
        const moves = await getDefaultMoveset(def.boss.species, level);

        const bosses: EnemyEntity[] = [];
        for (let i = 0; i < arena.bossSpawns.length; i++) {
            const manager = await this.pokemonLoader.loadPokemon(
                this,
                sprite.spriteId,
                def.boss.species,
            );
            if (!manager) continue;

            const stats = createEntityStats(def.boss.species, level);
            stats.maxHp = Math.round(stats.maxHp * hpMultiplier);
            stats.hp = stats.maxHp;

            const driver = new PMDAnimationDriver(this, manager);
            const boss = new EnemyEntity(
                `boss-${i}`,
                def.boss.species,
                sprite.spriteId,
                { ...arena.bossSpawns[i] },
                this,
                driver,
                stats,
                [...moves],
            );
            boss.isBoss = true;
            boss.direction = 'down';
            this.entityGrid.add(boss);
            bosses.push(boss);
        }
        return bosses;
    }

    /** 2–4 scripted dialogue boxes before the fight (doc 03 §1). */
    private async showBossIntro(): Promise<void> {
        const def = this.run.dungeon();
        if (!def) return;

        const count = def.boss.count ?? 1;
        const lines =
            count > 1
                ? [
                      `You've reached the heart of ${def.displayName}...`,
                      `${def.boss.species}: "This is OUR territory!"`,
                      `${count} ${def.boss.species} block your way!`,
                  ]
                : [
                      `A mighty presence fills ${def.displayName}...`,
                      `${def.boss.species} looms before you!`,
                      `${def.boss.species}'s eyes lock onto your team. Battle!`,
                  ];

        const ref = this.dialogService.open<StoryTextDialogComponent, StoryTextData>(
            StoryTextDialogComponent,
            { data: { lines }, disableClose: true },
        );
        await firstValueFrom(ref.closed);
    }

    /** Switch dungeon: load tiles, rebuild, respawn at new spawn */
    private async switchDungeon(mapName: string) {
        // Clean up turn system before destroying player
        this.cleanupTurnSystem();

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

        // Re-initialize turn system with new dungeon
        await this.initTurnSystem(spawnX, spawnY);
    }

    protected override onShutdown(): void {
        this.cleanupTurnSystem();
        this.dungeonDebugger?.destroy();
        this.dungeonRenderer?.destroy();
        this.player?.destroy();
        EventBus.removeAllListeners(AppEvents.DUNGEON_GENERATED);
        EventBus.removeAllListeners(AppEvents.POKEMON_CHANGED);
        EventBus.removeAllListeners(AppEvents.PLAY_ANIMATION);
        EventBus.removeAllListeners(AppEvents.DUNGEON_CHANGED);
        EventBus.removeAllListeners(AppEvents.ITEM_PICKED_UP);
        EventBus.removeAllListeners(AppEvents.TRAP_TRIGGERED);
        EventBus.removeAllListeners(AppEvents.FLOOR_ADVANCED);
        EventBus.removeAllListeners(AppEvents.RETURN_TO_HUB);
        EventBus.removeAllListeners(AppEvents.LEADER_CHANGED);
        EventBus.removeAllListeners(AppEvents.ENTITY_DEFEATED);
        EventBus.removeAllListeners(AppEvents.MISSION_CLIENT_REACHED);
        // Free textures for current map (optional)
        if (this.currentMapName) this.dungeonLoader.unload(this, this.currentMapName);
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
