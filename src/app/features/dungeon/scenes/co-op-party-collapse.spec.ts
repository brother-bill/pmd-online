import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BALANCE } from '../../../shared/config/balance.config';
import { applyEvent, initialFloorState, isDowned, type FloorSimState } from '../../multiplayer/lib/floor-state';
import { PartyDropMemory, StrandedDownWatch } from '../lib/coop-downed-exit';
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
function client(selfId: string, teammate: { peerId: string; hp: number; name?: string }) {
    let floor: FloorSimState = initialFloorState(FLOOR, HOST);
    let seq = 0;
    let peers: { peerId: string; hp: number; name?: string; location: 'dungeon' | 'hub' }[] = [
        { ...teammate, location: 'dungeon' },
    ];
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
        run: { isActive: () => true, runInstanceId: () => 'run-1' },
        turnEngine: { stop },
        playerAdapter: { stats: { hp: 0 } },
        stairsVote: null,
        // The scene's own watch and drop memory, so the graces are the shipped ones.
        strandedWatch: new StrandedDownWatch(),
        partyDrops: new PartyDropMemory(),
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
        /** The teammate's link went: gone from the session, no goodbye. */
        drop() {
            peers = [];
        },
        /** A teammate in the session again (the same link back, or a reload under a new id). */
        rejoin(peer: { peerId: string; hp: number; name?: string }) {
            peers = [{ ...peer, location: 'dungeon' }];
        },
        /** Our own leader's HP (0 = down). */
        selfHp(hp: number) {
            (scene as unknown as { playerAdapter: { stats: { hp: number } } }).playerAdapter.stats.hp = hp;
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

/**
 * A teammate who DROPPED gets time to come back (Discord report 2026-12-15,
 * megaw4tt in the Pit of 104 Trials: "party partner got disconnected in pit
 * as I died and then game refused to let me back in with my items"; owner
 * 2026-12-16: a reconnect grace of about 5 minutes). Before, the drop left
 * nobody standing, and the downed player's run ended as a defeat after
 * `coopStrandedGraceMs` (15s), or at once when they fell just after it.
 * "Run continues" here is the run never being ended on this client: no end
 * reason and no engine stop, so the bag is never settled as a defeat's.
 */
describe('a co-op run whose last standing teammate drops', () => {
    const reconnect = BALANCE.coopReconnectGraceMs;

    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(0);
    });
    afterEach(() => vi.useRealTimers());

    /** The report: we fall while the host stands, then the host's link goes. */
    function downedThenDropped() {
        const guest = client(GUEST, { peerId: HOST, hp: 30, name: 'Lucario' });
        call(guest.scene, 'checkStrandedDown'); // a presence tick on our feet
        guest.ordered(GUEST);
        expect(call(guest.scene, 'goDownNotOut')).toBe(true);
        call(guest.scene, 'checkStrandedDown');
        guest.drop();
        vi.setSystemTime(100);
        call(guest.scene, 'checkStrandedDown');
        return guest;
    }

    it('is held, not lost, and the run goes on when the teammate comes back inside the grace', () => {
        const guest = downedThenDropped();
        // The hold says so once, naming who dropped and for how long.
        expect(guest.addMessage).toHaveBeenCalledWith('dungeon.log.party.awaiting-return', {
            name: 'Lucario',
            minutes: 5,
        });
        // Far past the old 15s strand: still held.
        for (const at of [BALANCE.coopStrandedGraceMs, BALANCE.coopStrandedGraceMs * 4, reconnect - 1]) {
            vi.setSystemTime(at);
            call(guest.scene, 'checkStrandedDown');
        }
        expect(guest.setEndReason).not.toHaveBeenCalled();
        expect(guest.stop).not.toHaveBeenCalled();
        expect(guest.addMessage).toHaveBeenCalledTimes(1);

        // The host is back on their feet in the dungeon before the grace ends.
        guest.rejoin({ peerId: HOST, hp: 30 });
        call(guest.scene, 'checkStrandedDown');
        // …and the hold is over for good: nothing ends the run later either.
        vi.setSystemTime(reconnect * 3);
        call(guest.scene, 'checkStrandedDown');
        expect(guest.setEndReason).not.toHaveBeenCalled();
        expect(guest.stop).not.toHaveBeenCalled();
    });

    it('a reload under a new peer id ends the hold by standing in the dungeon', () => {
        const guest = downedThenDropped();
        vi.setSystemTime(60_000);
        guest.rejoin({ peerId: 'ccc-host-reloaded', hp: 30 });
        call(guest.scene, 'checkStrandedDown');
        vi.setSystemTime(reconnect * 2);
        call(guest.scene, 'checkStrandedDown');
        expect(guest.setEndReason).not.toHaveBeenCalled();
    });

    it('ends exactly as before when the grace runs out with nobody back', () => {
        const guest = downedThenDropped();
        // The grace is counted from the drop (t = 100).
        vi.setSystemTime(100 + reconnect - 1);
        call(guest.scene, 'checkStrandedDown');
        expect(guest.setEndReason).not.toHaveBeenCalled();
        vi.setSystemTime(100 + reconnect);
        call(guest.scene, 'checkStrandedDown');
        expect(guest.addMessage).toHaveBeenLastCalledWith('dungeon.log.party.stranded');
        expect(guest.setEndReason).toHaveBeenCalledWith('defeat');
        expect(guest.setEndReason.mock.invocationCallOrder[0]).toBeLessThan(guest.stop.mock.invocationCallOrder[0]);
        expect(guest.stop).toHaveBeenCalledOnce();
    });

    it('falling just after the teammate dropped is a spectate and a hold, not a collapse', () => {
        const guest = client(GUEST, { peerId: HOST, hp: 30 });
        guest.selfHp(12);
        call(guest.scene, 'checkStrandedDown'); // seen standing on our tick
        guest.drop();
        guest.selfHp(0);
        guest.ordered(GUEST);
        // Before: no teammate standing, so the faint collapsed the run at once.
        expect(call(guest.scene, 'goDownNotOut')).toBe(true);
        vi.setSystemTime(BALANCE.coopStrandedGraceMs * 2);
        call(guest.scene, 'checkStrandedDown');
        expect(guest.setEndReason).not.toHaveBeenCalled();
    });

    it('a teammate who walked to town before leaving the session is no drop: the 15s strand as before', () => {
        const guest = client(GUEST, { peerId: HOST, hp: 30 });
        guest.ordered(GUEST);
        expect(call(guest.scene, 'goDownNotOut')).toBe(true);
        guest.presence(40, 'hub');
        call(guest.scene, 'checkStrandedDown');
        guest.drop();
        call(guest.scene, 'checkStrandedDown');
        vi.setSystemTime(BALANCE.coopStrandedGraceMs);
        call(guest.scene, 'checkStrandedDown');
        expect(guest.addMessage).not.toHaveBeenCalledWith('dungeon.log.party.awaiting-return', expect.anything());
        expect(guest.setEndReason).toHaveBeenCalledWith('defeat');
    });

    it('a teammate the host ordered down before vanishing is no drop: the party fell together', () => {
        const guest = client(GUEST, { peerId: HOST, hp: 30 });
        guest.ordered(GUEST);
        expect(call(guest.scene, 'goDownNotOut')).toBe(true);
        call(guest.scene, 'checkStrandedDown');
        // The host's faint and its vanish land in the same tick.
        guest.ordered(HOST);
        guest.drop();
        vi.setSystemTime(100);
        call(guest.scene, 'checkStrandedDown');
        vi.setSystemTime(BALANCE.coopStrandedGraceMs + 100);
        call(guest.scene, 'checkStrandedDown');
        expect(guest.setEndReason).toHaveBeenCalledWith('defeat');
    });
});
