import { describe, expect, it } from 'vitest';
import type { KitchenSetup } from '../app/shared/lib/kitchen/kitchen-machine';
import { initKitchen, kitchenHash, stepKitchen } from '../app/shared/lib/kitchen/kitchen-machine';
import type { CkFramePayload } from '../app/shared/lib/kitchen/kitchen-protocol';
import { isHostInput } from '../app/shared/lib/kitchen/kitchen-protocol';
import { layoutOf } from '../app/shared/lib/kitchen/kitchen-layout';
import { getBlueprint } from '../app/shared/config/restaurant/blueprints';
import { KitchenSession } from '../app/core/services/restaurant/restaurant-session';
import { LoopbackKitchenTransport } from '../app/core/services/restaurant/kitchen-transport';
import { KitchenAutopilot } from '../app/shared/lib/kitchen/kitchen-autopilot';
import type { RandomChefTally } from './restaurant-sync.harness';
import { FakeKitchenRoom, SyncRig, fetchSomething, hostTick, iaCount, randomChef } from './restaurant-sync.harness';

/**
 * The café's sync (doc 45 §8.2): three `KitchenSession`s in one lossy fake
 * room, each pressing buttons through its own outbox, the host framing every
 * tick. Nothing here is a wall clock — the room's clock is virtual and every
 * random thing hangs off one seed, so a failure replays exactly.
 *
 * What each case proves is in its name; what they share is the only claim
 * that matters for a real-time room: every client ends on the SAME state,
 * and that state is exactly the replay of the frames the host(s) sent.
 */

const CHEFS = [
    { peer: 'aaa', species: 'Pikachu' },
    { peer: 'bbb', species: 'Chikorita' },
    { peer: 'ccc', species: 'Totodile' },
];

function setup(serviceSeconds: number, seed = 45_0923): KitchenSetup {
    return {
        seed,
        blueprintId: 'diner',
        menu: ['apple_slices', 'oran_stew', 'sitrus_sizzle'],
        chefs: CHEFS,
        countdownSeconds: 1,
        serviceSeconds,
    };
}

function replay(start: KitchenSetup, frames: readonly CkFramePayload[]): number {
    let s = initKitchen(start);
    for (const frame of frames) s = stepKitchen(s, frame.in);
    return kitchenHash(s);
}

const ended = (rig: SyncRig, ids: readonly string[]) => () =>
    ids.every(id => {
        const stats = rig.session(id).stats();
        return stats.phase === 'ended' && stats.pending === 0;
    });

const hashes = (rig: SyncRig, ids: readonly string[]) => ids.map(id => rig.session(id).stats().hash);

describe('restaurant sync — loss and reordering (§3.4, §3.5)', () => {
    it('20% intents and 10% frames lost: every client ends on the replay of the host frames, every ia applied once', () => {
        const room = new FakeKitchenRoom({ seed: 1, drop: { ckIntent: 0.2, ckFrame: 0.1 } });
        const rig = new SyncRig(room);
        const start = setup(60);
        const tallies: RandomChefTally[] = CHEFS.map(() => ({ ia: 0 }));
        CHEFS.forEach((chef, c) => rig.add(chef.peer, { setup: start, hostId: 'aaa' }, randomChef(100 + c, tallies[c])));
        const ids = CHEFS.map(chef => chef.peer);

        expect(rig.runUntil(ended(rig, ids), 90_000)).toBe(true);

        const frames = room.framesBy.get('aaa')!;
        const [a, b, c] = hashes(rig, ids);
        expect(b).toBe(a);
        expect(c).toBe(a);
        expect(replay(start, frames)).toBe(a);
        for (const id of ids) expect(rig.session(id).stats().desyncs).toBe(0);

        // Exactly once: never twice (the watermark), never lost (the outbox).
        const keys = frames.flatMap(frame => frame.in.filter(i => !isHostInput(i)).map(i => `${'c' in i ? i.c : -1}:${'q' in i ? i.q : 0}`));
        expect(new Set(keys).size).toBe(keys.length);
        tallies.forEach((tally, chef) => {
            expect(tally.ia).toBeGreaterThan(10);
            expect(iaCount(frames, chef)).toBe(tally.ia);
        });
    });
});

