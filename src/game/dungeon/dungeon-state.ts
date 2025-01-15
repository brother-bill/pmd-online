// dungeon-state.ts

import { Tile } from './dungeon-mystery';

interface TileState {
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
    private tileStates: Map<string, TileState> = new Map();
    private changes: Set<string> = new Set(); // Track changed tiles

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
    // Helper for random item selection (temporary)
    private getRandomItemKey(): string {
        const items = ['oran_berry', 'wonder_orb', 'apple_red']; // Example items
        return items[Math.floor(Math.random() * items.length)];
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
        console.log(locations);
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
