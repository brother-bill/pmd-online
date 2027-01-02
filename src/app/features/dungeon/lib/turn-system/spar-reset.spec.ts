import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { EntityStatus } from './entity-types';
import { DEFAULT_PMD_STAT_STAGES } from '../../../../shared/lib/pokemon-data';

describe('spar combatant reset', () => {
    it.each([0, 7])('restores a fighter at %s HP without changing its build', hp => {
        const grid = new EntityGrid();
        const store = { syncEntities: vi.fn() };
        const player = {
            id: 'player', speciesName: 'Pikachu', pokemonId: '0025',
            position: { x: 2, y: 3 }, direction: 'down' as const,
            isPlayer: true, isAlly: false, moves: ['Tackle', 'Thunderbolt'],
            stats: createEntityStats('Pikachu', 25),
            statuses: [{ type: 'poison', turnsLeft: -1 }] as EntityStatus[],
            updateStatusIndicator: vi.fn(),
        };
        // An open arena floor: a reset stands the fighter back up on a walkable tile.
        const floor = { getTileAt: () => ({ type: 2, roomIndex: 0 }) };
        const engine = new TurnEngine(store as never, grid, floor as never, player as never, { getStairLocations: () => [] } as never);
        const tracker = engine['ppTracker'];
        tracker.initEntity(player.id, player.moves);
        tracker.applyPpSnapshot(player.id, [0, 1]);
        player.stats.hp = hp;
        player.stats.statStages.atk = 14;
        player.stats.travelSpeed = 3;
        player.stats.charging = { moveName: 'Dig', direction: 'down' };
        player.stats.sealedMoves = ['Tackle'];
        player.stats.grudge = true;
        player.stats.lastMoveUsed = 'Dig';
        player.stats.lastMoveFailed = true;
        player.stats.lastDamageTaken = { physical: 20 };
        player.stats.hitsTaken = 4;
        player.stats.movesUsed = ['Tackle'];
        player.stats.protectGuard = { streak: 3, lastTurn: 10 };
        player.stats.practiceSwinger = { atk: 1, spAtk: 1, turns: 2 };
        player.stats.waryRetreat = true;
        if (hp > 0) grid.add(player as never);

        engine.resetSparCombatant();

        expect(player.stats.hp).toBe(player.stats.maxHp);
        expect(player.statuses).toEqual([]);
        expect(player.updateStatusIndicator).toHaveBeenCalledWith([]);
        expect(player.stats.statStages).toEqual(DEFAULT_PMD_STAT_STAGES);
        expect(player.stats.travelSpeed).toBe(1);
        for (const key of ['charging', 'sealedMoves', 'grudge', 'lastMoveUsed', 'lastMoveFailed', 'lastDamageTaken',
            'hitsTaken', 'movesUsed', 'protectGuard', 'practiceSwinger', 'waryRetreat'] as const) {
            expect(player.stats[key]).toBeUndefined();
        }
        expect(player.stats.level).toBe(25);
        expect(player.moves).toEqual(['Tackle', 'Thunderbolt']);
        expect(tracker.getMoveSlotsForEntity(player.id)?.every(slot => slot.currentPp === slot.maxPp)).toBe(true);
        expect(grid.getAt(player.position)).toBe(player);
        expect(store.syncEntities).toHaveBeenLastCalledWith([
            expect.objectContaining({ stats: expect.objectContaining({ hp: player.stats.maxHp }), statuses: [] }),
        ]);
    });
});
