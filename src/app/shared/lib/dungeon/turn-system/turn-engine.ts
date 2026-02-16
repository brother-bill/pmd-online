import type { Scene } from 'phaser';
import type { Tile } from '../../dungeon-mystery';
import type { DungeonDataManager } from '../dungeon-renderer/dungeon-data-manager';
import type { DungeonStateManager } from '../dungeon-state';
import type { EntityGrid } from './entity-grid';
import type {
    DungeonEntity,
    DungeonEntitySnapshot,
    EntityAction,
    GridPosition,
    TurnEngineContext,
    TurnPhase,
} from './entity-types';
import type { DungeonTurnStore } from './dungeon-turn.store';
import type { PlayerEntityAdapter } from './player-entity-adapter';
import type { PokemonLoaderService } from '../dungeon-player/pokemon-loader.service';
import type { PokemonConfig } from '../../../config/pokemon.config';
import { DungeonConfig } from '../../../config/dungeon.config';
import type { CombatResult } from './combat-resolver';
import { EventBus, AppEvents } from '../../../events';
import type { WeatherType } from './dungeon-turn.store';
import { CombatResolver } from './combat-resolver';
import { EnemySpawner } from './enemy-spawner';
import { PPTracker } from './pp-tracker';
import { TileInteractionHandler } from './tile-interaction-handler';
import { TrapEffectHandler } from './trap-effect-handler';
import { ItemUseHandler } from './item-use-handler';

const STRUGGLE_POWER = 1;
const BELLY_WARNING_THRESHOLD_HIGH = 20;
const BELLY_WARNING_THRESHOLD_LOW = 10;
const REINFORCEMENT_INTERVAL = 36;
const MAX_ENEMIES = 12;

export class TurnEngine implements TurnEngineContext {
    private running = false;
    private enemies: DungeonEntity[] = [];

    private readonly ppTracker: PPTracker;
    private readonly tileHandler: TileInteractionHandler;
    private readonly trapHandler: TrapEffectHandler;
    private readonly itemHandler: ItemUseHandler;

    private lastBellyWarning: number | null = null;
    private bellyTurnCounter = 0;

    // Reinforcement spawning context
    private spawnerScene?: Scene;
    private spawnerTiles?: Tile[][];
    private spawnerLoader?: PokemonLoaderService;
    private spawnerPool?: PokemonConfig[];

    constructor(
        private readonly store: DungeonTurnStore,
        private readonly entityGrid: EntityGrid,
        private readonly dataManager: DungeonDataManager,
        private readonly playerAdapter: PlayerEntityAdapter,
        private readonly dungeonState: DungeonStateManager,
    ) {
        this.ppTracker = new PPTracker();
        this.tileHandler = new TileInteractionHandler(dungeonState, store);
        this.trapHandler = new TrapEffectHandler(store);
        this.itemHandler = new ItemUseHandler(store, this.ppTracker);
    }

    setSpawnerContext(scene: Scene, listTiles: Tile[][], pokemonLoader: PokemonLoaderService, enemyPool: PokemonConfig[]): void {
        this.spawnerScene = scene;
        this.spawnerTiles = listTiles;
        this.spawnerLoader = pokemonLoader;
        this.spawnerPool = enemyPool;
    }

    setEnemies(enemies: DungeonEntity[]): void {
        this.enemies = enemies;

        // Init PP tracking for all enemies
        for (const enemy of enemies) {
            this.ppTracker.initEntity(enemy.id, enemy.moves);
        }
    }

