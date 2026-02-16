import type { Tile } from '../dungeon-mystery';

export interface TileState {
    hasItem?: {
        itemKey: string;
        count: number;
        pickedUp: boolean;
    };
    hasStairs?: {
        direction: 'up' | 'down';
        hidden: boolean;
    };
    hasTrap?: {
        trapType: string;
        revealed: boolean;
    };
    // Add other tile features as needed
}
interface ItemTypeTest {
    x: number;
    y: number;
    itemKey: string;
    count: number;
}
export class DungeonStateManager {
    private tileStates = new Map<string, TileState>();
    private changes = new Set<string>(); // Track changed tiles

    // Process dungeon data once and extract all relevant information
    processGenerationResult(listTiles: Tile[][]) {
        this.tileStates.clear();
        this.changes.clear();

        // Single pass through tiles to gather all data
        for (let x = 0; x < listTiles.length; x++) {
            for (let y = 0; y < listTiles[x].length; y++) {
                const tile = listTiles[x][y];
                const state: TileState = {};

                // Skip walls (terrain_type 0)
                // todo update this since items can be buried in walls whenever adding ability to break walls
                if (tile.terrain_flags.terrain_type !== 0) {
                    // Check for items
                    if (tile.spawn_or_visibility_flags.f_item) {
                        state.hasItem = {
                            itemKey: this.getRandomItemKey(),
                            count: 1,
                            pickedUp: false,
                        };
                    }
                }

                // Check for stairs
                if (tile.spawn_or_visibility_flags.f_stairs) {
                    state.hasStairs = {
                        direction: 'down',
                        hidden: !tile.terrain_flags.f_stairs,
                    };
                }

                // Check for traps
                if (tile.spawn_or_visibility_flags.f_trap) {
                    state.hasTrap = {
                        trapType: 'unknown',
                        revealed: false,
                    };
                }

                // Only store tiles that have features
                if (Object.keys(state).length > 0) {
                    this.tileStates.set(`${x},${y}`, state);
                }
            }
        }
    }
    // Helper for random item selection
    private getRandomItemKey(): string {
        const items = ['oran_berry', 'wonder_orb', 'apple_red', 'sitrus_berry'];
        return items[Math.floor(Math.random() * items.length)];
    }

    getTileStateAt(x: number, y: number): TileState | undefined {
        return this.tileStates.get(`${x},${y}`);
    }

    revealTrap(x: number, y: number): string | null {
        const key = `${x},${y}`;
        const state = this.tileStates.get(key);
        if (!state?.hasTrap) return null;

        const TRAP_TYPES = ['Warp', 'Spin', 'Poison', 'Trip', 'Hunger'];
        const trapType = TRAP_TYPES[Math.floor(Math.random() * TRAP_TYPES.length)];
        state.hasTrap.trapType = trapType;
        state.hasTrap.revealed = true;
        this.changes.add(key);
        return trapType;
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
    getStairLocations(): {
        x: number;
        y: number;
        direction: 'up' | 'down';
        hidden: boolean;
    }[] {
        const locations: {
            x: number;
            y: number;
            direction: 'up' | 'down';
            hidden: boolean;
        }[] = [];
        this.tileStates.forEach((state, key) => {
            if (state.hasStairs) {
                const [x, y] = key.split(',').map(Number);
                locations.push({
                    x,
                    y,
                    direction: state.hasStairs.direction,
                    hidden: state.hasStairs.hidden,
                });
            }
        });
        return locations;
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
