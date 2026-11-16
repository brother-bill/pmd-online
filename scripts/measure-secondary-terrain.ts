/** Fixed-seed playable-floor sample; run instructions: docs/handoffs/secondary-terrain-retune.md. */
import { DungeonGenerator, floorGenerationProps } from '../src/app/features/dungeon/lib/dungeon-generator/dungeon-generator.ts';
import { TerrainType } from '../src/app/features/dungeon/lib/dungeon-mystery/index.ts';
import { floorSeedFrom } from '../src/app/features/dungeon/lib/rng.ts';

const seeds = Array.from({ length: 24 }, (_, run) => floorSeedFrom(0x5ec0, run));
const rows = [3, 10, 20, 60].map(dl => {
    const counts = seeds.map(seed => {
        const { result } = DungeonGenerator.generateReachableFloor({
            seed,
            floorProperties: floorGenerationProps(dl),
        });
        const tiles = result.generationSteps.at(-1)!.dungeon_data.list_tiles;
        let secondary = 0;
        let shore = 0;
        for (let x = 0; x < tiles.length; x++) {
            for (let y = 0; y < tiles[x].length; y++) {
                if (tiles[x][y].terrain_flags.terrain_type !== TerrainType.TERRAIN_SECONDARY) continue;
                secondary++;
                if ([tiles[x - 1]?.[y], tiles[x + 1]?.[y], tiles[x]?.[y - 1], tiles[x]?.[y + 1]]
                    .some(t => t?.terrain_flags.terrain_type === TerrainType.TERRAIN_NORMAL)) shore++;
            }
        }
        return { seed, secondary, shore };
    });
    return {
        dl,
        meanSecondary: counts.reduce((n, c) => n + c.secondary, 0) / counts.length,
        meanShore: counts.reduce((n, c) => n + c.shore, 0) / counts.length,
        wetFloors: counts.filter(c => c.secondary > 0).length,
        counts,
    };
});
console.log(JSON.stringify(rows, null, 2));
