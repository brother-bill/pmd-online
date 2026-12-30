import { TerrainType, type Tile } from '../../../shared/lib/floor-generator';
import { POKE_MONEY_ITEM_ID, getItemDef } from '../../../shared/config/item-registry';
import { gameplayRng, mixSeed } from '../../../shared/lib/util/rng';
import { mulberry32 } from '@singularity/pmd-contracts';
import {
    NEUTRAL_LOOT_KEY,
    TREASURE_SUBPOOL,
    floorLootPool,
    lookalikeShare,
    pickLookalike,
} from '../../../shared/lib/items/floor-loot-pool';
import type { FloorLootKey } from '../../../shared/lib/items/floor-loot-pool';
import { pickBuriedLoot } from '../../../shared/config/buried-loot.config';
import { BALANCE } from '../../../shared/config/balance.config';
import { ALWAYS_VISIBLE_TRAP_TYPES, TRAP_DEFS } from '../../../shared/config/trap-table';
import { trapUseLimit } from '../../../shared/config/trap-rules';
import { moneyPileCenter } from './money-curve';
import { canBreakWall, HALLWAY_ROOM_INDEX } from './wall-break/wall-break';
import type { KeeperKind } from '../config/secret-bazaar.config';
import type { DeliveryLeftAt } from '../../../shared/lib/mission-ledger/run-missions';
import { SHELF_LEFT_PREFIX, isRoomEntry } from '../../../shared/lib/floor-taken/floor-taken';

/**
 * A tile that cannot take a NEW floor item: it holds the stairs (any kind,
 * hidden and sealed included), or an item nobody has picked up yet. Every
 * path that puts an item onto the floor at run time (a scatter, a throw's
 * landing) walks past such a tile, because an item on the stairs is one the
 * leader can only take by stepping onto the way down (#5850, report
 * 2026-12-06). Generation keeps items off the stairs on its own
 * (`SpawnNonEnemies`, `ResolveInvalidSpawns`, `processGenerationResult`).
 */
export function tileRefusesFloorItem(
    state: { hasItem?: { pickedUp: boolean }; hasStairs?: object } | undefined,
): boolean {
    if (!state) return false;
    if (state.hasStairs) return true;
    return !!state.hasItem && !state.hasItem.pickedUp;
}

export interface TileState {
    hasItem?: {
        itemKey: string;
        count: number;
        pickedUp: boolean;
        /** Find-item objective this physical instance satisfies. */
        missionId?: string;
        /**
         * Kecleon's price for this tile's stack (doc 30 §1.3). Present ONLY
         * on a shop carpet: picking such a tile up holds the item for
         * purchase instead of owning it (tile-interaction-handler).
         */
        shopPrice?: number;
        /**
         * It lies on this player's floor alone: they put down an item that
         * cannot change hands (doc 100 §4.8). The party's ledger has no entry
         * for it, so nobody's claim and no snapshot may take it away.
         */
        own?: true;
        /**
         * A find-item request's item laid without a `missionId`, as a solo
         * run's is: any copy the leader picks up answers the request, but an
         * ally's Pickup leaves this one for the leader.
         */
        request?: true;
        /**
         * The leader put it down or threw it here, so an ally with Item
         * Gatherer leaves it. The floor's own fact, never saved: a resumed
         * floor is laid out again without what was dropped on it.
         */
        putDown?: true;
    };
    /**
     * An item buried in this WALL tile, rolled from `BURIED_LOOT_TABLE` by
     * `buryItems`. Apart from `hasItem` on purpose: nothing that reads floor
     * items (sprites, the minimap, `getItemLocations`, pickup, the shop and
     * seal placement, the party's ledger) can see one. It becomes a floor
     * item only when it is dug out (`digOutBuriedItem`).
     */
    hasBuriedItem?: BuriedItem;
    hasStairs?: {
        direction: 'up' | 'down';
        /** The secret-room staircase (doc 30 §1.3), not the floor's exit. */
        hidden: boolean;
        /**
         * The player has laid eyes on it. Always true for the real stairs;
         * a hidden staircase starts false and flips when the leader steps
         * next to it (or Stair Sensor senses it) — that is what gates the
         * sprite and the minimap marker.
         */
        seen: boolean;
        /**
         * The SEALED staircase (doc 30 §1.3.3): visible from the moment the
         * floor is built and impassable without a Key.
         *
         * Orthogonal to `hidden` on purpose — they are opposite kinds of
         * secret. A hidden staircase is free and invisible; a sealed one is
         * in plain sight and costs a Key. A floor may carry both, and the
         * pair `hidden: true, sealed: true` is simply never generated (it
         * would be a door you cannot find AND cannot open).
         */
        sealed?: boolean;
    };
    /**
     * A Secret Bazaar keeper standing on this tile (doc 30 §1.3.2).
     *
     * Solid, exactly like `hasMissionClient` and for the same reason: you
     * are served ACROSS a counter, so the interaction is adjacency and never
     * stepping on them. The turn engine's `canMoveTo` refuses both.
     */
    hasBazaarStall?: {
        /** Which counter: the input log's stall too (`PlayerInput`'s `bazaar`). */
        kind: KeeperKind;
        species: string;
    };
    hasTrap?: {
        trapType: string;
        revealed: boolean;
    };
    /**
     * Times the trap on this tile has sprung, kept only for a trap with a
     * use limit (`trapUseLimit`: the Summon Trap). Beside `hasTrap` and not
     * inside it, because it has to outlive the trap: a spent trap is off the
     * tile, and the quicksave still has to say so (`getTrapUses`).
     */
    trapUses?: number;
    /** Mission client standing on this tile (doc 05 rescue/deliver). */
    hasMissionClient?: {
        missionId: string;
        species: string;
        kind: 'rescue' | 'deliver';
        /** Item key the client wants (deliver missions). */
        wants?: string;
        /**
         * Where the player's copy of the wanted item was left when the run
         * set out without one (deliver missions, `deliveryItemsLeftHome`):
         * in the home bag, which had no room for it, or in Kangaskhan
         * storage. Neither travels, so the client's ask says which, rather
         * than leaving the player to wonder why it doesn't count.
         */
        leftAt?: DeliveryLeftAt;
    };
    // Add other tile features as needed
}
/** What lies buried in a wall tile: an item id (or Poké) and how many. */
export interface BuriedItem {
    itemKey: string;
    count: number;
}

/** A buried item and the wall tile it is in. */
export interface BuriedItemLocation extends BuriedItem {
    x: number;
    y: number;
}

/**
 * Salt for the buried-item stream, `mulberry32(mixSeed(floorSeed, salt))`.
 * Its own stream, never `gameplayRng`: a buried roll drawn from the gameplay
 * stream would shift every floor item, money pile and enemy roll after it on
 * every seed. Changing it re-rolls every buried item (a `GENERATOR_VERSION`
 * bump).
 */
export const BURIED_ITEM_STREAM_SALT = 0x6b0e1ed5;

