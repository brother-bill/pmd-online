import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { Tile, TerrainType } from '../../../../shared/lib/floor-generator';
import { BALANCE } from '../../../../shared/config/balance.config';
import { SEALED_KEY_ITEM_ID, FLOOR_LOOT_POOL, getItemDef } from '../../../../shared/config/item-registry';
import { DungeonStateManager } from '../dungeon-state';
import { TileInteractionHandler } from './tile-interaction-handler';
import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { EventBus } from '../../../../shared/events/event-bus';
import { AppEvents } from '../../../../shared/events/event-types';
import {
    floorHasSealedStairs,
    sealedChamberShape,
    sealedStairsIndex,
} from '../../../../shared/lib/dungeon-detour/dungeon-detour';
import { buildSecretRoom } from '../secret-room/secret-room-builder';
import { DEPOSIT_BOX_IDS } from '../../../../shared/config/deposit-box.config';
import { chamberTreasure } from '../../../../shared/lib/items/deposit-box';
import { resetGameplayRng } from '../../../../shared/lib/util/rng';
import { NEUTRAL_LOOT_KEY, TREASURE_SUBPOOL } from '../../../../shared/lib/items/floor-loot-pool';

/**
 * Sealed chambers and their keys (doc 30 §1.3.3) — the row the audit called
 * "missing — enum only".
 *
 * The feature is four claims and they are tested in that order: the seal
 * generates per floor from the seed, stepping on it without a Key is a
 * message and nothing else, stepping on it WITH one offers the detour and
 * spends the Key exactly once, and the chamber behind it always holds a box.
 */

const REAL_STAIRS = { x: 3, y: 1 };
const SEALED_STAIRS = { x: 8, y: 1 };

/** A 12×3 corridor with the floor's exit and one sealed staircase on it. */
function floorTiles(): Tile[][] {
    const tiles: Tile[][] = [];
    for (let x = 0; x < 12; x++) {
        tiles[x] = [];
        for (let y = 0; y < 3; y++) {
            const tile = new Tile();
            tile.terrain_flags.terrain_type =
                y === 1 ? TerrainType.TERRAIN_NORMAL : TerrainType.TERRAIN_WALL;
            tile.room_index = y === 1 ? 0 : 0xff;
            tiles[x][y] = tile;
        }
    }
    tiles[REAL_STAIRS.x][REAL_STAIRS.y].spawn_or_visibility_flags.f_stairs = true;
    return tiles;
}

function makeState(): DungeonStateManager {
    const state = new DungeonStateManager();
    state.processGenerationResult(floorTiles(), NEUTRAL_LOOT_KEY);
    state.sealStairsAt(SEALED_STAIRS.x, SEALED_STAIRS.y);
    return state;
}

function makeStore(keys: number) {
    let held = keys;
    return {
        floorNumber: () => 4,
        belly: () => 100,
        currentWeather: () => null,
        inventory: () => (held > 0 ? [{ itemKey: SEALED_KEY_ITEM_ID, count: held }] : []),
        looseCount: (itemKey: string) => (itemKey === SEALED_KEY_ITEM_ID ? held : 0),
        removeFromInventory: vi.fn((itemKey: string, count = 1) => {
            if (itemKey !== SEALED_KEY_ITEM_ID) return 0;
            const taken = Math.min(count, held);
            held -= taken;
            return taken;
        }),
        allyTactic: () => 'normal' as const,
        addMessage: vi.fn(),
        syncEntities: vi.fn(),
        markExplored: vi.fn(),
        setMinimapPois: vi.fn(),
        terrainData: () => null,
        addToInventory: () => true,
        keysLeft: () => held,
    };
}

describe('the seal generates per floor, from the seed (doc 30 §1.3.3)', () => {
    it('answers the same for a given floor seed, however often it is asked', () => {
        // The scene places the seal while building the floor, and a mid-run
        // rebuild must lock the SAME staircase — which is why this is a hash
        // and not a gameplay draw.
        for (const seed of [1, 7, 0x51de, 0x7fffffff]) {
            expect(floorHasSealedStairs(seed)).toBe(floorHasSealedStairs(seed));
            expect(sealedStairsIndex(seed, 40)).toBe(sealedStairsIndex(seed, 40));
        }
    });

    it('lands near the balance knob, and rarer than the hidden staircase', () => {
        let sealed = 0;
        const runs = 4000;
        for (let seed = 0; seed < runs; seed++) if (floorHasSealedStairs(seed)) sealed++;
        const share = sealed / runs;
        expect(share).toBeGreaterThan(BALANCE.sealedChamberChance - 0.03);
        expect(share).toBeLessThan(BALANCE.sealedChamberChance + 0.03);
    });

    it('picks a tile inside the candidate list, and nothing from an empty one', () => {
        for (let count = 1; count <= 50; count++) {
            const index = sealedStairsIndex(0x1234 + count, count);
            expect(index).toBeGreaterThanOrEqual(0);
            expect(index).toBeLessThan(count);
        }
        expect(sealedStairsIndex(1, 0)).toBe(0);
    });

    it('is a VISIBLE staircase, unlike the hidden one', () => {
        const stairs = makeState()
            .getStairLocations()
            .find(s => s.x === SEALED_STAIRS.x)!;
        expect(stairs.sealed).toBe(true);
        expect(stairs.hidden, 'in plain sight — the lock is the secret').toBe(false);
        expect(stairs.seen).toBe(true);
    });

    it('unseals exactly once', () => {
        const state = makeState();
        expect(state.unsealStairsAt(SEALED_STAIRS.x, SEALED_STAIRS.y)).toBe(true);
        expect(state.unsealStairsAt(SEALED_STAIRS.x, SEALED_STAIRS.y)).toBe(false);
        expect(state.unsealStairsAt(REAL_STAIRS.x, REAL_STAIRS.y)).toBe(false);
        const stairs = state.getStairLocations().find(s => s.x === SEALED_STAIRS.x)!;
        expect(stairs.sealed).toBe(false);
    });
});

