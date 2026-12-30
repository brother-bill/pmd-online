import type { Scene } from 'phaser';
import { hashString } from '@singularity/pmd-contracts';
import { manhattan } from '../../../../shared/lib/grid/grid-util';
import type { Tile } from '../../../../shared/lib/floor-generator';
import { TerrainType } from '../../../../shared/lib/floor-generator';
import type { PokemonLoaderService } from '../../../../shared/lib/pokemon-sprite/pokemon-loader.service';
import { PMDAnimationDriver, sceneStillLive } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import type { PokemonSpriteManager } from '../../../../shared/lib/pokemon-sprite/pokemon-sprite-manager';
import type { PokemonConfig } from '../../../../shared/config/pokemon.config';
import type { EntityGrid } from './entity-grid';
import { EnemyEntity } from './enemy-entity';
import { wildFemale } from './gender';
import type { DungeonEntity, EntityStats, EntityStatus, FoeStrength } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';
import { createEntityStats, createFoeStats, createKecleonStats, getDefaultMoveset, getWildMoveset } from './entity-stats-factory';
import { wildMovesetRng } from '../wild-moveset';
import { drawsWildSleep } from '../wild-sleep';
import { layWildSleep } from './status-engine';
import { chance, mixSeed, randInt, shuffleInPlace, weightedIndex } from '../../../../shared/lib/util/rng';
import { hasSpotPattern } from '../../../../shared/lib/sprites/spot-seed';
import { isKecleonShopEnemy } from '../../../../shared/config/shops/kecleon-shop.config';
import { BALANCE } from '../../../../shared/config/balance.config';
import { animationsForMoves } from '../../../../shared/config/sprite-animation-sets';
import { clampSpawnLevel } from '../../../../shared/config/dungeon-registry';
import { canSpawnOnSecondary } from '../../config/secondary-terrain.config';
import type { SecondaryTerrainKind } from './terrain-traversal';
import { traversalFor } from './terrain-traversal';
import { getPMDSpecies, getPMDSpriteInfo, isLegendarySpecies } from '../../../../shared/lib/pokemon-data';
import type { IllusionGuise } from './entity-types';
import { wildIllusionGuise } from './illusion';
import type { ShinyRoll } from '../floor-contents';


export interface SpawnOptions {
    /**
     * Inclusive enemy level range. A run passes one level, the floor's
     * (`DungeonRunService.enemyLevelFor`: a dungeon's ramp, DL to
     * DL + `dungeonFloorLevelSpan` across its floors, less the opening ease;
     * the Pit and the raid have ramps of their own), so `levelMin ===
     * levelMax` there.
     */
    levelMin: number;
    levelMax: number;
    /**
     * More ground tiles for the floor's opening enemies, after the ones the
     * generator marked (`extraFoeSites`): the Pit floor below a rest floor.
     */
    extraTiles?: readonly GridPosition[];
    /**
     * The dungeon this floor belongs to, so an explicit `SpawnEntry.level`
     * can be fitted to it (clampSpawnLevel). Absent → explicit levels are
     * taken as-is (free-roam/debug, which has no dungeon curve to fit).
     */
    dungeonLevel?: number;
    floorNumber?: number;
    /** Total regular floors, so the level ramp is fitted to THIS dungeon's
     *  length (they vary from 3 to 98 — see floorsForDungeon). */
    totalFloors?: number;
    /**
     * What this dungeon's secondary tiles are (doc 30 §1.3). Present →
     * a share of the floor's enemies is placed on that terrain, drawn only
     * from species that can live there. Absent (free-roam/debug) → every
     * spawn is on plain ground, exactly as before.
     */
    secondaryTerrain?: SecondaryTerrainKind;
    /**
     * A salted run's shiny roll, every run but an authored one
     * (`contentsShinyRoll`, `floor-contents.ts`). Present → each spawn's
     * coat comes from it, while
     * the gameplay stream's shiny draw is still taken, so the species and
     * levels after it are the seed's. Absent → the gameplay draw decides,
     * exactly as before. `legendary` asks for a legendary's odds. Its
     * `drawn` count names the draw a shiny took (`EnemyEntity.coatDraw`).
     */
    shinyRoll?: ((legendary: boolean) => boolean) & Pick<ShinyRoll, 'drawn'>;
    /**
     * The floor's layout seed (`DungeonRunService.floorSeed`), on a run's
     * floor. Present → each wild Pokémon rolls Explorers of Sky's random
     * moveset on its own stream off this seed and its id (`wild-moveset.ts`),
     * so every client and every visit gives a body the same moves and the
     * gameplay stream is untouched. Absent (free-roam/debug, the specs) →
     * the level kit, `getDefaultMoveset`, exactly as before.
     */
    movesetSeed?: number;
    /**
     * The Hallucination omen (doc 95 §3): every wild body wears a guise off
     * the floor's spawn table, not only the holders of Illusion
     * (`wildIllusionGuise`'s `anySpecies`). Absent or false → Illusion's own
     * rule, exactly as before.
     */
    hallucination?: boolean;
    /**
     * The percent chance that each OPENING enemy is asleep
     * (`floorWildSleepPercent`), drawn on its own stream off `movesetSeed`.
     * Only `spawnEnemies` reads it: a reinforcement, a Monster House wave, a
     * trap's summons and a boss's add all come in awake. Absent or 0 →
     * nobody sleeps, exactly as before.
     */
    sleepPercent?: number;
    /**
     * What the floor makes of every wild body (`DungeonRunService.foeStrengthOn`,
     * doc 106 §3.1), on whichever path it comes in. Absent (everywhere but a
     * Pit in the order of the day) → as strong as its species, as before.
     */
    strength?: FoeStrength;
}