describe('restaurant sync — hosts (§3.6)', () => {
    it('the host leaves at tick 1200: the next-lowest continues, says so, and no applied intent is lost', () => {
        const room = new FakeKitchenRoom({ seed: 2, drop: { ckIntent: 0.2, ckFrame: 0.1 } });
        const rig = new SyncRig(room);
        const start = setup(90);
        const tallies: RandomChefTally[] = CHEFS.map(() => ({ ia: 0 }));
        CHEFS.forEach((chef, c) => rig.add(chef.peer, { setup: start, hostId: 'aaa' }, randomChef(200 + c, tallies[c])));

        expect(rig.runUntil(() => hostTick(rig) >= 1200, 90_000)).toBe(true);
        rig.drop('aaa');
        const ids = ['bbb', 'ccc'];
        expect(rig.runUntil(ended(rig, ids), 120_000)).toBe(true);

        expect(rig.session('bbb').stats().isHost).toBe(true);
        expect(rig.session('ccc').stats().hostId).toBe('bbb');
        const mine = room.framesBy.get('bbb')!;
        expect(mine[0].in[0]).toEqual({ h: { kind: 'hostChanged', to: 'bbb' } });

        const [b, c] = hashes(rig, ids);
        expect(c).toBe(b);
        for (const id of ids) expect(rig.session(id).stats().desyncs).toBe(0);
        // The chain the survivors share: the old host's frames up to where the
        // new host picked up, then the new host's.
        const chain = [...room.framesBy.get('aaa')!.filter(frame => frame.s < mine[0].s), ...mine];
        expect(replay(start, chain)).toBe(b);
        // Unframed intents were resent to the new host — every press landed once.
        expect(iaCount(chain, 1)).toBe(tallies[1].ia);
        expect(iaCount(chain, 2)).toBe(tallies[2].ia);
        // …and the departed host's chef was parked.
        expect(rig.session('bbb').current()!.chefs[0].parked).toBe(true);
    });

    it('a hidden host tab hands off in a frame of its own (§3.2)', () => {
        const room = new FakeKitchenRoom({ seed: 3, drop: { ckIntent: 0.2, ckFrame: 0.1 } });
        const rig = new SyncRig(room);
        const start = setup(30);
        const tallies: RandomChefTally[] = CHEFS.map(() => ({ ia: 0 }));
        CHEFS.forEach((chef, c) => rig.add(chef.peer, { setup: start, hostId: 'aaa' }, randomChef(300 + c, tallies[c])));
        const ids = CHEFS.map(chef => chef.peer);

        expect(rig.runUntil(() => hostTick(rig) >= 200, 60_000)).toBe(true);
        rig.session('aaa').setHidden(true);
        const handoff = room.framesBy.get('aaa')!.at(-1)!;
        expect(handoff.in).toContainEqual({ h: { kind: 'handoff', to: 'bbb' } });
        expect(rig.session('aaa').stats().isHost).toBe(false);

        expect(rig.runUntil(ended(rig, ids), 60_000)).toBe(true);
        expect(rig.session('bbb').stats().isHost).toBe(true);
        const [a, b, c] = hashes(rig, ids);
        expect(a).toBe(b);
        expect(c).toBe(b);
        for (const id of ids) expect(rig.session(id).stats().desyncs).toBe(0);
        tallies.forEach((tally, chef) => {
            expect(iaCount([...room.framesBy.get('aaa')!, ...room.framesBy.get('bbb')!], chef)).toBe(tally.ia);
        });
    });
});

describe('restaurant sync — joins and drops (§3.6)', () => {
    it('a late joiner at tick 2000 spectates from a snapshot and matches from then on', () => {
        const room = new FakeKitchenRoom({ seed: 4, drop: { ckIntent: 0.2, ckFrame: 0.1 } });
        const rig = new SyncRig(room);
        const start = setup(120);
        CHEFS.forEach((chef, c) => rig.add(chef.peer, { setup: start, hostId: 'aaa' }, randomChef(400 + c, { ia: 0 })));

        expect(rig.runUntil(() => hostTick(rig) >= 2000, 150_000)).toBe(true);
        const late = rig.add('ddd', { runId: rig.session('aaa').run });
        expect(rig.runUntil(() => late.current() !== null, 5_000)).toBe(true);
        expect(late.me).toBe(-1);
        expect(late.current()!.tick).toBeGreaterThanOrEqual(2000);

        const ids = [...CHEFS.map(chef => chef.peer), 'ddd'];
        expect(rig.runUntil(ended(rig, ids), 60_000)).toBe(true);
        const [a, ...rest] = hashes(rig, ids);
        for (const h of rest) expect(h).toBe(a);
        expect(late.stats().desyncs).toBe(0);
        expect(late.stats().hostId).toBe('aaa');
    });

    it('a dropped chef is parked, resumes inside the grace, and past it what they held lands on a counter', () => {
        const room = new FakeKitchenRoom({ seed: 5, drop: { ckIntent: 0.2, ckFrame: 0.1 } });
        const rig = new SyncRig(room);
        const start = setup(60);
        rig.add('aaa', { setup: start, hostId: 'aaa' });
        rig.add('bbb', { setup: start, hostId: 'aaa' });
        rig.add('ccc', { setup: start, hostId: 'aaa' }, fetchSomething());
        const host = rig.session('aaa');
        const held = () => host.current()!.chefs[2].held;

        expect(rig.runUntil(() => held() >= 0, 30_000)).toBe(true);
        const item = held();

        rig.drop('ccc');
        expect(rig.runUntil(() => host.current()!.chefs[2].parked, 2_000)).toBe(true);
        rig.runUntil(() => false, 5_000);
        rig.reconnect('ccc');
        expect(rig.runUntil(() => !host.current()!.chefs[2].parked, 2_000)).toBe(true);
        expect(held()).toBe(item);

        rig.drop('ccc');
        expect(rig.runUntil(() => host.current()!.chefs[2].parked, 2_000)).toBe(true);
        expect(rig.runUntil(() => held() < 0, 20_000)).toBe(true);
        const state = host.current()!;
        expect(state.chefs[2].parked).toBe(true);
        expect(state.cells.some(cell => cell.holds.includes(item))).toBe(true);
        // The chef still here saw all of it the same way.
        expect(rig.runUntil(ended(rig, ['aaa', 'bbb']), 60_000)).toBe(true);
        expect(rig.session('bbb').stats().hash).toBe(host.stats().hash);
        expect(rig.session('bbb').stats().desyncs).toBe(0);
    });
});

