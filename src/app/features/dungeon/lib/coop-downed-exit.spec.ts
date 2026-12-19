import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import {
    applyEvent,
    initialFloorState,
    isDowned,
    type FloorSimState,
} from '../../multiplayer/lib/floor-state';
import {
    PartyDropMemory,
    partyFooting,
    shouldFollowEscape,
    StrandedDownWatch,
    teammateStillStanding,
    type DownedExitPeer,
} from './coop-downed-exit';

/**
 * Discord report 2026-12-04: the leader used an Escape Orb after a teammate
 * fell, and the teammate stayed in the dungeon for good. A downed player
 * leaves with an escaper, and leaves as a defeat when nobody is left
 * standing to revive them (doc 10 §5).
 */
const nobodyDowned = () => false;

describe('teammateStillStanding', () => {
    it('counts a teammate on their feet in the dungeon', () => {
        expect(teammateStillStanding([{ peerId: 'b', hp: 12, location: 'dungeon' }], nobodyDowned)).toBe(true);
    });

    it('reads an absent location as a dungeon floor (an older peer)', () => {
        expect(teammateStillStanding([{ peerId: 'b', hp: 12 }], nobodyDowned)).toBe(true);
    });

    it('does not count a fallen teammate, or one already back in town', () => {
        // The escaper's own presence once the orb took them home: whole
        // again (`applyTownVitals`), and not in the dungeon.
        expect(
            teammateStillStanding(
                [
                    { peerId: 'b', hp: 0, location: 'dungeon' },
                    { peerId: 'c', hp: 40, location: 'hub' },
                ],
                nobodyDowned,
            ),
        ).toBe(false);
        expect(teammateStillStanding([], nobodyDowned)).toBe(false);
    });

    it('does not count a teammate the host ordered down, whatever their last heartbeat said', () => {
        // #5850: presence HP lags the faint by a sample.
        expect(teammateStillStanding([{ peerId: 'b', hp: 12, location: 'dungeon' }], id => id === 'b')).toBe(false);
    });
});

describe('partyFooting', () => {
    it('is standing while one teammate in the dungeon is up and not ordered down', () => {
        const peers: DownedExitPeer[] = [
            { peerId: 'b', hp: 0, location: 'dungeon' },
            { peerId: 'c', hp: 20, location: 'dungeon' },
        ];
        expect(partyFooting(peers, id => id === 'b')).toBe('standing');
    });

    it('is allDown only when the host ordered EVERY teammate in the dungeon down', () => {
        const peers: DownedExitPeer[] = [
            { peerId: 'b', hp: 0, location: 'dungeon' },
            { peerId: 'c', hp: 3, location: 'dungeon' },
        ];
        expect(partyFooting(peers, () => true)).toBe('allDown');
        // A teammate at 0 HP by presence but not yet on the host's list
        // waits out the grace: the order may still be a revive.
        expect(partyFooting(peers, id => id === 'c')).toBe('stranded');
    });

    it('leaves teammates in town out of both readings', () => {
        const peers: DownedExitPeer[] = [
            { peerId: 'b', hp: 0, location: 'dungeon' },
            { peerId: 'c', hp: 40, location: 'hub' },
        ];
        expect(partyFooting(peers, id => id === 'b')).toBe('allDown');
    });

    it('is stranded, never allDown, with nobody left in the dungeon', () => {
        // Everyone else went home (or dropped): only presence says so, so
        // the grace still guards against a peer blinking out for a sample.
        expect(partyFooting([], () => true)).toBe('stranded');
        expect(partyFooting([{ peerId: 'c', hp: 40, location: 'hub' }], () => true)).toBe('stranded');
    });
});

/**
 * Party collapse (#5850): the reported journeys, each client's two readings
 * (the faint's verdict and the strand watch) driven by the floor's real
 * reducer for the host-ordered half and a lagging presence sample for the
 * other.
 */
