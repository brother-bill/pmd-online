import type { Scene } from 'phaser';
import { manhattan } from '../grid-util';
import type { Tile } from '../../dungeon-mystery';
import type { PokemonLoaderService } from '../dungeon-player/pokemon-loader.service';
import { PMDAnimationDriver } from '../dungeon-player/pmd-animation-driver';
import type { PokemonConfig } from '../../../config/pokemon.config';
import type { EntityGrid } from './entity-grid';
import { EnemyEntity } from './enemy-entity';
import type { GridPosition } from './entity-types';
import { createEntityStats, getDefaultMoveset } from './entity-stats-factory';
import { chance, gameplayRng, randInt } from '../rng';
import { BALANCE } from '../../../config/balance.config';


export interface SpawnOptions {
    /** Inclusive enemy level range (doc 02 §3: DL−2..DL+2 across floors). */
    levelMin: number;
    levelMax: number;
}

/** Weighted roulette when pool entries carry a `weight`; uniform otherwise. */
function pickSpecies(pool: PokemonConfig[]): PokemonConfig | undefined {
    if (pool.length === 0) return undefined;
    const weights = pool.map(p => Math.max(1, (p as { weight?: number }).weight ?? 1));
    const total = weights.reduce((a, b) => a + b, 0);
    let roll = gameplayRng() * total;
    for (let i = 0; i < pool.length; i++) {
        roll -= weights[i];
        if (roll <= 0) return pool[i];
    }
    return pool[pool.length - 1];
}

function rollLevel(options?: SpawnOptions): number {
    if (!options) return 2 + randInt(5); // legacy debug range 2-6
    const span = options.levelMax - options.levelMin + 1;
    return options.levelMin + randInt(span);
}

export class EnemySpawner {
    static getMonsterSpawnLocations(listTiles: Tile[][]): GridPosition[] {
        const locations: GridPosition[] = [];
        for (let x = 0; x < listTiles.length; x++) {
            for (let y = 0; y < listTiles[x].length; y++) {
                if (listTiles[x][y].spawn_or_visibility_flags.f_monster) {
                    locations.push({ x, y });
                }
            }
        }
        return locations;
    }

    static async spawnEnemies(
        scene: Scene,
        listTiles: Tile[][],
        entityGrid: EntityGrid,
        pokemonLoader: PokemonLoaderService,
        enemyPool: PokemonConfig[],
        options?: SpawnOptions,
    ): Promise<EnemyEntity[]> {
        const spawnLocations = this.getMonsterSpawnLocations(listTiles);

        // Limit spawn count
        const spawnCount = Math.min(spawnLocations.length, BALANCE.maxEnemiesPerFloor);
        const selectedLocations = spawnLocations.slice(0, spawnCount);

        // Prepare spawn tasks with pre-selected species and levels. Shiny
        // rolls happen HERE, in the synchronous seeded-stream section, so
        // every party member's client rolls the same coats (doc 10 §2).
        const spawnTasks = selectedLocations
            .filter(pos => !entityGrid.getAt(pos))
            .map((pos, i) => {
                const species = pickSpecies(enemyPool);
                if (!species) return null;
                // Unified format (doc 16): an EoS band entry fixes its own level;
                // otherwise roll the per-floor formula range.
                const level = (species as { level?: number }).level ?? rollLevel(options);
                const shiny = chance(BALANCE.shinySpawnChance);
                return { pos, species, level, shiny, index: i };
            })
            .filter((task): task is NonNullable<typeof task> => task !== null);

        // Load all Pokemon sprites + movesets in parallel
        const results = await Promise.allSettled(
            spawnTasks.map(async task => {
                const manager = await pokemonLoader.loadPokemon(
                    scene,
                    task.species.id,
                    task.species.name,
                    { shiny: task.shiny },
                );
                const moves = await getDefaultMoveset(task.species.name, task.level);
                return { ...task, manager, moves };
            }),
        );

        // Create all entities synchronously from successful loads — sprites appear at once
        const enemies: EnemyEntity[] = [];
        for (const result of results) {
            if (result.status !== 'fulfilled') continue;
            const { pos, species, level, shiny, index, manager, moves } = result.value;
            if (!manager) continue;

            const stats = createEntityStats(species.name, level);
            const driver = new PMDAnimationDriver(scene, manager);
            const enemy = new EnemyEntity(
                `enemy-${index}`,
                species.name,
                species.id.padStart(4, '0'),
                { ...pos },
                scene,
                driver,
                stats,
                moves,
            );

            enemy.isShiny = shiny;

            console.debug(
                `[Spawn] ${shiny ? '✨ SHINY ' : ''}${species.name} Lv${level} at (${pos.x},${
                    pos.y
                }) — moves: [${moves.join(', ')}] HP=${stats.hp}`,
            );

            entityGrid.add(enemy);
            enemies.push(enemy);
        }

        return enemies;
    }

