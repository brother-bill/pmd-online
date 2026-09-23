import { afterAll, describe, expect, it, vi } from 'vitest';

// Scene modules read Phaser's UMD camera constants at import time.
vi.hoisted(async () => {
    const { phaserModuleMock } = await import('../../../../testing/phaser.mock');
    vi.stubGlobal('Phaser', phaserModuleMock()['default']);
});
afterAll(() => vi.unstubAllGlobals());

import { DungeonScene } from './dungeon.scene';
import { EntityGrid } from '../../../shared/lib/dungeon/turn-system/entity-grid';
import { RemotePeerEntity } from '../../../shared/lib/dungeon/turn-system/remote-peer-entity';
import type { DungeonEntity, GridPosition } from '../../../shared/lib/dungeon/turn-system/entity-types';
import { logLine } from '../../../shared/lib/dungeon/turn-system/log-line';

/**
 * The PMD swap, scene half, from the DISPLACED side (doc 10 §4, owner report
 * 2026-09-22): a teammate walked through our tile and the host moved us into
 * theirs. `onSwapped` used to route through `rollbackPlayerTo` — a warp
 * flight, the "teleporting" in the report. It is one step and plays as one.
 *
 * Private methods are driven through `DungeonScene.prototype[...].call` over
 * a hand-built stand-in, as `co-op-revive.spec.ts` does: what is under test
 * is which motion the scene asks for and what it does to the grid, not
 * anything drawn.
 */
describe('teammate swap — the displaced side walks, it does not warp', () => {
    function makeScene(options: { canWalk?: boolean; mirrorAt?: GridPosition } = {}) {
        const entityGrid = new EntityGrid();
        const playerAdapter = {
            id: 'player',
            speciesName: 'Pikachu',
            pokemonId: '0025',
            position: { x: 3, y: 3 },
            direction: 'down',
            stats: { hp: 30, maxHp: 30 },
            moves: [],
            isPlayer: true,
            isAlly: false,
            warpTo: vi.fn(),
            waitForAction: () => Promise.resolve({ type: 'wait' as const }),
            executeAction: () => Promise.resolve(),
            destroy: () => undefined,
        } as unknown as DungeonEntity & { warpTo: ReturnType<typeof vi.fn> };
        entityGrid.add(playerAdapter);
        const mirror = options.mirrorAt
            ? new RemotePeerEntity('bbb-friend', 'Vulpix', 10, { ...options.mirrorAt })
            : undefined;
        if (mirror) entityGrid.add(mirror);
        const player = { displaceWalkTo: vi.fn(() => options.canWalk !== false) };
        const messages: unknown[] = [];
        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            entityGrid,
            playerAdapter,
            player,
            lastReportedPos: { x: 3, y: 3 },
            dungeonTurnStore: { addMessage: (m: unknown) => void messages.push(m) },
        }) as unknown as DungeonScene;
        const reported = () => (scene as unknown as { lastReportedPos: GridPosition }).lastReportedPos;
        return { scene, entityGrid, playerAdapter, player, mirror, messages, reported };
    }

    const displace = (scene: DungeonScene, at: GridPosition, message?: unknown) =>
        (DungeonScene.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)[
            'displacePlayerTo'
        ].call(scene, at, message);

    it('walks into the vacated tile; the teammate’s mirror yields it and parks on ours', () => {
        // The friend stood at (4,3), stepped into us at (3,3) with a swap,
        // and their mirror is STILL indexed at (4,3): presence cannot move it
        // while we hold the tile it is going to.
        const { scene, entityGrid, playerAdapter, player, mirror, messages, reported } = makeScene({
            mirrorAt: { x: 4, y: 3 },
        });
        const swapped = logLine('dungeon.log.party.swapped');

        displace(scene, { x: 4, y: 3 }, swapped);

        expect(player.displaceWalkTo).toHaveBeenCalledExactlyOnceWith(4, 3);
        expect(playerAdapter.warpTo).not.toHaveBeenCalled();
        // Grid: we hold their tile, their mirror holds ours — the swap
        expect(entityGrid.getAt({ x: 4, y: 3 })?.id).toBe('player');
        expect(entityGrid.getAt({ x: 3, y: 3 })?.id).toBe(mirror!.id);
        expect(playerAdapter.position).toEqual({ x: 4, y: 3 });
        // Reported so the drift back-stop does not "correct" us straight back
        expect(reported()).toEqual({ x: 4, y: 3 });
        expect(messages).toEqual([swapped]);
    });

    it('falls back to the warp when the body cannot walk right now', () => {
        const { scene, playerAdapter, player } = makeScene({ canWalk: false });
        displace(scene, { x: 4, y: 3 });
        expect(player.displaceWalkTo).toHaveBeenCalledOnce();
        expect(playerAdapter.warpTo).toHaveBeenCalledExactlyOnceWith({ x: 4, y: 3 });
    });

    it('is a no-op when the host put us where we already stand', () => {
        const { scene, playerAdapter, player } = makeScene();
        displace(scene, { x: 3, y: 3 });
        expect(player.displaceWalkTo).not.toHaveBeenCalled();
        expect(playerAdapter.warpTo).not.toHaveBeenCalled();
    });
});
