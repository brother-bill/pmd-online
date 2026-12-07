import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { pushLog } from '../../../../../testing/log-text';
import type { DungeonEntity, EntityAction } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';

/**
 * Swapping places with an ally uses BOTH turns (owner report 2026-11-06).
 *
 * The leader walks into the partner's tile and they trade places — and the
 * partner then took its own turn as well that round, although it had
 * already moved a tile. PMD's rule is that the swap is one action spending
 * the leader's turn AND the ally's: the swapped ally does not move, strike,
 * use an item or take a speed sub-round action until its next one. The
 * real run loop drives every case here; only input and animation are fake.
 */

interface Recruit {
    ally: DungeonEntity;
    /** Every turn the engine asked this ally for, as `round:kind`. */
    asked: string[];
    /** Every action the ally was told to play (the swap walk included). */
    played: EntityAction[];
}

function fixture(opts: {
    rounds: number;
    /** The leader's input, one per prompt; `wait` once it runs out. */
    leader: EntityAction[];
    allies: { id: string; at: GridPosition; speed?: number }[];
    leaderSpeed?: number;
}) {
    let turns = 0;
    const store = {
        dungeonActive: () => turns < opts.rounds,
        turnNumber: () => turns,
        advanceTurn: () => {
            turns++;
        },
        belly: () => 100,
        depleteBelly: vi.fn(),
        currentWeather: () => null,
        tickWeather: vi.fn(() => null),
        inventory: () => [],
        setMaxBelly: vi.fn(),
        markExplored: vi.fn(),
        setMinimapPois: vi.fn(),
        syncEntities: vi.fn(),
        setPhase: vi.fn(),
        allyTacticFor: () => undefined,
        addMessage: pushLog([]),
    };
    const inputs = [...opts.leader];
    const leader = {
        id: 'player',
        speciesName: 'Charmander',
        pokemonId: '0004',
        position: { x: 1, y: 1 },
        direction: 'down' as const,
        stats: { ...createEntityStats('Charmander', 5), travelSpeed: opts.leaderSpeed ?? 1 },
        moves: ['Scratch'],
        isPlayer: true,
        isAlly: false,
        statuses: [],
        setConfusionRedirect: vi.fn(),
        waitForAction: () => Promise.resolve<EntityAction>(inputs.shift() ?? { type: 'wait' }),
        executeAction: (action: EntityAction) => {
            if (action.type === 'move' && action.targetPosition) leader.position = { ...action.targetPosition };
            return Promise.resolve();
        },
        tickIdleWait: () => false,
        lockInput: vi.fn(),
    };
    const grid = new EntityGrid();
    grid.add(leader as unknown as DungeonEntity);
    const recruits = new Map<string, Recruit>();
    for (const spec of opts.allies) {
        const asked: string[] = [];
        const played: EntityAction[] = [];
        const ally: DungeonEntity = {
            id: spec.id,
            speciesName: 'Bulbasaur',
            pokemonId: '0001',
            position: { ...spec.at },
            direction: 'down',
            stats: { ...createEntityStats('Bulbasaur', 10), travelSpeed: spec.speed ?? 1 },
            moves: ['Tackle'],
            isPlayer: false,
            isAlly: true,
            statuses: [],
            // Every turn it is given, it would strike: a turn it should not
            // have shows up as a turn asked for, whatever it decides.
            waitForAction: (_ctx, movementOnly) => {
                asked.push(`${turns}:${movementOnly ? 'speed' : 'main'}`);
                return Promise.resolve<EntityAction>({ type: 'wait' });
            },
            executeAction: action => {
                played.push(action);
                return Promise.resolve();
            },
            destroy: vi.fn(),
        };
        grid.add(ally);
        recruits.set(spec.id, { ally, asked, played });
    }
    const engine = new TurnEngine(
        store as never,
        grid,
        { getTileAt: () => ({ type: 2 }) } as never,
        leader as never,
        {
            getStairLocations: () => [],
            getItemLocations: () => [],
            getTrapLocations: () => [],
            getBuriedItemLocations: () => [],
            getTileStateAt: () => undefined,
        } as never,
    );
    // The tile handler reads the real floor; nothing on it matters here.
    vi.spyOn(
        (engine as unknown as { tileHandler: { checkTile(): unknown } }).tileHandler,
        'checkTile',
    ).mockReturnValue({ type: 'none' });
    vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame').mockResolvedValue();
    vi.spyOn(engine as unknown as { delayMs(ms: number): Promise<void> }, 'delayMs').mockResolvedValue();
    return { engine, grid, leader, recruit: (id: string) => recruits.get(id)! };
}

const stepTo = (x: number, y: number, direction: EntityAction['direction'] = 'right'): EntityAction => ({
    type: 'move',
    direction,
    targetPosition: { x, y },
});

describe('TurnEngine: a swap with an ally spends both turns', () => {
    it('a solo swap ends the partner\'s turn: it walks to the leader\'s old tile and is not asked again that round', async () => {
        const { engine, grid, recruit } = fixture({
            rounds: 2,
            leader: [stepTo(2, 1)],
            allies: [{ id: 'partner', at: { x: 2, y: 1 } }],
        });

        await engine.run();

        const partner = recruit('partner');
        // The swap: the partner's one walk, into the tile the leader left
        expect(partner.played[0]).toMatchObject({ type: 'move', targetPosition: { x: 1, y: 1 } });
        expect(grid.getAt({ x: 1, y: 1 })?.id).toBe('partner');
        expect(grid.getAt({ x: 2, y: 1 })?.id).toBe('player');
        // Round 0 was spent by the swap; round 1 is its own again
        expect(partner.asked).toEqual(['1:main']);
    });

    it('swapped allies don\'t act, while an ally the leader did not swap with takes its turn as usual', async () => {
        const { engine, recruit } = fixture({
            rounds: 1,
            leader: [stepTo(2, 1)],
            allies: [
                { id: 'partner', at: { x: 2, y: 1 } },
                { id: 'second', at: { x: 0, y: 1 } },
            ],
        });

        await engine.run();

        expect(recruit('partner').asked).toEqual([]);
        expect(recruit('second').asked).toEqual(['0:main']);
    });

    it('a swap in a speed sub-round costs a fast ally that sub-round\'s action, and no more (EoS, #5790)', async () => {
        const { engine, recruit } = fixture({
            rounds: 2,
            leaderSpeed: 2,
            // Turn 0's sub-round: the swap. Everything after: waits.
            leader: [stepTo(2, 1)],
            allies: [{ id: 'partner', at: { x: 2, y: 1 }, speed: 2 }],
        });

        await engine.run();

        // Turn 0: the sub-round went on the swap, the normal round is its
        // own. Turn 1: both of its actions.
        expect(recruit('partner').asked).toEqual(['0:main', '1:main', '1:main']);
    });

    it('a normal-speed ally swapped in the leader\'s sub-round loses its normal turn instead', async () => {
        const { engine, recruit } = fixture({
            rounds: 2,
            leaderSpeed: 2,
            leader: [stepTo(2, 1)],
            allies: [{ id: 'partner', at: { x: 2, y: 1 } }],
        });

        await engine.run();

        expect(recruit('partner').asked).toEqual(['1:main']);
    });

    it('a round with no swap gives every ally its turn (the set does not leak)', async () => {
        const { engine, recruit } = fixture({
            rounds: 3,
            leader: [stepTo(2, 1), { type: 'wait' }, { type: 'wait' }],
            allies: [{ id: 'partner', at: { x: 2, y: 1 } }],
        });

        await engine.run();

        expect(recruit('partner').asked).toEqual(['1:main', '2:main']);
    });
});
