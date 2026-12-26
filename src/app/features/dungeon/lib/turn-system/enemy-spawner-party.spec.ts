import { vi } from 'vitest';

// The spawner builds real EnemyEntity objects; the Phaser package is stubbed
// from the ONE shared factory (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import type { Scene } from 'phaser';
import { describe, expect, it } from 'vitest';
import { Tile, TerrainType } from '../../../../shared/lib/floor-generator';
import type { PokemonConfig } from '../../../../shared/config/pokemon.config';
import type { PokemonLoaderService } from '../../../../shared/lib/pokemon-sprite/pokemon-loader.service';
import { seedGameplayRng } from '../../../../shared/lib/util/rng';
import { assignSpawnTiles, reservedSpawnTiles } from '../../../multiplayer/lib/mp-spawn';
import { EntityGrid } from './entity-grid';
import { EnemySpawner } from './enemy-spawner';
import type { SpawnOptions } from './enemy-spawner';
import { createFoeStats } from './entity-stats-factory';
import { contentsShinyRoll } from '../floor-contents';
import type { DungeonEntity } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';

/**
 * The opening roster of a party floor is the same on every client
 * (doc 51 §3 A — "a player sees Pokémon the others cannot").
 *
 * Each client's own player is on the grid before the spawner runs. Rank 0
 * stands on the seeded tile, which the generator keeps enemy-free; every
 * other rank stands on a ring tile, which the generator does not. When that
 * tile is also an enemy location, the old occupancy filter skipped it on
 * THAT client alone — every later `enemy-N` and every draw after it shifted,
 * and that client's roster was one short. Each client then seeded its own
 * list into shared floor state.
 */

const SEED = 0x51a3;
const SPAWN: GridPosition = { x: 5, y: 5 };

/**
 * An 11×11 open room. The generator's enemy flags are on all four
 * neighbours of the seeded spawn — every tile a second party member could
 * be handed — and on two tiles far away, which come first in scan order so
 * the four-slot cap takes both of them plus the left and upper neighbours.
 */
function partyFloor(): Tile[][] {
    const tiles: Tile[][] = [];
    for (let x = 0; x < 11; x++) {
        tiles[x] = [];
        for (let y = 0; y < 11; y++) {
            const tile = new Tile();
            const inRoom = x >= 1 && x <= 9 && y >= 1 && y <= 9;
            tile.terrain_flags.terrain_type = inRoom
                ? TerrainType.TERRAIN_NORMAL
                : TerrainType.TERRAIN_WALL;
            tile.room_index = inRoom ? 0 : 0xff;
            tiles[x][y] = tile;
        }
    }
    const flagged = [
        { x: 1, y: 1 },
        { x: 2, y: 8 },
        { x: SPAWN.x - 1, y: SPAWN.y },
        { x: SPAWN.x, y: SPAWN.y - 1 },
        { x: SPAWN.x, y: SPAWN.y + 1 },
        { x: SPAWN.x + 1, y: SPAWN.y },
    ];
    for (const { x, y } of flagged) tiles[x][y].spawn_or_visibility_flags.f_monster = true;
    return tiles;
}

const walkableIn = (tiles: Tile[][]) => (x: number, y: number) =>
    tiles[x]?.[y]?.terrain_flags.terrain_type === TerrainType.TERRAIN_NORMAL;

const POOL: PokemonConfig[] = [
    { id: '0019', name: 'Rattata' },
    { id: '0016', name: 'Pidgey' },
    { id: '0010', name: 'Caterpie' },
    { id: '0041', name: 'Zubat' },
];

const OPTIONS = { levelMin: 3, levelMax: 7 };

const loader = { loadPokemon: async () => ({}) } as unknown as PokemonLoaderService;
/**
 * What is under test is the roster — ids, species, tiles, levels, coats — not
 * the sprites. The driver asks the scene for two sprites; one with no `scene`
 * of its own reads as not alive, so the driver never plays anything on it.
 */
const deadSprite = { setDepth: () => deadSprite, destroy: () => undefined };
const scene = { add: { sprite: () => deadSprite } } as unknown as Scene;

function localPlayer(id: string, position: GridPosition): DungeonEntity {
    return { id, position: { ...position }, isPlayer: true } as unknown as DungeonEntity;
}

interface RosterEntry {
    species: string;
    pos: GridPosition;
    level: number;
    /** The salted roll's draw that made it shiny (`EnemyEntity.coatDraw`). */
    coatDraw?: number;
    shiny: boolean;
}

