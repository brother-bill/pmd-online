/**
 * A floor's LAYOUT and its CONTENTS, seeded apart (owner 2026-12-06).
 *
 * A run seed replays its floors byte for byte (doc 10 §2), and a rescue
 * relies on that: the rescuer walks the fallen team's floors to reach them
 * (doc 05 §4). It used to replay what lay ON those floors as well, so a
 * player who fainted beside a shiny, or beside a box at the spawn, got the
 * same shiny and the same box back on every rescue and every resume, and
 * so did the rescuer. Players fainted on purpose to farm both.
 *
 * So a rescue run and a resumed run carry a CONTENTS SALT, fresh for each
 * visit. The layout (terrain, rooms, stairs, traps, the bonus Wonder Tile,
 * the seal, the generator's item tiles) still comes from the floor seed
 * alone. What is on it comes from `floorContentsSeed(floorSeed, salt)`: the
 * floor's gameplay stream (item and money rolls, the enemy roster and its
 * shiny coats, Monster House waves, reinforcements), the buried items, the
 * Kecleon stall, a detour room and the wild Pokémon's tiles
 * (`rerollMonsterSpawnTiles`).
 *
 * A run with no salt (`null`) is every run that is neither: its contents
 * seed IS its floor seed, so a seeded solo run, a party run and the combat
 * goldens are unchanged. In a party the run's starter picks the salt and the
 * run start carries it (`RunStartPayload.contentsSalt`), so every member
 * rolls the same contents.
 *
 * Free of Phaser and of Angular.
 */
import { mulberry32 } from '@singularity/pmd-contracts';
import type { Tile } from '../../../shared/lib/floor-generator';
import { TerrainType } from '../../../shared/lib/floor-generator';
import type { GridPosition } from '../../../shared/types/grid';
import { freshSeed, mixSeed } from '../../../shared/lib/util/rng';

/** Salt for the stream that deals the wild Pokémon's tiles. */
const SPAWN_TILE_STREAM_SALT = 0x5a3e71;

/**
 * The seed a floor's contents roll from: the layout seed itself when the
 * run has no contents salt (so nothing moves), a sub-seed of it otherwise.
 */
export function floorContentsSeed(layoutSeed: number, salt: number | null): number {
    return salt === null ? layoutSeed : mixSeed(layoutSeed, salt);
}

/**
 * A new visit's contents salt: never 0, so a salt is never mistaken for a
 * missing one by a reader that tests it for truth.
 */
export function freshContentsSalt(random: () => number = Math.random): number {
    return freshSeed({ nonZero: 'shift', random });
}

/**
 * PIGO's rules for an enemy tile (`dungeon.ts`, "Spawn Enemies" and "Spawn
 * Monster House Enemies"): open ground in a room, off the shop carpet and
 * nothing unbreakable. Outside a house also no stairs, item or junction; a
 * house packs its wild Pokémon in among its items.
 */
function canTakeEnemy(tile: Tile, house: boolean): boolean {
    const terrain = tile.terrain_flags;
    const spawn = tile.spawn_or_visibility_flags;
    if (
        terrain.terrain_type !== TerrainType.TERRAIN_NORMAL ||
        tile.room_index === 0xff ||
        terrain.f_in_kecleon_shop ||
        terrain.f_unbreakable ||
        spawn.f_stairs
    ) {
        return false;
    }
    return house || (!spawn.f_item && !terrain.f_natural_junction);
}

/**
 * Deal the floor's wild Pokémon onto new tiles: as many as the generator
 * flagged, inside the Monster House and out, each on a tile the generator's
 * own rules would have taken (`canTakeEnemy`), never the leader's spawn. A
 * house's share stays in the house and the rest stays out of it.
 *
 * Its own stream off the contents seed, scan order then a Fisher-Yates
 * prefix, so every member of a party deals the same tiles and the gameplay
 * stream is not touched. Rewrites the `f_monster` flags in place, which is
 * what `EnemySpawner.selectSpawnTiles` reads. Call it only on a salted
 * floor: an unsalted one keeps the generator's tiles. Returns how many
 * tiles it flagged.
 */
export function rerollMonsterSpawnTiles(
    listTiles: Tile[][],
    contentsSeed: number,
    spawn: GridPosition,
): number {
    const outside: GridPosition[] = [];
    const inside: GridPosition[] = [];
    let wantOutside = 0;
    let wantInside = 0;
    for (let x = 0; x < listTiles.length; x++) {
        for (let y = 0; y < listTiles[x].length; y++) {
            const tile = listTiles[x][y];
            const house = tile.terrain_flags.f_in_monster_house;
            if (tile.spawn_or_visibility_flags.f_monster) {
                if (house) wantInside++;
                else wantOutside++;
                tile.spawn_or_visibility_flags.f_monster = false;
            }
            if (x === spawn.x && y === spawn.y) continue;
            if (!canTakeEnemy(tile, house)) continue;
            (house ? inside : outside).push({ x, y });
        }
    }
    const rng = mulberry32(mixSeed(contentsSeed, SPAWN_TILE_STREAM_SALT));
    const deal = (pool: GridPosition[], want: number): number => {
        const n = Math.min(want, pool.length);
        for (let i = 0; i < n; i++) {
            const pick = i + Math.floor(rng() * (pool.length - i));
            [pool[i], pool[pick]] = [pool[pick], pool[i]];
            listTiles[pool[i].x][pool[i].y].spawn_or_visibility_flags.f_monster = true;
        }
        return n;
    };
    return deal(outside, wantOutside) + deal(inside, wantInside);
}
