import { Tile, TerrainType } from '../../../../shared/lib/floor-generator';
import type { GridPosition } from '../../../../shared/types/grid';
import { BALANCE } from '../../../../shared/config/balance.config';
import { BAZAAR_STALLS } from '../../config/secret-bazaar.config';
import type { BazaarServiceKind } from '../../config/secret-bazaar.config';
import { floorSeedFrom, seedGameplayRng, randInt } from '../../../../shared/lib/util/rng';
import type { SecretRoom } from './secret-room-builder';

/**
 * The Secret Bazaar — the OTHER place a hidden staircase leads (doc 30
 * §1.3.2), and the half `secret-room-builder.ts` deliberately left open.
 *
 * ## Why this is a builder and not a generator flag
 *
 * EoS's bazaar is a fixed, hand-made room: a wide hall, the stalls in a row,
 * no enemies and no traps. It is the treasure room with keepers in it, and
 * the treasure room is already a hand-built floor that replaces PIGO output
 * outright (`buildSecretRoom`). So this is that builder again with a stall
 * row — same `SecretRoom` shape out, same contract with the scene, same
 * "owns the rng stream while it runs and does not restore it".
 *
 * ## Shape
 *
 * One wide rectangular room. The party enters from the west, the exit
 * staircase is on the east, and the five keepers stand in a row along the
 * NORTH side of the aisle, west to east in the order a player meets them
 * (`BAZAAR_STALLS`). Their tiles are solid (the turn engine treats a stall
 * exactly as it treats a mission client), so you are served ACROSS the
 * counter and can never walk through Ursaring — which is also what makes
 * adjacency the interaction: step next to a keeper and they speak.
 *
 * A couple of loose items lie on the south side. Two, not eight: the room's
 * generosity is the whole reward for finding it, and the bazaar's reward is
 * the services, so a bazaar that also carpeted the floor with loot would
 * make the treasure room the worse of the two destinations.
 */

/** Where one keeper stands, and what they sell. */
export interface BazaarStallPlacement {
    kind: BazaarServiceKind;
    species: string;
    x: number;
    y: number;
}

export interface SecretBazaar extends SecretRoom {
    stalls: BazaarStallPlacement[];
}

function freshTile(): Tile {
    const tile = new Tile();
    tile.terrain_flags.terrain_type = TerrainType.TERRAIN_WALL;
    tile.terrain_flags.f_impassable_wall = true;
    tile.room_index = 0xff;
    return tile;
}

export function buildSecretBazaar(seed: number): SecretBazaar {
    const width = BALANCE.secretBazaarWidth;
    const height = BALANCE.secretBazaarHeight;
    // Own the stream for the duration — see `buildSecretRoom`'s header. A
    // DIFFERENT salt from the treasure room's: the two destinations share a
    // floor seed, and reusing the salt would tie which tiles hold the
    // bazaar's two items to which tiles hold the room's eight.
    seedGameplayRng(floorSeedFrom(seed, 0xba2aa7));

    const tiles: Tile[][] = [];
    for (let x = 0; x < width; x++) {
        tiles[x] = [];
        for (let y = 0; y < height; y++) {
            const tile = freshTile();
            if (x >= 1 && x <= width - 2 && y >= 1 && y <= height - 2) {
                tile.terrain_flags.terrain_type = TerrainType.TERRAIN_NORMAL;
                tile.terrain_flags.f_impassable_wall = false;
                tile.room_index = 0;
            }
            tiles[x][y] = tile;
        }
    }

    const midY = Math.floor(height / 2);
    const spawn: GridPosition = { x: 1, y: midY };
    const stairs: GridPosition = { x: width - 2, y: midY };
    const stairsTile = tiles[stairs.x][stairs.y];
    stairsTile.spawn_or_visibility_flags.f_stairs = true;
    stairsTile.terrain_flags.f_stairs = true;

    // The stall row: TWO tiles north of the aisle, not one. Keepers hail
    // you from chebyshev 1 (`checkAdjacentBazaarStalls`), so a row beside
    // the walk would open all five counters on the way to the stairs whether
    // you wanted them or not. At two, crossing the hall is quiet and
    // stepping UP to a keeper is the thing that starts a conversation —
    // which is also how you talk to anybody in this game.
    //
    // `at` is a share of the counter's span (see `BazaarStallDef.at`), so
    // the row re-spaces itself if the hall is ever widened.
    const keeperY = Math.max(1, midY - 2);
    // Leave the entry and exit columns clear: a keeper in the doorway would
    // be unreachable from one side and would make the aisle a dead end.
    const first = 3;
    const last = width - 4;
    const span = Math.max(0, last - first);
    const stalls: BazaarStallPlacement[] = BAZAAR_STALLS.map(stall => ({
        kind: stall.key,
        species: stall.species,
        x: first + Math.round(stall.at * span),
        y: keeperY,
    }));

    // Loose items, south of the aisle and never under a keeper or on the
    // walk. Same Fisher-Yates prefix as the treasure room's: one draw per
    // item, so the stream position after this depends only on the count.
    const free: GridPosition[] = [];
    for (let x = 1; x <= width - 2; x++) {
        for (let y = midY + 1; y <= height - 2; y++) free.push({ x, y });
    }
    const wanted = Math.min(BALANCE.secretBazaarItems, free.length);
    for (let i = 0; i < wanted; i++) {
        const pick = i + randInt(free.length - i);
        [free[i], free[pick]] = [free[pick], free[i]];
        tiles[free[i].x][free[i].y].spawn_or_visibility_flags.f_item = true;
    }

    // Nothing named is planted in a bazaar — the keepers ARE the reward, so
    // the treasure slot the sealed chamber uses stays empty here.
    return { tiles, spawn, stairs, width, height, treasure: null, stalls };
}
