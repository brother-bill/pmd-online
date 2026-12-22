/**
 * The things a regular floor build lays down after the generator and
 * `DungeonStateManager.processGenerationResult` have run, as functions of
 * the floor's tile state and seed: the bonus Wonder Tile
 * (`BALANCE.wonderTileFloorChance`), the Kecleon stall's wares, the
 * sealed staircase's tile (doc 30 §1.3, §1.3.3) and a Dough Seed's extra
 * Poké piles (#6643).
 *
 * They live here rather than inside `DungeonScene` so that the floor the
 * scene builds and the floor `src/testing/treasure-sim` builds are the same
 * code (`treasure-rates.spec.ts` measures how often a seal is placed and
 * what lies on the floor), and the floor fingerprint lays the same Wonder
 * Tile the scene does (`src/testing/floor-fingerprint.ts`). The scene keeps every decision about WHETHER to
 * call them: no stall or seal on a boss floor, a dojo mat, a detour floor or
 * the tutorial, and no second seal on a resumed floor.
 *
 * Free of Phaser and of Angular.
 */
import type { Tile } from '../../../shared/lib/floor-generator';
import type { GridPosition } from '../../../shared/types/grid';
import { dungeonShopPlacement } from '../../../shared/config/shops/kecleon-shop.config';
import type { DungeonShopEntry } from '../../../shared/config/shops/kecleon-shop.config';
import { floorStallStock } from '../../../shared/config/shops/evolution-stall.config';
import type { StallBand } from '../../../shared/config/shops/evolution-stall.config';
import { sealedStairsIndex } from '../../../shared/lib/dungeon-detour/dungeon-detour';
import { BALANCE } from '../../../shared/config/balance.config';
import { TrapType } from '../../../shared/config/trap-table';
import { POKE_MONEY_ITEM_ID, getItemDef } from '../../../shared/config/item-registry';
import { chebyshev } from '../../../shared/lib/grid/grid-util';
import { hash32, mixSeed, unitHash } from '../../../shared/lib/util/rng';
import { mulberry32 } from '@singularity/pmd-contracts';
import type { DungeonStateManager } from './dungeon-state';
import { isGroundTile, stairsGroundRegion } from './dungeon-generator/floor-reachability';

/**
 * The wares a stall laid, and which kind of stall it was: `band` is the
 * evolution band it sells (`evolution-stall.config.ts`), null for any other
 * stall or a floor with none, and `tm` is true for a TM stall
 * (`tm-stall.config.ts`). An array still, so a caller that only wants the
 * wares reads it as one.
 */
export type LaidShopWares = DungeonShopEntry[] & { readonly band: StallBand | null; readonly tm: boolean };

/**
 * Stock the floor's Kecleon carpet: clear whatever the generator dropped on
 * it, then lay `floorStallStock`'s wares on the tiles `dungeonShopPlacement`
 * picks. Returns the wares that found a tile (none when the floor has no
 * stall), with the stall's band. Pure in (tile state, floor seed, dungeon
 * level, dungeon), so every peer lays the same shelf.
 *
 * @param dungeonId - the registry dungeon of an ordinary expedition, whose
 *   stall may be an evolution or a TM stall; null (the default) for every other run
 *   (a pit, a raid, the dojo, a story run, a debug floor), which always lays
 *   the ordinary shelf
 */
export function layShopWares(
    state: DungeonStateManager,
    floorSeed: number,
    dungeonLevel: number,
    dungeonId: string | null = null,
): LaidShopWares {
    if (!state.hasKecleonShop()) return Object.assign([], { band: null, tm: false });
    const { band, tm, stock } = floorStallStock(floorSeed, dungeonLevel, dungeonId);
    state.clearShopFloorItems();
    const tiles = dungeonShopPlacement(state.getShopTiles(), floorSeed, stock.length);
    const laid = stock.slice(0, tiles.length);
    laid.forEach((entry, i) => {
        state.setShopItemAt(tiles[i].x, tiles[i].y, entry.itemKey, entry.count, entry.buyPrice);
    });
    return Object.assign(laid, { band, tm });
}