/**
 * Salt for the stream a salted run rerolls the floor's items on
 * (`rerollFloorItems`), `mulberry32(mixSeed(contentsSeed, salt))`.
 */
export const FLOOR_ITEM_REROLL_SALT = 0x17e3a11;

/**
 * Which pool a floor item tile draws from (`rollFloorItem`'s first steps):
 * a Poké pile, a treasure row (`TREASURE_SUBPOOL`), a lookalike (on a floor
 * `LOOKALIKE_LOOT` covers, generator v19), or the floor's theme × band
 * pool. A seed fixes it per tile; the item inside it is what a salted run
 * rolls again (owner 2026-12-12, `floor-contents.ts`).
 */
export type FloorItemPool = 'money' | 'treasure' | 'lookalike' | 'floor';

/** `"x,y"` keys in the floor's scan order: x first, then y. */
function byScanOrder(a: string, b: string): number {
    const [ax, ay] = a.split(',').map(Number);
    const [bx, by] = b.split(',').map(Number);
    return ax - bx || ay - by;
}

export interface StairLocation {
    x: number;
    y: number;
    direction: 'up' | 'down';
    hidden: boolean;
    seen: boolean;
    /** Locked without a Key (doc 30 §1.3.3). */
    sealed: boolean;
}

/** One stack Trawl gathers off a floor (`takeLyingItems`), and the tile it lay on. */
export interface LyingItem {
    readonly x: number;
    readonly y: number;
    readonly itemKey: string;
    readonly count: number;
}

interface ItemTypeTest {
    x: number;
    y: number;
    itemKey: string;
    count: number;
    own?: true;
}
/** Share of floor item spawns that are Poké piles instead of items. */
const MONEY_PILE_CHANCE = BALANCE.moneyPileChance;

/**
 * Every trap a normal dungeon floor may hold, unweighted (doc 30 §1.2).
 * Restricted modes pass their own pool to `setTrapSalt`, and a normal floor
 * passes the DL-weighted one (`trapPoolForBand`) — the sprite for every row
 * of the table is preloaded by the dungeon scene, so any pool is drawable.
 */
export const DEFAULT_TRAP_TYPES: readonly string[] = TRAP_DEFS.map(def => def.type);

export class DungeonStateManager {
    private tileStates = new Map<string, TileState>();
    private changes = new Set<string>(); // Track changed tiles

    /** "x,y" tiles inside this floor's Monster House room (empty = none). */
    private monsterHouseTiles = new Set<string>();
    private monsterHouseSprung = false;

    /** This floor is a room off a staircase (`markDetourRoom`), not a floor of the run. */
    private detourRoom = false;

    /** "x,y" carpet tiles of this floor's Kecleon shop (empty = none). */
    private shopTiles = new Set<string>();
    /** Walkable room tiles ringing the carpet — where the shopkeeper stands. */
    private shopDoorTiles: string[] = [];
    /** Every wall tile around the shop's room, as generated: a leader standing on one went through it. */
    private shopWalls = new Set<string>();

    /**
     * What chooses this floor's loot pool (docs/audit/loot-pool-sources.md
     * §8), set by `processGenerationResult` and `rerollFloorItems`. Every
     * caller names one, so the boss arena, the secret room and the dojo each
     * choose rather than inherit the last floor's. `rollFloorItem` draws
     * from `floorLootPool(floorLootKey)` (generator v16).
     */
    private floorLootKey: FloorLootKey = NEUTRAL_LOOT_KEY;

    /**
     * The pool each item tile drew from when the floor was built, by
     * `"x,y"`: the seed's choice, which `rerollFloorItems` keeps.
     */
    private itemPools = new Map<string, FloorItemPool>();

    /**
     * "x,y" tiles whose item was taken on this floor: off the ground, out of
     * the wall, or off Kecleon's shelf. Apart from `hasItem.pickedUp`, because
     * it has to outlive what lies there now: an item put down on the tile
     * replaces that record, and one taken out of a wall never had one.
     */
    private readonly takenTiles = new Set<string>();
    /** A ware was taken off this floor's shelf, so a resume must not restock it (`SHELF_LEFT_PREFIX`). */
    private shelfTouched = false;
    /**
     * What the run took in the rooms off this floor's staircases
     * (`isRoomEntry`), handed over by a resume and by the next park again:
     * nothing on the floor itself reads it.
     */
    private readonly roomsTaken = new Set<string>();

    /** The loot key the current floor was built (or last rerolled) with. */
    lootKey(): FloorLootKey {
        return this.floorLootKey;
    }

    /**
     * Process dungeon data once and extract all relevant information.
     *
     * `lootKey` chooses the floor's loot pool (`floorLootKey(...)`, or
     * `NEUTRAL_LOOT_KEY` for a floor that belongs to no run); see
     * `floorLootKey` above.
     *
     * `hiddenStairsAt` is the generator's `hidden_stairs_spawn_x/y` (doc 30
     * §1.3). It has to be passed in rather than read off the tile: PIGO's
     * `ResolveInvalidSpawns` sets `terrain_flags.f_stairs` on BOTH
     * staircases, so the tile itself cannot tell them apart — only the
     * generation info can.
     */
    processGenerationResult(
        listTiles: Tile[][],
        lootKey: FloorLootKey,
        hiddenStairsAt?: { x: number; y: number },
    ) {
        this.floorLootKey = lootKey;
        this.tileStates.clear();
        this.changes.clear();
        this.monsterHouseTiles.clear();
        this.monsterHouseSprung = false;
        this.detourRoom = false;
        this.shopTiles.clear();
        this.shopWalls.clear();
        this.shopDoorTiles = [];
        this.itemPools.clear();
        this.takenTiles.clear();
        this.shelfTouched = false;
        this.roomsTaken.clear();

        // Single pass through tiles to gather all data
        for (let x = 0; x < listTiles.length; x++) {
            for (let y = 0; y < listTiles[x].length; y++) {
                const tile = listTiles[x][y];
                const state: TileState = {};

                // Skip walls (terrain_type 0): a wall's f_item is a BURIED
                // item, rolled on its own stream by `buryItems`, never here
                if (tile.terrain_flags.terrain_type !== 0) {
                    // Check for items — a share of item tiles spawn as
                    // Poké piles instead (one pile = the whole DL-scaled
                    // amount, stored in count; pickup credits run money).
                    // Never on the stairs (#5850): the generator already
                    // keeps an item off them, and this covers a tile handed
                    // in from anywhere else.
                    if (
                        tile.spawn_or_visibility_flags.f_item &&
                        !tile.spawn_or_visibility_flags.f_stairs
                    ) {
                        state.hasItem = this.rollFloorItem(gameplayRng, `${x},${y}`);
                    }
                }

                // Check for stairs
                if (tile.spawn_or_visibility_flags.f_stairs) {
                    const hidden =
                        !!hiddenStairsAt && hiddenStairsAt.x === x && hiddenStairsAt.y === y;
                    state.hasStairs = { direction: 'down', hidden, seen: !hidden };
                }

                // Check for traps. The identity is resolved NOW (it is a pure
                // hash of salt+tile, so resolving early changes nothing about
                // what a tile turns out to be) because the table holds tiles
                // as well as traps: a Wonder Tile is permanent scenery and has
                // to be drawn on floor build, not on the step that finds it.
                if (tile.spawn_or_visibility_flags.f_trap) {
                    const trapType = this.trapIdentityAt(x, y);
                    state.hasTrap = {
                        trapType,
                        revealed: ALWAYS_VISIBLE_TRAP_TYPES.includes(trapType),
                    };
                }

                // Monster House room (generator marks the whole room —
                // monster_house_chance in floor props). The runtime used to
                // ignore this flag entirely: houses generated but never
                // sprang.
                if (tile.terrain_flags.f_in_monster_house) {
                    this.monsterHouseTiles.add(`${x},${y}`);
                }

                // Kecleon shop carpet (doc 30 §1.3). The generator has
                // always marked the room (`kecleon_shop_chance`,
                // dungeon.ts:2202) and the runtime read four flags and not
                // this one: shops generated, and nothing on the floor knew.
                if (tile.terrain_flags.f_in_kecleon_shop) {
                    this.shopTiles.add(`${x},${y}`);
                }

                // Only store tiles that have features
                if (Object.keys(state).length > 0) {
                    this.tileStates.set(`${x},${y}`, state);
                }
            }
        }

        this.mapShopDoors(listTiles);
    }