    async run(): Promise<void> {
        this.running = true;
        this.store.startDungeon();

        // Init PP tracking for player
        this.ppTracker.initEntity(this.playerAdapter.id, this.playerAdapter.moves);

        // Mark initial explored tiles around player
        this.markTilesAroundPlayer();

        this.store.syncEntities(this.snapshotEntities());

        while (this.running && this.store.dungeonActive()) {
            // Player phase
            this.store.setPhase('player');
            const playerAction = await this.playerAdapter.waitForAction(this);

            // Handle useItem action
            if (playerAction.type === 'useItem' && playerAction.itemKey) {
                this.itemHandler.useItem(
                    playerAction.itemKey,
                    this.playerAdapter,
                    this,
                );
                this.store.syncEntities(this.snapshotEntities());
                // Check if escape orb was used
                if (this.store.endReason() === 'escape') {
                    this.stop();
                    break;
                }
                // Item use consumes the player's turn, continue to ally/enemy/world phases
            } else if (playerAction.type === 'throwItem' && playerAction.itemKey) {
                this.itemHandler.throwItem(
                    playerAction.itemKey,
                    this.playerAdapter,
                    this,
                );
                this.store.syncEntities(this.snapshotEntities());
                // Throw consumes the turn
            } else if (playerAction.type === 'move' && playerAction.targetPosition) {
                // === Movement branch: simultaneous movement ===

                // 1. Update grid position immediately (before animation)
                const oldPos = { ...this.playerAdapter.position };
                this.entityGrid.moveEntity(this.playerAdapter, oldPos, playerAction.targetPosition);

                // 2. Mark explored tiles at target position (avoid stale getter)
                this.markTilesAroundPlayer(playerAction.targetPosition);

                // 3. Check tile interactions at target
                const tileResult = this.tileHandler.checkTile(
                    this.playerAdapter,
                    playerAction.targetPosition,
                    this,
                );

                if (tileResult.haltTurnLoop) {
                    this.running = false;
                    this.store.syncEntities(this.snapshotEntities());
                    break;
                }

                if (tileResult.type === 'trap' && tileResult.trapType) {
                    const trapResult = this.trapHandler.applyTrapEffect(
                        tileResult.trapType,
                        this.playerAdapter,
                        this,
                    );

                    if (trapResult.warp) {
                        const warpPos = this.findRandomWalkableTile();
                        if (warpPos) {
                            const oldWarpPos = { ...this.playerAdapter.position };
                            this.playerAdapter.position = warpPos;
                            this.entityGrid.moveEntity(this.playerAdapter, oldWarpPos, warpPos);
                        }
                    }

                    if (trapResult.skipTurn) {
                        this.store.syncEntities(this.snapshotEntities());
                    }
                }

            } else if (playerAction.type === 'attack') {
                // === Attack branch ===
                // Wait for attack animation to complete
                await this.playerAdapter.executeAction(playerAction, this);

                const moveName = playerAction.moveName ?? this.playerAdapter.moves[0] ?? 'Tackle';

                if (!this.ppTracker.hasAnyUsableMove(this.playerAdapter.id)) {
                    this.addMessage(`${this.playerAdapter.speciesName} has no PP left! It used Struggle!`);
                    this.applyStruggleDamage(this.playerAdapter, playerAction);
                } else if (!this.ppTracker.canUseMove(this.playerAdapter.id, moveName)) {
                    this.addMessage(`${moveName} has no PP left!`);
                } else {
                    this.ppTracker.deductPP(this.playerAdapter.id, moveName);
                    const results = CombatResolver.resolve(this.playerAdapter, playerAction, this);
                    this.emitParticleForCombat(results);
                    await this.handleDefeatedEntities(results);
                }

                this.checkWeatherMove(moveName);

            } else {
                // Wait/other actions
                await this.playerAdapter.executeAction(playerAction, this);
            }

            this.store.syncEntities(this.snapshotEntities());

            if (!this.running) break;

            // Ally phase
            this.store.setPhase('ally');
            const allies = this.entityGrid.getAllAllies();
            for (const ally of allies) {
                if (!this.running) break;
                await this.processEntity(ally);
            }

            if (!this.running) break;

            // Enemy phase
            this.store.setPhase('enemy');
            const enemies = this.getSortedEnemies();

            // Remove dead enemies first
            for (let i = enemies.length - 1; i >= 0; i--) {
                const enemy = enemies[i];
                if (enemy.stats.hp <= 0) {
                    this.entityGrid.remove(enemy);
                    enemy.destroy();
                    this.ppTracker.removeEntity(enemy.id);
                    this.enemies = this.enemies.filter(e => e.id !== enemy.id);
                    enemies.splice(i, 1);
                }
            }

            // Decide all enemy actions with position claiming to prevent overlap
            const enemyActions = await this.decideEnemyActions(enemies);

            // Batch 1: Execute movers/waiters — include player animation for simultaneous movement
            const movers = enemyActions.filter(ea => ea.action.type === 'move' || ea.action.type === 'wait');

            // Update enemy grid positions synchronously first
            for (const { enemy, action, oldPos } of movers) {
                if (action.type === 'move' && action.targetPosition) {
                    this.entityGrid.moveEntity(enemy, oldPos, action.targetPosition);
                }
            }

            // Build parallel movement promises
            const movementPromises: Promise<void>[] = movers.map(({ enemy, action }) =>
                enemy.executeAction(action, this),
            );

            // If player is moving, include their animation in the parallel batch
            if (playerAction.type === 'move') {
                movementPromises.push(this.playerAdapter.executeAction(playerAction, this));
            }

            if (movementPromises.length > 0) {
                await Promise.all(movementPromises);
            }

            // Batch 2: Execute attackers sequentially (so damage/faint resolves in order)
            const attackers = enemyActions.filter(ea => ea.action.type === 'attack');
            for (const { enemy, action } of attackers) {
                if (!this.running) break;

                await enemy.executeAction(action, this);

                const moveName = action.moveName ?? enemy.moves[0] ?? 'Tackle';

                if (!this.ppTracker.hasAnyUsableMove(enemy.id)) {
                    this.applyStruggleDamage(enemy, action);
                } else if (this.ppTracker.canUseMove(enemy.id, moveName)) {
                    this.ppTracker.deductPP(enemy.id, moveName);
                    const results = CombatResolver.resolve(enemy, action, this);
                    this.emitParticleForCombat(results);
                    await this.handleDefeatedEntities(results);
                }

                // Check if player was defeated
                if (this.playerAdapter.stats.hp <= 0) {
                    this.addMessage('You fainted!');
                    this.store.setEndReason('defeat');
                    this.stop();
                    break;
                }
            }

            this.store.syncEntities(this.snapshotEntities());

            if (!this.running) break;

            // World phase
            this.store.setPhase('world');
            await this.processWorldPhase();
            this.store.advanceTurn();

            await this.yieldFrame();
        }
    }

