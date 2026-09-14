import type { Tile } from '../dungeon-mystery';
import { POKE_MONEY_ITEM_ID, FLOOR_LOOT_POOL, getItemDef } from '../../config/item-registry';
import { gameplayRng } from './rng';
import { BALANCE } from '../../config/balance.config';

export interface TileState {
    hasItem?: {
        itemKey: string;
        count: number;
        pickedUp: boolean;
    };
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
    };
    hasTrap?: {
        trapType: string;
        revealed: boolean;
    };
    /** Mission client standing on this tile (doc 05 rescue/deliver). */
    hasMissionClient?: {
        missionId: string;
        species: string;
        kind: 'rescue' | 'deliver';
        /** Item key the client wants (deliver missions). */
        wants?: string;
    };
    // Add other tile features as needed
}
export interface StairLocation {
    x: number;
    y: number;
    direction: 'up' | 'down';
    hidden: boolean;
    seen: boolean;
}

interface ItemTypeTest {
    x: number;
    y: number;
    itemKey: string;
    count: number;
}
/** Share of floor item spawns that are Poké piles instead of items. */
const MONEY_PILE_CHANCE = BALANCE.moneyPileChance;

/**
 * Every trap a normal dungeon floor may hold. Restricted modes pass their
 * own pool to `setTrapSalt` — the sprite for each of these is preloaded by
 * the dungeon scene, so a pool may only ever narrow this list.
 */
export const DEFAULT_TRAP_TYPES = ['Warp', 'Spin', 'Poison', 'Trip', 'Hunger'] as const;

export class DungeonStateManager {
    private tileStates = new Map<string, TileState>();
    private changes = new Set<string>(); // Track changed tiles

    /** "x,y" tiles inside this floor's Monster House room (empty = none). */
    private monsterHouseTiles = new Set<string>();
    private monsterHouseSprung = false;

    /**
     * Process dungeon data once and extract all relevant information.
     *
     * `hiddenStairsAt` is the generator's `hidden_stairs_spawn_x/y` (doc 30
     * §1.3). It has to be passed in rather than read off the tile: PIGO's
     * `ResolveInvalidSpawns` sets `terrain_flags.f_stairs` on BOTH
     * staircases, so the tile itself cannot tell them apart — only the
     * generation info can.
     */
    processGenerationResult(listTiles: Tile[][], hiddenStairsAt?: { x: number; y: number }) {
        this.tileStates.clear();
        this.changes.clear();
        this.monsterHouseTiles.clear();
        this.monsterHouseSprung = false;

        // Single pass through tiles to gather all data
        for (let x = 0; x < listTiles.length; x++) {
            for (let y = 0; y < listTiles[x].length; y++) {
                const tile = listTiles[x][y];
                const state: TileState = {};

                // Skip walls (terrain_type 0)
                // todo update this since items can be buried in walls whenever adding ability to break walls
                if (tile.terrain_flags.terrain_type !== 0) {
                    // Check for items — a share of item tiles spawn as
                    // Poké piles instead (one pile = the whole DL-scaled
                    // amount, stored in count; pickup credits run money)
                    if (tile.spawn_or_visibility_flags.f_item) {
                        if (gameplayRng() < MONEY_PILE_CHANCE) {
                            state.hasItem = {
                                itemKey: POKE_MONEY_ITEM_ID,
                                count: this.rollMoneyAmount(),
                                pickedUp: false,
                            };
                        } else {
                            const itemKey = this.getRandomItemKey();
                            state.hasItem = {
                                itemKey,
                                count: this.rollItemCount(itemKey),
                                pickedUp: false,
                            };
                        }
                    }
                }

                // Check for stairs
                if (tile.spawn_or_visibility_flags.f_stairs) {
                    const hidden =
                        !!hiddenStairsAt && hiddenStairsAt.x === x && hiddenStairsAt.y === y;
                    state.hasStairs = { direction: 'down', hidden, seen: !hidden };
                }

                // Check for traps
                if (tile.spawn_or_visibility_flags.f_trap) {
                    state.hasTrap = {
                        trapType: 'unknown',
                        revealed: false,
                    };
                }

                // Monster House room (generator marks the whole room —
                // monster_house_chance in floor props). The runtime used to
                // ignore this flag entirely: houses generated but never
                // sprang.
                if (tile.terrain_flags.f_in_monster_house) {
                    this.monsterHouseTiles.add(`${x},${y}`);
                }

                // Only store tiles that have features
                if (Object.keys(state).length > 0) {
                    this.tileStates.set(`${x},${y}`, state);
                }
            }
        }
    }
    // Floor loot rolls from the weighted registry pool (doc 06 §2).
    // gameplayRng, not Math.random: seeded MP runs must place identical
    // items on every peer's copy of the floor (doc 10 §2)
    private getRandomItemKey(): string {
        return FLOOR_LOOT_POOL[Math.floor(gameplayRng() * FLOOR_LOOT_POOL.length)];
    }