    /**
     * One floor item off `rng` (docs/audit/loot-pool-sources.md §8, "What a
     * floor draws"; generator v16, and §9's lookalike step, v19):
     *
     * 1. `rng() < MONEY_PILE_CHANCE`: a Poké pile, its amount the next draw;
     * 2. `rng() < BALANCE.floorLoot.treasureShare`: one `TREASURE_SUBPOOL`
     *    draw (the Key or a floor box), the same odds in every dungeon;
     * 3. ONLY on a floor `LOOKALIKE_LOOT` covers, `rng() <
     *    lookalikeShare(key)`: one draw of `pickLookalike`, at the share
     *    that makes each lookalike's tile odds its EoS figure;
     * 4. otherwise one draw of `floorLootPool(this.floorLootKey)`, the
     *    floor's theme × band pool.
     *
     * The item's count roll follows, as before. So a pile spends one draw
     * before its amount and an item tile three before its count, four on a
     * floor with lookalikes (`floor-item-draw.spec.ts`); the order is part
     * of the floor promise. A Monster House's items are item tiles like any
     * other, so they take the same steps. The steps before the pick choose
     * the tile's POOL, which is recorded under `tile` for `rerollFloorItems`
     * to keep.
     */
    private rollFloorItem(rng: () => number, tile: string): NonNullable<TileState['hasItem']> {
        const pool = this.drawItemPool(rng);
        this.itemPools.set(tile, pool);
        return this.rollFromPool(pool, rng);
    }

    /**
     * Steps 1 to 3 of `rollFloorItem`: which pool the tile draws from. The
     * lookalike check draws only where the floor has lookalikes, so every
     * other floor spends what it did before v19.
     */
    private drawItemPool(rng: () => number): FloorItemPool {
        if (rng() < MONEY_PILE_CHANCE) return 'money';
        if (rng() < BALANCE.floorLoot.treasureShare) return 'treasure';
        const share = lookalikeShare(this.floorLootKey);
        if (share > 0 && rng() < share) return 'lookalike';
        return 'floor';
    }

    /**
     * The pick of `rollFloorItem`: the item inside `pool` and its count (a
     * pile's amount), one draw for the pick and the count roll after it.
     */
    private rollFromPool(pool: FloorItemPool, rng: () => number): NonNullable<TileState['hasItem']> {
        if (pool === 'money') {
            return { itemKey: POKE_MONEY_ITEM_ID, count: this.rollMoneyAmount(rng), pickedUp: false };
        }
        const itemKey = pool === 'lookalike' ? this.pickLookalikeOrPoolItem(rng()) : this.pickFrom(pool, rng());
        return { itemKey, count: this.rollItemCount(itemKey, rng), pickedUp: false };
    }

    /** The entry of the treasure sub-pool or the floor's pool that `roll` lands on. */
    private pickFrom(pool: 'treasure' | 'floor', roll: number): string {
        const rows = pool === 'treasure' ? TREASURE_SUBPOOL : floorLootPool(this.floorLootKey);
        return rows[Math.floor(roll * rows.length)];
    }

    /**
     * The lookalike `roll` lands on. A tile recorded as a lookalike tile and
     * rerolled under a key with none (no caller does this: a reroll passes
     * the floor's own key) takes the floor pool's entry instead.
     */
    private pickLookalikeOrPoolItem(roll: number): string {
        return pickLookalike(this.floorLootKey, roll) ?? this.pickFrom('floor', roll);
    }

    /**
     * Roll fresh contents for every item already lying on the floor (a
     * salted run, `floor-contents.ts`). The tiles are the seed's, and so is
     * the POOL each tile drew from when `processGenerationResult` built the
     * floor (a Poké pile, a treasure row, a lookalike or the floor's theme
     * pool: owner 2026-12-12, so a seed shared for its rare drops keeps them
     * rare drops).
     * Only the item inside that pool, and its count or a pile's amount, is
     * rolled again, from `mulberry32(mixSeed(contentsSeed,
     * FLOOR_ITEM_REROLL_SALT))` in scan order. A tile with no recorded pool
     * draws one off that stream as `rollFloorItem` would.
     *
     * Call it right after `processGenerationResult`, which has already spent
     * the gameplay stream on the seed's items exactly as an unsalted floor
     * does, so everything rolled after it (the wild Pokémon) is the seed's.
     * `lootKey` is the same key the floor was built with. Returns how many
     * it rolled.
     */
    rerollFloorItems(contentsSeed: number, lootKey: FloorLootKey): number {
        this.floorLootKey = lootKey;
        const rng = mulberry32(mixSeed(contentsSeed, FLOOR_ITEM_REROLL_SALT));
        const keys = [...this.tileStates.keys()]
            .filter(key => this.tileStates.get(key)?.hasItem)
            .sort(byScanOrder);
        for (const key of keys) {
            const pool = this.itemPools.get(key) ?? this.drawItemPool(rng);
            this.tileStates.get(key)!.hasItem = this.rollFromPool(pool, rng);
        }
        return keys.length;
    }

    /** The pool the item on `(x, y)` was drawn from at floor build, if any. */
    itemPoolAt(x: number, y: number): FloorItemPool | undefined {
        return this.itemPools.get(`${x},${y}`);
    }

