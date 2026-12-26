import { TestBed } from '@angular/core/testing';
import { BALANCE } from '../../../shared/config/balance.config';
import { deliver, FloorNet, holdQueue, type NetClient } from '../../../../testing/floor-net';
import { FLOOR_SWEEP_INTERVAL_MS, type FloorEvent } from '../lib/protocol';

/**
 * How a Pit party agrees on leaving (doc 97 §5.3), over real floor syncs and
 * their real parsers: who has a move decision open is host-ordered, the party
 * goes on ONE ordered word, and neither waits behind a prompt that happens to
 * be open on somebody's screen.
 */
describe('leaving a Pit floor on the host’s word', () => {
    const FLOOR = 25;
    let net: FloorNet;

    beforeEach(() => {
        vi.useFakeTimers();
        TestBed.configureTestingModule({});
        net = new FloorNet();
    });
    afterEach(() => {
        net.stop();
        vi.useRealTimers();
    });

    function party(...ids: string[]): NetClient[] {
        const clients = ids.map(id => net.add(id, FLOOR));
        net.start();
        return clients;
    }
    const left = (client: NetClient) => client.sync.partyExit().leave?.go === true;
    const deciding = (client: NetClient) => client.sync.partyExit().deciding;
    const healthy = () => {
        for (const { id, sync, here } of net.clients) if (here) expect(sync.desync(), id).toBeNull();
    };

    it('with nobody deciding, the first finished vote is everybody’s word to go', async () => {
        const [a, b, c] = party('aaa', 'bbb', 'ccc');
        b.sync.askToLeave(0);
        await deliver();
        expect([a, b, c].map(left)).toEqual([true, true, true]);
        healthy();
    });

    it('carries the stairs that were taken', async () => {
        const [a, b] = party('aaa', 'bbb');
        b.sync.askToLeave(2);
        await deliver();
        expect(a.sync.partyExit().leave).toEqual({ secret: 2, from: 0, go: true });
        expect(b.sync.partyExit().leave).toEqual({ secret: 2, from: 0, go: true });
    });

    it.each([['the host', 0], ['a guest', 1]] as const)('a shortcut %s asked for lands everybody on one floor, on one ordered event', async (_who, at) => {
        const clients = party('aaa', 'bbb', 'ccc');
        const heard: FloorEvent[][] = clients.slice(1).map(({ session }) => {
            const events: FloorEvent[] = [];
            const play = session.onFloorEvent!;
            session.onFloorEvent = (event, from) => {
                if (event.body.kind === 'peerAtStairs' && event.body.leave?.go) events.push(event);
                play(event, from);
            };
            return events;
        });
        clients[at].sync.askToLeave(0, FLOOR + 12);
        await deliver();
        const leave = { secret: 0, from: 0, landing: FLOOR + 12, go: true };
        for (const client of clients) expect(client.sync.partyExit().leave, client.id).toEqual(leave);
        for (const events of heard) expect(events.map(event => event.body)).toEqual([expect.objectContaining({ leave })]);
        expect(heard[0][0].seq).toBe(heard[1][0].seq);
        // The next floor starts with nothing asked.
        for (const client of clients) client.here = { floor: FLOOR + 12, location: 'dungeon' };
        net.start();
        await deliver();
        for (const client of clients) expect(client.sync.partyExit().leave).toBeNull();
        healthy();
    });

    it('a landing that is not below takes nobody anywhere', async () => {
        const [a, b] = party('aaa', 'bbb');
        a.sync.askToLeave(0, FLOOR);
        b.sync.askToLeave(0, FLOOR - 3);
        await deliver();
        expect([a, b].map(client => client.sync.partyExit().leave)).toEqual([null, null]);
        healthy();
    });

    it.each([['the host', 0], ['a guest', 1]] as const)('%s deciding holds everybody until the last one closes', async (_who, at) => {
        const clients = party('aaa', 'bbb', 'ccc');
        const first = clients[at];
        const second = clients[2];
        first.sync.setMoveDecision(true);
        await deliver();
        for (const client of clients) expect(deciding(client)).toEqual([first.id]);
        for (const client of clients) client.sync.askToLeave(0);
        second.sync.setMoveDecision(true);
        await deliver();
        first.sync.setMoveDecision(false);
        await deliver();
        await vi.advanceTimersByTimeAsync(60 * 60_000);
        expect(clients.map(left), 'an hour later').toEqual([false, false, false]);
        second.sync.setMoveDecision(false);
        await deliver();
        expect(clients.map(left)).toEqual([true, true, true]);
        healthy();
    });

    it('a decision opened in the vote’s last moment holds everybody or nobody', async () => {
        const [a, b, c] = party('aaa', 'bbb', 'ccc');
        // Both are on the wire at once; the host heard the decision first.
        b.sync.setMoveDecision(true);
        c.sync.askToLeave(0);
        await deliver();
        expect([a, b, c].map(left)).toEqual([false, false, false]);
        b.sync.setMoveDecision(false);
        await deliver();
        expect([a, b, c].map(left)).toEqual([true, true, true]);
    });

    it('the other way round the party has gone, and a late decision takes nothing back', async () => {
        const [a, b, c] = party('aaa', 'bbb', 'ccc');
        c.sync.askToLeave(0);
        b.sync.setMoveDecision(true);
        await deliver();
        expect([a, b, c].map(left)).toEqual([true, true, true]);
    });

    it('is heard and ordered behind a prompt that holds the queue, on the host and on a guest', async () => {
        const [a, b, c] = party('aaa', 'bbb', 'ccc');
        const freeHost = holdQueue(a);
        const freeGuest = holdQueue(c);
        // Ordered events pile up behind the guest's prompt meanwhile.
        b.sync.reportMove({ x: 4, y: 3 }, 0);
        a.sync.setMoveDecision(true);
        await deliver();
        expect(deciding(b)).toEqual(['aaa']);
        expect(deciding(c)).toEqual(['aaa']);
        b.sync.askToLeave(0);
        await deliver();
        expect(c.sync.partyExit().leave).toEqual({ secret: 0, from: 0, go: false });
        a.sync.setMoveDecision(false);
        await deliver();
        expect([a, b, c].map(left)).toEqual([true, true, true]);
        freeHost();
        freeGuest();
        await deliver();
        healthy();
        expect([a, b, c].map(left)).toEqual([true, true, true]);
    });

    it.each([['nothing', false], ['an ordered event', true]])('a host that decides for half an hour with %s queued behind its prompt desyncs nobody', async (_what, queued) => {
        const [a, b, c] = party('aaa', 'bbb', 'ccc');
        const free = holdQueue(a);
        if (queued) {
            // What a prompt inside an item's effect leaves behind it: a batch everybody else has applied.
            const host = a.sync as unknown as { host: { announceHost(id: string): FloorEvent }; broadcastAndApply(events: FloorEvent[]): void };
            host.broadcastAndApply([host.host.announceHost('aaa')]);
        }
        a.sync.setMoveDecision(true);
        await deliver();
        b.sync.reportStairsWait(true);
        c.sync.reportMove({ x: 6, y: 3 }, 0);
        b.sync.askToLeave(0);
        for (let i = 0; i < 360; i++) {
            await vi.advanceTimersByTimeAsync(5_000);
            await deliver();
        }
        healthy();
        for (const client of [a, b, c]) expect(client.sync.partyLeavesTogether()).toBe(true);
        expect([a, b, c].map(left)).toEqual([false, false, false]);
        free();
        a.sync.setMoveDecision(false);
        await deliver();
        expect([a, b, c].map(left)).toEqual([true, true, true]);
        healthy();
    });

    it('a player whose connection drops with a decision open stops holding the floor', async () => {
        const [a, b, c] = party('aaa', 'bbb', 'ccc');
        c.sync.setMoveDecision(true);
        await deliver();
        a.sync.askToLeave(0);
        b.sync.askToLeave(0);
        await deliver();
        expect(left(a)).toBe(false);
        net.drop(c);
        await vi.advanceTimersByTimeAsync(FLOOR_SWEEP_INTERVAL_MS * 3);
        await deliver();
        expect([a, b].map(left)).toEqual([true, true]);
        healthy();
    });

    it('a player who leaves the run stops holding the floor', async () => {
        const [a, b, c] = party('aaa', 'bbb', 'ccc');
        c.sync.setMoveDecision(true);
        b.sync.askToLeave(0);
        await deliver();
        c.here = { floor: 0, location: 'hub' };
        await vi.advanceTimersByTimeAsync(FLOOR_SWEEP_INTERVAL_MS * 5);
        await deliver();
        expect([a, b].map(left)).toEqual([true, true]);
    });

    describe('a host change while a decision is open', () => {
        const migrate = async (...clients: NetClient[]) => {
            for (const { sync } of clients) sync.reevaluateHost();
            await deliver();
        };

        it('the new host takes the flag and the wait over with the floor', async () => {
            const [a, b, c] = party('aaa', 'bbb', 'ccc');
            c.sync.setMoveDecision(true);
            b.sync.askToLeave(0);
            await deliver();
            net.drop(a);
            await migrate(b, c);
            expect(b.sync.isHosting()).toBe(true);
            await vi.advanceTimersByTimeAsync(10 * 60_000);
            expect([b, c].map(left)).toEqual([false, false]);
            c.sync.setMoveDecision(false);
            await deliver();
            expect([b, c].map(left)).toEqual([true, true]);
            healthy();
        });

        it('a flag and a finished vote the old host never ordered are said again to the new one', async () => {
            const [a, b, c] = party('aaa', 'bbb', 'ccc');
            net.drop(a);
            c.sync.setMoveDecision(true);
            b.sync.askToLeave(0);
            await deliver();
            expect(deciding(b)).toEqual([]);
            await migrate(b, c);
            await vi.advanceTimersByTimeAsync(BALANCE.partyLeave.newHostGraceMs * 3);
            expect(deciding(b)).toEqual(['ccc']);
            expect([b, c].map(left)).toEqual([false, false]);
            c.sync.setMoveDecision(false);
            await deliver();
            expect([b, c].map(left)).toEqual([true, true]);
        });

        it.each([['ordered', true], ['never ordered', false]])('a shortcut’s landing floor the old host had %s is the new one’s too', async (_what, ordered) => {
            const [a, b, c] = party('aaa', 'bbb', 'ccc');
            if (!ordered) net.drop(a);
            c.sync.setMoveDecision(true);
            b.sync.askToLeave(0, FLOOR + 12);
            await deliver();
            const leave = { secret: 0, from: 0, landing: FLOOR + 12 };
            expect(c.sync.partyExit().leave).toEqual(ordered ? { ...leave, go: false } : null);
            if (ordered) net.drop(a);
            await migrate(b, c);
            await vi.advanceTimersByTimeAsync(BALANCE.partyLeave.newHostGraceMs * 3);
            expect([b, c].map(left)).toEqual([false, false]);
            c.sync.setMoveDecision(false);
            await deliver();
            for (const client of [b, c]) expect(client.sync.partyExit().leave, client.id).toEqual({ ...leave, go: true });
            healthy();
        });

        it('the deciding player was the host: once it is swept off, the party goes', async () => {
            const [a, b, c] = party('aaa', 'bbb', 'ccc');
            a.sync.setMoveDecision(true);
            b.sync.askToLeave(0);
            await deliver();
            net.drop(a);
            await migrate(b, c);
            await vi.advanceTimersByTimeAsync(BALANCE.partyLeave.newHostGraceMs + FLOOR_SWEEP_INTERVAL_MS * 3);
            expect([b, c].map(left)).toEqual([true, true]);
        });
    });

    it('the word that took the party into a detour room takes nobody out of it, though both have the floor’s number', async () => {
        const [a, b] = party('aaa', 'bbb');
        b.sync.askToLeave(1);
        await deliver();
        expect([a, b].map(left)).toEqual([true, true]);
        // B built the room first; the host still answers for the floor above it.
        net.start([b], true, 1);
        await deliver();
        expect(b.sync.partyExit().leave).toBeNull();
        b.sync.askToLeave(0);
        await deliver();
        expect(left(b), 'the host is not in the room yet').toBe(false);
        // The host arrives, and the room is left as any floor is.
        net.start([a], false, 1);
        a.sync.askToLeave(0);
        await vi.advanceTimersByTimeAsync(FLOOR_SWEEP_INTERVAL_MS * 3);
        await deliver();
        expect(a.sync.partyExit().leave).toEqual({ secret: 0, from: 1, go: true });
    });

    it('a late joiner gets the wait with the floor', async () => {
        const [a, b] = party('aaa', 'bbb');
        b.sync.setMoveDecision(true);
        await deliver();
        a.sync.askToLeave(0);
        await deliver();
        const c = net.add('ccc', FLOOR);
        const told = vi.fn();
        net.start([c], true);
        c.sync.onPartyExit = told;
        await deliver();
        expect(c.sync.partyExit()).toEqual({ deciding: ['bbb'], leave: { secret: 0, from: 0, go: false } });
        expect(told).toHaveBeenCalled();
    });

    it('a late joiner gets the landing floor with the wait', async () => {
        const [a, b] = party('aaa', 'bbb');
        b.sync.setMoveDecision(true);
        await deliver();
        a.sync.askToLeave(0, FLOOR + 12);
        await deliver();
        const c = net.add('ccc', FLOOR);
        net.start([c], true);
        await deliver();
        expect(c.sync.partyExit().leave).toEqual({ secret: 0, from: 0, landing: FLOOR + 12, go: false });
    });

    describe('Kangaskhan’s restock (doc 104 §8)', () => {
        const restocks = (client: NetClient, of: string) => client.sync.peerRestocks(of);

        it('holds the party as a move does, and everybody knows which of the two it is', async () => {
            const [a, b, c] = party('aaa', 'bbb', 'ccc');
            b.sync.setMoveDecision(true, true);
            c.sync.setMoveDecision(true);
            await deliver();
            a.sync.askToLeave(0);
            await deliver();
            for (const client of [a, b, c]) {
                expect(deciding(client)).toEqual(['bbb', 'ccc']);
                expect([restocks(client, 'bbb'), restocks(client, 'ccc')]).toEqual([true, false]);
            }
            // Straight from her to Electivire: still deciding, about something else
            b.sync.setMoveDecision(true);
            await deliver();
            expect([a, b, c].map(client => restocks(client, 'bbb'))).toEqual([false, false, false]);
            c.sync.setMoveDecision(false);
            await deliver();
            expect([a, b, c].map(left)).toEqual([false, false, false]);
            b.sync.setMoveDecision(false);
            await deliver();
            expect([a, b, c].map(left)).toEqual([true, true, true]);
            healthy();
        });

        it('is in the floor a late joiner gets', async () => {
            const [a, b] = party('aaa', 'bbb');
            b.sync.setMoveDecision(true, true);
            await deliver();
            const c = net.add('ccc', FLOOR);
            net.start([c], true);
            await deliver();
            expect(deciding(c)).toEqual(['bbb']);
            expect([a, c].map(client => restocks(client, 'bbb'))).toEqual([true, true]);
        });

        it.each([['the host', 0], ['a guest', 1]] as const)('%s on a build from before it waits all the same, and nobody freezes', async (_who, oldAt) => {
            const [a, b, c] = ['aaa', 'bbb', 'ccc'].map((id, i) => net.add(id, FLOOR, i === oldAt ? 'restock' : false));
            net.start();
            c.sync.setMoveDecision(true, true);
            await deliver();
            b.sync.askToLeave(0);
            await deliver();
            await vi.advanceTimersByTimeAsync(BALANCE.floorHashIntervalMs * 3);
            await deliver();
            for (const client of [a, b, c]) expect(deciding(client)).toEqual(['ccc']);
            expect([a, b, c].map(left)).toEqual([false, false, false]);
            // It reads as a move there, and everywhere when the old build is the host
            expect(restocks(oldAt === 0 ? b : a, 'ccc')).toBe(oldAt !== 0);
            b.sync.reportMove({ x: 4, y: 3 }, 0);
            await deliver();
            for (const client of [a, b, c]) expect(client.sync.peerSharedPos('bbb')).toEqual({ x: 4, y: 3 });
            c.sync.setMoveDecision(false);
            await deliver();
            expect([a, b, c].map(left)).toEqual([true, true, true]);
            healthy();
        });
    });

    describe('a build from before the wait', () => {
        const mixed = (oldAt: number) => {
            const clients = ['aaa', 'bbb', 'ccc'].map((id, i) => net.add(id, FLOOR, i === oldAt));
            net.start();
            return clients;
        };

        it('as a guest: hears no gap, pulls no snapshot and hashes the same floor, while the rest wait', async () => {
            const [a, old, c] = mixed(1);
            c.sync.setMoveDecision(true);
            await deliver();
            a.sync.askToLeave(0);
            await deliver();
            const asked = old.session.snapshotRequests;
            await vi.advanceTimersByTimeAsync(BALANCE.floorHashIntervalMs * 3);
            await deliver();
            expect(left(c)).toBe(false);
            expect(old.session.snapshotRequests).toBe(asked);
            expect(old.sync.stateFingerprint()).toEqual(a.sync.stateFingerprint());
            // It still plays: its step is ordered and everybody has it.
            old.sync.reportMove({ x: 4, y: 3 }, 0);
            await deliver();
            for (const client of [a, old, c]) expect(client.sync.peerSharedPos('bbb')).toEqual({ x: 4, y: 3 });
            healthy();
        });

        it('as the host: the others know it gives no word, and nothing they send stops their own actions', async () => {
            const [old, b, c] = mixed(0);
            expect(b.sync.partyLeavesTogether()).toBe(false);
            b.sync.setMoveDecision(true);
            c.sync.askToLeave(0);
            await deliver();
            expect(b.session.intents).toEqual([]);
            // The capability was read off a teammate's presence, which can be
            // stale for a beat: the message itself is one it reads as nothing.
            b.session.sendFloorIntent({
                from: 'bbb', floor: FLOOR, sentAt: 0,
                intent: { kind: 'stairsWait', waiting: false, floor: FLOOR, deciding: true },
            });
            await deliver();
            expect(old.sync.isAtStairsShared('bbb')).toBe(false);
            b.sync.reportMove({ x: 4, y: 3 }, 0);
            await deliver();
            expect(old.sync.peerSharedPos('bbb')).toEqual({ x: 4, y: 3 });
            expect(b.sync.intentDeliveryStats().pending).toBe(0);
            healthy();
        });
    });
});