describe('a party that falls', () => {
    const HOST = 'aaa-host';
    const GUEST = 'bbb-guest';
    let seq = 0;

    function floorWith(...fainted: string[]): FloorSimState {
        let state = initialFloorState(3, HOST);
        for (const peerId of fainted) {
            state = applyEvent(state, { seq: ++seq, floor: 3, body: { kind: 'peerFainted', peerId } });
        }
        return state;
    }

    /** One client's view: its teammate's presence and the floor it holds. */
    function client(peer: DownedExitPeer, state: () => FloorSimState) {
        return {
            footing: () => partyFooting([peer], id => isDowned(state(), id)),
            watch: new StrandedDownWatch(),
        };
    }

    it('a simultaneous double faint: both spectate on stale presence, then both collapse at the ordered faint', () => {
        // Both fall on the same round. Neither faint is ordered yet, and
        // each one's last sample of the other still has HP in it.
        let floor = floorWith();
        const host = client({ peerId: GUEST, hp: 9, location: 'dungeon' }, () => floor);
        const guest = client({ peerId: HOST, hp: 14, location: 'dungeon' }, () => floor);
        expect(host.footing()).toBe('standing');
        expect(guest.footing()).toBe('standing');
        expect(host.watch.observe(0, true, host.footing())).toBe(false);
        expect(guest.watch.observe(0, true, guest.footing())).toBe(false);

        // The host orders both faints. Presence has not caught up, and
        // does not have to: the ordered list ends the run on BOTH clients
        // on the next tick, with no grace to sit through.
        floor = floorWith(HOST, GUEST);
        expect(host.footing()).toBe('allDown');
        expect(guest.footing()).toBe('allDown');
        expect(host.watch.observe(100, true, host.footing())).toBe(true);
        expect(guest.watch.observe(100, true, guest.footing())).toBe(true);
    });

    it('a guest who faints before the host: the host collapses, and the guest gets its defeat at once', () => {
        // The guest falls first and the host still stands: down, not out.
        let floor = floorWith(GUEST);
        const guest = client({ peerId: HOST, hp: 30, location: 'dungeon' }, () => floor);
        expect(guest.footing()).toBe('standing');
        expect(guest.watch.observe(0, true, guest.footing())).toBe(false);

        // The host falls. The guest is already on the ordered list, so the
        // host's own verdict is a collapse even if the guest's presence lags.
        const hostView = [{ peerId: GUEST, hp: 5, location: 'dungeon' as const }];
        expect(teammateStillStanding(hostView, id => isDowned(floor, id))).toBe(false);

        // The host orders its own faint before it leaves, and the guest
        // ends its run on the next tick, not after the grace.
        floor = floorWith(GUEST, HOST);
        expect(guest.watch.observe(100, true, guest.footing())).toBe(true);
    });

    it('a guest whose host left before its faint reached it still gets out after the grace', () => {
        // The host's faint never arrived (it left the floor first), and its
        // presence now says town: presence alone, so the grace applies.
        const floor = floorWith(GUEST);
        const guest = client({ peerId: HOST, hp: 40, location: 'hub' }, () => floor);
        expect(guest.footing()).toBe('stranded');
        expect(guest.watch.observe(0, true, guest.footing())).toBe(false);
        expect(guest.watch.observe(BALANCE.coopStrandedGraceMs - 1, true, guest.footing())).toBe(false);
        expect(guest.watch.observe(BALANCE.coopStrandedGraceMs, true, guest.footing())).toBe(true);
    });

    it('a revive in flight is not a collapse: one ordered faint left on a standing teammate', () => {
        // The guest was revived (the order took them off the list) but its
        // presence still reads 0 for a sample: stranded at worst, never an
        // instant defeat.
        const floor = floorWith(HOST);
        const host = client({ peerId: GUEST, hp: 0, location: 'dungeon' }, () => floor);
        expect(host.footing()).toBe('stranded');
        expect(host.watch.observe(0, true, host.footing())).toBe(false);
    });
});