    /**
     * Roll what is buried in this floor's walls: every WALL tile the
     * generator flagged `f_item` gets one item from `BURIED_LOOT_TABLE`
     * (`pickBuriedLoot`), and a Poké result a pile on the money-pile curve.
     *
     * Call it right after `processGenerationResult` (which clears the
     * floor), on a regular seeded floor. Every draw comes from a stream of
     * its own, `mulberry32(mixSeed(floorSeed, BURIED_ITEM_STREAM_SALT))`,
     * walked in scan order, so every peer derives the same buried items from
     * the floor seed alone, and the gameplay stream is spent exactly as if
     * nothing were buried. Returns how many it buried.
     *
     * Only a wall something can open holds one (`canBreakWall`, the rule
     * Rock Smash, a Tunnel Wand, an Absolute Mover and a Ghost's phasing all
     * read): the generator also flags the map's border and other
     * impassable rock, and an item there showed through X-Ray Specs where
     * nobody could dig it (player report 2026-12-10, generator 20). Such a
     * tile still spends its draws on the stream, so every item buried in a
     * wall that can be opened is the one generator 19 put there.
     */
    buryItems(listTiles: Tile[][], floorSeed: number): number {
        const rng = mulberry32(mixSeed(floorSeed, BURIED_ITEM_STREAM_SALT));
        let buried = 0;
        for (let x = 0; x < listTiles.length; x++) {
            for (let y = 0; y < listTiles[x].length; y++) {
                const tile = listTiles[x][y];
                if (tile.terrain_flags.terrain_type !== 0) continue;
                if (!tile.spawn_or_visibility_flags.f_item) continue;
                const itemKey = pickBuriedLoot(rng());
                const count =
                    itemKey === POKE_MONEY_ITEM_ID
                        ? this.rollMoneyAmount(rng)
                        : this.rollItemCount(itemKey, rng);
                if (!canBreakWall(listTiles, { x, y })) continue;
                const key = `${x},${y}`;
                const state = this.tileStates.get(key) ?? {};
                state.hasBuriedItem = { itemKey, count };
                this.tileStates.set(key, state);
                buried++;
            }
        }
        return buried;
    }

    /** The item buried in this wall tile, or undefined. A copy. */
    getBuriedItemAt(x: number, y: number): BuriedItem | undefined {
        const buried = this.tileStates.get(`${x},${y}`)?.hasBuriedItem;
        return buried ? { ...buried } : undefined;
    }

    hasBuriedItemAt(x: number, y: number): boolean {
        return !!this.tileStates.get(`${x},${y}`)?.hasBuriedItem;
    }

    /** Every item still buried on this floor, in scan order. */
    getBuriedItemLocations(): BuriedItemLocation[] {
        const locations: BuriedItemLocation[] = [];
        this.tileStates.forEach((state, key) => {
            if (!state.hasBuriedItem) return;
            const [x, y] = key.split(',').map(Number);
            locations.push({ x, y, ...state.hasBuriedItem });
        });
        return locations;
    }

    /**
     * The wall broke: its buried item is an ordinary floor item now, lying
     * on the tile for anyone to pick up (`hasItem`). Returns it, or null when
     * nothing was buried there. A wall holds no floor item of its own, so
     * nothing is overwritten.
     */
    digOutBuriedItem(x: number, y: number): BuriedItem | null {
        const key = `${x},${y}`;
        const state = this.tileStates.get(key);
        const buried = state?.hasBuriedItem;
        if (!state || !buried) return null;
        delete state.hasBuriedItem;
        state.hasItem = { itemKey: buried.itemKey, count: buried.count, pickedUp: false };
        this.changes.add(key);
        return { ...buried };
    }

    /**
     * Take a buried item straight out of the wall without breaking it.
     * Returns it and clears the tile, or null when nothing was buried there.
     */
    takeBuriedItem(x: number, y: number): BuriedItem | null {
        const key = `${x},${y}`;
        const state = this.tileStates.get(key);
        const buried = state?.hasBuriedItem;
        if (!state || !buried) return null;
        delete state.hasBuriedItem;
        this.takenTiles.add(key);
        this.changes.add(key);
        return { ...buried };
    }

    /**
     * A party claim settled this tile (doc 10 §2: a teammate's pickup, a
     * race we lost, a joiner's ledger): its floor item is gone, or, with no
     * floor item there, the item buried in its wall, which a phasing
     * teammate took out of the rock. Returns whether anything went.
     */
    retireClaimedItem(x: number, y: number): boolean {
        // The claim was about something else that lay here: ours alone is in no ledger.
        if (this.ownItemAt(x, y)) return false;
        if (this.pickUpItem(x, y)) return true;
        return this.takeBuriedItem(x, y) !== null;
    }

    /**
     * Put a buried item back (a party rollback: the host refused the dig or
     * the take). An unpicked floor item of the same key still on the tile is
     * the dug-out copy of this one, so it goes back into the wall with it.
     */
    restoreBuriedItem(x: number, y: number, item: BuriedItem): void {
        const key = `${x},${y}`;
        const state = this.tileStates.get(key) ?? {};
        if (
            state.hasItem &&
            !state.hasItem.pickedUp &&
            state.hasItem.itemKey === item.itemKey &&
            state.hasItem.shopPrice === undefined
        ) {
            delete state.hasItem;
        }
        state.hasBuriedItem = { itemKey: item.itemKey, count: item.count };
        this.takenTiles.delete(key);
        this.tileStates.set(key, state);
        this.changes.add(key);
    }

    /**
     * The walkable ring around the carpet: the generator lays the shop on
     * the room's interior and leaves a one-tile border (dungeon.ts:2192), so
     * the border IS the doorway the shopkeeper stands in. Scanned over the
     * carpet's bounding box only — a floor without a shop pays nothing.
     */
    private mapShopDoors(listTiles: Tile[][]): void {
        if (this.shopTiles.size === 0) return;
        const ring = new Set<string>();
        for (const key of this.shopTiles) {
            const [x, y] = key.split(',').map(Number);
            for (const [dx, dy] of [
                [0, -1],
                [1, 0],
                [0, 1],
                [-1, 0],
            ]) {
                const nx = x + dx;
                const ny = y + dy;
                const nKey = `${nx},${ny}`;
                if (this.shopTiles.has(nKey) || ring.has(nKey)) continue;
                // Plain floor only: the shopkeeper may not stand in water,
                // in a wall, or on the stairs.
                if (listTiles[nx]?.[ny]?.terrain_flags.terrain_type !== 1) continue;
                if (this.tileStates.get(nKey)?.hasStairs) continue;
                ring.add(nKey);
            }
        }
        // Sorted so every peer walks the candidates in one order (doc 10 §2).
        this.shopDoorTiles = [...ring].sort();
        this.mapShopWalls(listTiles);
    }

    /** The walls around the room the carpet lies in, diagonals included. */
    private mapShopWalls(listTiles: Tile[][]): void {
        const roomAt = (key: string): number | undefined => {
            const [x, y] = key.split(',').map(Number);
            return listTiles[x]?.[y]?.room_index;
        };
        const rooms = new Set([...this.shopTiles].map(roomAt).filter(room => room !== undefined && room !== HALLWAY_ROOM_INDEX));
        const inShopRoom = (x: number, y: number): boolean =>
            this.shopTiles.has(`${x},${y}`) || rooms.has(listTiles[x]?.[y]?.room_index);
        listTiles.forEach((column, x) => column.forEach((tile, y) => {
            if (tile.terrain_flags.terrain_type !== TerrainType.TERRAIN_WALL) return;
            for (let dx = -1; dx <= 1; dx++) {
                for (let dy = -1; dy <= 1; dy++) {
                    const beside = listTiles[x + dx]?.[y + dy];
                    if (!beside || beside.terrain_flags.terrain_type === TerrainType.TERRAIN_WALL) continue;
                    if (!inShopRoom(x + dx, y + dy)) continue;
                    this.shopWalls.add(`${x},${y}`);
                    return;
                }
            }
        }));
    }