/**
 * Which tile this floor's sealed staircase goes on, or null when no tile can
 * take it.
 *
 * Placed on a walkable tile rather than by the generator, which only
 * ever marks one exit. The candidates are plain ground that nothing else
 * owns: no stairs, item or trap, no shop carpet, and no Monster House (the
 * seal is a reward, not a trap). They are scanned x-then-y, so the list is
 * sorted by construction, and the floor seed's own hash picks one: the same
 * tile on every client however many gameplay rolls each has spent.
 *
 * And only ground a walker can reach the stairs from (`stairsGroundRegion`,
 * the rule a warp's landing and a mission's staging follow). A staircase
 * drawn in a pocket of ground that water, lava or a chasm closes off is a
 * staircase only a swimmer or a flier can use (owner and Discord report
 * 2026-12-08, "the stairs are walled off by water depending on the team"):
 * about one sealed floor in thirty-five put it there before. The real
 * stairs reach the spawn on foot (`generateReachableFloor`), so this is
 * ground the whole team can walk to. A floor with no staircase to flood
 * from keeps the old rule.
 */
export function sealedStairsSite(
    listTiles: Tile[][],
    state: DungeonStateManager,
    floorSeed: number,
): GridPosition | null {
    const reachable = stairsGroundRegion(
        listTiles.length,
        (x, y) => isGroundTile(listTiles, x, y),
        state.getStairLocations(),
    );
    const candidates: GridPosition[] = [];
    for (let x = 0; x < listTiles.length; x++) {
        for (let y = 0; y < listTiles[x].length; y++) {
            if (listTiles[x][y].terrain_flags.terrain_type !== 1) continue;
            if (reachable && !reachable.has(x, y)) continue;
            const tile = state.getTileStateAt(x, y);
            if (tile?.hasStairs || tile?.hasItem || tile?.hasTrap) continue;
            if (state.isShopTileAt(x, y)) continue;
            if (state.isMonsterHouseAt(x, y)) continue;
            candidates.push({ x, y });
        }
    }
    if (candidates.length === 0) return null;
    return candidates[sealedStairsIndex(floorSeed, candidates.length)];
}

/**
 * Does this floor roll a bonus Wonder Tile (`BALANCE.wonderTileFloorChance`)?
 *
 * Its own hash of the floor seed, never a gameplay draw, for the reason the
 * seal's roll gives: a client that rebuilds the floor (a quicksave resume, a
 * mid-floor join) has not spent the same number of gameplay rolls, and the
 * tile must not depend on that.
 */
export function floorHasBonusWonderTile(
    floorSeed: number,
    chance: number = BALANCE.wonderTileFloorChance,
): boolean {
    return unitHash(floorSeed, 0x30d3e7) < chance;
}

/**
 * Which tile this floor's bonus Wonder Tile goes on, or null when no tile can
 * take it.
 *
 * The candidates are the tiles the generator itself would lay a trap on
 * (`SpawnNonEnemies`: plain ground in a room, no shop carpet, no junction
 * beside a hallway, nothing unbreakable) that hold nothing yet: no item,
 * trap or staircase, no Monster House (the tile is a gift, and the house
 * lays its own) and not the leader's spawn, so nobody arrives already on
 * it. Every test reads the GENERATOR's tiles and flags, which a rebuild of
 * the floor reproduces exactly, so the same seed picks the same tile on
 * every client and on every rebuild. Scanned x-then-y, so the list is
 * sorted by construction, and the floor seed's own hash picks one.
 */
export function bonusWonderTileSite(
    listTiles: Tile[][],
    floorSeed: number,
    spawn: GridPosition,
): GridPosition | null {
    const candidates = emptyRoomTiles(listTiles, spawn);
    if (candidates.length === 0) return null;
    return candidates[hash32(floorSeed ^ 0x7a11e5) % candidates.length];
}