    stop(): void {
        this.running = false;
        this.store.endDungeon();
    }

    private async processWorldPhase(): Promise<void> {
        // Belly depletion — once every 3 turns
        this.bellyTurnCounter++;
        if (this.bellyTurnCounter >= 3) {
            this.bellyTurnCounter = 0;
            this.store.depleteBelly(1);
        }

        const belly = this.store.belly();

        // Belly warnings
        if (belly <= BELLY_WARNING_THRESHOLD_LOW && belly > 0 && this.lastBellyWarning !== BELLY_WARNING_THRESHOLD_LOW) {
            this.addMessage("You're getting very hungry...");
            this.lastBellyWarning = BELLY_WARNING_THRESHOLD_LOW;
        } else if (belly <= BELLY_WARNING_THRESHOLD_HIGH && belly > BELLY_WARNING_THRESHOLD_LOW && this.lastBellyWarning !== BELLY_WARNING_THRESHOLD_HIGH) {
            this.addMessage("Your belly is getting empty...");
            this.lastBellyWarning = BELLY_WARNING_THRESHOLD_HIGH;
        }

        // Starvation damage at 0 belly
        if (belly <= 0) {
            this.playerAdapter.stats.hp -= 1;
            this.addMessage("You're starving! You lost 1 HP.");
            EventBus.emit(AppEvents.BELLY_EMPTY, {} as Record<string, never>);

            if (this.playerAdapter.stats.hp <= 0) {
                this.playerAdapter.stats.hp = 0;
                this.addMessage('You fainted from hunger!');
                this.store.setEndReason('defeat');
                this.stop();
                return;
            }
        }

        // Tick status effects (poison, etc.)
        const { totalDamage } = this.store.tickStatusEffects();
        if (totalDamage > 0) {
            this.playerAdapter.stats.hp -= totalDamage;
            this.addMessage(`Took ${totalDamage} damage from poison!`);

            EventBus.emit(AppEvents.ENTITY_DAMAGED, {
                entityId: this.playerAdapter.id,
                damage: totalDamage,
                remainingHp: Math.max(0, this.playerAdapter.stats.hp),
            });

            if (this.playerAdapter.stats.hp <= 0) {
                this.playerAdapter.stats.hp = 0;
                this.addMessage('You fainted from poison!');
                this.store.setEndReason('defeat');
                this.stop();
                return;
            }
        }

        // Weather tick
        const weatherTick = this.store.tickWeather();
        if (weatherTick === 'sandstorm' || weatherTick === 'hail') {
            // Deal 1 damage to entities not immune
            const isImmune = (entity: DungeonEntity) => {
                const types = entity.stats.types;
                if (weatherTick === 'sandstorm') {
                    return types.some(t => t === 'Rock' || t === 'Ground' || t === 'Steel');
                }
                return types.some(t => t === 'Ice');
            };

            if (!isImmune(this.playerAdapter)) {
                this.playerAdapter.stats.hp -= 1;
                this.addMessage(`The ${weatherTick} buffets you! Lost 1 HP.`);
                EventBus.emit(AppEvents.ENTITY_DAMAGED, {
                    entityId: this.playerAdapter.id,
                    damage: 1,
                    remainingHp: Math.max(0, this.playerAdapter.stats.hp),
                });
            }

            for (const enemy of this.enemies) {
                if (!isImmune(enemy) && enemy.stats.hp > 0) {
                    enemy.stats.hp -= 1;
                    if (enemy.stats.hp <= 0) {
                        enemy.stats.hp = 0;
                        this.addMessage(`${enemy.speciesName} fainted from the ${weatherTick}!`);
                        if (enemy.playFaint) await enemy.playFaint();
                        this.removeEntity(enemy);
                    }
                }
            }

            if (this.playerAdapter.stats.hp <= 0) {
                this.playerAdapter.stats.hp = 0;
                this.addMessage(`You fainted from the ${weatherTick}!`);
                this.store.setEndReason('defeat');
                this.stop();
                return;
            }
        }

        // Reinforcement spawning
        if (
            this.store.turnNumber() > 0 &&
            this.store.turnNumber() % REINFORCEMENT_INTERVAL === 0 &&
            this.enemies.length < MAX_ENEMIES &&
            this.spawnerScene && this.spawnerTiles && this.spawnerLoader && this.spawnerPool
        ) {
            const newEnemy = await EnemySpawner.spawnSingleEnemy(
                this.spawnerScene,
                this.spawnerTiles,
                this.entityGrid,
                this.spawnerLoader,
                this.spawnerPool,
                this.playerAdapter.position,
                this.enemies.length,
            );

            if (newEnemy) {
                this.enemies.push(newEnemy);
                this.entityGrid.add(newEnemy);
                this.ppTracker.initEntity(newEnemy.id, newEnemy.moves);
                this.addMessage('Something is stirring...');
            }
        }
    }

