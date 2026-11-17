import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { PlayerEntityAdapter } from './player-entity-adapter';
import { RemotePeerEntity } from './remote-peer-entity';
import type { DungeonEntity, EntityAction } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';

/**
 * Walking into a teammate PLAYER is a bump, not a swap (owner 2026-11-06).
 *
 * A swap between two players is MUTUAL: both walk into each other in the
 * same turn, and the floor host orders it for both (floor-sim.spec.ts,
 * "teammate swap is mutual"). One player walking into the other on their
 * own is refused like a wall: the leader bumps, no turn is spent, and the
 * walk goes to the host as an offer. So nobody can shove another player
 * around or burn their turn for them. This is the leader's half: input
 * refuses the step, bumps, and asks the scene to offer; the engine never
 * trades with a teammate player locally.
 */

function makeLeader(teammate: DungeonEntity) {
    const grid = new EntityGrid();
    const player = {
        turnLocked: true,
        currentGridPosition: { x: 1, y: 1 },
        direction: 'down' as const,
        defaultMoveName: 'Tackle',
        sprite: undefined,
        tileOccupiedCheck: undefined as ((x: number, y: number) => boolean) | undefined,
        onBodyBlocked: undefined as ((x: number, y: number) => void) | undefined,
        onTurnActionDecided: undefined as ((action: EntityAction) => void) | undefined,
        releaseStaleActionLock: () => false,
        bump: vi.fn(),
    };
    const adapter = new PlayerEntityAdapter(player as never, 'Pikachu', '0025', 10);
    grid.add(adapter);
    grid.add(teammate);
    adapter.wireEntityGrid(grid);
    const bumped = vi.fn();
    adapter.onTeammateBump = bumped;
    const decided = vi.fn();
    const openPrompt = () => {
        void adapter.waitForAction({ addMessage: vi.fn() } as never).then(decided);
    };
    return { adapter, player, bumped, decided, openPrompt };
}

const friendAt = (pos: GridPosition) => new RemotePeerEntity('bbb-friend', 'Vulpix', 10, { ...pos });

describe('leader input: walking into a teammate player', () => {
    it('a standing teammate player is solid — the step is refused, not committed as a swap', () => {
        const { player } = makeLeader(friendAt({ x: 2, y: 1 }));
        expect(player.tileOccupiedCheck!(2, 1)).toBe(true);
    });

    it('a roster ally still does not block: stepping onto one is the (solo) swap', () => {
        const ally = {
            id: 'ally-1',
            speciesName: 'Bulbasaur',
            position: { x: 2, y: 1 },
            stats: createEntityStats('Bulbasaur', 10),
            isPlayer: false,
            isAlly: true,
        } as unknown as DungeonEntity;
        const { player } = makeLeader(ally);
        expect(player.tileOccupiedCheck!(2, 1)).toBe(false);
    });

    it('a one-sided walk into them at an open prompt bumps and offers the swap, and spends no turn', async () => {
        const friend = friendAt({ x: 2, y: 1 });
        const { player, bumped, decided, openPrompt } = makeLeader(friend);
        openPrompt();

        player.onBodyBlocked!(2, 1);
        await Promise.resolve();

        expect(player.bump).toHaveBeenCalledExactlyOnceWith(1, 0);
        expect(bumped).toHaveBeenCalledExactlyOnceWith(friend, { x: 2, y: 1 });
        // The prompt is still open: no action was decided, no turn spent
        expect(decided).not.toHaveBeenCalled();
        expect(player.turnLocked).toBe(false);
    });

    it('offers nothing with no prompt open, to a teammate mid-step, to a fallen one, or to a spar opponent', () => {
        const idle = makeLeader(friendAt({ x: 2, y: 1 }));
        idle.player.onBodyBlocked!(2, 1);
        expect(idle.bumped).not.toHaveBeenCalled();

        const walking = friendAt({ x: 2, y: 1 });
        walking.midStep = true;
        const fallen = friendAt({ x: 2, y: 1 });
        fallen.stats.hp = 0;
        const opponent = friendAt({ x: 2, y: 1 });
        opponent.setSparringTeams('b', 'a');
        for (const body of [walking, fallen, opponent]) {
            const leader = makeLeader(body);
            leader.openPrompt();
            leader.player.onBodyBlocked!(2, 1);
            expect(leader.bumped).not.toHaveBeenCalled();
            expect(leader.player.bump).not.toHaveBeenCalled();
        }
    });
});

describe('TurnEngine: a teammate player is never traded with locally', () => {
    it('a step that reaches the commit onto a teammate player is a race for the host, not a swap', async () => {
        const grid = new EntityGrid();
        const leader = {
            id: 'player',
            speciesName: 'Pikachu',
            pokemonId: '0025',
            position: { x: 5, y: 5 },
            direction: 'down' as const,
            stats: createEntityStats('Pikachu', 5),
            moves: ['Tackle'],
            isPlayer: true,
            isAlly: false,
            statuses: [],
            lockInput: vi.fn(),
        };
        grid.add(leader as unknown as DungeonEntity);
        const friend = friendAt({ x: 6, y: 5 });
        const walked = vi.spyOn(friend, 'executeAction');
        grid.add(friend);
        const engine = new TurnEngine(
            { inventory: () => [], addMessage: vi.fn(), syncEntities: vi.fn(), setPhase: vi.fn() } as never,
            grid,
            { getTileAt: () => null } as never,
            leader as never,
            {} as never,
        );

        await (engine as unknown as {
            commitPlayerMove(from: GridPosition, to: GridPosition): Promise<void>;
        }).commitPlayerMove({ x: 5, y: 5 }, { x: 6, y: 5 });

        // The mirror was not walked into our tile, and the intent is a plain
        // step: the host rolls us back if they are still standing there
        expect(walked).not.toHaveBeenCalled();
        expect(engine.consumeLastMoveSwap()).toBe(false);
    });
});