describe('restaurant sync — the run (§16.6)', () => {
    it('two days over the room: the host\'s next, a layout commit, a radio turn and open reach every chef in frames', () => {
        const room = new FakeKitchenRoom({ seed: 7, drop: { ckIntent: 0.05, ckFrame: 0.02 }, latencyMs: [5, 20] });
        const rig = new SyncRig(room);
        // A run's day has to be WON to see a second one, so the crew cooks
        // for real: the easy tier-0 card under the relaxed-patience assist,
        // which the autopilot crew wins on every seed tried.
        const start: KitchenSetup = {
            ...setup(60),
            menu: ['apple_slices', 'dream_juice', 'sitrus_sizzle'],
            chefs: CHEFS.slice(0, 2),
            assists: { patience: 3, speed: 0, burn: 0 },
            run: { playlist: ['a', 'b', 'c', 'd'] },
        };
        rig.add('aaa', { setup: start });
        rig.add('bbb', { setup: start });
        const [host, guest] = [rig.session('aaa'), rig.session('bbb')];
        for (const session of [host, guest]) {
            const pilot = new KitchenAutopilot();
            session.onApplied = state => pilot.applied(state, session);
        }
        const both = (phase: string) => () => [host, guest].every(s => s.stats().phase === phase);

        expect(rig.runUntil(both('ended'), 400_000)).toBe(true);
        expect(host.current()!.run!.status).toBe('on');
        expect(guest.current()!.score.served).toBeGreaterThan(0);
        // A guest cannot move the run on; the host's `next` rides a frame
        // even though no tick passes in a run's `ended`.
        expect(guest.host({ kind: 'next' })).toBe(false);
        expect(host.host({ kind: 'next' })).toBe(true);
        expect(rig.runUntil(both('planning'), 5_000)).toBe(true);

        const moved = layoutOf(getBlueprint('diner')!);
        moved.rows[5] = '#.PPPPPPPPP...PPPPPPPPP#';
        host.host({ kind: 'layout', ...moved });
        host.host({ kind: 'radio', at: 3 });
        expect(rig.runUntil(() => guest.current()!.radio?.at === 3, 5_000)).toBe(true);
        expect(guest.current()!.layout).toEqual(moved);
        const chefs = host.current()!.chefs.map(chef => ({ peer: chef.peer, species: chef.species }));
        host.host({ kind: 'open', roster: chefs });
        expect(rig.runUntil(both('ended'), 400_000)).toBe(true);

        const [a, b] = hashes(rig, ['aaa', 'bbb']);
        expect(b).toBe(a);
        expect(host.current()!.run!.day).toBe(2);
        expect(replay(start, room.framesBy.get('aaa')!)).toBe(a);
        for (const s of [host, guest]) expect(s.stats().desyncs).toBe(0);
        expect(guest.stats().rttMs).not.toBeNull();
        // Two whole four-minute days of a cooking crew: ~9 s of real
        // stepKitchen on this box, over vitest's 5 s default.
    }, 60_000);

    it('solo is the same session on the loopback: host, one tick per 50 ms, and the pause holds time', () => {
        let now = 0;
        const solo = new KitchenSession({
            transport: new LoopbackKitchenTransport('me'),
            clock: () => now,
            setup: { ...setup(30), chefs: [{ peer: 'me', species: '0025' }] },
        });
        solo.start();
        expect(solo.isHost).toBe(true);
        expect(solo.stats().solo).toBe(true);
        const step = (ms: number) => {
            now += ms;
            solo.tick();
        };
        for (let i = 0; i < 3; i++) step(50);
        expect(solo.current()!.tick).toBe(3);
        solo.submit({ kind: 'mv', d: 3, x: 0, y: 0 });
        step(50);
        expect(solo.current()!.seen[0]).toBe(1);
        solo.setPaused(true);
        for (let i = 0; i < 10; i++) step(50);
        expect(solo.current()!.tick).toBe(4);
        solo.setPaused(false);
        step(50);
        expect(solo.current()!.tick).toBe(5);
    });
});