    /**
     * Monster House wave: pour enemies onto the house's own free tiles.
     * Host/solo only — in MP each spawn is announced via the
     * enemyReinforced replication path, so ids must be unique per wave.
     */
    static async spawnMonsterHouseWave(
        scene: Scene,
        houseTiles: GridPosition[],
        listTiles: Tile[][],
        entityGrid: EntityGrid,
        pokemonLoader: PokemonLoaderService,
        enemyPool: PokemonConfig[],
        options?: SpawnOptions,
        waveSize = BALANCE.monsterHouseWaveSize,
    ): Promise<EnemyEntity[]> {
        // Free plain-floor tiles inside the house, shuffled with the
        // gameplay stream (host-side rolls; puppets never run this)
        const free = houseTiles.filter(pos => {
            const tile = listTiles[pos.x]?.[pos.y];
            return tile?.terrain_flags.terrain_type === 1 && !entityGrid.getAt(pos);
        });
        for (let i = free.length - 1; i > 0; i--) {
            const j = randInt(i + 1);
            [free[i], free[j]] = [free[j], free[i]];
        }
        const picks = free.slice(0, Math.min(waveSize, free.length));

        const waveStamp = Date.now();
        const spawnTasks = picks
            .map((pos, i) => {
                const species = pickSpecies(enemyPool);
                if (!species) return null;
                const level = (species as { level?: number }).level ?? rollLevel(options);
                const shiny = chance(BALANCE.shinySpawnChance);
                return { pos, species, level, shiny, index: i };
            })
            .filter((task): task is NonNullable<typeof task> => task !== null);

        const results = await Promise.allSettled(
            spawnTasks.map(async task => {
                const manager = await pokemonLoader.loadPokemon(
                    scene,
                    task.species.id,
                    task.species.name,
                    { shiny: task.shiny },
                );
                const moves = await getDefaultMoveset(task.species.name, task.level);
                return { ...task, manager, moves };
            }),
        );

        const enemies: EnemyEntity[] = [];
        for (const result of results) {
            if (result.status !== 'fulfilled') continue;
            const { pos, species, level, shiny, index, manager, moves } = result.value;
            if (!manager) continue;
            const stats = createEntityStats(species.name, level);
            const driver = new PMDAnimationDriver(scene, manager);
            const enemy = new EnemyEntity(
                `enemy-mh${index}-${waveStamp}`,
                species.name,
                species.id.padStart(4, '0'),
                { ...pos },
                scene,
                driver,
                stats,
                moves,
            );
            enemy.isShiny = shiny;
            entityGrid.add(enemy);
            enemies.push(enemy);
        }
        return enemies;
    }

    /**
     * Spawn a single reinforcement enemy at a random walkable tile far from the player.
     */
    static async spawnSingleEnemy(
        scene: Scene,
        listTiles: Tile[][],
        entityGrid: EntityGrid,
        pokemonLoader: PokemonLoaderService,
        enemyPool: PokemonConfig[],
        playerPos: GridPosition,
        existingEnemyCount: number,
        options?: SpawnOptions,
    ): Promise<EnemyEntity | null> {
        const species = pickSpecies(enemyPool);
        if (!species) return null;

        // Find a walkable tile far from the player (>10 tiles)
        const maxAttempts = 100;
        for (let attempt = 0; attempt < maxAttempts; attempt++) {
            const x = randInt(listTiles.length);
            if (!listTiles[x]) continue;
            const y = randInt(listTiles[x].length);
            if (!listTiles[x][y]) continue;

            const tile = listTiles[x][y];
            // Plain floor only (raw TERRAIN_NORMAL=1): spawning a grounded
            // species on secondary terrain (water/lava) would strand it.
            if (tile.terrain_flags.terrain_type !== 1) continue;

            const pos = { x, y };
            // Must be far from the player
            const dist = manhattan(pos, playerPos);
            if (dist < 10) continue;

            // Must not be occupied
            if (entityGrid.getAt(pos)) continue;

            try {
                // Host-only path in MP (reinforcements are announced) — the
                // shiny flag rides the enemyReinforced event to the party
                const shiny = chance(BALANCE.shinySpawnChance);
                const manager = await pokemonLoader.loadPokemon(scene, species.id, species.name, {
                    shiny,
                });
                if (!manager) continue;

                const level = rollLevel(options);
                const stats = createEntityStats(species.name, level);
                const moves = await getDefaultMoveset(species.name, level);

                const driver = new PMDAnimationDriver(scene, manager);
                const enemy = new EnemyEntity(
                    `enemy-r${existingEnemyCount}-${Date.now()}`,
                    species.name,
                    species.id.padStart(4, '0'),
                    { ...pos },
                    scene,
                    driver,
                    stats,
                    moves,
                );
                enemy.isShiny = shiny;

                console.debug(
                    `[Spawn] Reinforcement: ${shiny ? '✨ SHINY ' : ''}${species.name} Lv${level} at (${pos.x},${
                        pos.y
                    }) — moves: [${moves.join(', ')}] HP=${stats.hp}`,
                );

                return enemy;
            } catch {
                continue;
            }
        }

        return null;
    }
}