    private applyStruggleDamage(attacker: DungeonEntity, action: { direction?: string; targetPosition?: GridPosition }): void {
        // Struggle hits adjacent target in the facing direction
        if (!action.direction) return;

        const dirOffsets: Record<string, GridPosition> = {
            'up': { x: 0, y: -1 },
            'up-right': { x: 1, y: -1 },
            'right': { x: 1, y: 0 },
            'down-right': { x: 1, y: 1 },
            'down': { x: 0, y: 1 },
            'down-left': { x: -1, y: 1 },
            'left': { x: -1, y: 0 },
            'up-left': { x: -1, y: -1 },
        };

        const offset = dirOffsets[action.direction];
        if (!offset) return;

        const targetPos = { x: attacker.position.x + offset.x, y: attacker.position.y + offset.y };
        const target = this.getEntityAt(targetPos);
        if (!target || target.id === attacker.id) return;

        // Struggle does fixed low damage
        target.stats.hp -= STRUGGLE_POWER;
        this.addMessage(`${attacker.speciesName} used Struggle! ${target.speciesName} took ${STRUGGLE_POWER} damage!`);

        EventBus.emit(AppEvents.ENTITY_DAMAGED, {
            entityId: target.id,
            damage: STRUGGLE_POWER,
            remainingHp: Math.max(0, target.stats.hp),
        });

        if (target.stats.hp <= 0) {
            target.stats.hp = 0;
            this.addMessage(`${target.speciesName} fainted!`);
            EventBus.emit(AppEvents.ENTITY_DEFEATED, {
                entityId: target.id,
                defeatedBy: attacker.id,
            });
            this.removeEntity(target);
        }

        // Struggle recoil
        attacker.stats.hp -= STRUGGLE_POWER;
        this.addMessage(`${attacker.speciesName} is damaged by recoil!`);
    }

