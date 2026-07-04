import { DungeonGenerator } from './dungeon-generator';
import { floorSeedFrom, gameplayRng, seedGameplayRng } from '../rng';

/** Terrain fingerprint: stable across runs iff generation is deterministic. */
function terrainChecksum(seed: number): { checksum: number; walkable: number } {
    const result = DungeonGenerator.generateDungeonSync({ storeAllSteps: false, seed });
    const steps = result.generationSteps;
    const tiles = steps[steps.length - 1].dungeon_data.list_tiles;
    let checksum = 2166136261;
    let walkable = 0;
    for (let x = 0; x < tiles.length; x++) {
        for (let y = 0; y < tiles[x].length; y++) {
            const t = tiles[x][y].terrain_flags.terrain_type;
            checksum = Math.imul(checksum ^ (t + x * 31 + y * 7), 16777619);
            if (t !== 0) walkable++;
        }
    }
    return { checksum: checksum >>> 0, walkable };
}

describe('deterministic floor generation (docs 10 §2 / 11 golden)', () => {
    it('same seed → identical floor layout', () => {
        const a = terrainChecksum(123456789);
        const b = terrainChecksum(123456789);
        expect(a.checksum).toBe(b.checksum);
        expect(a.walkable).toBe(b.walkable);
        expect(a.walkable).toBeGreaterThan(50); // sanity: a real floor generated
    });

    it('different seeds → different layouts', () => {
        const seeds = [1, 2, 3, 42, 123456789];
        const checksums = new Set(seeds.map(s => terrainChecksum(s).checksum));
        expect(checksums.size).toBeGreaterThan(1);
    });

    it('unseeded generation still works (free-roam debug)', () => {
        const result = DungeonGenerator.generateDungeonSync({ storeAllSteps: false });
        const steps = result.generationSteps;
        expect(steps[steps.length - 1].dungeon_data.list_tiles.length).toBeGreaterThan(0);
    });
});

describe('gameplay rng stream', () => {
    it('replays identically from the same seed', () => {
        seedGameplayRng(42);
        const a = Array.from({ length: 20 }, () => gameplayRng());
        seedGameplayRng(42);
        const b = Array.from({ length: 20 }, () => gameplayRng());
        expect(a).toEqual(b);
    });

    it('derives stable per-floor seeds from a run seed', () => {
        expect(floorSeedFrom(999, 1)).toBe(floorSeedFrom(999, 1));
        expect(floorSeedFrom(999, 1)).not.toBe(floorSeedFrom(999, 2));
        expect(floorSeedFrom(999, 1)).not.toBe(floorSeedFrom(1000, 1));
    });
});
