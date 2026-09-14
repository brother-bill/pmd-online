import type { Scene } from 'phaser';
import { manhattan } from '../grid-util';
import type { Tile } from '../../dungeon-mystery';
import type { PokemonLoaderService } from '../dungeon-player/pokemon-loader.service';
import { PMDAnimationDriver } from '../dungeon-player/pmd-animation-driver';
import type { PokemonConfig } from '../../../config/pokemon.config';
import type { EntityGrid } from './entity-grid';
import { EnemyEntity } from './enemy-entity';
import type { DungeonEntity, GridPosition } from './entity-types';
import { createEntityStats, getDefaultMoveset } from './entity-stats-factory';
import { chance, gameplayRng, randInt } from '../rng';
import { BALANCE } from '../../../config/balance.config';
import { animationsForMoves } from '../../../config/sprite-animation-sets';
import { clampSpawnLevel } from '../../../config/dungeon-registry';


export interface SpawnOptions {
    /** Inclusive enemy level range (doc 02 §3: DL−2..DL+2 across floors). */
    levelMin: number;
    levelMax: number;
    /**
     * The dungeon this floor belongs to, so an explicit `SpawnEntry.level`
     * can be fitted to it (clampSpawnLevel). Absent → explicit levels are
     * taken as-is (free-roam/debug, which has no dungeon curve to fit).
     */
    dungeonLevel?: number;
    floorNumber?: number;
    /** Total regular floors, so the level ramp is fitted to THIS dungeon's
     *  length (they vary from 5 to 100 — see floorsForDungeon). */
    totalFloors?: number;
}

/**
 * A live enemy's state, captured before a mid-run turn-system rebuild so the
 * floor can be restored exactly rather than re-spawned (see respawnCarried).
 */
export interface EnemyCarry {
    id: string;
    species: string;
    pokemonId: string;
    level: number;
    hp: number;
    position: GridPosition;
    direction: string;
    moves: string[];
    shiny: boolean;
}