    private findRandomWalkableTile(): GridPosition | null {
        // Standard PMD dungeon dimensions
        const width = 56;
        const height = 32;
        const maxAttempts = 200;

        for (let i = 0; i < maxAttempts; i++) {
            const x = Math.floor(Math.random() * width);
            const y = Math.floor(Math.random() * height);
            const pos = { x, y };
            if (this.isWalkable(pos) && !this.getEntityAt(pos)) {
                return pos;
            }
        }
        return null;
    }

    private async processEntity(entity: DungeonEntity): Promise<void> {
        const action = await entity.waitForAction(this);
        const oldPos = { ...entity.position };
        await entity.executeAction(action, this);

        if (action.type === 'move' && action.targetPosition) {
            this.entityGrid.moveEntity(entity, oldPos, action.targetPosition);
        }

        // Resolve combat after ally attack
        if (action.type === 'attack') {
            const results = CombatResolver.resolve(entity, action, this);
            this.emitParticleForCombat(results);
            await this.handleDefeatedEntities(results);
        }
        this.store.syncEntities(this.snapshotEntities());
    }

    private getSortedEnemies(): DungeonEntity[] {
        const playerPos = this.playerAdapter.position;
        return [...this.enemies].sort((a, b) => {
            const distA = Math.abs(a.position.x - playerPos.x) + Math.abs(a.position.y - playerPos.y);
            const distB = Math.abs(b.position.x - playerPos.x) + Math.abs(b.position.y - playerPos.y);
            return distA - distB;
        });
    }

    private snapshotEntities(): DungeonEntitySnapshot[] {
        const snapshots: DungeonEntitySnapshot[] = [];

        // Player
        snapshots.push({
            id: this.playerAdapter.id,
            speciesName: this.playerAdapter.speciesName,
            pokemonId: this.playerAdapter.pokemonId,
            position: { ...this.playerAdapter.position },
            direction: this.playerAdapter.direction,
            stats: { ...this.playerAdapter.stats },
            moves: [...this.playerAdapter.moves],
            moveSlots: this.ppTracker.getMoveSlotsForEntity(this.playerAdapter.id),
            isPlayer: true,
            isAlly: false,
        });

        // Enemies
        for (const enemy of this.enemies) {
            if (enemy.stats.hp <= 0) continue;
            snapshots.push({
                id: enemy.id,
                speciesName: enemy.speciesName,
                pokemonId: enemy.pokemonId,
                position: { ...enemy.position },
                direction: enemy.direction,
                stats: { ...enemy.stats },
                moves: [...enemy.moves],
                moveSlots: this.ppTracker.getMoveSlotsForEntity(enemy.id),
                isPlayer: false,
                isAlly: enemy.isAlly,
            });
        }

        return snapshots;
    }

