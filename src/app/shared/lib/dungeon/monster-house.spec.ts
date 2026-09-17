import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import type { DungeonStateManager as DungeonState } from './dungeon-state';

// Load the subjects after the mock is registered. Angular bundles these into
// shared chunks; eager imports can evaluate a chunk's Phaser dependency before
// this spec installs its mock when another spec has already loaded that chunk.
const { DungeonStateManager } = await import('./dungeon-state');
const { TileInteractionHandler } = await import('./turn-system/tile-interaction-handler');
const { AppEvents, EventBus } = await import('../../events');
import type { DungeonEntity, TurnEngineContext } from './turn-system/entity-types';
import type { DungeonTurnStore } from './turn-system/dungeon-turn.store';
import type { Tile } from '../dungeon-mystery';

/** Open floor; tiles inside `house` carry the generator's monster-house flag. */
function makeTiles(width: number, height: number, house: { x: number; y: number }[]): Tile[][] {
    const inHouse = new Set(house.map(p => `${p.x},${p.y}`));
    const tiles: Tile[][] = [];
    for (let x = 0; x < width; x++) {
        tiles.push([]);
        for (let y = 0; y < height; y++) {
            tiles[x].push({
                terrain_flags: {
                    terrain_type: 1,
                    f_in_monster_house: inHouse.has(`${x},${y}`),
                },
                spawn_or_visibility_flags: {},
            } as unknown as Tile);
        }
    }
    return tiles;
}

const HOUSE = [
    { x: 2, y: 1 },
    { x: 3, y: 1 },
    { x: 2, y: 2 },
    { x: 3, y: 2 },
];

function makeState(): DungeonState {
    const state = new DungeonStateManager();
    state.processGenerationResult(makeTiles(6, 4, HOUSE));
    return state;
}

describe('monster house — dungeon state', () => {
    it('extracts the generator-marked room', () => {
        const state = makeState();
        expect(state.hasMonsterHouse()).toBe(true);
        expect(state.monsterHouseArmed()).toBe(true);
        expect(state.isMonsterHouseAt(2, 1)).toBe(true);
        expect(state.isMonsterHouseAt(0, 0)).toBe(false);
        expect(state.getMonsterHouseTiles()).toHaveLength(4);
    });

    it('springs exactly once', () => {
        const state = makeState();
        expect(state.springMonsterHouse()).toBe(true);
        expect(state.monsterHouseArmed()).toBe(false);
        expect(state.springMonsterHouse()).toBe(false);
    });

    it('a floor without a house is never armed', () => {
        const state = new DungeonStateManager();
        state.processGenerationResult(makeTiles(6, 4, []));
        expect(state.hasMonsterHouse()).toBe(false);
        expect(state.monsterHouseArmed()).toBe(false);
    });

    it('re-arms fresh on the next floor build', () => {
        const state = makeState();
        state.springMonsterHouse();
        state.processGenerationResult(makeTiles(6, 4, HOUSE));
        expect(state.monsterHouseArmed()).toBe(true);
    });
});

describe('monster house — step trigger', () => {
    function harness() {
        const state = makeState();
        const store = {} as DungeonTurnStore;
        const handler = new TileInteractionHandler(state, store);
        const messages: string[] = [];
        const context = { addMessage: (m: string) => void messages.push(m) } as TurnEngineContext;
        const player = { isPlayer: true } as DungeonEntity;
        return { state, handler, context, player, messages };
    }

    it('the player stepping in springs the ambush and announces it', () => {
        const { state, handler, context, player, messages } = harness();
        const emit = vi.spyOn(EventBus, 'emit');

        handler.checkTile(player, { x: 2, y: 1 }, context);

        expect(state.monsterHouseArmed()).toBe(false);
        expect(messages.join(' ')).toMatch(/monster house/i);
        expect(emit).toHaveBeenCalledWith(AppEvents.MONSTER_HOUSE_TRIGGERED, { x: 2, y: 1 });
        emit.mockRestore();
    });

    it('later steps inside the sprung house do nothing', () => {
        const { handler, context, player, messages } = harness();
        handler.checkTile(player, { x: 2, y: 1 }, context);
        messages.length = 0;
        const emit = vi.spyOn(EventBus, 'emit');

        handler.checkTile(player, { x: 3, y: 2 }, context);

        expect(messages).toHaveLength(0);
        expect(emit).not.toHaveBeenCalledWith(
            AppEvents.MONSTER_HOUSE_TRIGGERED,
            expect.anything(),
        );
        emit.mockRestore();
    });

    it('non-player entities never spring it', () => {
        const { state, handler, context } = harness();
        const ally = { isPlayer: false, isAlly: true } as DungeonEntity;

        handler.checkTile(ally, { x: 2, y: 1 }, context);

        expect(state.monsterHouseArmed()).toBe(true);
    });
});
