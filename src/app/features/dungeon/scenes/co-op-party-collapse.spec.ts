import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BALANCE } from '../../../shared/config/balance.config';
import { applyEvent, initialFloorState, isDowned, type FloorSimState } from '../../multiplayer/lib/floor-state';
import { StrandedDownWatch } from '../lib/coop-downed-exit';
import { DungeonScene } from './dungeon.scene';

/**
 * Party collapse (#5850; reports 2026-12-03 and 12-06): "cannot leave the
 * dungeon when we both die", "can't go back to town after dying before the
 * host". The scene's two readings of a downed co-op player, the faint's
 * verdict (`goDownNotOut`) and the strand watch (`checkStrandedDown`), on a
 * floor whose host-ordered list comes from the real reducer and whose
 * presence lags it. The pure rules are `coop-downed-exit.spec.ts`; what the
 * defeat puts on screen is `dungeon-defeat-dialog.component.spec.ts`.
 */

const HOST = 'aaa-host';
const GUEST = 'bbb-guest';
const FLOOR = 3;

type Call = (...args: unknown[]) => unknown;
const call = (scene: DungeonScene, method: string, ...args: unknown[]) =>
    ((DungeonScene.prototype as unknown as Record<string, Call>)[method]).call(scene, ...args);

/** One client of a two-player party, `selfId` its own id. */
function client(selfId: string, teammate: { peerId: string; hp: number }) {
    let floor: FloorSimState = initialFloorState(FLOOR, HOST);
    let seq = 0;
    const peers: { peerId: string; hp: number; location: 'dungeon' | 'hub' }[] = [{ ...teammate, location: 'dungeon' }];
    const setEndReason = vi.fn();
    const stop = vi.fn();
    const addMessage = vi.fn();
    const scene = Object.assign(Object.create(DungeonScene.prototype), {
        session: { selfId, isActive: () => true, peers: () => peers },
        floorSync: {
            reportSelfFainted: vi.fn(),
            isSparringFloor: () => false,
            isDownedShared: (peerId: string) => isDowned(floor, peerId),
        },
        dungeonTurnStore: {
            floorNumber: () => FLOOR,
            addMessage,
            setEndReason,
            endReason: () => null,
        },
        run: { isActive: () => true },
        turnEngine: { stop },
        playerAdapter: { stats: { hp: 0 } },
        stairsVote: null,
        // The scene's own watch, so the grace is the shipped one.
        strandedWatch: new StrandedDownWatch(),
    }) as DungeonScene;
    return {
        scene,
        /** The host orders a faint, and this client receives it. */
        ordered(peerId: string) {
            floor = applyEvent(floor, { seq: ++seq, floor: FLOOR, body: { kind: 'peerFainted', peerId } });
        },
        presence(hp: number, location: 'dungeon' | 'hub' = 'dungeon') {
            peers[0] = { ...peers[0], hp, location };
        },
        setEndReason,
        stop,
        addMessage,
    };
}

describe('a co-op party that falls', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(0);
    });
    afterEach(() => vi.useRealTimers());

    it('a simultaneous double faint ends the run on both clients once the faints are ordered', () => {
        const host = client(HOST, { peerId: GUEST, hp: 9 });
        const guest = client(GUEST, { peerId: HOST, hp: 14 });

        // Each falls while its last sample of the other still has HP.
        expect(call(host.scene, 'goDownNotOut')).toBe(true);
        expect(call(guest.scene, 'goDownNotOut')).toBe(true);

        // The host orders both, and each client receives both.
        for (const c of [host, guest]) {
            c.ordered(HOST);
            c.ordered(GUEST);
        }
        vi.setSystemTime(100);
        call(host.scene, 'checkStrandedDown');
        call(guest.scene, 'checkStrandedDown');

        for (const c of [host, guest]) {
            expect(c.addMessage).toHaveBeenCalledWith('dungeon.log.party.stranded');
            expect(c.setEndReason).toHaveBeenCalledWith('defeat');
            // Reason first, then stop: the engine's own defeat order, which
            // is what puts the defeat dialog and its Return up.
            expect(c.setEndReason.mock.invocationCallOrder[0]).toBeLessThan(c.stop.mock.invocationCallOrder[0]);
        }
    });

    it('a guest who fainted before the host gets its defeat as soon as the host\'s faint is ordered', () => {
        const guest = client(GUEST, { peerId: HOST, hp: 30 });
        guest.ordered(GUEST);
        expect(call(guest.scene, 'goDownNotOut')).toBe(true);
        call(guest.scene, 'checkStrandedDown');
        expect(guest.setEndReason).not.toHaveBeenCalled();

        // The host's view of the same moment: the guest is on its ordered
        // list, so the host collapses even on a lagging sample of the guest.
        const host = client(HOST, { peerId: GUEST, hp: 5 });
        host.ordered(GUEST);
        expect(call(host.scene, 'goDownNotOut')).toBe(false);

        // The host's own faint reaches the guest; its presence has not
        // caught up, and the guest does not wait out the grace for it.
        guest.ordered(HOST);
        vi.setSystemTime(100);
        call(guest.scene, 'checkStrandedDown');
        expect(guest.setEndReason).toHaveBeenCalledWith('defeat');
        expect(guest.stop).toHaveBeenCalledOnce();
    });

    it('a guest whose host went home before its faint arrived gets out after the grace', () => {
        const guest = client(GUEST, { peerId: HOST, hp: 30 });
        guest.ordered(GUEST);
        expect(call(guest.scene, 'goDownNotOut')).toBe(true);

        guest.presence(40, 'hub');
        call(guest.scene, 'checkStrandedDown');
        vi.setSystemTime(BALANCE.coopStrandedGraceMs - 1);
        call(guest.scene, 'checkStrandedDown');
        expect(guest.setEndReason).not.toHaveBeenCalled();
        vi.setSystemTime(BALANCE.coopStrandedGraceMs);
        call(guest.scene, 'checkStrandedDown');
        expect(guest.setEndReason).toHaveBeenCalledWith('defeat');
    });
});
