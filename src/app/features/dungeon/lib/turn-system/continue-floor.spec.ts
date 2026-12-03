import { describe, expect, it } from 'vitest';

import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';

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