    /** Dungeon level and floor driving money-pile amounts; the scene sets them per floor. */
    private moneyLevel = 1;
    private moneyFloor = 1;

    /**
     * What this floor's Poké piles are worth (`moneyPileCenter`): the run's
     * dungeon level and the floor's number below B1F. A caller that has no
     * depth to count (the Pit, whose DL already climbs, a dojo mat) leaves
     * `floor` at 1.
     */
    setMoneyLevel(dungeonLevel: number, floor = 1): void {
        this.moneyLevel = Math.max(1, dungeonLevel);
        this.moneyFloor = Math.max(1, Math.floor(floor) || 1);
    }

    /** One pile = the whole roll, on the balance curve ± variance, seeded
     *  RNG (MP-safe: every peer's copy of the floor rolls the same pile).
     *  `rng` is the gameplay stream for a floor pile, the buried stream for
     *  a buried one. */
    private rollMoneyAmount(rng: () => number = gameplayRng): number {
        const base = moneyPileCenter(this.moneyLevel, this.moneyFloor);
        const spread = BALANCE.moneyPileVariance;
        return Math.max(
            BALANCE.moneyPileMin,
            Math.round(base * (1 - spread + 2 * spread * rng())),
        );
    }

    /**
     * One Poké pile worth what this floor's piles are worth
     * (`setMoneyLevel`), rolled on `rng`: a stream the caller owns, never
     * the gameplay stream (the Dough Seed's piles, `layDoughSeedPiles`).
     */
    rollMoneyPile(rng: () => number): number {
        return this.rollMoneyAmount(rng);
    }

    /**
     * Throwable ammo (Gravelerock, Iron Thorn…) drops in handfuls of 3–5 —
     * a single rock is a dead pick-up (doc 06 §2). gameplayRng keeps the
     * seeded MP floors identical across peers.
     */
    private rollItemCount(itemKey: string, rng: () => number = gameplayRng): number {
        return getItemDef(itemKey)?.category === 'throwable'
            ? 3 + Math.floor(rng() * 3)
            : 1;
    }

    /** Remove generated loot before an authored floor places its exact recipe. */
    clearFloorItems(): void {
        this.takenTiles.clear();
        for (const [key, state] of this.tileStates) {
            if (!state.hasItem) continue;
            delete state.hasItem;
            this.changes.add(key);
        }
    }

    /** The item on this tile that only this player's floor holds (`TileState.hasItem.own`), or null. */
    ownItemAt(x: number, y: number): { itemKey: string; count: number } | null {
        const item = this.tileStates.get(`${x},${y}`)?.hasItem;
        return item?.own && !item.pickedUp ? { itemKey: item.itemKey, count: item.count } : null;
    }

    /** What lies here stays on this player's floor alone. */
    markOwnItem(x: number, y: number): void {
        const item = this.tileStates.get(`${x},${y}`)?.hasItem;
        if (item && !item.pickedUp) item.own = true;
    }

    /** What lies here is what a find-item request asks for (`TileState.hasItem.request`). */
    markRequestItem(x: number, y: number): void {
        const item = this.tileStates.get(`${x},${y}`)?.hasItem;
        if (item && !item.pickedUp) item.request = true;
    }

    /** What lies here came out of the leader's bag (`TileState.hasItem.putDown`). */
    markPutDown(x: number, y: number): void {
        const item = this.tileStates.get(`${x},${y}`)?.hasItem;
        if (item && !item.pickedUp) item.putDown = true;
    }

    /** Guarantee an item on a tile (doc 05 find-item, doc 06 §3.1 bag swap). */
    setItemAt(x: number, y: number, itemKey: string, count = 1, missionId?: string): void {
        const key = `${x},${y}`;
        const state = this.tileStates.get(key) ?? {};
        state.hasItem = { itemKey, count, pickedUp: false, missionId };
        this.tileStates.set(key, state);
        this.changes.add(key);
    }

    /**
     * Put stairs on a tile. Debug/test path, like `setTrapAt`: the generator
     * is the only thing that lays stairs in a real floor, and a probe (or a
     * spec) needs to be able to put a step-onto-the-stairs moment where it
     * can reach it.
     *
     * `hidden` lays the secret-room staircase instead (doc 30 §1.3) — it
     * starts unseen, exactly as the generated one does, so a probe can
     * exercise the reveal as well as the prompt.
     */
    setStairsAt(
        x: number,
        y: number,
        direction: 'up' | 'down' = 'down',
        hidden = false,
        sealed = false,
    ): void {
        const key = `${x},${y}`;
        const state = this.tileStates.get(key) ?? {};
        state.hasStairs = { direction, hidden, seen: !hidden, sealed };
        this.tileStates.set(key, state);
        this.changes.add(key);
    }

    /**
     * Turn a staircase that is already on the floor into the SEALED one
     * (doc 30 §1.3.3).
     *
     * The generator never marks a second exit, so a sealed staircase is
     * placed by the scene onto a walkable tile it chooses — but a floor that
     * has been RESUMED already has its staircases in tile state, and a
     * sealed one must not be re-rolled onto a different tile. Both paths end
     * here, and both are idempotent.
     */
    sealStairsAt(x: number, y: number): void {
        const key = `${x},${y}`;
        const state = this.tileStates.get(key) ?? {};
        state.hasStairs = { direction: 'down', hidden: false, seen: true, sealed: true };
        this.tileStates.set(key, state);
        this.changes.add(key);
    }

    /**
     * The Key turned: this staircase is an ordinary way down now. Returns
     * true only on the transition, so the log says it once.
     */
    unsealStairsAt(x: number, y: number): boolean {
        const state = this.tileStates.get(`${x},${y}`);
        if (!state?.hasStairs?.sealed) return false;
        state.hasStairs.sealed = false;
        this.changes.add(`${x},${y}`);
        return true;
    }

    /** Where this floor's Secret Bazaar keepers stand (doc 30 §1.3.2). */
    setBazaarStall(x: number, y: number, stall: { kind: KeeperKind; species: string }): void {
        const key = `${x},${y}`;
        const state = this.tileStates.get(key) ?? {};
        state.hasBazaarStall = stall;
        this.tileStates.set(key, state);
        this.changes.add(key);
    }

    /** Place a rescue/deliver mission client (doc 05 §1). */
    setMissionClient(
        x: number,
        y: number,
        client: NonNullable<TileState['hasMissionClient']>,
    ): void {
        const key = `${x},${y}`;
        const state = this.tileStates.get(key) ?? {};
        state.hasMissionClient = client;
        this.tileStates.set(key, state);
        this.changes.add(key);
    }