/**
 * Lay an opening enemy asleep if its draw says so (`wild-sleep.ts`). Never
 * on a Monster House's own tiles: a house wakes as one.
 */
function layOpeningSleep(enemy: EnemyEntity, tile: Tile | undefined, options?: SpawnOptions): void {
    if (options?.movesetSeed === undefined || !options.sleepPercent) return;
    if (tile?.terrain_flags.f_in_monster_house) return;
    if (drawsWildSleep(options.movesetSeed, enemy.id, options.sleepPercent)) layWildSleep(enemy);
}

/**
 * A wild spawn's moveset: EoS's roll for a run's floor (`movesetSeed`), the
 * level kit otherwise. Every path that builds a wild body asks here, the
 * party follower's roster repair included, so the host's body and each
 * follower's copy of it know the same moves.
 */
export function spawnMovesetFor(
    species: string,
    level: number,
    enemyId: string,
    options?: Pick<SpawnOptions, 'movesetSeed'>,
): Promise<string[]> {
    return options?.movesetSeed === undefined
        ? getDefaultMoveset(species, level)
        : getWildMoveset(species, level, wildMovesetRng(options.movesetSeed, enemyId));
}

/**
 * Illusion (#6486, part 19, `illusion.ts`): the guise a wild body wears on
 * this floor, and the pool entry its sprite is loaded as (the guise's, or
 * its own). Every path that builds a wild body asks here, the party
 * follower's roster repair included, so every copy of a body wears the same
 * one. Under `hallucination` every body gets one (doc 95 §3). Draws nothing
 * from the gameplay stream.
 */
export function wildSpawnLook(
    species: PokemonConfig,
    pool: readonly PokemonConfig[],
    enemyId: string,
    options?: Pick<SpawnOptions, 'movesetSeed' | 'hallucination'>,
): { guise?: IllusionGuise; sprite: PokemonConfig } {
    const guise = wildIllusionGuise(species.name, pool, options?.movesetSeed, enemyId, options?.hallucination);
    const sprite = guise ? pool.find(entry => entry.name === guise.species) : undefined;
    return sprite && guise ? { guise, sprite } : { sprite: species };
}

/** Salts the spot seed apart from the moveset and guise streams on the same floor seed and id. */
const WILD_SPOT_SALT = 0x5b1d_0327;

/**
 * A wild Spinda's spot seed (doc 94 §7): its pattern, off the floor's seed
 * and its id, as its moveset and guise are (`spawnMovesetFor`,
 * `wildSpawnLook`). Every path that builds a wild body asks here, the party
 * follower's copy included, so every client and every visit paints the same
 * body with the same spots, and nothing is on the wire. Draws nothing from
 * the gameplay stream. Undefined for any other species, and with no floor
 * seed (free roam, debug, the specs), where Spinda wears SpriteCollab's own
 * spots. Never 0, which is not a seed. The seed is the BODY's species', so
 * an Illusion holder in a Spinda guise wears the stock spots.
 */
export function wildSpotSeed(
    species: string,
    enemyId: string,
    options?: Pick<SpawnOptions, 'movesetSeed'>,
): number | undefined {
    if (!hasSpotPattern(species) || options?.movesetSeed === undefined) return undefined;
    return mixSeed(mixSeed(options.movesetSeed, WILD_SPOT_SALT), hashString(enemyId)) >>> 0 || 1;
}