/** Snapshot the live enemies for a rebuild on the SAME floor. */
export function captureEnemyCarry(enemies: readonly DungeonEntity[]): EnemyCarry[] {
    return enemies
        .filter(e => e.stats.hp > 0)
        .map(e => ({
            id: e.id,
            species: e.speciesName,
            pokemonId: e.pokemonId,
            level: e.stats.level,
            hp: e.stats.hp,
            position: { ...e.position },
            direction: e.direction,
            moves: [...e.moves],
            shiny: e.isShiny === true,
        }));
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

/**
 * The level this pool entry actually spawns at. An explicit level from the
 * spawn table is a RELATIVE hint and gets fitted to the dungeon's own curve —
 * the EoS import carries the original games' absolute levels, which put a
 * level-43 Starmie on a DL-12 floor (see clampSpawnLevel).
 */
function spawnLevelFor(species: PokemonConfig, options?: SpawnOptions): number {
    const explicit = (species as { level?: number }).level;
    if (explicit === undefined) return rollLevel(options);
    if (options?.dungeonLevel === undefined || options.floorNumber === undefined) {
        return explicit;
    }
    return clampSpawnLevel(
        explicit,
        options.dungeonLevel,
        options.floorNumber,
        options.totalFloors,
    );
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
                // Unified format (doc 16): an EoS band entry proposes its own
                // level, fitted to this dungeon's curve;
                // otherwise roll the per-floor formula range.
                const level = spawnLevelFor(species, options);
                const shiny = chance(BALANCE.shinySpawnChance);
                return { pos, species, level, shiny, index: i };
            })
            .filter((task): task is NonNullable<typeof task> => task !== null);

        // Load all Pokemon sprites + movesets in parallel
        const results = await Promise.allSettled(
            spawnTasks.map(async task => {
                // The moveset now decides which animations get loaded
                // (animationsForMoves), so it is resolved BEFORE the sprite
                // rather than alongside it. It reads bundled learnset data
                // and draws no rng, so the seeded stream is untouched and
                // this costs no extra round trip — the spawns still load
                // in parallel with each other.
                const moves = await getDefaultMoveset(task.species.name, task.level);
                const manager = await pokemonLoader.loadPokemon(
                    scene,
                    task.species.id,
                    task.species.name,
                    { shiny: task.shiny, animations: animationsForMoves(moves) },
                );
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

            // The tile was reserved before the async sprite load — if
            // anything took it meanwhile, drop this spawn rather than
            // stacking two mons on one tile.
            if (!entityGrid.add(enemy)) {
                enemy.destroy();
                continue;
            }
            enemies.push(enemy);
        }

        return enemies;
    }

    /**
     * Rebuild enemies from a mid-run snapshot instead of spawning fresh
     * (doc 02 §5). A rebuild of the turn system on a floor you're still
     * standing on — any mid-run leader/sprite swap — used to re-run
     * `spawnEnemies`, which re-rolls the whole roster: every enemy back at
     * full HP on its original spawn tile, mid-fight. The floor visibly reset.
     *
     * Draws NO rng: the snapshot is the authority, so a rebuild can't shift
     * the seeded stream out from under a party.
     */
    static async respawnCarried(
        scene: Scene,
        entityGrid: EntityGrid,
        pokemonLoader: PokemonLoaderService,
        carry: readonly EnemyCarry[],
    ): Promise<EnemyEntity[]> {
        const results = await Promise.allSettled(
            carry.map(async entry => {
                const manager = await pokemonLoader.loadPokemon(
                    scene,
                    entry.pokemonId,
                    entry.species,
                    { shiny: entry.shiny, animations: animationsForMoves(entry.moves) },
                );
                return { entry, manager };
            }),
        );

        const enemies: EnemyEntity[] = [];
        for (const result of results) {
            if (result.status !== 'fulfilled' || !result.value.manager) continue;
            const { entry, manager } = result.value;
            const stats = createEntityStats(entry.species, entry.level);
            stats.hp = Math.max(0, Math.min(stats.maxHp, entry.hp));
            const driver = new PMDAnimationDriver(scene, manager);
            const enemy = new EnemyEntity(
                entry.id,
                entry.species,
                entry.pokemonId,
                { ...entry.position },
                scene,
                driver,
                stats,
                [...entry.moves],
            );
            enemy.isShiny = entry.shiny;
            enemy.direction = entry.direction as typeof enemy.direction;
            if (!entityGrid.add(enemy)) {
                enemy.destroy();
                continue;
            }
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
                const level = spawnLevelFor(species, options);
                const shiny = chance(BALANCE.shinySpawnChance);
                return { pos, species, level, shiny, index: i };
            })
            .filter((task): task is NonNullable<typeof task> => task !== null);

        const results = await Promise.allSettled(
            spawnTasks.map(async task => {
                // Moveset first — it picks the animation set (see spawnEnemies).
                const moves = await getDefaultMoveset(task.species.name, task.level);
                const manager = await pokemonLoader.loadPokemon(
                    scene,
                    task.species.id,
                    task.species.name,
                    { shiny: task.shiny, animations: animationsForMoves(moves) },
                );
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
            if (!entityGrid.add(enemy)) {
                enemy.destroy();
                continue;
            }
            enemies.push(enemy);
        }
        return enemies;
    }

    /**
     * Spawn one enemy ON or NEXT TO a tile — the Summon and Pokémon traps
     * (doc 30 §1.2), which put their mobs where the victim is standing
     * rather than across the floor like a reinforcement.
     *
     * `radius` 0 means that exact tile (the Pokémon trap turns the item on
     * it into the Pokémon); larger rings out from it, nearest tiles first,
     * so a summon crowds the stepper the way EoS does.
     */
    static async spawnEnemyNear(
        scene: Scene,
        listTiles: Tile[][],
        entityGrid: EntityGrid,
        pokemonLoader: PokemonLoaderService,
        enemyPool: PokemonConfig[],
        center: GridPosition,
        radius: number,
        existingEnemyCount: number,
        options?: SpawnOptions,
    ): Promise<EnemyEntity | null> {
        const species = pickSpecies(enemyPool);
        if (!species) return null;

        const candidates: GridPosition[] = [];
        for (let dx = -radius; dx <= radius; dx++) {
            for (let dy = -radius; dy <= radius; dy++) {
                const pos = { x: center.x + dx, y: center.y + dy };
                const tile = listTiles[pos.x]?.[pos.y];
                // Plain floor only (raw TERRAIN_NORMAL=1), same rule the
                // reinforcement path uses — no stranding on water or lava.
                if (!tile || tile.terrain_flags.terrain_type !== 1) continue;
                if (entityGrid.getAt(pos)) continue;
                candidates.push(pos);
            }
        }
        candidates.sort(
            (a, b) => manhattan(a, center) - manhattan(b, center),
        );
        for (const pos of candidates) {
            const enemy = await this.buildEnemy(
                scene,
                species,
                pos,
                pokemonLoader,
                existingEnemyCount,
                options,
            );
            if (enemy) return enemy;
        }
        return null;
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

            const enemy = await this.buildEnemy(
                scene,
                species,
                pos,
                pokemonLoader,
                existingEnemyCount,
                options,
            );
            if (enemy) return enemy;
        }

        return null;
    }

    /**
     * Roll and build one mid-floor enemy on a tile already chosen as free.
     * Shared by the reinforcement path and the trap summons so both draw the
     * same values in the same order (shiny, then level) — the stream must
     * advance identically on every peer (doc 10 §2).
     */
    private static async buildEnemy(
        scene: Scene,
        species: PokemonConfig,
        pos: GridPosition,
        pokemonLoader: PokemonLoaderService,
        existingEnemyCount: number,
        options?: SpawnOptions,
    ): Promise<EnemyEntity | null> {
        try {
            // Host-only path in MP (spawns are announced) — the shiny flag
            // rides the enemyReinforced event to the party
            const shiny = chance(BALANCE.shinySpawnChance);
            // Both seeded draws (shiny, then level) are taken here, BEFORE
            // the sprite load, so the stream advances by the same amount
            // whether or not the CDN hands back a manager — the level is
            // also what picks the moveset, and the moveset is what picks
            // the animation set.
            const level = rollLevel(options);
            const moves = await getDefaultMoveset(species.name, level);
            const manager = await pokemonLoader.loadPokemon(scene, species.id, species.name, {
                shiny,
                animations: animationsForMoves(moves),
            });
            if (!manager) return null;

            const stats = createEntityStats(species.name, level);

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
            return null;
        }
    }
}