describe('shouldFollowEscape', () => {
    const self = { downed: true, runOpen: true, floor: 3, dungeon: 'tiny-woods' };
    const escape = { floor: 3, dungeon: 'tiny-woods' };

    it('carries a downed teammate on the escaper\'s floor out', () => {
        expect(shouldFollowEscape(escape, self)).toBe(true);
    });

    it('never pulls a standing teammate out of their own run', () => {
        expect(shouldFollowEscape(escape, { ...self, downed: false })).toBe(false);
    });

    it('ignores an escape from another floor or another dungeon', () => {
        expect(shouldFollowEscape({ ...escape, floor: 2 }, self)).toBe(false);
        expect(shouldFollowEscape({ ...escape, dungeon: 'thunderwave-cave' }, self)).toBe(false);
    });

    it('does nothing once the run already ended here', () => {
        expect(shouldFollowEscape(escape, { ...self, runOpen: false })).toBe(false);
    });
});

describe('StrandedDownWatch', () => {
    const grace = BALANCE.coopStrandedGraceMs;

    it('ends the run once, after the grace, when nobody is left standing', () => {
        const watch = new StrandedDownWatch();
        expect(watch.observe(0, true, 'stranded')).toBe(false);
        expect(watch.observe(grace - 1, true, 'stranded')).toBe(false);
        expect(watch.observe(grace, true, 'stranded')).toBe(true);
        expect(watch.observe(grace + 500, true, 'stranded')).toBe(false);
    });

    it('never fires while a teammate still stands', () => {
        const watch = new StrandedDownWatch();
        expect(watch.observe(0, true, 'standing')).toBe(false);
        expect(watch.observe(grace * 10, true, 'standing')).toBe(false);
    });

    it('starts the clock over when a teammate turns up again (one late heartbeat)', () => {
        const watch = new StrandedDownWatch();
        watch.observe(0, true, 'stranded');
        watch.observe(grace - 1, true, 'standing');
        expect(watch.observe(grace, true, 'stranded')).toBe(false);
        expect(watch.observe(grace * 2 - 1, true, 'stranded')).toBe(false);
        expect(watch.observe(grace * 2, true, 'stranded')).toBe(true);
    });

    it('never fires for a player on their feet, and a revive starts it over', () => {
        const watch = new StrandedDownWatch();
        expect(watch.observe(0, false, 'stranded')).toBe(false);
        expect(watch.observe(grace * 10, false, 'stranded')).toBe(false);
        watch.observe(0, true, 'stranded');
        watch.observe(grace - 1, false, 'stranded');
        expect(watch.observe(grace, true, 'stranded')).toBe(false);
    });

    it('ends the run at once when the host has ordered everyone down, and only once', () => {
        const watch = new StrandedDownWatch();
        expect(watch.observe(0, true, 'allDown')).toBe(true);
        expect(watch.observe(1, true, 'allDown')).toBe(false);
        expect(watch.observe(grace, true, 'stranded')).toBe(false);
    });

    it('a strand that turns into allDown fires without waiting out the rest of the grace', () => {
        const watch = new StrandedDownWatch();
        expect(watch.observe(0, true, 'stranded')).toBe(false);
        expect(watch.observe(200, true, 'allDown')).toBe(true);
    });

    it('never fires for a player on their feet, even with the party ordered down', () => {
        const watch = new StrandedDownWatch();
        expect(watch.observe(0, false, 'allDown')).toBe(false);
    });

    it('reset clears a pending strand (a new floor, the scene leaving)', () => {
        const watch = new StrandedDownWatch(100);
        watch.observe(0, true, 'stranded');
        watch.reset();
        expect(watch.observe(100, true, 'stranded')).toBe(false);
        expect(watch.observe(200, true, 'stranded')).toBe(true);
    });
});

