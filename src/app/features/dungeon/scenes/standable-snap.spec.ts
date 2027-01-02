import { describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { createEntityStats } from '../lib/turn-system/entity-stats-factory';
import type { DungeonEntity } from '../lib/turn-system/entity-types';
import type { GridPosition } from '../../../shared/types/grid';
import { nearestStandableTile } from '../../multiplayer/lib/mp-spawn';
import { rememberParty, touchParty } from '../../../shared/lib/net/remembered-party';

/**
 * Owner, 2026-12-02: the launch-day pair's first picture had both players
 * standing inside a wall. Our own tile is put back from elsewhere after a
 * snapshot, a rejoin or a refused move (`rollbackPlayerTo`: the host's copy,
 * a remembered spot), and nothing asked whether that tile is floor on THIS
 * build of the floor. Now a wall target puts us on the nearest free walkable
 * tile and tells the host, so every teammate's copy follows. The revive half
 * is `leader-faint.spec.ts`.
 */
describe('a tile from elsewhere is never a wall to stand in (owner 2026-12-02)', () => {
    const WALLS = new Set(['5,5', '5,4', '4,5']);
    /** The dungeon's secondary terrain (water, say) at (12,12) and around it. */
    const WATER = new Set([
        '12,12', '11,12', '13,12', '12,11', '12,13',
        // …and the moat round an island at (16,16)
        '15,15', '16,15', '17,15', '15,16', '17,16', '15,17', '16,17', '17,17',
    ]);

    function scene(
        at: GridPosition,
        others: GridPosition[] = [],
        opts: { swims?: boolean; stairs?: GridPosition[] } = {},
    ) {
        const grid = new EntityGrid();
        const player = {
            id: 'player', speciesName: 'Pikachu', pokemonId: '0025',
            position: { ...at }, direction: 'down', stats: createEntityStats('Pikachu', 5),
            moves: ['Tackle'], isPlayer: true, isAlly: false, statuses: [],
            waitForAction: () => Promise.resolve({ type: 'wait' }),
            executeAction: () => Promise.resolve(),
            destroy: () => undefined,
            warpTo: vi.fn((to: GridPosition) => void (player.position = { ...to })),
        };
        grid.add(player as unknown as DungeonEntity);
        others.forEach((pos, i) => grid.add({ ...player, id: `body-${i}`, isPlayer: false, position: { ...pos } } as unknown as DungeonEntity));
        const reportMove = vi.fn();
        const self = Object.assign(Object.create(DungeonScene.prototype), {
            entityGrid: grid,
            playerAdapter: player,
            lastReportedPos: { ...at },
            dungeonTurnStore: { addMessage: vi.fn() },
            dungeonRenderer: {
                getDataManager: () => ({
                    getTileAt: (x: number, y: number) =>
                        x < 0 || y < 0 || x > 20 || y > 20
                            ? null
                            : { type: WALLS.has(`${x},${y}`) ? 0 : WATER.has(`${x},${y}`) ? 1 : 2, roomIndex: 0 },
                }),
            },
            dungeonState: { getStairLocations: () => opts.stairs ?? [] },
            // The leader's own traversal, as `TurnEngine.isWalkableFor` reads it.
            turnEngine: {
                isWalkableFor: (_: unknown, pos: GridPosition) =>
                    !WALLS.has(`${pos.x},${pos.y}`) && (opts.swims === true || !WATER.has(`${pos.x},${pos.y}`)),
                swapBackShopkeeper: () => false,
            },
            session: { isActive: () => true },
            floorSync: { isSyncing: () => true, reportMove },
            roomIndexAt: () => 0,
        }) as DungeonScene;
        const rollback = (to: GridPosition) =>
            (DungeonScene.prototype as unknown as Record<string, (...args: unknown[]) => unknown>)['rollbackPlayerTo']
                .call(self, to) as boolean;
        const rejoinAt = (spot: GridPosition) => {
            rememberParty('ABCDEF');
            touchParty({ floor: 9, ...spot });
            (DungeonScene.prototype as unknown as Record<string, (...args: unknown[]) => unknown>)['takeRememberedSpot']
                .call(self, { floor: 9, peers: {} });
        };
        return { player, grid, reportMove, rollback, rejoinAt };
    }

    it('a shared tile that is wall here: the nearest free walkable tile, and the host is told', () => {
        const { player, grid, reportMove, rollback } = scene({ x: 2, y: 2 });

        expect(rollback({ x: 5, y: 5 })).toBe(true);

        const expected = nearestStandableTile({ x: 5, y: 5 }, (x, y) => !WALLS.has(`${x},${y}`));
        expect(player.position).toEqual(expected);
        expect(WALLS.has(`${player.position.x},${player.position.y}`)).toBe(false);
        expect(grid.getAt(player.position)).toBe(player);
        expect(reportMove).toHaveBeenCalledWith(expected, 0);
    });

    it('never onto a teammate\'s body either', () => {
        const blocker = nearestStandableTile({ x: 5, y: 5 }, (x, y) => !WALLS.has(`${x},${y}`))!;
        const { player, grid, rollback } = scene({ x: 2, y: 2 }, [blocker]);

        expect(rollback({ x: 5, y: 5 })).toBe(true);
        expect(player.position).not.toEqual(blocker);
        expect(WALLS.has(`${player.position.x},${player.position.y}`)).toBe(false);
        expect(grid.getAt(player.position)).toBe(player);
    });

    it('a shared tile that is water here, for a leader who cannot swim: the nearest ground (#6099)', () => {
        const { player, reportMove, rollback } = scene({ x: 2, y: 2 }, [], { stairs: [{ x: 1, y: 1 }] });

        expect(rollback({ x: 12, y: 12 })).toBe(true);

        expect(WATER.has(`${player.position.x},${player.position.y}`)).toBe(false);
        expect(WALLS.has(`${player.position.x},${player.position.y}`)).toBe(false);
        expect(Math.max(Math.abs(player.position.x - 12), Math.abs(player.position.y - 12))).toBe(1);
        expect(reportMove).toHaveBeenCalledWith(player.position, 0);
    });

    it('the same water tile is kept for a leader who swims', () => {
        const { player, reportMove, rollback } = scene({ x: 2, y: 2 }, [], { swims: true, stairs: [{ x: 1, y: 1 }] });
        expect(rollback({ x: 12, y: 12 })).toBe(true);
        expect(player.position).toEqual({ x: 12, y: 12 });
        expect(reportMove).not.toHaveBeenCalled();
    });

    /** Dry ground with water on all eight sides: a treasure island. */
    const ISLAND = { x: 16, y: 16 };

    it('a rejoin never puts a walker back on an island: the stairs side, and the host is told (player report 2026-12-31)', () => {
        const { player, reportMove, rejoinAt } = scene({ x: 2, y: 2 }, [], { stairs: [{ x: 1, y: 1 }] });

        rejoinAt(ISLAND);

        expect(player.position).not.toEqual({ x: 2, y: 2 });
        expect(player.position).not.toEqual(ISLAND);
        expect(WATER.has(`${player.position.x},${player.position.y}`)).toBe(false);
        expect(reportMove).toHaveBeenCalledWith(player.position, 0);
    });

    it('a rejoin puts a swimmer back on the island it swam to', () => {
        const { player, rejoinAt } = scene({ x: 2, y: 2 }, [], { swims: true, stairs: [{ x: 1, y: 1 }] });
        rejoinAt(ISLAND);
        expect(player.position).toEqual(ISLAND);
    });

    it('a walkable shared tile is taken as it is, with nothing more sent', () => {
        const { player, reportMove, rollback } = scene({ x: 2, y: 2 });
        expect(rollback({ x: 7, y: 7 })).toBe(true);
        expect(player.position).toEqual({ x: 7, y: 7 });
        expect(reportMove).not.toHaveBeenCalled();
    });
});

describe('nearestStandableTile', () => {
    it('is the tile itself when it will do, else the first one in a fixed ring order', () => {
        const open = () => true;
        expect(nearestStandableTile({ x: 3, y: 3 }, open)).toEqual({ x: 3, y: 3 });
        const onlyEast = (x: number, y: number) => x === 5 && y === 3;
        expect(nearestStandableTile({ x: 3, y: 3 }, onlyEast)).toEqual({ x: 5, y: 3 });
        expect(nearestStandableTile({ x: 3, y: 3 }, () => false, 2)).toBeNull();
    });
});