/** The plain room tiles the generator put nothing on, the leader's spawn left out, scanned x-then-y (`bonusWonderTileSite`). */
function emptyRoomTiles(listTiles: Tile[][], spawn: GridPosition): GridPosition[] {
    const found: GridPosition[] = [];
    for (let x = 0; x < listTiles.length; x++) {
        for (let y = 0; y < listTiles[x].length; y++) {
            const tile = listTiles[x][y];
            if (tile.terrain_flags.terrain_type !== 1) continue;
            if (tile.room_index === 0xff) continue;
            if (tile.terrain_flags.f_in_kecleon_shop) continue;
            if (tile.terrain_flags.f_in_monster_house) continue;
            if (tile.terrain_flags.f_natural_junction) continue;
            if (tile.terrain_flags.f_unbreakable) continue;
            const flags = tile.spawn_or_visibility_flags;
            if (flags.f_item || flags.f_trap || flags.f_stairs) continue;
            if (x === spawn.x && y === spawn.y) continue;
            found.push({ x, y });
        }
    }
    return found;
}

/** The extra foes' own stream, so every other roll of the floor is spent as before. */
const EXTRA_FOE_STREAM_SALT = 0x4e57f0;
/** No extra foe arrives closer to the party's entrance than this many tiles. */
const EXTRA_FOE_CLEARANCE = 5;

/**
 * Where the rest of a floor's opening wild Pokémon stand when it is stocked
 * `scale` times over: the Pit floor below a rest floor (doc 97 §6,
 * `pitFoeScale`). The generator marks a tile for each foe it wants, three or
 * four on a Pit floor, so a higher `maxEnemiesPerFloor` would add nobody;
 * these are empty room tiles picked off the floor seed on a stream of their
 * own, the same on every client, clear of the party's entrance.
 */
export function extraFoeSites(
    listTiles: Tile[][],
    floorSeed: number,
    spawn: GridPosition,
    scale: number,
): GridPosition[] {
    const marked = listTiles.flat().filter(tile => tile.spawn_or_visibility_flags.f_monster).length;
    const wanted = Math.round(Math.min(marked, BALANCE.maxEnemiesPerFloor) * (scale - 1));
    const free = emptyRoomTiles(listTiles, spawn).filter(({ x, y }) =>
        !listTiles[x][y].spawn_or_visibility_flags.f_monster &&
        chebyshev({ x, y }, spawn) > EXTRA_FOE_CLEARANCE);
    const rng = mulberry32(mixSeed(floorSeed, EXTRA_FOE_STREAM_SALT));
    const sites: GridPosition[] = [];
    while (sites.length < wanted && free.length > 0) {
        sites.push(...free.splice(Math.floor(rng() * free.length), 1));
    }
    return sites;
}

/**
 * Lay this floor's bonus Wonder Tile when it rolls one, and say where (null
 * when it did not roll or found no tile). Idempotent: the same seed and
 * layout lay the same tile, so a rebuilt floor gets it back where it was.
 * Visible from the start, as every Wonder Tile is (`ALWAYS_VISIBLE_TRAP_TYPES`).
 */
export function layBonusWonderTile(
    listTiles: Tile[][],
    state: DungeonStateManager,
    floorSeed: number,
    spawn: GridPosition,
    chance: number = BALANCE.wonderTileFloorChance,
): GridPosition | null {
    if (!floorHasBonusWonderTile(floorSeed, chance)) return null;
    const at = bonusWonderTileSite(listTiles, floorSeed, spawn);
    if (!at) return null;
    state.setTrapAt(at.x, at.y, TrapType.WonderTile, true);
    return at;
}

/**
 * The dungeons a Dough Seed does nothing in: the Aegis Cave, as in
 * Explorers of Sky, which is three registry dungeons here (one per
 * legendary). Keyed by registry id.
 */
export const DOUGH_SEED_DEAD_DUNGEONS: ReadonlySet<string> = new Set([
    'aegis-cave-rock',
    'aegis-cave-ice',
    'aegis-cave-steel',
]);

/** Does a Dough Seed eaten in this dungeon do anything? A run with no registry dungeon counts as anywhere else. */
export function doughSeedWorksIn(dungeonId: string | null | undefined): boolean {
    return !dungeonId || !DOUGH_SEED_DEAD_DUNGEONS.has(dungeonId);
}