describe('rule 3: a teammate who dropped gets time to come back', () => {
    const reconnect = BALANCE.coopReconnectGraceMs;
    const standing = [{ peerId: 'b', hp: 30, location: 'dungeon' as const, name: 'Lucario' }];

    it('is the owner\'s 5 minutes, far longer than the strand grace', () => {
        expect(reconnect).toBe(5 * 60_000);
        expect(reconnect).toBeGreaterThan(BALANCE.coopStrandedGraceMs);
    });

    it('partyFooting: a hold outranks stranded and allDown, but never a teammate standing', () => {
        expect(partyFooting([], nobodyDowned, true)).toBe('awaitingReturn');
        expect(partyFooting([{ peerId: 'c', hp: 0, location: 'dungeon' }], () => true, true)).toBe('awaitingReturn');
        expect(partyFooting(standing, nobodyDowned, true)).toBe('standing');
        expect(partyFooting([], nobodyDowned)).toBe('stranded');
    });

    it('remembers a teammate who vanished on their feet, for the grace from the drop', () => {
        const memory = new PartyDropMemory();
        memory.observe(0, 'run-1', standing, nobodyDowned);
        expect(memory.awaitingReturn(0)).toBe(false);
        memory.observe(1_000, 'run-1', [], nobodyDowned);
        expect(memory.awaitingReturn(1_000)).toBe(true);
        expect(memory.lastDroppedName(1_000)).toBe('Lucario');
        expect(memory.awaitingReturn(1_000 + reconnect - 1)).toBe(true);
        expect(memory.awaitingReturn(1_000 + reconnect)).toBe(false);
        expect(memory.lastDroppedName(1_000 + reconnect)).toBeUndefined();
    });

    it('forgets the drop when the same peer is in the session again', () => {
        const memory = new PartyDropMemory();
        memory.observe(0, 'run-1', standing, nobodyDowned);
        memory.observe(100, 'run-1', [], nobodyDowned);
        memory.observe(200, 'run-1', [{ peerId: 'b', hp: 0, location: 'dungeon' }], nobodyDowned);
        expect(memory.awaitingReturn(200)).toBe(false);
    });

    it('is no drop when the last sample had them in town, fallen or ordered down', () => {
        for (const [last, downed] of [
            [{ peerId: 'b', hp: 40, location: 'hub' as const }, nobodyDowned],
            [{ peerId: 'b', hp: 0, location: 'dungeon' as const }, nobodyDowned],
            [{ peerId: 'b', hp: 30, location: 'dungeon' as const }, (id: string) => id === 'b'],
        ] as const) {
            const memory = new PartyDropMemory();
            memory.observe(0, 'run-1', [last], downed);
            memory.observe(100, 'run-1', [], downed);
            expect(memory.awaitingReturn(100)).toBe(false);
        }
    });

    it('is no drop when the host ordered them down in the tick they vanished', () => {
        const memory = new PartyDropMemory();
        memory.observe(0, 'run-1', standing, nobodyDowned);
        memory.observe(100, 'run-1', [], id => id === 'b');
        expect(memory.awaitingReturn(100)).toBe(false);
    });

    it('belongs to one run: a new run instance starts it empty', () => {
        const memory = new PartyDropMemory();
        memory.observe(0, 'run-1', standing, nobodyDowned);
        memory.observe(100, 'run-1', [], nobodyDowned);
        memory.observe(200, 'run-2', [], nobodyDowned);
        expect(memory.awaitingReturn(200)).toBe(false);
    });

    it('StrandedDownWatch never ends a held run, and ends it at once when the hold runs out empty', () => {
        const watch = new StrandedDownWatch();
        expect(watch.observe(0, true, 'awaitingReturn')).toBe(false);
        expect(watch.observe(reconnect - 1, true, 'awaitingReturn')).toBe(false);
        // The hold's time counted toward the strand: nobody back, the run ends now.
        expect(watch.observe(reconnect, true, 'stranded')).toBe(true);
    });

    it('takeHoldNotice answers once per hold, and again after a teammate stood back up', () => {
        const watch = new StrandedDownWatch();
        expect(watch.takeHoldNotice(false, 'awaitingReturn')).toBe(false);
        expect(watch.takeHoldNotice(true, 'stranded')).toBe(false);
        expect(watch.takeHoldNotice(true, 'awaitingReturn')).toBe(true);
        expect(watch.takeHoldNotice(true, 'awaitingReturn')).toBe(false);
        watch.observe(0, true, 'standing');
        expect(watch.takeHoldNotice(true, 'awaitingReturn')).toBe(true);
    });
});