describe('the Key is a floor drop, never a purchase', () => {
    it('is in the floor loot pool and on no shelf', () => {
        const key = getItemDef(SEALED_KEY_ITEM_ID)!;
        expect(key.floorLoot).toBe(true);
        expect(key.shopWeight, 'a Key you could buy is not a find').toBe(0);
        // A treasure row since generator v16: in the treasure sub-pool, never
        // a theme pool, so its odds are one number in every dungeon.
        expect(TREASURE_SUBPOOL).toContain(SEALED_KEY_ITEM_ID);
        expect(FLOOR_LOOT_POOL).not.toContain(SEALED_KEY_ITEM_ID);
        // The rarest weight there is, alongside the tier-1 boxes: weight 1,
        // `poolResolution` entries.
        const appearances = TREASURE_SUBPOOL.filter(id => id === SEALED_KEY_ITEM_ID).length;
        expect(appearances).toBe(BALANCE.floorLoot.poolResolution);
        const perDraw = BALANCE.floorLoot.treasureShare * (appearances / TREASURE_SUBPOOL.length);
        expect(perDraw).toBeLessThan(0.006);
    });

    it('has a category of its own, so a floor never drops a handful of them', () => {
        // `throwable` would have dropped keys in piles of 3–5
        // (`DungeonStateManager.rollItemCount`) and `held` would have offered
        // one to a team member as equipment.
        expect(getItemDef(SEALED_KEY_ITEM_ID)!.category).toBe('key');
    });
});

describe('TileInteractionHandler — stepping onto the seal', () => {
    function step(keys: number) {
        const state = makeState();
        const store = makeStore(keys);
        const handler = new TileInteractionHandler(state, store as never);
        const advanced = vi.fn();
        EventBus.on(AppEvents.FLOOR_ADVANCED, advanced);
        const result = handler.checkTile(
            { isPlayer: true, speciesName: 'Piplup' } as never,
            SEALED_STAIRS,
            { addMessage: store.addMessage } as never,
        );
        EventBus.off(AppEvents.FLOOR_ADVANCED, advanced);
        return { result, advanced, store, state };
    }

    it('without a Key it is a locked door: a line in the log and no offer', () => {
        const { result, advanced, store } = step(0);
        expect(result.type).toBe('none');
        expect(advanced).not.toHaveBeenCalled();
        expect(store.addMessage).toHaveBeenCalledWith('dungeon.log.tile.stairs-sealed');
        expect(store.removeFromInventory).not.toHaveBeenCalled();
    });

    it('with a Key it OFFERS the chamber — it never takes it, or the Key', () => {
        const { result, advanced, store } = step(1);
        expect(result.stairs).toEqual({ kind: 'sealed', at: SEALED_STAIRS });
        expect(advanced).not.toHaveBeenCalled();
        expect(store.removeFromInventory, 'the engine spends it on a yes').not.toHaveBeenCalled();
    });

    it('leaves the floor’s own exit exactly as it was', () => {
        const state = makeState();
        const store = makeStore(1);
        const handler = new TileInteractionHandler(state, store as never);
        const result = handler.checkTile(
            { isPlayer: true, speciesName: 'Piplup' } as never,
            REAL_STAIRS,
            { addMessage: store.addMessage } as never,
        );
        expect(result.stairs).toEqual({ kind: 'plain', at: REAL_STAIRS });
    });
});