/** One client's floor build: its own player on the grid, then the spawn. */
async function rosterOn(
    selfId: string,
    at: GridPosition,
    reservedTiles?: ReadonlySet<string>,
    options: SpawnOptions = OPTIONS,
): Promise<Record<string, RosterEntry>> {
    seedGameplayRng(SEED);
    const tiles = partyFloor();
    const grid = new EntityGrid();
    grid.add(localPlayer(selfId, at));
    const enemies = await EnemySpawner.spawnEnemies(
        scene,
        tiles,
        grid,
        loader,
        POOL,
        options,
        reservedTiles,
    );
    return Object.fromEntries(
        enemies.map(e => [
            e.id,
            {
                species: e.speciesName,
                pos: { ...e.position },
                level: e.stats.level,
                shiny: e.isShiny === true,
                ...(e.coatDraw !== undefined ? { coatDraw: e.coatDraw } : {}),
            },
        ]),
    );
}

describe('EnemySpawner — the opening roster of a party floor', () => {
    it('is identical on every client, whoever stands on a spawn slot', async () => {
        const ids = ['aaa-host', 'bbb-peer'];
        const tiles = partyFloor();
        const assignments = assignSpawnTiles(ids, SPAWN, walkableIn(tiles));
        // The case under test: the peer's ring tile IS an enemy location
        const peerTile = assignments.get('bbb-peer')!;
        expect(tiles[peerTile.x][peerTile.y].spawn_or_visibility_flags.f_monster).toBe(true);

        const reserved = reservedSpawnTiles(SPAWN, walkableIn(tiles));
        // One client after the other: each re-seeds the one gameplay stream
        const rosters: Record<string, RosterEntry>[] = [];
        for (const id of ids) rosters.push(await rosterOn(id, assignments.get(id)!, reserved));

        expect(rosters[1]).toEqual(rosters[0]);
        // Not vacuous: the far slots still spawn, and nothing lands on a
        // tile a party member could be standing on
        expect(Object.keys(rosters[0]).length).toBeGreaterThan(0);
        for (const { pos } of Object.values(rosters[0])) {
            expect(reserved.has(`${pos.x},${pos.y}`)).toBe(false);
        }
    });

    it('reserves every tile any party rank can be handed', () => {
        const tiles = partyFloor();
        const reserved = reservedSpawnTiles(SPAWN, walkableIn(tiles));
        const party = ['h', 'g', 'f', 'e', 'd', 'c', 'b', 'a'];
        for (let size = 1; size <= party.length; size++) {
            const ranks = assignSpawnTiles(party.slice(0, size), SPAWN, walkableIn(tiles));
            for (const pos of ranks.values()) {
                expect(reserved.has(`${pos.x},${pos.y}`), `${size}: ${pos.x},${pos.y}`).toBe(true);
            }
        }
    });
});

describe('EnemySpawner — solo keeps the occupancy filter', () => {
    it('rolls the same roster as before for a fixed seed', async () => {
        // Recorded from the pre-change spawner: a solo floor (no reserved
        // set) skips only what is on its grid, so seeded solo runs and
        // rescue replays roll exactly what they always did.
        expect(await rosterOn('solo', SPAWN)).toEqual({
            'enemy-0': { species: 'Pidgey', pos: { x: 1, y: 1 }, level: 7, shiny: false },
            'enemy-1': { species: 'Pidgey', pos: { x: 2, y: 8 }, level: 7, shiny: false },
            'enemy-2': { species: 'Pidgey', pos: { x: 4, y: 5 }, level: 5, shiny: false },
            'enemy-3': { species: 'Caterpie', pos: { x: 5, y: 4 }, level: 3, shiny: false },
        });
    });

    it('still skips a slot its own body holds, and only that one', async () => {
        const roster = await rosterOn('solo', { x: 4, y: 5 });
        expect(Object.keys(roster)).toEqual(['enemy-0', 'enemy-1', 'enemy-2']);
        expect(Object.values(roster).map(e => e.pos)).toEqual([
            { x: 1, y: 1 },
            { x: 2, y: 8 },
            { x: 5, y: 4 },
        ]);
    });
});

describe('EnemySpawner — a floor stocked past the generator\'s tiles (doc 97)', () => {
    it('adds a foe on each extra tile and leaves the first ones as they were', async () => {
        const plain = await rosterOn('player', SPAWN);
        const extraTiles = [{ x: 8, y: 2 }, { x: 8, y: 8 }];
        const crowded = await rosterOn('player', SPAWN, undefined, { ...OPTIONS, extraTiles });
        const added = Object.keys(crowded).filter(id => !(id in plain));
        expect(added.map(id => crowded[id].pos)).toEqual(extraTiles);
        for (const [id, foe] of Object.entries(plain)) expect(crowded[id]).toEqual(foe);
    });
});