    private yieldFrame(): Promise<void> {
        return new Promise(resolve => requestAnimationFrame(() => resolve()));
    }

    // TurnEngineContext implementation
    getEntityAt(pos: GridPosition): DungeonEntity | undefined {
        return this.entityGrid.getAt(pos);
    }

    canMoveTo(entity: DungeonEntity, pos: GridPosition): boolean {
        // Check if tile is walkable
        const tile = this.dataManager.getTileAt(pos.x, pos.y);
        if (!tile || tile.type === 0) return false; // wall

        // Check if another entity occupies the tile
        const occupant = this.entityGrid.getAt(pos);
        if (occupant && occupant.id !== entity.id) return false;

        return true;
    }

    getTurnNumber(): number {
        return this.store.turnNumber();
    }

    getPhase(): TurnPhase {
        return this.store.phase();
    }

    addMessage(msg: string): void {
        this.store.addMessage(msg);
    }

    isWalkable(pos: GridPosition): boolean {
        const tile = this.dataManager.getTileAt(pos.x, pos.y);
        return !!tile && tile.type !== 0;
    }

    removeEntity(entity: DungeonEntity): void {
        this.entityGrid.remove(entity);
        this.ppTracker.removeEntity(entity.id);
        this.enemies = this.enemies.filter(e => e.id !== entity.id);
        entity.destroy();
    }

    canEntityUseMove(entityId: string, moveName: string): boolean {
        return this.ppTracker.canUseMove(entityId, moveName);
    }

    getWeather(): string | null {
        return this.store.currentWeather?.() ?? null;
    }

    isRunning(): boolean {
        return this.playerAdapter.isRunMode;
    }

    getEntitiesById(id: string): DungeonEntity | undefined {
        if (id === this.playerAdapter.id) return this.playerAdapter;
        return this.enemies.find(e => e.id === id);
    }

    private markTilesAroundPlayer(pos?: GridPosition): void {
        pos = pos ?? this.playerAdapter.position;
        const explored: { x: number; y: number }[] = [];
        for (let dx = -5; dx <= 5; dx++) {
            for (let dy = -5; dy <= 5; dy++) {
                explored.push({ x: pos.x + dx, y: pos.y + dy });
            }
        }
        this.store.markExplored(explored);
    }

    private checkWeatherMove(moveName: string): void {
        const WEATHER_MOVES: Record<string, WeatherType> = {
            'Sunny Day': 'sunny',
            'Rain Dance': 'rain',
            'Sandstorm': 'sandstorm',
            'Hail': 'hail',
            'Snowscape': 'hail',
        };
        const weatherType = WEATHER_MOVES[moveName];
        if (weatherType) {
            this.store.setWeather(weatherType, 10);
            this.addMessage(`The weather changed to ${weatherType}!`);
        }
    }

    private async decideEnemyActions(enemies: DungeonEntity[]): Promise<{ enemy: DungeonEntity; action: EntityAction; oldPos: GridPosition }[]> {
        const claimed = new Set<string>();

        // Pre-claim all current enemy positions
        for (const enemy of enemies) {
            claimed.add(`${enemy.position.x},${enemy.position.y}`);
        }

        const enemyActions: { enemy: DungeonEntity; action: EntityAction; oldPos: GridPosition }[] = [];

        for (const enemy of enemies) {
            if (!this.running) break;

            // Remove own claim so it can "leave" its current tile
            const ownKey = `${enemy.position.x},${enemy.position.y}`;
            claimed.delete(ownKey);

            // Pass context with claimed positions
            const claimedContext = this.withClaimedPositions(claimed);
            const action = await enemy.waitForAction(claimedContext);
            enemyActions.push({ enemy, action, oldPos: { ...enemy.position } });

            // Claim the target position (or re-claim current if not moving)
            if (action.type === 'move' && action.targetPosition) {
                claimed.add(`${action.targetPosition.x},${action.targetPosition.y}`);
            } else {
                claimed.add(ownKey);
            }
        }

        return enemyActions;
    }