    /** Dungeon level driving money-pile amounts; the scene sets it per floor. */
    private moneyLevel = 1;

    setMoneyLevel(dungeonLevel: number): void {
        this.moneyLevel = Math.max(1, dungeonLevel);
    }

    /** One pile = the whole roll, on the balance curve ± variance, seeded
     *  RNG (MP-safe: every peer's copy of the floor rolls the same pile). */
    private rollMoneyAmount(): number {
        const base = BALANCE.moneyPileBase + this.moneyLevel * BALANCE.moneyPilePerDL;
        const spread = BALANCE.moneyPileVariance;
        return Math.max(
            BALANCE.moneyPileMin,
            Math.round(base * (1 - spread + 2 * spread * gameplayRng())),
        );
    }

    /**
     * Throwable ammo (Gravelerock, Iron Thorn…) drops in handfuls of 3–5 —
     * a single rock is a dead pick-up (doc 06 §2). gameplayRng keeps the
     * seeded MP floors identical across peers.
     */
    private rollItemCount(itemKey: string): number {
        return getItemDef(itemKey)?.category === 'throwable'
            ? 3 + Math.floor(gameplayRng() * 3)
            : 1;
    }

    /** Guarantee an item on a tile (doc 05 find-item, doc 06 §3.1 bag swap). */
    setItemAt(x: number, y: number, itemKey: string, count = 1): void {
        const key = `${x},${y}`;
        const state = this.tileStates.get(key) ?? {};
        state.hasItem = { itemKey, count, pickedUp: false };
        this.tileStates.set(key, state);
        this.changes.add(key);
    }

    /** Place a rescue/deliver mission client (doc 05 §1). */
    setMissionClient(
        x: number,
        y: number,
        client: { missionId: string; species: string; kind: 'rescue' | 'deliver'; wants?: string },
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

    /** Per-floor salt for trap identities — set on every floor build. */
    private trapSalt = 0;
    private trapPool: readonly string[] = DEFAULT_TRAP_TYPES;

    /**
     * Arm this floor's trap identities. `pool` restricts which traps the
     * floor may hold — the Marowak Dojo lays a subset (dojo-config), where
     * a Hunger trap would be meaningless in a bellyless bout and a Warp
     * across a 13-wide arena is a coin flip rather than a hazard.
     */
    setTrapSalt(salt: number, pool: readonly string[] = DEFAULT_TRAP_TYPES): void {
        this.trapSalt = salt >>> 0;
        this.trapPool = pool.length > 0 ? pool : DEFAULT_TRAP_TYPES;
    }

    revealTrap(x: number, y: number): string | null {
        const key = `${x},${y}`;
        const state = this.tileStates.get(key);
        if (!state?.hasTrap) return null;

        // Trap identity is a pure function of (floor salt, tile, pool) —
        // authority bucket 1 (doc 10 §2.1): every client reveals the SAME
        // trap with no events needed, and re-revealing is stable. The old
        // Math.random roll here meant two screens could name the same tile
        // differently.
        let h = (this.trapSalt ^ 0x9e3779b9) >>> 0;
        h = Math.imul(h ^ (x + 0x7f4a7c15), 2654435761) >>> 0;
        h = Math.imul(h ^ (y + 0x165667b1), 2246822519) >>> 0;
        h ^= h >>> 13;
        const trapType = this.trapPool[h % this.trapPool.length];
        state.hasTrap.trapType = trapType;
        state.hasTrap.revealed = true;
        this.changes.add(key);
        return trapType;
    }

    /** "x,y" tiles whose item was already taken — the quicksave carries
     *  them so a resumed floor can't respawn looted items from the seed. */
    getLootedTiles(): string[] {
        const looted: string[] = [];
        this.tileStates.forEach((state, key) => {
            if (state.hasItem?.pickedUp) looted.push(key);
        });
        return looted;
    }

    /** Resume: re-mark the quicksaved looted tiles on the rebuilt floor. */
    markLooted(keys: string[]): void {
        for (const key of keys) {
            const state = this.tileStates.get(key);
            if (state?.hasItem) {
                state.hasItem.pickedUp = true;
                this.changes.add(key);
            }
        }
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
                });
            }
        });
        return locations;
    }

    pickUpItem(x: number, y: number): boolean {
        const key = `${x},${y}`;
        const state = this.tileStates.get(key);
        if (state?.hasItem && !state.hasItem.pickedUp) {
            state.hasItem.pickedUp = true;
            this.changes.add(key);
            return true;
        }
        return false;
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