/**
 * The spot seed a body's SPRITE is loaded with: its own (`wildSpotSeed`),
 * unless it is drawn as a species with no spots to paint. A Spinda under
 * the Hallucination omen can wear any face on its floor, and a seed handed
 * to that species' sheets would paint spots on them.
 */
export function drawnSpotSeed(drawn: string, spotSeed: number | undefined): number | undefined {
    return hasSpotPattern(drawn) ? spotSeed : undefined;
}

/**
 * One wild Pokémon's shiny coat. The gameplay draw is ALWAYS taken: it is
 * part of the stream every later species and level is rolled on, so a
 * floor whose coats reroll (`SpawnOptions.shinyRoll`) still deals the
 * seed's roster.
 *
 * A legendary or mythical rolls `BALANCE.legendaryShinyChance` instead of
 * the wild `BALANCE.shinySpawnChance` (owner, 2026-12-12; the two are the
 * same 1 in 1,024 since 2026-12-19): a shiny legendary is the sure prize of
 * a Pit trial and the weekly raid, and a rare find anywhere else. It is
 * still ONE draw either way, so the stream after it, and every other
 * spawn's coat, species and level, stays the seed's.
 *
 * `coatDraw` is the salted roll's draw for a shiny (`ShinyRoll.drawn`), and
 * absent on a plain spawn or a floor with no salted roll.
 */
function rollShiny(species: string, options?: SpawnOptions): { shiny: boolean; coatDraw?: number } {
    const legendary = isLegendarySpecies(species);
    const seeded = chance(legendary ? BALANCE.legendaryShinyChance : BALANCE.shinySpawnChance);
    const roll = options?.shinyRoll;
    if (!roll) return { shiny: seeded };
    const shiny = roll(legendary);
    const drawn = roll.drawn;
    return shiny && drawn !== undefined ? { shiny, coatDraw: drawn - 1 } : { shiny };
}

/** A candidate spawn tile and whether it is secondary terrain. */
export interface SpawnTile {
    x: number;
    y: number;
    secondary: boolean;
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
    /** A wild Spinda's spot seed (`EnemyEntity.spotSeed`). */
    spotSeed?: number;
    isPassive?: boolean;
    /**
     * The live stats, stat stages and speed changes included (a deep copy).
     * Rebuilt from the species instead, a switch restored every foe's
     * lowered Defense and an outlaw's mission edge (2026-12-04 audit).
     */
    stats?: EntityStats;
    /** Sleep, paralysis, confusion… a switch is no cure for a foe either. */
    statuses?: EntityStatus[];
    heldItem?: string | null;
    /** Kecleon's own ring tile (`DungeonEntity.shopPost`). */
    shopPost?: GridPosition;
    /** The AI's memory of the leader (`EnemyEntity.lastKnownPlayerPos`). */
    lastKnownPlayerPos?: GridPosition;
    turnsSinceLastSeen?: number;
}

/** What the carry reads off a body beyond `DungeonEntity` (the AI's memory). */
type CarriedEnemy = DungeonEntity & {
    lastKnownPlayerPos?: GridPosition;
    turnsSinceLastSeen?: number;
};

/**
 * Snapshot the live enemies for a rebuild on the SAME floor (a leader
 * switch, the faint cascade): everything a foe is on this floor, so the
 * rebuilt one is the same foe in the same state, not its spawn.
 */
export function captureEnemyCarry(enemies: readonly CarriedEnemy[]): EnemyCarry[] {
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
            ...(e.spotSeed !== undefined ? { spotSeed: e.spotSeed } : {}),
            isPassive: e.isPassive,
            stats: structuredClone(e.stats),
            statuses: structuredClone(e.statuses ?? []),
            heldItem: e.heldItem ?? null,
            ...(e.shopPost ? { shopPost: { ...e.shopPost } } : {}),
            ...(e.lastKnownPlayerPos ? { lastKnownPlayerPos: { ...e.lastKnownPlayerPos } } : {}),
            ...(e.turnsSinceLastSeen !== undefined ? { turnsSinceLastSeen: e.turnsSinceLastSeen } : {}),
        }));
}

/**
 * Can this species live on a secondary tile of the given kind?
 *
 * Memoized per species name because a floor asks the same question for the
 * whole pool on every water tile, and the answer is a property of the dex.
 * "Any ability slot counts" matches createEntityStats: PMD terrain rules go
 * by what the species CAN be, not by the ability it happened to roll.
 */