describe('EnemySpawner — a rescue visit rerolls the coats, never the Pokémon', () => {
    // Owner 2026-12-06 (PR #2485): a rescued floor deals the seed's wild
    // Pokémon (species, tiles, levels) and rolls only their shiny coats
    // again, off the visit's own stream (`floor-contents.ts`).
    const seedRoster = () => rosterOn('solo', SPAWN);
    const salted = (shinyRoll: () => boolean) => rosterOn('solo', SPAWN, undefined, { ...OPTIONS, shinyRoll });
    const withoutCoats = (roster: Record<string, RosterEntry>) =>
        Object.fromEntries(Object.entries(roster).map(([id, { shiny: _shiny, coatDraw: _draw, ...rest }]) => [id, rest]));

    it('deals the same roster whatever the coats come out as', async () => {
        const original = await seedRoster();
        const allShiny = await salted(() => true);
        expect(withoutCoats(allShiny)).toEqual(withoutCoats(original));
        expect(Object.values(allShiny).every(e => e.shiny)).toBe(true);
        expect(withoutCoats(await salted(() => false))).toEqual(withoutCoats(original));
    });

    it('rolls the same coats on every client from the same contents seed', async () => {
        const odds = 0.5;
        const first = await salted(contentsShinyRoll(0xc0a7, { odds }));
        const second = await salted(contentsShinyRoll(0xc0a7, { odds }));
        expect(second).toEqual(first);
        expect(withoutCoats(first)).toEqual(withoutCoats(await seedRoster()));
    });

    it('stamps a shiny with its coat draw, and a resume that took it rolls it plain (owner 2026-12-19)', async () => {
        const odds = 0.5;
        const first = await salted(contentsShinyRoll(0xc0a7, { odds }));
        const shinies = Object.entries(first).filter(([, e]) => e.shiny);
        expect(shinies.length).toBeGreaterThan(0);
        expect(shinies.every(([, e]) => Number.isInteger(e.coatDraw))).toBe(true);
        expect(Object.values(first).filter(e => !e.shiny).every(e => e.coatDraw === undefined)).toBe(true);
        // The same coat salt again (a resume) with the first shiny knocked out
        const [takenId, taken] = shinies[0]!;
        const resumed = await salted(contentsShinyRoll(0xc0a7, { odds, taken: new Set([taken.coatDraw!]) }));
        expect(resumed[takenId]!.shiny).toBe(false);
        for (const [id, e] of shinies.slice(1)) expect(resumed[id]).toEqual(e);
        expect(withoutCoats(resumed)).toEqual(withoutCoats(first));
    });
});

describe("a floor's strength reaches every wild body, whichever way it comes in (doc 106 §3.1)", () => {
    const strength = { stats: 0.6, exp: 0.7 };
    const options: SpawnOptions = { ...OPTIONS, strength };
    const house = [{ x: 3, y: 3 }, { x: 3, y: 4 }, { x: 4, y: 3 }];

    const ways: Record<string, (options: SpawnOptions) => Promise<(DungeonEntity | null)[]>> = {
        'the opening spawn': opts => EnemySpawner.spawnEnemies(scene, partyFloor(), new EntityGrid(), loader, POOL, opts),
        'a Monster House': opts => EnemySpawner.spawnMonsterHouseWave(scene, house, partyFloor(), new EntityGrid(), loader, POOL, opts),
        'a trap': async opts => [await EnemySpawner.spawnEnemyNear(scene, partyFloor(), new EntityGrid(), loader, POOL, SPAWN, 1, 0, opts)],
        'a reinforcement': async opts => [await EnemySpawner.spawnSingleEnemy(scene, partyFloor(), new EntityGrid(), loader, POOL, { x: -20, y: -20 }, 0, opts)],
    };

    for (const [way, spawn] of Object.entries(ways)) {
        it(way, async () => {
            seedGameplayRng(SEED);
            const scaled = await spawn(options);
            seedGameplayRng(SEED);
            const plain = await spawn(OPTIONS);
            expect(scaled.length).toBeGreaterThan(0);
            for (const [i, body] of scaled.entries()) {
                // The same species, level and tile: the strength draws nothing
                expect([body!.speciesName, body!.stats.level, body!.position]).toEqual([plain[i]!.speciesName, plain[i]!.stats.level, plain[i]!.position]);
                expect(body!.stats).toEqual(createFoeStats(body!.speciesName, body!.stats.level, strength));
                expect(plain[i]!.stats).not.toHaveProperty('strength');
            }
        });
    }
});