    clearMissionClient(x: number, y: number): void {
        const state = this.tileStates.get(`${x},${y}`);
        if (state) state.hasMissionClient = undefined;
    }

    getTileStateAt(x: number, y: number): TileState | undefined {
        return this.tileStates.get(`${x},${y}`);
    }

    // ─── Monster House (doc 02) ───

    hasMonsterHouse(): boolean {
        return this.monsterHouseTiles.size > 0;
    }

    isMonsterHouseAt(x: number, y: number): boolean {
        return this.monsterHouseTiles.has(`${x},${y}`);
    }

    /** True while the house exists and hasn't sprung — the ambush is armed. */
    monsterHouseArmed(): boolean {
        return this.monsterHouseTiles.size > 0 && !this.monsterHouseSprung;
    }

    /** Mark the ambush sprung (once per floor); returns false if it already was. */
    springMonsterHouse(): boolean {
        if (!this.monsterHouseArmed()) return false;
        this.monsterHouseSprung = true;
        return true;
    }

    /** The house's tiles, for wave placement. */
    getMonsterHouseTiles(): { x: number; y: number }[] {
        return [...this.monsterHouseTiles].map(key => {
            const [x, y] = key.split(',').map(Number);
            return { x, y };
        });
    }

    /**
     * Lay a Monster House on these tiles, armed: the ordinary trigger path
     * does the rest. For a floor the generator gave none, a monster house
     * outlaw's room (`outlawRoom`) and `DungeonScene.forceMonsterHouse`.
     *
     * It replaces any house the floor has and re-arms a sprung one, so a
     * caller in play asks `hasMonsterHouse` first. The next floor build
     * (`processGenerationResult`) clears it.
     */
    markMonsterHouse(tiles: readonly { x: number; y: number }[]): number {
        this.monsterHouseTiles.clear();
        for (const tile of tiles) this.monsterHouseTiles.add(`${tile.x},${tile.y}`);
        this.monsterHouseSprung = false;
        return this.monsterHouseTiles.size;
    }

    // ─── Kecleon shop (doc 30 §1.3) ───

    hasKecleonShop(): boolean {
        return this.shopTiles.size > 0;
    }

    /** Is this tile part of the shop's carpet? (the pay-up boundary) */
    isShopTileAt(x: number, y: number): boolean {
        return this.shopTiles.has(`${x},${y}`);
    }

    /** Was this tile a wall of the shop's room when the floor was built? */
    isShopWallAt(x: number, y: number): boolean {
        return this.shopWalls.has(`${x},${y}`);
    }

    /** The carpet, sorted — stock placement is seeded off this order. */
    getShopTiles(): { x: number; y: number }[] {
        return [...this.shopTiles].sort().map(key => {
            const [x, y] = key.split(',').map(Number);
            return { x, y };
        });
    }

    /** Walkable ring tiles the shopkeeper may stand in, sorted. */
    getShopDoorTiles(): { x: number; y: number }[] {
        return this.shopDoorTiles.map(key => {
            const [x, y] = key.split(',').map(Number);
            return { x, y };
        });
    }

    /**
     * Put a priced ware on a carpet tile. `shopPrice` is what marks it as
     * Kecleon's rather than the floor's — everything downstream (pickup,
     * checkout, put-back, the sale offer) keys off that one field.
     */
    setShopItemAt(x: number, y: number, itemKey: string, count: number, shopPrice: number): void {
        const key = `${x},${y}`;
        const state = this.tileStates.get(key) ?? {};
        state.hasItem = { itemKey, count, pickedUp: false, shopPrice };
        // Put back on the shelf: it is no longer taken
        this.takenTiles.delete(key);
        this.tileStates.set(key, state);
        this.changes.add(key);
    }

    /**
     * Clear whatever the generator dropped on the carpet before the wares go
     * down: floor loot inside a shop is free loot inside a shop. Traps are
     * left alone — EoS lays them under the carpet too, and the shopkeeper is
     * not responsible for your footing.
     */
    clearShopFloorItems(): void {
        for (const key of this.shopTiles) {
            const state = this.tileStates.get(key);
            if (!state?.hasItem) continue;
            state.hasItem = undefined;
            this.changes.add(key);
        }
    }

    /**
     * Mark a rectangle as shop carpet (`__pmdTestApi.forceKecleonShop`, doc
     * 11): a probe needs a stall on floor 1 rather than 10% of floors. The
     * door ring is derived the same way the generator's own room is.
     */
    markShopRoom(tiles: { x: number; y: number }[], listTiles: Tile[][]): void {
        this.shopTiles.clear();
        this.shopWalls.clear();
        for (const tile of tiles) this.shopTiles.add(`${tile.x},${tile.y}`);
        this.mapShopDoors(listTiles);
    }

    /** Per-floor salt for trap identities — set on every floor build. */
    private trapSalt = 0;
    private trapPool: readonly string[] = DEFAULT_TRAP_TYPES;

    /**
     * Arm this floor's trap identities. `pool` decides which traps the floor
     * may hold and how often: a normal floor passes the DL-weighted pool
     * (`trapPoolForBand`), and the Marowak Dojo passes a deliberate subset
     * (dojo-config), where a Warp across a 13-wide arena would be a coin flip
     * rather than a hazard.
     *
     * Must be called BEFORE `processGenerationResult` — that pass resolves
     * every trap tile's identity so the always-visible tiles can be drawn.
     */
    setTrapSalt(salt: number, pool: readonly string[] = DEFAULT_TRAP_TYPES): void {
        this.trapSalt = salt >>> 0;
        this.trapPool = pool.length > 0 ? pool : DEFAULT_TRAP_TYPES;
    }

    /**
     * Trap identity is a pure function of (floor salt, tile, pool) —
     * authority bucket 1 (doc 10 §2.1): every client resolves the SAME trap
     * with no events needed, and re-resolving is stable. The old Math.random
     * roll here meant two screens could name the same tile differently.
     *
     * The pool is passed expanded (a type repeated once per weight unit), so
     * the difficulty weighting rides this same hash instead of adding a roll.
     */
    private trapIdentityAt(x: number, y: number): string {
        let h = (this.trapSalt ^ 0x9e3779b9) >>> 0;
        h = Math.imul(h ^ (x + 0x7f4a7c15), 2654435761) >>> 0;
        h = Math.imul(h ^ (y + 0x165667b1), 2246822519) >>> 0;
        // `>>> 0` on the fold, not just the imuls: `h ^ (h >>> 13)` is a
        // SIGNED int32, so half of all tiles came out with a negative index
        // and `trapPool[-n]` is undefined — a trap tile with no identity,
        // which is never always-visible, draws nothing and springs nothing
        // (found by the floor fingerprint, 2026-09-21).
        h = (h ^ (h >>> 13)) >>> 0;
        return this.trapPool[h % this.trapPool.length];
    }