const secondaryEligibility = new Map<string, boolean>();

function livesOnSecondary(speciesName: string, kind: SecondaryTerrainKind): boolean {
    const key = `${kind}:${speciesName}`;
    const cached = secondaryEligibility.get(key);
    if (cached !== undefined) return cached;
    const species = getPMDSpecies(speciesName);
    const eligible = species
        ? canSpawnOnSecondary(
              traversalFor(species.types, Object.values(species.abilities)),
              kind,
          )
        : false;
    secondaryEligibility.set(key, eligible);
    return eligible;
}

/** A pool entry's share of the roulette: its `weight`, 1 without one. */
const spawnWeight = (entry: PokemonConfig): number => Math.max(1, (entry as { weight?: number }).weight ?? 1);

/** Weighted roulette when pool entries carry a `weight`; uniform otherwise. */
function pickSpecies(pool: PokemonConfig[]): PokemonConfig | undefined {
    if (pool.length === 0) return undefined;
    return pool[weightedIndex(pool.map(spawnWeight))];
}

/** The `count` entries `pickSpecies` is likeliest to draw, equal ones in pool order. Draws nothing. */
export function likeliestSpawns(pool: readonly PokemonConfig[], count: number): readonly PokemonConfig[] {
    return [...pool].sort((a, b) => spawnWeight(b) - spawnWeight(a)).slice(0, count);
}

/** The debug range with no spawn options: levels 2 to 6. */
const LEGACY_LEVELS = { min: 2, count: 5 } as const;

function rollLevel(options?: SpawnOptions): number {
    if (!options) return LEGACY_LEVELS.min + randInt(LEGACY_LEVELS.count);
    const span = options.levelMax - options.levelMin + 1;
    return options.levelMin + randInt(span);
}

/**
 * The level this pool entry actually spawns at. An explicit level from the
 * spawn table is a RELATIVE hint and gets fitted to the dungeon's own curve —
 * the EoS import carries the original games' absolute levels, which put a
 * level-43 Starmie on a DL-12 floor (see clampSpawnLevel).
 */
export function spawnLevelFor(species: PokemonConfig, options?: SpawnOptions): number {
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

/**
 * The highest level `spawnLevelFor` can give this pool entry. Draws nothing:
 * an entry with a level of its own is fitted without a roll.
 */
export function topSpawnLevelFor(species: PokemonConfig, options?: SpawnOptions): number {
    if ((species as { level?: number }).level !== undefined) return spawnLevelFor(species, options);
    return options ? options.levelMax : LEGACY_LEVELS.min + LEGACY_LEVELS.count - 1;
}

/** The latest a call made now may wait for its sprites, on `performance.now()`'s clock. */
export const spawnArtDeadline = (holdMs: number = BALANCE.spawnSpriteHoldMs): number => performance.now() + holdMs;

/** `work`'s result, or undefined once `ms` have passed. A result already in wins over a bound of 0. */
async function within<T>(work: Promise<T>, ms: number): Promise<T | undefined> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const bound = new Promise<undefined>(resolve => {
        timer = setTimeout(() => resolve(undefined), Math.max(0, ms));
    });
    try {
        return await Promise.race([work, bound]);
    } finally {
        clearTimeout(timer);
    }
}

/**
 * A mid-floor body's sprite, or undefined when it did not come by `artBy`
 * (Discord 2026-12-24: a slow download held one turn for five minutes). A
 * load that FAILS is asked for again, `BALANCE.spawnSpriteTries` asks at
 * most. One that is only slow is not: the loader would hand back the same
 * request, and dropping it would throw away a download that may be nearly in.
 */
