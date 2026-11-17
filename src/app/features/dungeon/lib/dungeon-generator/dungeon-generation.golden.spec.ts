import { DungeonGenerator } from './dungeon-generator';
import { floorSeedFrom, gameplayRng, seedGameplayRng } from '../../../../shared/lib/util/rng';

/**
 * Terrain fingerprint: stable across runs iff generation is deterministic.
 *
 * 2026-09-14 (doc 30 §1.3): `secondary` was added and every checksum in this
 * file moved, because `f_secondary_terrain_generation` went from false to
 * true — the generator now runs its river/lake pass, which both draws from
 * the dungeon rng (shifting every later roll) and rewrites wall tiles into
 * TERRAIN_SECONDARY. That is the ONE expected diff; `walkable` counts
 * non-wall tiles and so grew with it. The checksums are not pinned to
 * literals here — this golden asserts self-consistency — so the update is
 * this note plus the `secondary` invariant below, which is what would go
 * red if the switch were ever flipped back.
 *
 * 2026-09-17: depth-based river attempts and fewer lakes deliberately change
 * these fingerprints again. Dry floors are now valid; the fixed midgame
 * seed below still guards the presence of secondary terrain.
 */
function terrainChecksum(seed: number): {
    checksum: number;
    walkable: number;
    secondary: number;
} {
    const result = DungeonGenerator.generateDungeonSync({ storeAllSteps: false, seed });
    const steps = result.generationSteps;
    const tiles = steps[steps.length - 1].dungeon_data.list_tiles;
    let checksum = 2166136261;
    let walkable = 0;
    let secondary = 0;
    for (let x = 0; x < tiles.length; x++) {
        for (let y = 0; y < tiles[x].length; y++) {
            const t = tiles[x][y].terrain_flags.terrain_type;
            checksum = Math.imul(checksum ^ (t + x * 31 + y * 7), 16777619);
            if (t !== 0) walkable++;
            if (t === 2) secondary++;
        }
    }
    return { checksum: checksum >>> 0, walkable, secondary };
}

describe('deterministic floor generation (docs 10 §2 / 11 golden)', () => {
    it('same seed → identical floor layout', () => {
        const a = terrainChecksum(123456789);
        const b = terrainChecksum(123456789);
        expect(a.checksum).toBe(b.checksum);
        expect(a.walkable).toBe(b.walkable);
        expect(a.secondary).toBe(b.secondary);
        expect(a.walkable).toBeGreaterThan(50); // sanity: a real floor generated
    });

    it('the floor carries secondary terrain (doc 30 §1.3 — the 2026-09-14 diff)', () => {
        // This midgame seed retains terrain after the river/lake retune.
        // Other seeds (especially starter floors) may legitimately be dry.
        expect(terrainChecksum(123456789).secondary).toBeGreaterThan(0);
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