    /**
     * The type a trap on (x, y) has under the armed salt and pool, whether
     * or not the tile holds one yet. The floor generator asks it before
     * `processGenerationResult` runs, to tell a trap that would block the
     * way out from one that would not (`trapBlocksWayOut`).
     */
    trapTypeAt(x: number, y: number): string {
        return this.trapIdentityAt(x, y);
    }

    revealTrap(x: number, y: number): string | null {
        const key = `${x},${y}`;
        const state = this.tileStates.get(key);
        if (!state?.hasTrap) return null;

        const trapType = state.hasTrap.trapType || this.trapIdentityAt(x, y);
        state.hasTrap.trapType = trapType;
        state.hasTrap.revealed = true;
        this.changes.add(key);
        return trapType;
    }

    /**
     * Take a trap off the floor for good — Trap Buster smashing one, or the
     * party's ledger saying a teammate smashed or spent it.
     *
     * A SPRUNG trap does not come through here: it stays armed and fires
     * again for whoever steps on it next (doc 30 §1.2). The one trap that
     * springing does use up, the Summon Trap, leaves through `useTrap`.
     * Returns what was destroyed, or null when there was nothing on the
     * tile.
     */
    clearTrap(x: number, y: number): string | null {
        const key = `${x},${y}`;
        const state = this.tileStates.get(key);
        if (!state?.hasTrap) return null;
        const trapType = state.hasTrap.trapType || this.trapIdentityAt(x, y);
        delete state.hasTrap;
        this.changes.add(key);
        return trapType;
    }

    /**
     * Lay a specific trap on a tile — the identity is written directly
     * rather than hashed. The debug/test API uses it (doc 11), so a probe can
     * put a known trap under a known foot, and so does the floor's bonus
     * Wonder Tile (`layBonusWonderTile`, floor-dressing.ts), which is laid
     * after the generator's traps and so has no hashed identity of its own.
     */
    setTrapAt(x: number, y: number, trapType: string, revealed = false): void {
        const key = `${x},${y}`;
        const state = this.tileStates.get(key) ?? {};
        state.hasTrap = { trapType, revealed };
        // A trap laid by hand is a new trap: it starts with all its uses.
        delete state.trapUses;
        this.tileStates.set(key, state);
        this.changes.add(key);
    }

    /**
     * Count one spring against the trap on this tile (owner 2026-12-02).
     *
     * Only a trap with a use limit counts (`trapUseLimit`, the Summon Trap);
     * for every other trap this returns null and changes nothing, since they
     * stay armed for the whole floor (doc 30 §1.2). When the count reaches
     * the limit the trap is SPENT: it comes off the tile exactly as a
     * smashed one does, so nothing that steps there afterwards finds a trap.
     */
    useTrap(x: number, y: number): { trapType: string; uses: number; spent: boolean } | null {
        const state = this.tileStates.get(`${x},${y}`);
        if (!state?.hasTrap) return null;
        return this.recordTrapUses(x, y, (state.trapUses ?? 0) + 1);
    }

    /**
     * Make this tile agree with a use count from somewhere else: the party's
     * trap ledger (a teammate sprang it) or the quicksave (a resumed floor,
     * rebuilt from its seed with every trap unsprung).
     *
     * The count only ever goes UP. Two clients that each sprang the trap
     * hold their own count until the host has ordered both, and taking the
     * lower one would hand a spent trap back its uses. A sprung trap is a
     * seen one, so the tile is revealed too. Returns null when the tile has
     * no trap with a limit, which is also the answer for one already spent.
     */
    syncTrapUses(
        x: number,
        y: number,
        uses: number,
    ): { trapType: string; uses: number; spent: boolean } | null {
        const state = this.tileStates.get(`${x},${y}`);
        if (!state?.hasTrap || !Number.isFinite(uses) || uses <= 0) return null;
        const result = this.recordTrapUses(x, y, Math.max(state.trapUses ?? 0, Math.floor(uses)));
        if (result && !result.spent) this.revealTrap(x, y);
        return result;
    }

    private recordTrapUses(
        x: number,
        y: number,
        uses: number,
    ): { trapType: string; uses: number; spent: boolean } | null {
        const key = `${x},${y}`;
        const state = this.tileStates.get(key);
        if (!state?.hasTrap) return null;
        const trapType = state.hasTrap.trapType || this.trapIdentityAt(x, y);
        const limit = trapUseLimit(trapType);
        if (limit === undefined) return null;
        state.trapUses = uses;
        this.changes.add(key);
        const spent = uses >= limit;
        if (spent) delete state.hasTrap;
        return { trapType, uses, spent };
    }

    /**
     * "x,y" → times sprung, for every trap on this floor that counts its
     * uses, the spent ones included. The quicksave carries it: a resumed
     * floor is rebuilt from the seed, and without this ledger a spent Summon
     * Trap would be back on its tile with both uses.
     */
    getTrapUses(): Record<string, number> {
        const uses: Record<string, number> = {};
        this.tileStates.forEach((state, key) => {
            if (state.trapUses) uses[key] = state.trapUses;
        });
        return uses;
    }

    /** Resume: put the quicksaved use counts back on the rebuilt floor. */
    restoreTrapUses(uses: Readonly<Record<string, number>>): void {
        for (const [key, count] of Object.entries(uses)) {
            const [x, y] = key.split(',').map(Number);
            if (!Number.isInteger(x) || !Number.isInteger(y)) continue;
            this.syncTrapUses(x, y, count);
        }
    }

    /**
     * "x,y" tiles whose item was already taken. Every park carries them (a
     * Rest, the entry save, an SOS), so a resumed floor can't respawn looted
     * items from the seed. A shelf something was taken off adds one entry
     * that is no tile: how many wares it still has (`SHELF_LEFT_PREFIX`).
     * What was taken in the rooms off the floor rides along (`floor-taken.ts`).
     */
    getLootedTiles(): string[] {
        const looted = [...this.takenTiles, ...this.roomsTaken];
        if (this.shelfTouched) looted.push(`${SHELF_LEFT_PREFIX}${this.waresLeft().length}`);
        return looted;
    }

    /**
     * Resume: take the parked run's looted tiles off the rebuilt floor, the
     * item in a wall as well as the one on the ground.
     *
     * Kecleon's wares go by COUNT: a resume rolls the shelf again, onto other
     * carpet tiles, so the tiles sold from say nothing about the new one. It
     * keeps at most as many wares as were left. Where the shelf was not
     * rolled again (a rejoined party's floor) the tiles sold from go first,
     * which leaves exactly the wares that were left. A row with no count (one
     * parked before it was recorded) goes by tile.
     */
    markLooted(keys: string[]): void {
        const wares = keys.find(key => key.startsWith(SHELF_LEFT_PREFIX));
        const left = wares === undefined ? NaN : Number(wares.slice(SHELF_LEFT_PREFIX.length));
        const byCount = Number.isInteger(left) && left >= 0;
        for (const key of keys) {
            if (isRoomEntry(key)) {
                this.roomsTaken.add(key);
                continue;
            }
            if (key.startsWith(SHELF_LEFT_PREFIX) || (byCount && this.shopTiles.has(key))) continue;
            this.markTaken(key);
        }
        if (!byCount) return;
        this.shelfTouched = true;
        const soldFrom = new Set(keys);
        const shelf = this.waresLeft();
        [...shelf.filter(key => soldFrom.has(key)), ...shelf.filter(key => !soldFrom.has(key))]
            .slice(0, Math.max(0, shelf.length - left))
            .forEach(key => this.markTaken(key));
    }