export async function loadSpawnSprite(
    ask: () => Promise<PokemonSpriteManager | undefined>,
    artBy: number,
): Promise<PokemonSpriteManager | undefined> {
    for (let tries = 1; ; tries++) {
        const manager = await within(ask().catch(() => undefined), artBy - performance.now());
        if (manager) return manager;
        if (tries >= BALANCE.spawnSpriteTries || performance.now() + BALANCE.spawnSpriteRetryMs >= artBy) return undefined;
        await new Promise(resolve => setTimeout(resolve, BALANCE.spawnSpriteRetryMs));
    }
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

    /**
     * Secondary-terrain tiles a wild Pokémon could plausibly be met on: a
     * secondary tile that a walkable tile actually touches (the shoreline).
     *
     * PIGO never flags these itself — `SpawnEnemies` only considers
     * TERRAIN_NORMAL, which is why turning secondary terrain on left the
     * rivers empty. Deliberately restricted to the shoreline rather than
     * every water tile: secondary terrain replaces WALL tiles, so most of a
     * floor's water is out in dead rock the player never sees, and a mon
     * spawned there would sit unreachable and un-meetable for the whole run.
     *
     * Pure scan order — no rng — so every peer derives the same list.
     */
    static getSecondarySpawnLocations(listTiles: Tile[][]): GridPosition[] {
        const locations: GridPosition[] = [];
        for (let x = 0; x < listTiles.length; x++) {
            for (let y = 0; y < listTiles[x].length; y++) {
                if (listTiles[x][y].terrain_flags.terrain_type !== TerrainType.TERRAIN_SECONDARY) {
                    continue;
                }
                const touchesFloor = [
                    listTiles[x + 1]?.[y],
                    listTiles[x - 1]?.[y],
                    listTiles[x]?.[y + 1],
                    listTiles[x]?.[y - 1],
                ].some(t => t?.terrain_flags.terrain_type === TerrainType.TERRAIN_NORMAL);
                if (touchesFloor) locations.push({ x, y });
            }
        }
        return locations;
    }

    /**
     * The floor's spawn tiles, ground and water alike, capped at
     * `maxEnemiesPerFloor`. When the dungeon has inhabitable secondary
     * terrain, `secondaryTerrainSpawnShare` of the slots go to it, sampled
     * by an even stride across the shoreline so the aquatic spawns are
     * spread around the floor instead of clustered at the first lake the
     * scan happens to reach. No rng: the whole selection is a pure function
     * of the tiles, which is what keeps a party's floors identical.
     */
    static selectSpawnTiles(
        listTiles: Tile[][],
        secondary: SecondaryTerrainKind | undefined,
        cap: number,
    ): SpawnTile[] {
        const ground = this.getMonsterSpawnLocations(listTiles);
        if (!secondary) {
            return ground.slice(0, cap).map(p => ({ ...p, secondary: false }));
        }
        const shoreline = this.getSecondarySpawnLocations(listTiles);
        const quota = Math.min(
            shoreline.length,
            Math.floor(cap * BALANCE.secondaryTerrainSpawnShare),
        );
        const water: SpawnTile[] = [];
        if (quota > 0) {
            const stride = shoreline.length / quota;
            for (let i = 0; i < quota; i++) {
                const { x, y } = shoreline[Math.floor(i * stride)];
                water.push({ x, y, secondary: true });
            }
        }
        const groundTiles = ground
            .slice(0, cap - water.length)
            .map(p => ({ ...p, secondary: false }));
        return [...groundTiles, ...water];
    }

    /**
     * Roll and place the floor's opening enemies.
     *
     * `reservedTiles` (`"x,y"` keys, `reservedSpawnTiles` in `mp-spawn.ts`)
     * is a party floor's: the spawn slots skipped are exactly those, on every
     * client, so ids and draws line up across the party (doc 51 §3 A). It
     * used to be live occupancy there too, and a teammate's ring tile that
     * was also an enemy location held ONE client's own player — that client
     * alone skipped the slot, every later `enemy-N` and draw shifted, and it
     * saw a roster nobody else did. Absent (solo) → today's occupancy filter,
     * byte for byte, which seeded solo runs and rescue replays depend on: a
     * shared seed deals the seed's roster and rolls only its own
     * shiny coats (`SpawnOptions.shinyRoll`, `floor-contents.ts`).
     */
    static async spawnEnemies(
        scene: Scene,
        listTiles: Tile[][],
        entityGrid: EntityGrid,
        pokemonLoader: PokemonLoaderService,
        enemyPool: PokemonConfig[],
        options?: SpawnOptions,
        reservedTiles?: ReadonlySet<string>,
    ): Promise<EnemyEntity[]> {
        // Ground slots plus, on a dungeon whose secondary terrain can hold
        // anyone, a share of water/lava/chasm slots (doc 30 §1.3)
        const selectedLocations = this.selectSpawnTiles(
            listTiles,
            options?.secondaryTerrain,
            BALANCE.maxEnemiesPerFloor,
        ).concat((options?.extraTiles ?? []).map(pos => ({ ...pos, secondary: false })));

        // Prepare spawn tasks with pre-selected species and levels. Shiny
        // rolls happen HERE, in the synchronous seeded-stream section, so
        // every party member's client rolls the same coats (doc 10 §2).
        const spawnTasks = selectedLocations
            .filter(pos =>
                reservedTiles ? !reservedTiles.has(`${pos.x},${pos.y}`) : !entityGrid.getAt(pos),
            )
            .map((pos, i) => {
                // A secondary tile only ever draws from species that can
                // LIVE on it — Water types, fliers and Ghosts in water, Fire
                // types in lava, fliers and Ghosts over a chasm. An empty
                // filtered pool spawns nothing here (and draws no rng),
                // which is how "nothing spawns in lava unless Fire" falls out.
                const tilePool =
                    pos.secondary && options?.secondaryTerrain
                        ? enemyPool.filter(p =>
                              livesOnSecondary(p.name, options.secondaryTerrain!),
                          )
                        : enemyPool;
                const species = pickSpecies(tilePool);
                if (!species) return null;
                // Unified format (doc 16): an EoS band entry proposes its own
                // level, fitted to this dungeon's curve;
                // otherwise roll the per-floor formula range.
                const level = spawnLevelFor(species, options);
                const { shiny, coatDraw } = rollShiny(species.name, options);
                return { pos, species, level, shiny, coatDraw, index: i };
            })
            .filter((task): task is NonNullable<typeof task> => task !== null);

        // Load all Pokemon sprites + movesets in parallel
        const results = await Promise.allSettled(
            spawnTasks.map(async task => {
                // The moveset now decides which animations get loaded
                // (animationsForMoves), so it is resolved BEFORE the sprite
                // rather than alongside it. It reads bundled learnset data
                // and draws only its own stream (`spawnMovesetFor`), so the
                // seeded gameplay stream is untouched and this costs no
                // extra round trip — the spawns still load in parallel.
                const moves = await spawnMovesetFor(task.species.name, task.level, `enemy-${task.index}`, options);
                const look = wildSpawnLook(task.species, enemyPool, `enemy-${task.index}`, options);
                const spotSeed = wildSpotSeed(task.species.name, `enemy-${task.index}`, options);
                const manager = await pokemonLoader.loadPokemon(
                    scene,
                    look.sprite.id,
                    look.sprite.name,
                    {
                        shiny: task.shiny,
                        female: wildFemale(look.sprite.name, `enemy-${task.index}`),
                        spots: drawnSpotSeed(look.sprite.name, spotSeed),
                        animations: animationsForMoves(moves),
                    },
                );
                return { ...task, manager, moves, guise: look.guise, spotSeed };
            }),
        );

        // Create all entities synchronously from successful loads — sprites appear at once
        const enemies: EnemyEntity[] = [];
        for (const result of results) {
            if (result.status !== 'fulfilled') continue;
            const { pos, species, level, shiny, coatDraw, index, manager, moves, guise, spotSeed } = result.value;
            if (!manager) continue;

            const stats = createFoeStats(species.name, level, options?.strength);
            if (guise) stats.illusion = guise;
            const driver = new PMDAnimationDriver(scene, manager);
            const enemy = new EnemyEntity(
                `enemy-${index}`,
                species.name,
                species.id.padStart(4, '0'),
                { x: pos.x, y: pos.y },
                scene,
                driver,
                stats,
                moves,
            );

            enemy.isShiny = shiny;
            if (spotSeed !== undefined) enemy.spotSeed = spotSeed;
            if (coatDraw !== undefined) enemy.coatDraw = coatDraw;

            console.debug(
                `[Spawn] ${shiny ? '✨ SHINY ' : ''}${species.name} Lv${level} at (${pos.x},${
                    pos.y
                }) — moves: [${moves.join(', ')}] HP=${stats.hp}`,
            );

            // The tile was reserved before the async sprite load — if
            // anything took it meanwhile, drop this spawn rather than
            // stacking two mons on one tile.
            if (!entityGrid.claim(enemy)) {
                enemy.destroy();
                continue;
            }
            layOpeningSleep(enemy, listTiles[pos.x]?.[pos.y], options);
            enemy.showNameplate();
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
        const artBy = spawnArtDeadline();
        const results = await Promise.allSettled(
            carry.map(async entry => {
                // Illusion (#6486, part 19): a guise still worn is drawn again.
                const guise = entry.stats?.illusion;
                const spriteId = guise ? getPMDSpriteInfo(guise.species).spriteId : entry.pokemonId;
                const manager = await loadSpawnSprite(
                    () => pokemonLoader.loadPokemon(
                        scene,
                        spriteId,
                        guise ? guise.species : entry.species,
                        {
                            shiny: entry.shiny,
                            female: wildFemale(guise?.species ?? entry.species, entry.id),
                            spots: drawnSpotSeed(guise?.species ?? entry.species, entry.spotSeed),
                            animations: animationsForMoves(entry.moves),
                        },
                    ),
                    artBy,
                );
                return { entry, manager, spriteId };
            }),
        );

        const enemies: EnemyEntity[] = [];
        for (const result of results) {
            if (result.status !== 'fulfilled') continue;
            const { entry, manager, spriteId } = result.value;
            // A foe already on the floor stays on it, as the Substitute if
            // its art will not come (a stand-in's own species may never have).
            if (!manager && !sceneStillLive(scene)) continue;
            const stats = entry.stats
                ? structuredClone(entry.stats)
                : isKecleonShopEnemy(entry.id)
                  ? createKecleonStats()
                  : createEntityStats(entry.species, entry.level);
            stats.hp = Math.max(0, Math.min(stats.maxHp, entry.hp));
            const driver = manager ? new PMDAnimationDriver(scene, manager) : PMDAnimationDriver.standIn(scene, spriteId);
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
            if (entry.spotSeed !== undefined) enemy.spotSeed = entry.spotSeed;
            enemy.isPassive = entry.isPassive === true;
            enemy.direction = entry.direction as typeof enemy.direction;
            if (entry.heldItem !== undefined) enemy.heldItem = entry.heldItem;
            if (entry.shopPost) enemy.shopPost = { ...entry.shopPost };
            if (entry.lastKnownPlayerPos) enemy.lastKnownPlayerPos = { ...entry.lastKnownPlayerPos };
            if (entry.turnsSinceLastSeen !== undefined) enemy.turnsSinceLastSeen = entry.turnsSinceLastSeen;
            if (entry.statuses?.length) enemy.statuses = structuredClone(entry.statuses);
            // Badges, the sleep pose and stage arrows on the rebuilt sprite
            // (the rig reads the live stats)
            if (entry.stats) enemy.updateStatusIndicator(enemy.statuses ?? []);
            if (!entityGrid.claim(enemy)) {
                enemy.destroy();
                continue;
            }
            enemy.showNameplate();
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
        shuffleInPlace(free);
        const picks = free.slice(0, Math.min(waveSize, free.length));

        const waveStamp = Date.now();
        const spawnTasks = picks
            .map((pos, i) => {
                const species = pickSpecies(enemyPool);
                if (!species) return null;
                const level = spawnLevelFor(species, options);
                const { shiny, coatDraw } = rollShiny(species.name, options);
                return { pos, species, level, shiny, coatDraw, id: `enemy-mh${i}-${waveStamp}` };
            })
            .filter((task): task is NonNullable<typeof task> => task !== null);

        const results = await Promise.allSettled(
            spawnTasks.map(async task => {
                // Moveset first — it picks the animation set (see spawnEnemies).
                const moves = await spawnMovesetFor(task.species.name, task.level, task.id, options);
                const look = wildSpawnLook(task.species, enemyPool, task.id, options);
                const spotSeed = wildSpotSeed(task.species.name, task.id, options);
                const manager = await pokemonLoader.loadPokemon(
                    scene,
                    look.sprite.id,
                    look.sprite.name,
                    {
                        shiny: task.shiny,
                        female: wildFemale(look.sprite.name, task.id),
                        spots: drawnSpotSeed(look.sprite.name, spotSeed),
                        animations: animationsForMoves(moves),
                    },
                );
                return { ...task, manager, moves, guise: look.guise, spotSeed };
            }),
        );

        const enemies: EnemyEntity[] = [];
        for (const result of results) {
            if (result.status !== 'fulfilled') continue;
            const { pos, species, level, shiny, coatDraw, id, manager, moves, guise, spotSeed } = result.value;
            if (!manager) continue;
            const stats = createFoeStats(species.name, level, options?.strength);
            if (guise) stats.illusion = guise;
            const driver = new PMDAnimationDriver(scene, manager);
            const enemy = new EnemyEntity(
                id,
                species.name,
                species.id.padStart(4, '0'),
                { ...pos },
                scene,
                driver,
                stats,
                moves,
            );
            enemy.isShiny = shiny;
            if (spotSeed !== undefined) enemy.spotSeed = spotSeed;
            if (coatDraw !== undefined) enemy.coatDraw = coatDraw;
            if (!entityGrid.claim(enemy)) {
                enemy.destroy();
                continue;
            }
            enemy.showNameplate();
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
        /** Tiles the caller rules out (a summon never lands on a trap). */
        blocked?: (pos: GridPosition) => boolean,
        /** When to stop waiting for the sprite (`spawnArtDeadline`); one for every body of a call. */
        artBy = spawnArtDeadline(),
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
                if (entityGrid.getAt(pos) || blocked?.(pos)) continue;
                candidates.push(pos);
            }
        }
        candidates.sort(
            (a, b) => manhattan(a, center) - manhattan(b, center),
        );
        const pos = candidates[0];
        if (!pos) return null;
        return this.buildEnemy(scene, species, pos, pokemonLoader, existingEnemyCount, artBy, options, enemyPool);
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
        /** When to stop waiting for the sprite (`spawnArtDeadline`); one for every body of a call. */
        artBy = spawnArtDeadline(),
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

            // One tile, one body: art that will not load makes a stand-in,
            // never another tile and another wait.
            return this.buildEnemy(scene, species, pos, pokemonLoader, existingEnemyCount, artBy, options, enemyPool);
        }

        return null;
    }

    /**
     * Roll and build one mid-floor enemy on a tile already chosen as free.
     * Shared by the reinforcement path and the trap summons so both draw the
     * same values in the same order (shiny, then level) — the stream must
     * advance identically on every peer (doc 10 §2).
     *
     * A sprite that has not come by `artBy` costs the art, not the body: it
     * stands as the Substitute, its own stats and moves behind it. Null only
     * for a scene that is gone.
     */
    private static async buildEnemy(
        scene: Scene,
        species: PokemonConfig,
        pos: GridPosition,
        pokemonLoader: PokemonLoaderService,
        existingEnemyCount: number,
        artBy: number,
        options?: SpawnOptions,
        /** The floor's spawn table, which an Illusion holder's guise comes from. */
        pool: readonly PokemonConfig[] = [],
    ): Promise<EnemyEntity | null> {
        try {
            // Host-only path in MP (spawns are announced) — the shiny flag
            // rides the enemyReinforced event to the party
            const { shiny, coatDraw } = rollShiny(species.name, options);
            // Both seeded draws (shiny, then level) are taken here, BEFORE
            // the sprite load, so the stream advances by the same amount
            // whether or not the CDN hands back a manager — the level is
            // also what picks the moveset, and the moveset is what picks
            // the animation set. The level follows the opening spawn's rule
            // (spawnLevelFor): an entry with an explicit table level is
            // fitted to ±2 of the floor and takes no level draw, so a
            // species met as a reinforcement or a trap summon is the same
            // level it would have been at the floor's start.
            const level = spawnLevelFor(species, options);
            // The id names the body's moveset stream, so it is fixed first.
            const id = `enemy-r${existingEnemyCount}-${Date.now()}`;
            const moves = await spawnMovesetFor(species.name, level, id, options);
            const look = wildSpawnLook(species, pool, id, options);
            const spotSeed = wildSpotSeed(species.name, id, options);
            const manager = await loadSpawnSprite(
                () => pokemonLoader.loadPokemon(scene, look.sprite.id, look.sprite.name, {
                    shiny,
                    female: wildFemale(look.sprite.name, id),
                    spots: drawnSpotSeed(look.sprite.name, spotSeed),
                    animations: animationsForMoves(moves),
                }),
                artBy,
            );
            // A scene that shut down cancels its loads: nobody to stand in for.
            if (!manager && !sceneStillLive(scene)) return null;

            const stats = createFoeStats(species.name, level, options?.strength);
            if (look.guise) stats.illusion = look.guise;

            const driver = manager
                ? new PMDAnimationDriver(scene, manager)
                : PMDAnimationDriver.standIn(scene, look.sprite.id);
            const enemy = new EnemyEntity(
                id,
                species.name,
                species.id.padStart(4, '0'),
                { ...pos },
                scene,
                driver,
                stats,
                moves,
            );
            enemy.isShiny = shiny;
            if (spotSeed !== undefined) enemy.spotSeed = spotSeed;
            if (coatDraw !== undefined) enemy.coatDraw = coatDraw;

            console.debug(
                `[Spawn] Reinforcement: ${shiny ? '✨ SHINY ' : ''}${species.name} Lv${level} at (${pos.x},${
                    pos.y
                }) — moves: [${moves.join(', ')}] HP=${stats.hp}`,
            );
            enemy.showNameplate();

            return enemy;
        } catch {
            return null;
        }
    }
}
