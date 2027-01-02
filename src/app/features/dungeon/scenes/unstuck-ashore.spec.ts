import { describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import type { TeamWay } from '../lib/turn-system/team-way';
import type { DungeonEntity } from '../lib/turn-system/entity-types';
import type { UnstuckWay } from '../lib/turn-system/unstuck';
import { logLine } from '../../../shared/lib/log-line/log-line';

/**
 * Unstuck's last step, scene half: what the engine and the party say becomes
 * the one answer Unstuck reads, and the floor host's order moves our body or
 * names the teammate it moved. Private methods over a stand-in, as
 * `teammate-swap.spec.ts` does.
 */
interface Driven {
    unstuckWay(coop: boolean): UnstuckWay;
    setDownAshore(engine: unknown, peerId: string, to: { x: number; y: number }): void;
    cutOffNow(): boolean;
}

function stage(way: TeamWay, opts: { party?: boolean; mateWithWay?: string | null } = {}) {
    const addMessage = vi.fn();
    const engine = { teamWay: vi.fn(() => way), bringAshore: vi.fn() };
    const board = { turn: 3, bag: [] as unknown[] };
    const adapter = { stats: { hp: 20 }, position: { x: 5, y: 5 } };
    const scene = Object.assign(Object.create(DungeonScene.prototype), {
        turnEngine: engine,
        playerAdapter: adapter,
        waitingAtStairs: false,
        session: {
            selfId: 'me',
            isActive: () => opts.party === true,
            peers: () => [{ peerId: 'mate', name: 'Team Ember' }, { peerId: 'nameless', name: '' }],
        },
        floorSync: { playerWithWay: () => opts.mateWithWay ?? null, round: () => 1 },
        dungeonTurnStore: { addMessage, turnNumber: () => board.turn, inventory: () => board.bag },
    }) as unknown as Driven;
    return { scene, engine, addMessage, board, adapter };
}

const body = { id: 'ally', speciesName: 'Pidgey', isAlly: true } as unknown as DungeonEntity;

describe('what Unstuck is told of the ways to the stairs', () => {
    it('solo: the engine\'s answer, a floor with no stairs being no question', () => {
        expect(stage({ kind: 'no-stairs' }).scene.unstuckWay(false)).toEqual({ kind: 'unasked' });
        expect(stage({ kind: 'leader' }).scene.unstuckWay(false)).toEqual({ kind: 'leader' });
        expect(stage({ kind: 'none' }).scene.unstuckWay(false)).toEqual({ kind: 'none' });
        expect(stage({ kind: 'member', body }).scene.unstuckWay(false)).toMatchObject({ kind: 'member' });
        expect(stage({ kind: 'move', body, move: 'Rock Smash' }).scene.unstuckWay(false)).toMatchObject({ kind: 'move', move: 'Rock Smash' });
    });

    it('an item is named, a lookalike never is', () => {
        expect(stage({ kind: 'item', itemKey: 'warp_seed' }).scene.unstuckWay(false)).toEqual({ kind: 'item', item: 'Warp Seed' });
        expect(stage({ kind: 'item', itemKey: null }).scene.unstuckWay(false)).toEqual({ kind: 'item', item: undefined });
    });

    it('a party: nobody is moved while a teammate has a way, and they are named', () => {
        const named = (mateWithWay: string) => stage({ kind: 'none' }, { party: true, mateWithWay }).scene.unstuckWay(true);
        expect(named('mate')).toEqual({ kind: 'member', name: 'Team Ember' });
        expect(named('nameless')).toEqual({ kind: 'member', name: logLine('dungeon.log.party.a-teammate') });
        expect(stage({ kind: 'none' }, { party: true }).scene.unstuckWay(true)).toEqual({ kind: 'none' });
    });

    it('a party whose floor is not up has nobody to order it', () => {
        expect(stage({ kind: 'none' }, { party: true }).scene.unstuckWay(false)).toEqual({ kind: 'unasked' });
    });
});

describe('the order arrives', () => {
    it('for us: our body goes there, and is not reported back as a step', () => {
        const { scene, engine, addMessage } = stage({ kind: 'none' }, { party: true });
        scene.setDownAshore(engine, 'me', { x: 9, y: 9 });
        expect(engine.bringAshore).toHaveBeenCalledExactlyOnceWith({ x: 9, y: 9 });
        expect((scene as unknown as { lastReportedPos: unknown }).lastReportedPos).toEqual({ x: 9, y: 9 });
        expect(addMessage).not.toHaveBeenCalled(); // the engine says it
    });

    it('for a teammate: said by name, and our body stays', () => {
        const { scene, engine, addMessage } = stage({ kind: 'none' }, { party: true });
        scene.setDownAshore(engine, 'mate', { x: 9, y: 9 });
        expect(engine.bringAshore).not.toHaveBeenCalled();
        expect(addMessage).toHaveBeenCalledExactlyOnceWith('dungeon.log.unstuck.ashore', { name: 'Team Ember' });
    });
});

describe('what presence says of us (`cof`)', () => {
    it('is worked out again for a new turn, tile or bag, and not ten times a second', () => {
        const { scene, engine, board, adapter } = stage({ kind: 'none' });
        for (let tick = 0; tick < 5; tick++) expect(scene.cutOffNow()).toBe(true);
        expect(engine.teamWay).toHaveBeenCalledTimes(1);
        board.turn++;
        scene.cutOffNow();
        adapter.position.x++;
        scene.cutOffNow();
        board.bag = [{ itemKey: 'warp_seed', count: 1 }];
        engine.teamWay.mockReturnValue({ kind: 'item', itemKey: 'warp_seed' });
        expect(scene.cutOffNow()).toBe(false);
        expect(engine.teamWay).toHaveBeenCalledTimes(4);
        adapter.stats.hp = 0;
        expect(scene.cutOffNow()).toBe(false);
    });
});