    private withClaimedPositions(claimed: Set<string>): TurnEngineContext {
        const self = this;
        return {
            getEntityAt: (pos) => self.getEntityAt(pos),
            canMoveTo: (entity, pos) => {
                if (claimed.has(`${pos.x},${pos.y}`)) return false;
                return self.canMoveTo(entity, pos);
            },
            isWalkable: (pos) => self.isWalkable(pos),
            getTurnNumber: () => self.getTurnNumber(),
            getPhase: () => self.getPhase(),
            addMessage: (msg) => self.addMessage(msg),
            removeEntity: (entity) => self.removeEntity(entity),
            canEntityUseMove: (entityId, moveName) => self.canEntityUseMove(entityId, moveName),
            getWeather: () => self.getWeather(),
            getEntitiesById: (id) => self.getEntitiesById(id),
            isRunning: () => self.isRunning(),
        };
    }

    private emitParticleForCombat(results: CombatResult[]): void {
        const TILE_SIZE = DungeonConfig.TILE.TILE_SIZE;

        for (const result of results) {
            if (!result.particleKey) continue;

            const atkPos = result.attackerPosition;
            const tgtPos = result.targetPosition;

            switch (result.animationType) {
                case 'melee': {
                    // Play once at target position
                    const pos = tgtPos ?? atkPos;
                    if (!pos) break;
                    EventBus.emit(AppEvents.PLAY_PARTICLE, {
                        key: result.particleKey,
                        mode: 'once' as const,
                        worldX: (pos.x + 0.5) * TILE_SIZE,
                        worldY: (pos.y + 0.5) * TILE_SIZE,
                    });
                    break;
                }

                case 'projectile': {
                    // Travel from attacker to target
                    if (!atkPos || !tgtPos) break;
                    EventBus.emit(AppEvents.PLAY_PARTICLE, {
                        key: result.particleKey,
                        mode: 'to' as const,
                        worldX: (atkPos.x + 0.5) * TILE_SIZE,
                        worldY: (atkPos.y + 0.5) * TILE_SIZE,
                        targetWorldX: (tgtPos.x + 0.5) * TILE_SIZE,
                        targetWorldY: (tgtPos.y + 0.5) * TILE_SIZE,
                    });
                    break;
                }

                case 'special': {
                    // Play once at attacker position
                    if (!atkPos) break;
                    EventBus.emit(AppEvents.PLAY_PARTICLE, {
                        key: result.particleKey,
                        mode: 'once' as const,
                        worldX: (atkPos.x + 0.5) * TILE_SIZE,
                        worldY: (atkPos.y + 0.5) * TILE_SIZE,
                    });
                    break;
                }

                case 'status': {
                    // Play once at target (if exists) or attacker position
                    const pos = tgtPos ?? atkPos;
                    if (!pos) break;
                    EventBus.emit(AppEvents.PLAY_PARTICLE, {
                        key: result.particleKey,
                        mode: 'once' as const,
                        worldX: (pos.x + 0.5) * TILE_SIZE,
                        worldY: (pos.y + 0.5) * TILE_SIZE,
                    });
                    break;
                }
            }
        }
    }

    private async handleDefeatedEntities(results: CombatResult[]): Promise<void> {
        for (const result of results) {
            if (!result.targetDefeated || !result.targetId) continue;
            const defeated = this.getEntitiesById(result.targetId);
            if (!defeated) continue;

            if (defeated.playFaint) {
                await defeated.playFaint();
            }
            this.removeEntity(defeated);
        }
    }
}
