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
import { isSpotSeed } from '../../../../shared/lib/sprites/spot-seed';
import { gameplayRng, seedGameplayRng } from '../../../../shared/lib/util/rng';
import { EntityGrid } from './entity-grid';
import { EnemySpawner, captureEnemyCarry, wildSpotSeed } from './enemy-spawner';
import type { SpawnOptions } from './enemy-spawner';

/**
 * A wild Spinda's spots (doc 94 §7): a seed off the floor's seed and the
 * body's id, as its moveset and guise are, so every party member and every
 * visit paints the same body the same way. It takes no draw from the
 * gameplay stream, whose order every combat golden is pinned on.
 */

const FLOOR_SEED = 0x2c05_809a;
const SEEDED: SpawnOptions = { levelMin: 5, levelMax: 5, movesetSeed: FLOOR_SEED };

describe('wildSpotSeed', () => {
    it('seeds Spinda only', () => {
        expect(wildSpotSeed('Spinda', 'enemy-0', SEEDED)).toBeDefined();
        expect(wildSpotSeed('Rattata', 'enemy-0', SEEDED)).toBeUndefined();
        expect(wildSpotSeed('Zoroark', 'enemy-0', SEEDED)).toBeUndefined();
    });

    it('leaves Spinda its stock spots on a floor with no seed (free roam, debug)', () => {
        expect(wildSpotSeed('Spinda', 'enemy-0')).toBeUndefined();
        const unseeded: SpawnOptions = { levelMin: 5, levelMax: 5 };
        expect(wildSpotSeed('Spinda', 'enemy-0', unseeded)).toBeUndefined();
    });

    it('gives the same floor and id the same seed, on every client', () => {
        // The host's own spawn and a follower's copy of that body both ask
        // with nothing but the floor seed and the id.
        const host = wildSpotSeed('Spinda', 'enemy-3', SEEDED);
        const follower = wildSpotSeed('Spinda', 'enemy-3', { movesetSeed: FLOOR_SEED });
        expect(follower).toBe(host);
    });

    it('gives another id or another floor another seed, always a painter seed', () => {
        const seeds = new Set<number>();
        for (const floor of [FLOOR_SEED, FLOOR_SEED + 1, -7, 0]) {
            for (let i = 0; i < 25; i++) {
                const seed = wildSpotSeed('Spinda', `enemy-${i}`, { movesetSeed: floor });
                expect(isSpotSeed(seed), `${floor}/${i}: ${seed}`).toBe(true);
                seeds.add(seed!);
            }
        }
        expect(seeds.size).toBe(100);
    });

    it('takes no draw from the gameplay stream', () => {
        seedGameplayRng(0x51a3);
        const expected = [gameplayRng(), gameplayRng(), gameplayRng()];
        seedGameplayRng(0x51a3);
        for (let i = 0; i < 50; i++) wildSpotSeed('Spinda', `enemy-${i}`, SEEDED);
        expect([gameplayRng(), gameplayRng(), gameplayRng()]).toEqual(expected);
    });
});

/** A 9×9 open room with four enemy flags. */
function floor(): Tile[][] {
    const tiles: Tile[][] = [];
    for (let x = 0; x < 9; x++) {
        tiles[x] = [];
        for (let y = 0; y < 9; y++) {
            const tile = new Tile();
            const inRoom = x >= 1 && x <= 7 && y >= 1 && y <= 7;
            tile.terrain_flags.terrain_type = inRoom ? TerrainType.TERRAIN_NORMAL : TerrainType.TERRAIN_WALL;
            tile.room_index = inRoom ? 0 : 0xff;
            tiles[x][y] = tile;
        }
    }
    for (const [x, y] of [[1, 1], [7, 1], [1, 7], [7, 7]]) {
        tiles[x][y].spawn_or_visibility_flags.f_monster = true;
    }
    return tiles;
}

const deadSprite = { setDepth: () => deadSprite, destroy: () => undefined };
const scene = { add: { sprite: () => deadSprite } } as unknown as Scene;

/** The seeds in one order, so a load list and a roster compare whatever order the loads finished in. */
const sorted = (seeds: readonly (number | undefined)[]): (number | undefined)[] =>
    [...seeds].sort((a, b) => (a ?? 0) - (b ?? 0));

interface LoadCall {
    name: string;
    spots?: number;
}

function recordingLoader(calls: LoadCall[]): PokemonLoaderService {
    return {
        loadPokemon: async (_scene: Scene, _id: string, name: string, opts?: { spots?: number }) => {
            calls.push({ name, spots: opts?.spots });
            return {};
        },
    } as unknown as PokemonLoaderService;
}

async function spawn(pool: PokemonConfig[], options: SpawnOptions, calls: LoadCall[] = []) {
    seedGameplayRng(0x94);
    const enemies = await EnemySpawner.spawnEnemies(
        scene,
        floor(),
        new EntityGrid(),
        recordingLoader(calls),
        pool,
        options,
    );
    return { enemies, next: gameplayRng() };
}

describe('EnemySpawner — a wild Spinda wears its own spots', () => {
    const SPINDA: PokemonConfig[] = [{ id: '0327', name: 'Spinda' }];
    const RATTATA: PokemonConfig[] = [{ id: '0019', name: 'Rattata' }];

    it('sets each Spinda its seed and loads its sprite with it', async () => {
        const calls: LoadCall[] = [];
        const { enemies } = await spawn(SPINDA, SEEDED, calls);
        expect(enemies.length).toBeGreaterThan(0);
        for (const enemy of enemies) {
            expect(enemy.spotSeed).toBe(wildSpotSeed('Spinda', enemy.id, SEEDED));
            expect(isSpotSeed(enemy.spotSeed)).toBe(true);
        }
        expect(sorted(calls.map(c => c.spots))).toEqual(sorted(enemies.map(e => e.spotSeed)));
    });

    it('seeds nothing for another species, nor for Spinda on an unseeded floor', async () => {
        const calls: LoadCall[] = [];
        const rattata = await spawn(RATTATA, SEEDED, calls);
        const unseeded = await spawn(SPINDA, { levelMin: 5, levelMax: 5 }, calls);
        for (const enemy of [...rattata.enemies, ...unseeded.enemies]) expect(enemy.spotSeed).toBeUndefined();
        expect(calls.every(c => c.spots === undefined)).toBe(true);
    });

    it('leaves the gameplay stream where any other species leaves it', async () => {
        // Spinda and Rattata take the same draws (species, level, shiny), so
        // a spot seed that drew from the stream would show here.
        const spinda = await spawn(SPINDA, SEEDED);
        const rattata = await spawn(RATTATA, SEEDED);
        expect(spinda.next).toBe(rattata.next);
        expect(spinda.enemies.map(e => [e.id, e.position, e.stats.level, e.isShiny])).toEqual(
            rattata.enemies.map(e => [e.id, e.position, e.stats.level, e.isShiny]),
        );
    });

    it('keeps the seed through a same-floor rebuild', async () => {
        const { enemies } = await spawn(SPINDA, SEEDED);
        const calls: LoadCall[] = [];
        const rebuilt = await EnemySpawner.respawnCarried(
            scene,
            new EntityGrid(),
            recordingLoader(calls),
            captureEnemyCarry(enemies),
        );
        expect(rebuilt.map(e => [e.id, e.spotSeed])).toEqual(enemies.map(e => [e.id, e.spotSeed]));
        expect(sorted(calls.map(c => c.spots))).toEqual(sorted(enemies.map(e => e.spotSeed)));
    });
});