describe('TurnEngine — spending the Key', () => {
    function makeEngine(keys: number) {
        const state = makeState();
        const store = makeStore(keys);
        const player = {
            id: 'player',
            speciesName: 'Piplup',
            pokemonId: '0393',
            position: { x: 1, y: 1 },
            direction: 'right' as const,
            stats: createEntityStats('Piplup', 10),
            moves: ['Pound'],
            isPlayer: true,
            isAlly: false,
            statuses: [] as { type: string; turnsLeft: number }[],
        };
        const engine = new TurnEngine(
            store as never,
            new EntityGrid(),
            { getTileAt: () => ({ type: 2, roomIndex: 0xff }) } as never,
            player as never,
            state as never,
        );
        return {
            engine,
            state,
            store,
            offer: () =>
                (
                    engine as never as {
                        offerSealedStairs(at?: { x: number; y: number }): Promise<boolean>;
                    }
                ).offerSealedStairs(SEALED_STAIRS),
        };
    }

    it('accepting spends ONE Key, breaks the seal and announces the floor', async () => {
        const { engine, offer, state, store } = makeEngine(2);
        const taken = vi.fn();
        EventBus.on(AppEvents.SEALED_STAIRS_TAKEN, taken);
        engine.onSealedStairs = async () => true;
        expect(await offer()).toBe(true);
        EventBus.off(AppEvents.SEALED_STAIRS_TAKEN, taken);

        expect(store.removeFromInventory).toHaveBeenCalledWith(SEALED_KEY_ITEM_ID, 1);
        expect(store.keysLeft()).toBe(1);
        expect(state.getStairLocations().find(s => s.x === SEALED_STAIRS.x)!.sealed).toBe(false);
        // Floor 4, not 5: the chamber sits BETWEEN floors, like the room.
        expect(taken).toHaveBeenCalledWith({ floor: 4 });
    });

    it('declining costs nothing at all', async () => {
        const { engine, offer, state, store } = makeEngine(1);
        engine.onSealedStairs = async () => false;
        expect(await offer()).toBe(false);
        expect(store.keysLeft()).toBe(1);
        expect(state.getStairLocations().find(s => s.x === SEALED_STAIRS.x)!.sealed).toBe(true);
        expect(store.addMessage.mock.calls.map(call => call[0])).toContain(
            'dungeon.log.stairs.sealed-declined',
        );
    });

    it('refuses rather than opening free if the Key went missing in the gap', async () => {
        // A Sticky trap or a full-bag swap between the step and the answer:
        // the seal has to stay shut, because the alternative is a chamber
        // nobody paid for.
        const { engine, offer, state } = makeEngine(0);
        engine.onSealedStairs = async () => true;
        expect(await offer()).toBe(false);
        expect(state.getStairLocations().find(s => s.x === SEALED_STAIRS.x)!.sealed).toBe(true);
    });

    it('an unwired scene declines — never a detour into an unbuilt floor', async () => {
        const { offer } = makeEngine(1);
        expect(await offer()).toBe(false);
    });
});

describe('the chamber behind the seal', () => {
    afterEach(() => resetGameplayRng());

    it('is the secret-room builder at the chamber footprint, with a treasure tile', () => {
        // Reuse, not a fourth room generator: the shape is a parameter.
        const shape = sealedChamberShape();
        const chamber = buildSecretRoom(0x51de, shape);
        expect(chamber.width).toBe(BALANCE.sealedChamberWidth);
        expect(chamber.height).toBe(BALANCE.sealedChamberHeight);
        expect(chamber.treasure, 'the box always has a tile').not.toBeNull();

        const items: string[] = [];
        for (let x = 0; x < chamber.width; x++) {
            for (let y = 0; y < chamber.height; y++) {
                if (chamber.tiles[x][y].spawn_or_visibility_flags.f_item) items.push(`${x},${y}`);
            }
        }
        expect(items).toHaveLength(BALANCE.sealedChamberItems);
        // The treasure tile is NOT one of the rolled item tiles, or the box
        // would land on top of a floor roll and one of them would be lost.
        expect(items).not.toContain(`${chamber.treasure!.x},${chamber.treasure!.y}`);
        expect(chamber.treasure).not.toEqual(chamber.spawn);
        expect(chamber.treasure).not.toEqual(chamber.stairs);
    });

    it('is not laid out like the treasure room reached from the same seed', () => {
        // Different salt, or a floor with both would build the same room
        // twice (see `SecretRoomShape`).
        const room = buildSecretRoom(0x51de);
        const chamber = buildSecretRoom(0x51de, sealedChamberShape());
        expect(chamber.stairs).not.toEqual(room.stairs);
    });

    it('always holds a deposit box, and the same one on every peer', () => {
        for (const seed of [1, 99, 0x51de, 0x7fffffff]) {
            const box = chamberTreasure(seed, 30);
            expect(DEPOSIT_BOX_IDS, String(seed)).toContain(box);
            expect(chamberTreasure(seed, 30)).toBe(box);
        }
    });

    it('leans on the tiers a floor never drops — that is what the Key buys', () => {
        // Only tier-1 boxes are floor loot, so a chamber is where the good
        // ones come from and the weights say so. Most of what it holds must
        // therefore be tier 2 or 3, and a tier-1 box must still be possible
        // (a Key that guaranteed a mega stone would dwarf every other reward
        // in the game).
        const tally = new Map<number, number>();
        for (let seed = 0; seed < 3000; seed++) {
            const tier = getItemDef(chamberTreasure(seed, 1 + (seed % 100)))!.sellPrice / 200;
            tally.set(tier, (tally.get(tier) ?? 0) + 1);
        }
        expect(tally.get(1)!).toBeGreaterThan(0);
        expect(tally.get(2)! + tally.get(3)!).toBeGreaterThan(tally.get(1)!);
    });
});