/**
 * Is this item a Dough Seed (the `dough` lookalike)? A teammate's
 * `itemUsed` names only the item, so this is how a peer knows to arm its
 * own copy of the run for the next floor's piles. Read off the effect, not
 * the id, so the rule follows the item's definition.
 */
export function isDoughSeed(itemKey: string): boolean {
    const effect = getItemDef(itemKey)?.effect;
    return effect?.kind === 'lookalike' && effect.variant === 'dough';
}

/**
 * The Dough Seed piles' own stream (`mixSeed(floorSeed, salt)`), never the
 * gameplay stream: the floor a seed (or a rescue code) promises stays the
 * same floor whether anybody ate one, every roll after it is spent as
 * before, and no generator bump is needed.
 */
export const DOUGH_SEED_STREAM_SALT = 0x0d0e5eed;

/**
 * Which tiles a Dough Seed's extra piles go on: up to `count` of them, in
 * the order they were drawn, or fewer when the floor has too few free tiles.
 *
 * The candidates are plain room ground that holds nothing once the rest of
 * the floor is laid (call it after the stall and the seal): no item, trap
 * or staircase, no shop carpet and no Monster House, not the leader's
 * spawn, and only ground a walker can reach the stairs from
 * (`stairsGroundRegion`, the seal's rule; a floor with no staircase to
 * flood from keeps every room tile). Scanned x-then-y, then drawn without
 * repeats on the Dough Seed's own stream, so the same seed picks the same
 * tiles on every peer.
 */
export function doughSeedPileSites(
    listTiles: Tile[][],
    state: DungeonStateManager,
    floorSeed: number,
    spawn: GridPosition,
    count: number,
    rng: () => number = mulberry32(mixSeed(floorSeed, DOUGH_SEED_STREAM_SALT)),
): GridPosition[] {
    const reachable = stairsGroundRegion(
        listTiles.length,
        (x, y) => isGroundTile(listTiles, x, y),
        state.getStairLocations(),
    );
    const candidates: GridPosition[] = [];
    for (let x = 0; x < listTiles.length; x++) {
        for (let y = 0; y < listTiles[x].length; y++) {
            const tile = listTiles[x][y];
            if (tile.terrain_flags.terrain_type !== 1) continue;
            if (tile.room_index === 0xff) continue;
            if (tile.terrain_flags.f_in_kecleon_shop || tile.terrain_flags.f_in_monster_house) continue;
            if (x === spawn.x && y === spawn.y) continue;
            if (reachable && !reachable.has(x, y)) continue;
            const at = state.getTileStateAt(x, y);
            if (at?.hasItem || at?.hasTrap || at?.hasStairs) continue;
            if (state.isShopTileAt(x, y) || state.isMonsterHouseAt(x, y)) continue;
            candidates.push({ x, y });
        }
    }
    const picks = Math.min(Math.max(0, Math.floor(count)), candidates.length);
    for (let i = 0; i < picks; i++) {
        const j = i + Math.floor(rng() * (candidates.length - i));
        [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
    }
    return candidates.slice(0, picks);
}

/**
 * Lay a Dough Seed's extra Poké piles on this floor and say where (#6643).
 * Each is an ordinary pile of the floor (`rollMoneyPile`, after
 * `setMoneyLevel`), rolled on the same stream that picked the tiles, after
 * the picks. Pure in (tile state, floor seed, spawn), so two peers building
 * the floor from one seed lay the same piles, worth the same.
 */
export function layDoughSeedPiles(
    listTiles: Tile[][],
    state: DungeonStateManager,
    floorSeed: number,
    spawn: GridPosition,
    count: number = BALANCE.doughSeedPiles,
): GridPosition[] {
    const rng = mulberry32(mixSeed(floorSeed, DOUGH_SEED_STREAM_SALT));
    const sites = doughSeedPileSites(listTiles, state, floorSeed, spawn, count, rng);
    for (const at of sites) {
        state.setItemAt(at.x, at.y, POKE_MONEY_ITEM_ID, state.rollMoneyPile(rng));
    }
    return sites;
}
