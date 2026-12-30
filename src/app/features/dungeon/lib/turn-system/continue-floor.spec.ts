import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';

import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { pushLog } from '../../../../../testing/log-text';

/**
 * A Seal Trap's seal and a Grudge end with their floor (`runTurns` clears
 * them on entry). A leader switch rebuilds the engine on the SAME floor
 * (player report 2026-12-03), so it must not be a cure for either.
 */
function engineWithSealedParty() {
    const grid = new EntityGrid();
    const player = {
        id: 'player', position: { x: 2, y: 3 }, direction: 'down' as const,
        isPlayer: true, isAlly: false, moves: ['Tackle'], stats: createEntityStats('Turtwig', 10),
    };
    const ally = {
        id: 'roster-axew', position: { x: 3, y: 3 }, direction: 'down' as const,
        isPlayer: false, isAlly: true, moves: ['Scratch'], stats: createEntityStats('Axew', 10),
    };
    for (const body of [player, ally]) {
        body.stats.sealedMoves = [body.moves[0]];
        body.stats.grudge = true;
    }
    grid.add(player as never);
    grid.add(ally as never);
    const engine = new TurnEngine({} as never, grid, {} as never, player as never, {} as never);
    const clear = () => (engine as unknown as { clearFloorScopedPartyState(): void }).clearFloorScopedPartyState();
    return { engine, player, ally, clear };
}

describe('floor-scoped party state on an engine (re)build', () => {
    it('a new floor clears the seal and the Grudge', () => {
        const { player, ally, clear } = engineWithSealedParty();
        clear();
        for (const body of [player, ally]) {
            expect(body.stats.sealedMoves).toBeUndefined();
            expect(body.stats.grudge).toBeUndefined();
        }
    });

    it('a leader switch (continueFloor) keeps both', () => {
        const { engine, player, ally, clear } = engineWithSealedParty();
        engine.continueFloor();
        clear();
        expect(player.stats.sealedMoves).toEqual(['Tackle']);
        expect(ally.stats.sealedMoves).toEqual(['Scratch']);
        expect(player.stats.grudge).toBe(true);
        expect(ally.stats.grudge).toBe(true);
    });
});

/**
 * What a floor does once, as the party walks in, is not done again by a
 * leader switch (2026-12-04 audit of the swap, owner report about Kecleon's
 * carpet). Each rebuild runs the engine's floor-entry block, and before
 * `continueFloor` gated it a switch handed out a free Pickup find (off the
 * nearest tile, a shop's ware included), a free Deep Breather PP and the
 * IQ skills' floor lines. The leader's Sell entry is read off the new
 * leader's tile at the same moment.
 */
describe('the floor-entry block on an engine (re)build', () => {
    function arrival(opts: { onCarpet: boolean }) {
        const store = {
            dungeonActive: () => false,
            turnNumber: () => 0,
            inventory: () => [],
            setMaxBelly: vi.fn(),
            markExplored: vi.fn(),
            setMinimapPois: vi.fn(),
            syncEntities: vi.fn(),
            setOnShopCarpet: vi.fn(),
            maxBelly: () => 100,
            addMessage: pushLog([]),
        };
        const leader = {
            id: 'player', speciesName: 'Turtwig', pokemonId: '0387',
            position: { x: 2, y: 3 }, direction: 'down' as const,
            isPlayer: true, isAlly: false, moves: ['Tackle'], statuses: [],
            stats: createEntityStats('Turtwig', 10),
            setConfusionRedirect: vi.fn(),
            lockInput: vi.fn(),
        };
        // Pickup (a `floorEntryPickup` ability), empty-handed, a ware nearby
        const finder = {
            id: 'roster-meowth', speciesName: 'Meowth', pokemonId: '0052',
            position: { x: 3, y: 3 }, direction: 'down' as const,
            isPlayer: false, isAlly: true, moves: ['Scratch'], statuses: [],
            heldItem: null as string | null,
            stats: { ...createEntityStats('Meowth', 10), ability: 'Pickup' },
        };
        const grid = new EntityGrid();
        grid.add(leader as never);
        grid.add(finder as never);
        const pickUpItem = vi.fn();
        const dungeonState = {
            getStairLocations: () => [],
            getItemLocations: () => [{ x: 4, y: 3, itemKey: 'oran_berry', count: 1 }],
            isDetourRoom: () => false,
            monsterHouseArmed: () => false,
            getTrapLocations: () => [],
            getBuriedItemLocations: () => [],
            getTileStateAt: () => undefined,
            isShopTileAt: (x: number, y: number) => opts.onCarpet && x === 2 && y === 3,
            pickUpItem,
        };
        const engine = new TurnEngine(
            store as never, grid, { getTileAt: () => ({ type: 2 }) } as never, leader as never, dungeonState as never,
        );
        const iqSkills = vi.spyOn(engine as unknown as { applyFloorEntryIqSkills(): void }, 'applyFloorEntryIqSkills');
        return { engine, store, finder, pickUpItem, iqSkills };
    }

    it('a floor entry runs it: Pickup takes the nearest item, the IQ skills run', async () => {
        const { engine, finder, pickUpItem, iqSkills } = arrival({ onCarpet: false });
        await engine.run();
        expect(pickUpItem).toHaveBeenCalledWith(4, 3);
        expect(finder.heldItem).toBe('oran_berry');
        expect(iqSkills).toHaveBeenCalledOnce();
    });

    it('a leader switch (continueFloor) does not: no second find, no floor-entry IQ pass', async () => {
        const { engine, store, finder, pickUpItem, iqSkills } = arrival({ onCarpet: false });
        engine.continueFloor();
        await engine.run();
        expect(pickUpItem).not.toHaveBeenCalled();
        expect(finder.heldItem).toBeNull();
        expect(iqSkills).not.toHaveBeenCalled();
        // The minimap's staircases are still published for the new engine
        expect(store.setMinimapPois).toHaveBeenCalled();
    });

    it.each([true, false])('the Sell entry reads the new leader\'s tile (on the carpet: %s)', async onCarpet => {
        const { engine, store } = arrival({ onCarpet });
        engine.continueFloor();
        await engine.run();
        expect(store.setOnShopCarpet).toHaveBeenLastCalledWith(onCarpet);
    });
});
