import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PartyDropMemory } from '../lib/coop-downed-exit';
import { DungeonScene } from './dungeon.scene';

/**
 * A downed player follows the party down the stairs at once (doc 55 §3.5,
 * §4.10; owner playtest 2026-10-05).
 *
 * A body on the floor cannot walk to the stairs, so it is counted ready the
 * moment there is a vote — and that has to include OUR OWN tally, not just
 * the teammates': `markStairsReady` counts self among the participants, so
 * a downed client that only told the others it was ready sat out the whole
 * `BALANCE.stairsVoteMs` before its own copy of the vote resolved. Arrival
 * revives at 1 HP, so following needs no prompt.
 */

const SELF = 'aaa-self';
const PROPOSER = 'bbb-proposer';
const THIRD = 'ccc-third';
const FLOOR = 3;

type Call = (...args: unknown[]) => unknown;
const call = (scene: DungeonScene, method: string, ...args: unknown[]) =>
    ((DungeonScene.prototype as unknown as Record<string, Call>)[method]).call(scene, ...args);

function harness(options: { selfHp: number; teammates: { peerId: string; hp: number }[] }) {
    const order: string[] = [];
    const signalStairsReady = vi.fn(() => void order.push('signal'));
    const performFloorAdvance = vi.fn(() => {
        order.push('advance');
        return Promise.resolve();
    });
    const peers = options.teammates.map(t => ({ ...t, location: 'dungeon' as const }));
    const scene = Object.assign(Object.create(DungeonScene.prototype), {
        scene: { isActive: () => true },
        session: {
            selfId: SELF,
            isActive: () => true,
            peers: () => peers,
            peersOnFloor: () => peers,
            signalStairsReady,
            updateLocalStatus: vi.fn(),
        },
        floorSync: {
            reportSelfFainted: vi.fn(),
            isSparringFloor: () => false,
            isDownedShared: () => false,
        },
        dungeonTurnStore: { floorNumber: () => FLOOR, addMessage: vi.fn() },
        run: { runInstanceId: () => 'run-1' },
        partyDrops: new PartyDropMemory(),
        playerAdapter: { stats: { hp: options.selfHp } },
        stairsVote: null,
        waitingAtStairs: false,
        unfinishedFloorMissions: () => [],
        performFloorAdvance,
    }) as DungeonScene;
    const state = scene as unknown as { stairsVote: unknown; playerAdapter: { stats: { hp: number } } };
    return { scene, state, order, signalStairsReady, performFloorAdvance };
}

describe('a downed player and the stair vote', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
        vi.clearAllTimers();
        vi.useRealTimers();
    });

    it('two players: a downed receiver resolves the vote at once, and tells the party first', () => {
        const { scene, state, order, signalStairsReady, performFloorAdvance } = harness({
            selfHp: 0,
            teammates: [{ peerId: PROPOSER, hp: 30 }],
        });

        call(scene, 'joinTeammateStairsVote', { floor: FLOOR, secret: 0 }, PROPOSER);

        expect(signalStairsReady).toHaveBeenCalledWith(FLOOR);
        expect(performFloorAdvance).toHaveBeenCalledOnce();
        expect(state.stairsVote).toBeNull();
        // Resolving tears the vote down — the party hears from us first
        expect(order).toEqual(['signal', 'advance']);
    });

    it('three players: a downed receiver still waits for the other one standing', () => {
        const { scene, signalStairsReady, performFloorAdvance } = harness({
            selfHp: 0,
            teammates: [
                { peerId: PROPOSER, hp: 30 },
                { peerId: THIRD, hp: 12 },
            ],
        });

        call(scene, 'joinTeammateStairsVote', { floor: FLOOR, secret: 0 }, PROPOSER);

        expect(signalStairsReady).toHaveBeenCalledWith(FLOOR);
        expect(performFloorAdvance).not.toHaveBeenCalled();
        call(scene, 'markStairsReady', THIRD);
        expect(performFloorAdvance).toHaveBeenCalledOnce();
    });

    it('a standing receiver is not counted ready by the vote arriving', () => {
        const { scene, signalStairsReady, performFloorAdvance } = harness({
            selfHp: 20,
            teammates: [{ peerId: PROPOSER, hp: 30 }],
        });

        call(scene, 'joinTeammateStairsVote', { floor: FLOOR, secret: 0 }, PROPOSER);

        expect(signalStairsReady).not.toHaveBeenCalled();
        expect(performFloorAdvance).not.toHaveBeenCalled();
    });

    it('a player who goes down mid-vote is counted ready', async () => {
        const { scene, state, order, signalStairsReady, performFloorAdvance } = harness({
            selfHp: 20,
            teammates: [{ peerId: PROPOSER, hp: 30 }],
        });
        call(scene, 'joinTeammateStairsVote', { floor: FLOOR, secret: 0 }, PROPOSER);
        expect(performFloorAdvance).not.toHaveBeenCalled();

        state.playerAdapter.stats.hp = 0;
        // The engine's verdict: down, not out — a teammate still stands
        expect(call(scene, 'goDownNotOut')).toBe(true);
        await Promise.resolve();

        expect(signalStairsReady).toHaveBeenCalledWith(FLOOR);
        expect(performFloorAdvance).toHaveBeenCalledOnce();
        expect(order).toEqual(['signal', 'advance']);
    });

    it('going down with no vote open changes nothing about the stairs', async () => {
        const { scene, signalStairsReady, performFloorAdvance } = harness({
            selfHp: 0,
            teammates: [{ peerId: PROPOSER, hp: 30 }],
        });
        expect(call(scene, 'goDownNotOut')).toBe(true);
        await Promise.resolve();
        expect(signalStairsReady).not.toHaveBeenCalled();
        expect(performFloorAdvance).not.toHaveBeenCalled();
    });
});
