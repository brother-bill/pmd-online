import { vi } from 'vitest';

// The spawner builds real EnemyEntity objects; the Phaser package is stubbed
// from the ONE shared factory (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import type { Scene } from 'phaser';
import { describe, expect, it } from 'vitest';
import { Tile, TerrainType } from '../../../../shared/lib/floor-generator';
import type { PokemonLoaderService } from '../../../../shared/lib/pokemon-sprite/pokemon-loader.service';
import { gameplayRng, seedGameplayRng } from '../../../../shared/lib/util/rng';
import { EntityGrid } from './entity-grid';
import { EnemySpawner, captureEnemyCarry } from './enemy-spawner';
import type { DungeonEntity } from './entity-types';
import { genderOf, wildFemale } from './gender';

/**
 * A wild female is drawn as one: by the gender `genderOf` gives her body
 * (what Attract reads, and what she joins as), which comes off her id alone.
 */
const body = (speciesName: string, id: string) => ({ id, speciesName, stats: {} }) as unknown as DungeonEntity;

describe('wildFemale', () => {
    it('is the gender the body fights with', () => {
        const ids = Array.from({ length: 60 }, (_, i) => `enemy-${i}`);
        for (const id of ids) expect(wildFemale('Pikachu', id) === true, id).toBe(genderOf(body('Pikachu', id)) === 'F');
        const females = ids.filter(id => wildFemale('Pikachu', id)).length;
        expect(females).toBeGreaterThan(10);
        expect(females).toBeLessThan(50);
    });

    it('is never set for a species with no females', () => {
        for (let i = 0; i < 20; i++) {
            expect(wildFemale('Magnemite', `enemy-${i}`)).toBeUndefined();
            expect(wildFemale('Tauros', `enemy-${i}`)).toBeUndefined();
        }
    });

    it('leaves the characters of a floor their one drawing', () => {
        for (const prefix of ['boss-', 'outlaw-', 'kecleon-', 'escort-', 'dojo-']) {
            for (let i = 0; i < 10; i++) expect(wildFemale('Chansey', `${prefix}${i}`)).toBeUndefined();
        }
        expect(wildFemale('Chansey', 'enemy-0')).toBe(true);
    });
});

/** A 9×9 open room with four enemy flags. */
function floor(): Tile[][] {
    const tiles = Array.from({ length: 9 }, (_, x) =>
        Array.from({ length: 9 }, (_, y) => {
            const tile = new Tile();
            const inRoom = x >= 1 && x <= 7 && y >= 1 && y <= 7;
            tile.terrain_flags.terrain_type = inRoom ? TerrainType.TERRAIN_NORMAL : TerrainType.TERRAIN_WALL;
            tile.room_index = inRoom ? 0 : 0xff;
            return tile;
        }),
    );
    for (const [x, y] of [[1, 1], [7, 1], [1, 7], [7, 7]]) tiles[x][y].spawn_or_visibility_flags.f_monster = true;
    return tiles;
}

const deadSprite = { setDepth: () => deadSprite, destroy: () => undefined };
const scene = { add: { sprite: () => deadSprite } } as unknown as Scene;

function recordingLoader(females: boolean[]): PokemonLoaderService {
    return {
        loadPokemon: async (_scene: Scene, _id: string, _name: string, opts?: { female?: boolean }) => {
            females.push(opts?.female === true);
            return {};
        },
    } as unknown as PokemonLoaderService;
}

describe('EnemySpawner', () => {
    async function spawn(name: string, id: string, loads: boolean[] = []) {
        seedGameplayRng(0x94);
        const enemies = await EnemySpawner.spawnEnemies(
            scene, floor(), new EntityGrid(), recordingLoader(loads), [{ id, name }], { levelMin: 5, levelMax: 5 },
        );
        return { enemies, loads, next: gameplayRng() };
    }
    const count = (loads: boolean[]) => loads.filter(Boolean).length;

    it('loads each wild in its own gender, and again for a rebuild of the floor', async () => {
        const { enemies, loads } = await spawn('Pikachu', '0025');
        const females = enemies.filter(enemy => genderOf(enemy) === 'F').length;
        expect(enemies.length).toBeGreaterThan(0);
        expect(count(loads)).toBe(females);
        const again: boolean[] = [];
        await EnemySpawner.respawnCarried(scene, new EntityGrid(), recordingLoader(again), captureEnemyCarry(enemies));
        expect(again).toHaveLength(enemies.length);
        expect(count(again)).toBe(females);
    });

    it('draws nothing from the gameplay stream for it', async () => {
        // Chansey is always female, Magnemite has no gender.
        expect((await spawn('Chansey', '0113')).next).toBe((await spawn('Magnemite', '0081')).next);
    });
});