    private markTaken(key: string): void {
        this.takenTiles.add(key);
        const state = this.tileStates.get(key);
        if (!state?.hasItem && !state?.hasBuriedItem) return;
        if (state.hasItem) state.hasItem.pickedUp = true;
        delete state.hasBuriedItem;
        this.changes.add(key);
    }

    /** Carpet tiles with a ware still for sale, sorted. */
    private waresLeft(): string[] {
        return [...this.shopTiles].sort().filter(key => {
            const item = this.tileStates.get(key)?.hasItem;
            return !!item && !item.pickedUp && item.shopPrice !== undefined;
        });
    }

    /** Where each mission client stands (a test probe's read, doc 05). */
    getMissionClientLocations(): { x: number; y: number; missionId: string; kind: 'rescue' | 'deliver' }[] {
        const clients: { x: number; y: number; missionId: string; kind: 'rescue' | 'deliver' }[] = [];
        this.tileStates.forEach((state, key) => {
            const client = state.hasMissionClient;
            if (!client) return;
            const [x, y] = key.split(',').map(Number);
            clients.push({ x, y, missionId: client.missionId, kind: client.kind });
        });
        return clients;
    }

    // Item-related methods
    getItemLocations(): ItemTypeTest[] {
        const locations: ItemTypeTest[] = [];
        this.tileStates.forEach((state, key) => {
            if (state.hasItem && !state.hasItem.pickedUp) {
                const [x, y] = key.split(',').map(Number);
                locations.push({
                    x,
                    y,
                    itemKey: state.hasItem.itemKey,
                    count: state.hasItem.count,
                    ...(state.hasItem.own ? { own: true as const } : {}),
                });
            }
        });
        return locations;
    }

    /**
     * This build is a one-floor detour (doc 30 §1.3): the treasure room, the
     * Secret Bazaar or a sealed chamber. What lies in it is behind its own
     * door, so Trawl gathers none of it. `processGenerationResult` clears it.
     */
    markDetourRoom(): void {
        this.detourRoom = true;
    }

    /** Is this floor a one-floor detour (`markDetourRoom`)? */
    isDetourRoom(): boolean {
        return this.detourRoom;
    }

    /**
     * What Trawl gathers (doc 95 §4.1): every item lying on a floor tile that
     * nobody has picked up, the treasure row's Key included, in scan order,
     * so every player of a week is offered the same list. Left out:
     *
     * - Kecleon's wares (`shopPrice`), which are for sale;
     * - everything in a detour room (`markDetourRoom`): a sealed chamber's
     *   box, the Secret Bazaar's items, the treasure room;
     * - Poké piles, which never go in the bag (doc 95 §7 Q4);
     * - buried items, which are in the wall and not in `hasItem` at all.
     */
    getLyingItems(): LyingItem[] {
        if (this.detourRoom) return [];
        return [...this.tileStates.keys()].sort(byScanOrder).flatMap(key => {
            const item = this.tileStates.get(key)?.hasItem;
            if (!item || item.pickedUp || item.shopPrice !== undefined || item.itemKey === POKE_MONEY_ITEM_ID) return [];
            const [x, y] = key.split(',').map(Number);
            return [{ x, y, itemKey: item.itemKey, count: item.count }];
        });
    }

    /** Take everything `getLyingItems` lists off the floor, and hand the list back. No draws. */
    takeLyingItems(): LyingItem[] {
        const lying = this.getLyingItems();
        for (const { x, y } of lying) this.pickUpItem(x, y);
        return lying;
    }

    pickUpItem(x: number, y: number): boolean {
        const key = `${x},${y}`;
        const state = this.tileStates.get(key);
        if (state?.hasItem && !state.hasItem.pickedUp) {
            state.hasItem.pickedUp = true;
            this.takenTiles.add(key);
            if (state.hasItem.shopPrice !== undefined) this.shelfTouched = true;
            this.changes.add(key);
            return true;
        }
        return false;
    }

    /** Undo `pickUpItem`: the item taken off this tile lies on it again. False when none was. */
    putItemBack(x: number, y: number): boolean {
        const key = `${x},${y}`;
        const item = this.tileStates.get(key)?.hasItem;
        if (!item?.pickedUp) return false;
        item.pickedUp = false;
        this.takenTiles.delete(key);
        this.changes.add(key);
        return true;
    }

    // Stair-related methods
    getStairLocations(): StairLocation[] {
        const locations: StairLocation[] = [];
        this.tileStates.forEach((state, key) => {
            if (state.hasStairs) {
                const [x, y] = key.split(',').map(Number);
                locations.push({
                    x,
                    y,
                    direction: state.hasStairs.direction,
                    hidden: state.hasStairs.hidden,
                    seen: state.hasStairs.seen,
                    sealed: state.hasStairs.sealed === true,
                });
            }
        });
        return locations;
    }

    /**
     * Mark a hidden staircase as spotted (doc 30 §1.3). Returns true only
     * on the transition, so the caller can announce it once — the turn
     * engine calls this every step the leader spends beside it.
     */
    revealHiddenStairs(x: number, y: number): boolean {
        const key = `${x},${y}`;
        const state = this.tileStates.get(key);
        if (!state?.hasStairs || !state.hasStairs.hidden || state.hasStairs.seen) return false;
        state.hasStairs.seen = true;
        this.changes.add(key);
        return true;
    }

    // Trap-related methods
    getTrapLocations(): {
        x: number;
        y: number;
        trapType: string;
        revealed: boolean;
    }[] {
        const locations: {
            x: number;
            y: number;
            trapType: string;
            revealed: boolean;
        }[] = [];
        this.tileStates.forEach((state, key) => {
            if (state.hasTrap) {
                const [x, y] = key.split(',').map(Number);
                locations.push({
                    x,
                    y,
                    trapType: state.hasTrap.trapType,
                    revealed: state.hasTrap.revealed,
                });
            }
        });
        return locations;
    }

    getMonsterSpawnLocations(): { x: number; y: number }[] {
        const locations: { x: number; y: number }[] = [];
        // Note: Monster spawn locations are tracked during processGenerationResult
        // but we need the raw tiles for this. Use EnemySpawner.getMonsterSpawnLocations() instead.
        return locations;
    }

    // Change tracking for multiplayer
    getChanges() {
        const changesList = [];
        for (const key of this.changes) {
            const state = this.tileStates.get(key);
            if (state) {
                changesList.push({ location: key, state });
            }
        }
        return changesList;
    }

    clearChanges() {
        this.changes.clear();
    }
}
