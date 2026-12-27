import { describe, expect, it } from 'vitest';
import type { KitchenSetup } from '../app/features/restaurant/lib/kitchen/kitchen-machine';
import { KitchenBot } from '../app/features/restaurant/lib/kitchen/kitchen-bot';
import { initKitchen, kitchenHash, stepKitchen } from '../app/features/restaurant/lib/kitchen/kitchen-machine';
import { checkpointOf } from '../app/features/restaurant/lib/kitchen/kitchen-run';
import type { CkFramePayload } from '../app/features/restaurant/lib/kitchen/kitchen-protocol';
import { isHostInput } from '../app/features/restaurant/lib/kitchen/kitchen-protocol';
import { layoutOf } from '../app/features/restaurant/lib/kitchen/kitchen-layout';
import { BALANCE } from '../app/shared/config/balance.config';
import { getBlueprint } from '../app/features/restaurant/config/restaurant/blueprints';
import { KitchenSession, nextRoster } from '../app/features/restaurant/services/restaurant-session';
import { LoopbackKitchenTransport, type KitchenTransport } from '../app/features/restaurant/services/kitchen-transport';
import type { KitchenMessage } from '../app/features/restaurant/services/kitchen-transport';
import { KitchenAutopilot } from '../app/features/restaurant/lib/kitchen/kitchen-autopilot';
import type { RandomChefTally } from './restaurant-sync.harness';
import {
    FakeCafeRelay,
    FakeKitchenRoom,
    SyncRig,
    cafeKitchen,
    fetchSomething,
    guestInputs,
    hostTick,
    iaCount,
    randomChef,
    widOf,
} from './restaurant-sync.harness';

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

function replayState(start: KitchenSetup, frames: readonly CkFramePayload[]) {
    let s = initKitchen(start);
    for (const frame of frames) s = stepKitchen(s, frame.in);
    return s;
}

function replay(start: KitchenSetup, frames: readonly CkFramePayload[]): number {
    return kitchenHash(replayState(start, frames));
}

// Polled every rig step, so it reads `current()` and `pending` — not
// `stats()`, which hashes the whole state and was most of this file's time.
const ended = (rig: SyncRig, ids: readonly string[]) => () =>
    ids.every(id => {
        const session = rig.session(id);
        return session.current()?.phase === 'ended' && session.pending === 0;
    });

const hashes = (rig: SyncRig, ids: readonly string[]) => ids.map(id => rig.session(id).stats().hash);

/**
 * A day closes once its room is empty (owner playtest 2026-11-15): the
 * random chefs feed nobody, so a service can run the whole closing cap past
 * its clock, plus a walk to the door. Every wait for `ended` allows it.
 */
const CLOSING_MS = (BALANCE.restaurant.closingMaxSeconds + 15) * 1000;

/**
 * The wall-clock budget of a case that plays a whole service. Vitest's 5 s
 * default is the wrong bound for these: each case is one synchronous loop,
 * seeded and stepped on the room's virtual clock, and `runUntil` stops at
 * its virtual limit, so it cannot hang and its verdict never depends on how
 * fast it ran. Vitest still fails a synchronous test that returns after its
 * timeout, so only the CPU it got could fail one. The late joiner (some
 * 3,700 ticks across four clients) runs in ~0.35 s warm here and in 3.5 s
 * with this box's core shared seven ways. Bump run 47632834040 (2026-12-06)
 * failed it on a loaded runner and passed it on the rerun. Every case that
 * ran past 2.5 s on that shared core takes this; the rest stay under 2 s.
 */
const SERVICE_SIM_MS = 60_000;

describe('restaurant sync — loss and reordering (§3.4, §3.5)', () => {
    it('20% intents and 10% frames lost: every client ends on the replay of the host frames, every ia applied once', () => {
        const room = new FakeKitchenRoom({ seed: 1, drop: { ckIntent: 0.2, ckFrame: 0.1 } });
        const rig = new SyncRig(room);
        const start = setup(60);
        const tallies: RandomChefTally[] = CHEFS.map(() => ({ ia: 0 }));
        CHEFS.forEach((chef, c) => rig.add(chef.peer, { setup: start, hostId: 'aaa' }, randomChef(100 + c, tallies[c])));
        const ids = CHEFS.map(chef => chef.peer);

        expect(rig.runUntil(ended(rig, ids), 90_000 + CLOSING_MS)).toBe(true);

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
    }, SERVICE_SIM_MS);
});

describe('restaurant sync — a sprint (`mv.r`, owner 2026-11-26)', () => {
    /** A chef that sprints right, then left, then stands, on the service's own ticks. */
    const sprinter = (): ((session: KitchenSession) => void) => session => {
        const tick = session.current()?.tick ?? 0;
        if (tick < 60) session.move(3, 3, true);
        else if (tick < 100) session.move(7, 7, true);
        else session.move(0);
    };
    const sprints = (frames: readonly CkFramePayload[]) =>
        frames.flatMap(frame => frame.in).filter(i => !isHostInput(i) && i.i.kind === 'mv' && i.i.r === 1).length;

    it('in a room where everyone reads it, a guest\'s sprint reaches the frames and every client agrees', () => {
        const room = new FakeKitchenRoom({ seed: 3, latencyMs: [30, 60] });
        const rig = new SyncRig(room);
        const start = setup(10);
        rig.add('aaa', { setup: start, hostId: 'aaa' });
        rig.add('bbb', { setup: start, hostId: 'aaa' }, sprinter());
        rig.add('ccc', { setup: start, hostId: 'aaa' });
        const ids = ['aaa', 'bbb', 'ccc'];
        expect(rig.runUntil(() => (rig.session('aaa').current()?.tick ?? 0) >= 140 && rig.session('bbb').pending === 0, 30_000)).toBe(true);
        expect(rig.session('bbb').sprintRoom()).toBe(true);
        const frames = room.framesBy.get('aaa')!;
        expect(sprints(frames)).toBeGreaterThan(0);
        expect(rig.runUntil(ended(rig, ids), 20_000 + CLOSING_MS)).toBe(true);
        const [a, b, c] = hashes(rig, ids);
        expect([b, c]).toEqual([a, a]);
        expect(replay(start, room.framesBy.get('aaa')!)).toBe(a);
        for (const id of ids) expect(rig.session(id).stats().desyncs).toBe(0);
    });

    it('with an older build in the room (its hello says nothing of sprints), no frame carries one, and nobody desyncs', () => {
        const room = new FakeKitchenRoom({ seed: 4, latencyMs: [30, 60] });
        // `ccc` is an older client: its hellos go out without `sp`.
        const post = room.post.bind(room);
        room.post = (from: string, message: KitchenMessage, to?: string) => {
            if (from === 'ccc' && message.a === 'ckHello') {
                const { sp: _sprint, ...older } = message.p;
                return post(from, { a: 'ckHello', p: older }, to);
            }
            return post(from, message, to);
        };
        const rig = new SyncRig(room);
        const start = setup(10);
        rig.add('aaa', { setup: start, hostId: 'aaa' });
        rig.add('bbb', { setup: start, hostId: 'aaa' }, sprinter());
        rig.add('ccc', { setup: start, hostId: 'aaa' });
        const ids = ['aaa', 'bbb', 'ccc'];
        expect(rig.runUntil(() => (rig.session('aaa').current()?.tick ?? 0) >= 140 && rig.session('bbb').pending === 0, 30_000)).toBe(true);
        expect(rig.session('aaa').sprintRoom()).toBe(false);
        expect(rig.session('bbb').sprintRoom()).toBe(false);
        expect(rig.runUntil(ended(rig, ids), 20_000 + CLOSING_MS)).toBe(true);
        expect(sprints(room.framesBy.get('aaa')!)).toBe(0);
        const [a, b, c] = hashes(rig, ids);
        expect([b, c]).toEqual([a, a]);
        for (const id of ids) expect(rig.session(id).stats().desyncs).toBe(0);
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
        expect(rig.runUntil(ended(rig, ids), 120_000 + CLOSING_MS)).toBe(true);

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
    }, SERVICE_SIM_MS);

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

        expect(rig.runUntil(ended(rig, ids), 60_000 + CLOSING_MS)).toBe(true);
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
        expect(rig.runUntil(ended(rig, ids), 60_000 + CLOSING_MS)).toBe(true);
        const [a, ...rest] = hashes(rig, ids);
        for (const h of rest) expect(h).toBe(a);
        expect(late.stats().desyncs).toBe(0);
        expect(late.stats().hostId).toBe('aaa');
    }, SERVICE_SIM_MS);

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
        expect(rig.runUntil(ended(rig, ['aaa', 'bbb']), 60_000 + CLOSING_MS)).toBe(true);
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
        // `current()`, not `stats()`: this is polled every rig step of a whole day (see `ended`).
        const both = (phase: string) => () => [host, guest].every(s => s.current()?.phase === phase);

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
        // Thirty seconds of day 2's service on the moved counters is the
        // claim; the rest of a four-minute day is the same sync as day 1
        // and cost ~3 s of real stepKitchen.
        const intoService = (s: KitchenSession) => {
            const state = s.current()!;
            return state.run!.day === 2 && state.phase !== 'countdown' && state.tick >= state.clock.start + 30 * BALANCE.restaurant.tickHz;
        };
        expect(rig.runUntil(() => intoService(host) && intoService(guest), 60_000)).toBe(true);

        // The host is a round trip ahead: the guest is checked against the
        // host's frames up to the one it has applied.
        // Read once: `stats()` hashes the whole state, and this filters every frame of the run.
        const appliedSeq = guest.appliedSeq;
        const applied = room.framesBy.get('aaa')!.filter(frame => frame.s <= appliedSeq);
        expect(replay(start, applied)).toBe(guest.stats().hash);
        expect(guest.current()!.run!.day).toBe(2);
        expect(guest.current()!.layout).toEqual(moved);
        for (const s of [host, guest]) expect(s.stats().desyncs).toBe(0);
        expect(guest.stats().rttMs).not.toBeNull();
        // A whole four-minute day of a cooking crew (it has to be WON): ~3 s
        // of real stepKitchen on this box, over vitest's 5 s default on a
        // slower one.
    }, SERVICE_SIM_MS);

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

    it('a pause a room of one started ends even after somebody joined, and a room of two cannot start one', () => {
        let now = 0;
        let hear: Parameters<KitchenTransport['onMessage']>[0] = () => undefined;
        const chef = new KitchenSession({
            transport: Object.assign<LoopbackKitchenTransport, Partial<KitchenTransport>>(new LoopbackKitchenTransport('me'), {
                onMessage: (handler: typeof hear) => ((hear = handler), () => undefined),
            }),
            clock: () => now,
            setup: { ...setup(30), chefs: [{ peer: 'me', species: '0025' }] },
        });
        chef.start();
        const tickAfter = (ms: number) => {
            now += ms;
            chef.tick();
            return chef.current()!.tick;
        };
        const running = tickAfter(50);
        chef.setPaused(true);
        expect(tickAfter(50)).toBe(running);
        hear({ a: 'ckHello', p: { run: chef.run, s: 0 } }, 'cook');
        expect(chef.isSolo()).toBe(false);
        chef.setPaused(false);
        tickAfter(50);
        const resumed = tickAfter(50);
        expect(resumed).toBeGreaterThan(running);
        chef.setPaused(true);
        expect(tickAfter(50)).toBeGreaterThan(resumed);
    });

    it('a walking chef\'s predicted spot (what a click walk steers by) gains a full step every tick, never held back by the draw\'s smoothing', () => {
        let now = 0;
        const solo = new KitchenSession({
            transport: new LoopbackKitchenTransport('me'),
            clock: () => now,
            setup: { ...setup(30), chefs: [{ peer: 'me', species: '0025' }], countdownSeconds: 0 },
        });
        // Stand the chef in the middle of the Diner's open floor, (18, 3), before the first tick,
        // then walk left, read as a frame-paced scene reads: ten cells of floor ahead.
        const at = solo.current()!.chefs[0];
        at.x = 18 * BALANCE.restaurant.cellUnits + BALANCE.restaurant.cellUnits / 2;
        at.y = 3 * BALANCE.restaurant.cellUnits + BALANCE.restaurant.cellUnits / 2;
        solo.start();
        const start = { x: at.x, y: at.y };
        solo.move(7);
        const seen: { t: number; x: number }[] = [];
        for (let frame = 0; frame < 30; frame++) {
            now += 16;
            solo.tick();
            seen.push({ t: now, x: solo.predictedOwnChef()!.x });
        }
        const moved = seen.filter((sample, i) => i > 0 && sample.x !== seen[i - 1].x);
        expect(start.x - seen[seen.length - 1].x).toBeGreaterThan(0);
        // Every change is whole walk steps (two when the lead grows a tick), and none is ever backwards.
        for (let i = 1; i < seen.length; i++) {
            const step = seen[i - 1].x - seen[i].x;
            expect(step).toBeGreaterThanOrEqual(0);
            expect(step % BALANCE.restaurant.chefSpeedStraight).toBe(0);
        }
        // It never stands still longer than a machine tick (50 ms) and a frame.
        for (let i = 1; i < moved.length; i++) expect(moved[i].t - moved[i - 1].t).toBeLessThanOrEqual(50 + 16);
    });
});

describe('restaurant sync — a run between days (§13.2, §16.6)', () => {
    const pair = CHEFS.slice(0, 2);
    const runSetup = (): KitchenSetup => ({
        ...setup(60),
        chefs: pair,
        run: { dishes: ['apple_slices', 'oran_stew', 'sitrus_sizzle'], playlist: ['d1', 'd2', 'd3'] },
    });
    const phases = (rig: SyncRig, ids: readonly string[]) => ids.map(id => rig.session(id).current()?.phase);

    it("a day's results are frozen until the host's next, which a client that joined during them applies too", () => {
        const room = new FakeKitchenRoom({ seed: 6, drop: { ckIntent: 0.2, ckFrame: 0.1 } });
        const rig = new SyncRig(room);
        const start: KitchenSetup = { ...runSetup(), chefs: [pair[0]] };
        const host = rig.add('aaa', { setup: start, hostId: 'aaa' });

        expect(rig.runUntil(ended(rig, ['aaa']), 300_000)).toBe(true);
        const frozenAt = host.current()!.tick;
        // A teammate's tab joins over the results, from the host's snapshot.
        // Frames keep flowing there (framesFlow), but no tick passes.
        const late = rig.add('bbb', { runId: host.run });
        expect(rig.runUntil(() => late.current()?.phase === 'ended', 5_000)).toBe(true);
        expect(host.current()!.tick).toBe(frozenAt);

        expect(late.host({ kind: 'next' })).toBe(false);
        expect(host.host({ kind: 'next' })).toBe(true);
        // Nobody cooked, so the day is lost and `next` ends the run; a won
        // day goes on to planning (below).
        expect(rig.runUntil(() => phases(rig, ['aaa', 'bbb']).every(phase => phase === 'over'), 10_000)).toBe(true);
        expect(late.stats().hash).toBe(host.stats().hash);
        expect(replay(start, room.framesBy.get('aaa')!)).toBe(host.stats().hash);
        expect(late.stats().desyncs).toBe(0);
    });

    it('from planning, a radio turn and open reach every client, into day 2', () => {
        // A won day 1 in the pure machine — KitchenBot cooks, on the run
        // golden's card (kitchen-run.golden.spec.ts) — then its planning checkpoint.
        const solo: KitchenSetup = {
            ...runSetup(),
            seed: 6,
            menu: ['apple_slices', 'sitrus_sizzle'],
            chefs: [pair[0]],
            assists: { patience: 3, speed: 0, burn: 0 },
            species: ['Fomantis', 'Wingull', 'Wurmple', 'Cutiefly', 'Wooloo', 'Pansage'],
        };
        const bot = new KitchenBot();
        let s = initKitchen(solo);
        while (s.phase !== 'ended') s = stepKitchen(s, bot.plan(s));
        s = stepKitchen(s, [{ h: { kind: 'next' } }]);
        expect(s.phase).toBe('planning');
        const checkpoint = checkpointOf(s, { savedAt: 0, palette: { tileset: 'TinyWoods', variant: '0' } })!;

        const room = new FakeKitchenRoom({ seed: 8, drop: { ckIntent: 0.2, ckFrame: 0.1 } });
        const rig = new SyncRig(room);
        const start: KitchenSetup = { ...solo, chefs: pair, resume: checkpoint };
        for (const chef of pair) rig.add(chef.peer, { setup: start, hostId: 'aaa' });
        const ids = pair.map(chef => chef.peer);
        const host = rig.session('aaa');
        expect(phases(rig, ids)).toEqual(['planning', 'planning']);

        expect(host.host({ kind: 'radio', at: 2 })).toBe(true);
        expect(rig.runUntil(() => ids.every(id => rig.session(id).current()?.radio?.at === 2), 10_000)).toBe(true);
        expect(host.host({ kind: 'open', roster: pair.map(chef => ({ ...chef })) })).toBe(true);
        expect(rig.runUntil(() => phases(rig, ids).every(phase => phase === 'countdown'), 10_000)).toBe(true);
        expect(rig.runUntil(() => phases(rig, ids).every(phase => phase !== 'countdown'), 10_000)).toBe(true);

        // Mid-service the host is a round trip ahead: the guest is checked
        // against the host's frames up to the one it has applied.
        const guest = rig.session('bbb');
        // Read once: `stats()` hashes the whole state, and this filters every frame of the run.
        const appliedSeq = guest.appliedSeq;
        const applied = room.framesBy.get('aaa')!.filter(frame => frame.s <= appliedSeq);
        expect(replay(start, applied)).toBe(guest.stats().hash);
        expect(host.current()!.run!.day).toBe(2);
        expect(host.current()!.chefs.map(chef => chef.peer)).toEqual(['aaa', 'bbb']);
        for (const id of ids) expect(rig.session(id).stats().desyncs).toBe(0);
    });

    it('a chef who walks in during planning asks the room, spectates, and the next open seats them in the place of one who left', () => {
        const room = new FakeKitchenRoom({ seed: 9, drop: { ckIntent: 0.2, ckFrame: 0.1 } });
        const rig = new SyncRig(room);
        const start: KitchenSetup = { ...runSetup(), chefs: [pair[0]] };
        const host = rig.add('aaa', { setup: start, hostId: 'aaa' });
        const guest = rig.add('bbb', { runId: host.run });
        expect(rig.runUntil(ended(rig, ['aaa']), 300_000)).toBe(true);

        // Walking in: a run-less hello is the question, and the answer is the run.
        const asking = room.join('ccc');
        const answers: string[] = [];
        asking.onMessage((message: KitchenMessage) => {
            if (message.a === 'ckHello' && message.p.run) answers.push(message.p.run);
        });
        asking.send({ a: 'ckHello', p: {} });
        rig.runUntil(() => answers.length > 0, 2_000);
        expect(answers).toContain(host.run);
        const late = rig.add('ccc', { runId: answers[0] });
        expect(rig.runUntil(() => late.current() !== null, 5_000)).toBe(true);
        expect(late.me).toBe(-1);

        // 'bbb' was spectating too, and goes for good before the doors open.
        rig.drop('bbb');
        const roster = host.openRoster(peer => ({ peer, species: `seat-of-${peer}` }));
        expect(roster).toEqual([{ ...pair[0] }, { peer: 'ccc', species: 'seat-of-ccc' }]);
        expect(guest.me).toBe(-1);

        // Nobody cooked day 1, so this one is lost; the roster question is the
        // same at any planning, and a lost run's `over` still seats nobody new.
        expect(host.host({ kind: 'next' })).toBe(true);
        expect(rig.runUntil(() => ['aaa', 'ccc'].every(id => rig.session(id).current()?.phase === 'over'), 10_000)).toBe(true);
        expect(late.stats().hash).toBe(host.stats().hash);
        expect(late.stats().desyncs).toBe(0);
    });

    it("a spectator's seat is the next open's: in the frames every client applies", () => {
        const room = new FakeKitchenRoom({ seed: 10, drop: { ckIntent: 0.1, ckFrame: 0.05 } });
        const rig = new SyncRig(room);
        const solo: KitchenSetup = {
            ...runSetup(),
            seed: 6,
            menu: ['apple_slices', 'sitrus_sizzle'],
            chefs: [pair[0]],
            assists: { patience: 3, speed: 0, burn: 0 },
            species: ['Fomantis', 'Wingull', 'Wurmple', 'Cutiefly', 'Wooloo', 'Pansage'],
        };
        const bot = new KitchenBot();
        let s = initKitchen(solo);
        while (s.phase !== 'ended') s = stepKitchen(s, bot.plan(s));
        s = stepKitchen(s, [{ h: { kind: 'next' } }]);
        const checkpoint = checkpointOf(s, { savedAt: 0, palette: { tileset: 'TinyWoods', variant: '0' } })!;
        const host = rig.add('aaa', { setup: { ...solo, resume: checkpoint }, hostId: 'aaa' });
        const late = rig.add('bbb', { runId: host.run });
        expect(rig.runUntil(() => late.current()?.phase === 'planning', 5_000)).toBe(true);
        expect(late.me).toBe(-1);

        const roster = host.openRoster(peer => ({ peer, species: 'Chikorita' }));
        expect(roster.map(seat => seat.peer)).toEqual(['aaa', 'bbb']);
        expect(host.host({ kind: 'open', roster })).toBe(true);
        expect(rig.runUntil(() => late.me === 1 && host.current()!.phase === 'countdown', 10_000)).toBe(true);
        expect(late.current()!.chefs.map(chef => chef.peer)).toEqual(['aaa', 'bbb']);
        expect(late.current()!.run!.day).toBe(2);
        // Seated, its presses are a chef's like any other.
        late.submit({ kind: 'mv', d: 3, x: 0, y: 0 });
        expect(rig.runUntil(() => host.current()!.chefs[1].move === 3, 5_000)).toBe(true);
        expect(late.stats().desyncs).toBe(0);
    });

    it("a spectator seated in a departed chef's place cooks: its presses are not that chef's, already seen", () => {
        const room = new FakeKitchenRoom({ seed: 11, drop: { ckIntent: 0.1, ckFrame: 0.05 } });
        const rig = new SyncRig(room);
        const solo: KitchenSetup = {
            ...runSetup(),
            seed: 6,
            menu: ['apple_slices', 'sitrus_sizzle'],
            chefs: [pair[0]],
            assists: { patience: 3, speed: 0, burn: 0 },
            species: ['Fomantis', 'Wingull', 'Wurmple', 'Cutiefly', 'Wooloo', 'Pansage'],
        };
        const bot = new KitchenBot();
        let s = initKitchen(solo);
        while (s.phase !== 'ended') s = stepKitchen(s, bot.plan(s));
        s = stepKitchen(s, [{ h: { kind: 'next' } }]);
        const checkpoint = checkpointOf(s, { savedAt: 0, palette: { tileset: 'TinyWoods', variant: '0' } })!;
        // Planning with 'bbb' in seat 1, and 'bbb' walking about it (chefs walk
        // between days, §13.3): seat 1's watermark climbs to 30.
        const start: KitchenSetup = { ...solo, chefs: pair, resume: checkpoint };
        const host = rig.add('aaa', { setup: start, hostId: 'aaa' });
        const guest = rig.add('bbb', { setup: start, hostId: 'aaa' });
        for (let i = 0; i < 30; i++) {
            guest.submit({ kind: 'mv', d: i % 2 ? 3 : 7, x: 0, y: 0 });
            rig.runUntil(() => false, 60);
        }
        expect(rig.runUntil(() => (host.current()!.seen[1] ?? 0) >= 30, 5_000)).toBe(true);
        expect(host.current()!.phase).toBe('planning');

        // 'bbb' reloads — gone for good — and comes back as 'ccc', a spectator.
        rig.drop('bbb');
        const late = rig.add('ccc', { runId: host.run });
        expect(rig.runUntil(() => late.current()?.phase === 'planning', 5_000)).toBe(true);
        const roster = host.openRoster(peer => ({ peer, species: 'Chikorita' }));
        expect(roster.map(seat => seat.peer)).toEqual(['aaa', 'ccc']);
        host.host({ kind: 'open', roster });
        expect(rig.runUntil(() => late.me === 1 && late.current()!.phase === 'service', 10_000)).toBe(true);

        // Seat 1's watermark was 'bbb''s: 'ccc''s first presses must still land, and be acked.
        late.submit({ kind: 'mv', d: 5, x: 0, y: 0 });
        expect(rig.runUntil(() => host.current()!.chefs[1].move === 5, 5_000)).toBe(true);
        expect(rig.runUntil(() => late.pending === 0, 5_000)).toBe(true);
        expect(late.stats().desyncs).toBe(0);
    });

    it("a guest's chop strokes are each delivered — st is counted, never superseded (kitchen-protocol.ts)", () => {
        const room = new FakeKitchenRoom({ seed: 7, latencyMs: [200, 200] });
        const rig = new SyncRig(room);
        const start = setup(30);
        for (const chef of pair) rig.add(chef.peer, { setup: start, hostId: 'aaa' });
        const guest = rig.session('bbb');
        expect(rig.runUntil(() => (guest.current()?.tick ?? 0) > guest.current()!.clock.start, 10_000)).toBe(true);

        // Three strokes inside one round trip: all three are unacked at once.
        for (const d of [1, 5, 1] as const) guest.submit({ kind: 'st', c: 0, d, g: 0 });
        expect(guest.pending).toBe(3);
        expect(rig.runUntil(() => guest.pending === 0, 5_000)).toBe(true);
        const strokes = room.framesBy
            .get('aaa')!
            .flatMap(frame => frame.in)
            .flatMap(input => ('c' in input && input.c === 1 && input.i.kind === 'st' ? [input.i.d] : []));
        expect(strokes).toEqual([1, 5, 1]);
    });
});

describe("restaurant sync — the Zosma café's guests (doc 75 §3.5)", () => {
    // The easy tier-0 card under relaxed patience, cooked by the crew bot on
    // every client (the run case above): a crew that actually feeds people.
    const MENU = ['apple_slices', 'dream_juice', 'sitrus_sizzle'];
    const cafeSetup = (serviceSeconds = 90): KitchenSetup => ({
        ...setup(serviceSeconds, 75_0305),
        menu: MENU,
        assists: { patience: 3, speed: 0, burn: 0 },
    });

    /** Three crew chefs cooking over the lossy room, each with the app's café driver. */
    function crewRig(seed: number, relay: FakeCafeRelay, start: KitchenSetup): SyncRig {
        const room = new FakeKitchenRoom({ seed, drop: { ckIntent: 0.2, ckFrame: 0.1 } });
        const rig = new SyncRig(room);
        const cafe = cafeKitchen(rig, relay);
        for (const chef of CHEFS) {
            const session = rig.add(chef.peer, { setup: start }, cafe);
            const pilot = new KitchenAutopilot();
            session.onApplied = state => pilot.applied(state, session);
        }
        return rig;
    }

    // The crew bot presses up to the last tick, and a one-day service frames
    // nothing once it has closed, so its last few presses are never acked:
    // `ended`'s empty outbox is the random chef's promise, not the bot's.
    const closed = (rig: SyncRig, ids: readonly string[]) => () =>
        ids.every(id => rig.session(id).current()?.phase === 'ended');
    const guestsOf = (rig: SyncRig, id: string) => rig.session(id).current()?.guests ?? [];
    const allServed = (relay: FakeCafeRelay, ids: readonly string[]) => () =>
        ids.every(id => relay.stateOf(id) === 'served');
    /** Every guest input a chain of frames carried for order `o`. */
    const injected = (frames: readonly CkFramePayload[], o: string) =>
        guestInputs(frames).filter(h => h.kind === 'guest' && h.o === o).length;

    it('a head-chef handover mid-shift moves neither the sim nor its order states; the marks move to a cook', () => {
        // The head chef ('w-aaa') is also the lowest id, so the kitchen host:
        // the case where the role and the sim sit on one client.
        const relay = new FakeCafeRelay(widOf('aaa'), [widOf('bbb'), widOf('ccc')], MENU);
        const start = cafeSetup();
        const rig = crewRig(12, relay, start);
        const ids = CHEFS.map(chef => chef.peer);
        const orders = [relay.place('w-v1', 'apple_slices'), relay.place('w-v2', 'sitrus_sizzle')];

        // Both guests are in the sim, and the relay has heard it.
        expect(rig.runUntil(() => orders.every(o => relay.stateOf(o) === 'cooking'), 30_000)).toBe(true);
        const before = guestsOf(rig, 'bbb').map(guest => ({ ...guest }));
        expect(before.map(guest => guest.o)).toEqual(orders);
        const movesBefore = relay.moves.length;

        // The café passes to a visitor off the waitlist; 'aaa' stays in the
        // room and in the party, a visitor now, still cooking this service.
        relay.handOver('w-v9');
        const late = relay.place('w-v3', 'dream_juice');
        expect(rig.runUntil(allServed(relay, [...orders, late]), 200_000)).toBe(true);

        // The sim never moved: one host the whole shift, no host change in any frame.
        for (const id of ids) expect(rig.session(id).stats().hostId).toBe('aaa');
        expect(rig.room.framesBy.get('bbb')).toBeUndefined();
        const frames = rig.room.framesBy.get('aaa')!;
        expect(frames.flatMap(frame => frame.in).some(input => isHostInput(input) && input.h.kind === 'hostChanged')).toBe(false);
        // The guests the sim held at the handover are the same guests after it.
        const after = guestsOf(rig, 'bbb');
        expect(after.slice(0, 2).map(guest => ({ o: guest.o, group: guest.group, dish: guest.dish }))).toEqual(
            before.map(guest => ({ o: guest.o, group: guest.group, dish: guest.dish })),
        );
        expect(after.map(guest => guest.st)).toEqual(['ate', 'ate', 'ate']);
        for (const o of [...orders, late]) expect(injected(frames, o)).toBe(1);
        // Every move after the handover came from a cook, and the relay took
        // every move it was sent: 'aaa' sent none once it was a visitor.
        const since = relay.moves.slice(movesBefore);
        expect(since.length).toBeGreaterThan(0);
        expect(since.every(move => move.from === widOf('bbb'))).toBe(true);
        expect(relay.moves.every(move => move.taken)).toBe(true);
        // …and every client still shares one state, the replay of the host's frames.
        expect(rig.runUntil(closed(rig, ids), 150_000)).toBe(true);
        const [a, ...rest] = hashes(rig, ids);
        for (const h of rest) expect(h).toBe(a);
        expect(replay(start, frames)).toBe(a);
        for (const id of ids) expect(rig.session(id).stats().desyncs).toBe(0);
    }, SERVICE_SIM_MS);

    it('a cook leaving mid-shift: the next-lowest hosts on, injects no guest twice, and every order is still served', () => {
        // 'aaa' is a cook, and the kitchen host; 'bbb' runs the café.
        const relay = new FakeCafeRelay(widOf('bbb'), [widOf('aaa'), widOf('ccc')], MENU);
        const start = cafeSetup();
        const rig = crewRig(13, relay, start);
        const first = [relay.place('w-v1', 'apple_slices'), relay.place('w-v2', 'dream_juice')];
        expect(rig.runUntil(() => first.every(o => relay.stateOf(o) === 'cooking'), 30_000)).toBe(true);

        // The cook's tab closes: the party loses them and the relay their seat.
        rig.drop('aaa');
        relay.leaveCrew(widOf('aaa'));
        const later = relay.place('w-v3', 'sitrus_sizzle');
        const ids = ['bbb', 'ccc'];
        expect(rig.runUntil(allServed(relay, [...first, later]), 200_000)).toBe(true);
        expect(rig.runUntil(closed(rig, ids), 150_000)).toBe(true);

        expect(rig.session('bbb').stats().isHost).toBe(true);
        expect(rig.session('ccc').stats().hostId).toBe('bbb');
        const mine = rig.room.framesBy.get('bbb')!;
        const chain = [...rig.room.framesBy.get('aaa')!.filter(frame => frame.s < mine[0].s), ...mine];
        // The guests 'aaa' let in stayed in: the new host read them off its own state.
        for (const o of [...first, later]) expect(injected(chain, o)).toBe(1);
        expect(guestsOf(rig, 'ccc').map(guest => guest.st)).toEqual(['ate', 'ate', 'ate']);
        const [b, c] = hashes(rig, ids);
        expect(c).toBe(b);
        expect(replay(start, chain)).toBe(b);
        for (const id of ids) expect(rig.session(id).stats().desyncs).toBe(0);
        // Only the crew marked: nothing from the cook who left once they had.
        expect(relay.moves.every(move => move.taken)).toBe(true);
    }, SERVICE_SIM_MS);

    it('an order the relay cancels walks out of the sim on every client, as nobody\'s loss', () => {
        const relay = new FakeCafeRelay(widOf('aaa'), [widOf('bbb'), widOf('ccc')], MENU);
        const start = cafeSetup(60);
        const rig = crewRig(14, relay, start);
        const ids = CHEFS.map(chef => chef.peer);
        const [kept, cancelled] = [relay.place('w-v1', 'apple_slices'), relay.place('w-v2', 'apple_slices')];

        // The moment the second guest is in the host's sim, its visitor leaves the room.
        expect(rig.runUntil(() => guestsOf(rig, 'aaa').some(guest => guest.o === cancelled), 30_000)).toBe(true);
        relay.cancel(cancelled);
        const gone = (id: string) => () => guestsOf(rig, id).find(guest => guest.o === cancelled)?.st === 'gone';
        expect(rig.runUntil(() => ids.every(id => gone(id)()), 10_000)).toBe(true);
        expect(rig.runUntil(allServed(relay, [kept]), 200_000)).toBe(true);
        expect(rig.runUntil(closed(rig, ids), 150_000)).toBe(true);

        for (const id of ids) {
            const state = rig.session(id).current()!;
            expect(state.customers.some(group => group.guest === cancelled)).toBe(false);
            expect(state.orders.some(order => order.guest === cancelled)).toBe(false);
            expect(state.guests!.map(guest => [guest.o, guest.st])).toEqual([
                [kept, 'ate'],
                [cancelled, 'gone'],
            ]);
        }
        const frames = rig.room.framesBy.get('aaa')!;
        expect(guestInputs(frames).filter(h => h.kind === 'guestGone')).toEqual([{ kind: 'guestGone', o: cancelled }]);
        // Nothing marked the cancelled order after it was gone.
        expect(relay.moves.filter(move => move.order === cancelled).every(move => move.st === 'cooking')).toBe(true);
        const [a, ...rest] = hashes(rig, ids);
        for (const h of rest) expect(h).toBe(a);
        expect(replay(start, frames)).toBe(a);
        for (const id of ids) expect(rig.session(id).stats().desyncs).toBe(0);
    }, SERVICE_SIM_MS);
});

describe('restaurant sync — Dev tools → Café (#4264 item 13)', () => {
    it("a host's devSpawn lands identically on every client, and its devClose ends the service on every client on one tick", () => {
        const room = new FakeKitchenRoom({ seed: 11, drop: { ckIntent: 0.2, ckFrame: 0.1 } });
        const rig = new SyncRig(room);
        const start = setup(120);
        const tallies: RandomChefTally[] = CHEFS.map(() => ({ ia: 0 }));
        CHEFS.forEach((chef, c) => rig.add(chef.peer, { setup: start, hostId: 'aaa' }, randomChef(1100 + c, tallies[c])));
        const ids = CHEFS.map(chef => chef.peer);
        const [host, guest] = [rig.session('aaa'), rig.session('bbb')];

        expect(rig.runUntil(() => host.current()?.phase === 'service', 30_000)).toBe(true);
        // Only the host frames: a guest's Dev tools have nothing to send it through.
        expect(guest.host({ kind: 'devSpawn', order: ['apple_slices'] })).toBe(false);
        expect(host.host({ kind: 'devSpawn', order: ['oran_stew', ''] })).toBe(true);
        const frames = room.framesBy.get('aaa')!;
        const carried = () => frames.find(frame => frame.in.some(i => isHostInput(i) && i.h.kind === 'devSpawn'));
        expect(rig.runUntil(() => carried() !== undefined && ids.every(id => rig.session(id).stats().frameSeq >= carried()!.s), 10_000)).toBe(true);
        const spawnedAt = carried()!;
        // The spawned group, read off the replay: new on that frame's tick, the pair ordering oran_stew.
        const before = replayState(start, frames.filter(f => f.s < spawnedAt.s)).nextId;
        const fresh = replayState(start, frames.filter(f => f.s <= spawnedAt.s)).customers.filter(
            g => g.id >= before && g.members.length === 2 && g.members[0].dish === 'oran_stew',
        );
        expect(fresh).toHaveLength(1);
        const id = fresh[0].id;
        const spawned = (sessionId: string) => rig.session(sessionId).current()!.customers.find(g => g.id === id);
        for (const sessionId of ids) {
            expect(spawned(sessionId)!.members.map(m => m.dish)[0]).toBe('oran_stew');
            expect(spawned(sessionId)!.members).toHaveLength(2);
        }

        expect(host.host({ kind: 'devClose' })).toBe(true);
        // A one-day service frames nothing once it has closed, so presses in
        // flight at the close are never acked: phase alone is the wait.
        expect(rig.runUntil(() => ids.every(sessionId => rig.session(sessionId).current()?.phase === 'ended'), 10_000)).toBe(true);
        const closedAt = frames.find(frame => frame.in.some(i => isHostInput(i) && i.h.kind === 'devClose'))!;
        const [a, b, c] = hashes(rig, ids);
        expect(b).toBe(a);
        expect(c).toBe(a);
        expect(replay(start, frames)).toBe(a);
        for (const sessionId of ids) {
            const state = rig.session(sessionId).current()!;
            expect(state.tick).toBe(closedAt.t);
            expect(state.tick).toBeLessThan(state.clock.end);
            expect(rig.session(sessionId).stats().desyncs).toBe(0);
        }
        // Same group, same members, on every client.
        const members = ids.map(sessionId => JSON.stringify(spawned(sessionId)?.members.map(m => [m.species, m.dish])));
        expect(new Set(members).size).toBe(1);
    });
});

describe('nextRoster — who sits when the doors open (§3.6, §13.3)', () => {
    it('keeps the chefs still here in their seats, then seats watchers lowest id first, up to the cap', () => {
        expect(nextRoster(['bbb', 'aaa'], ['aaa', 'bbb', 'zzz', 'ccc', 'ddd'], new Set(), 4)).toEqual(['bbb', 'aaa', 'ccc', 'ddd']);
    });

    it('drops a chef who left, and a watcher who left, but never the host doing the seating', () => {
        expect(nextRoster(['aaa', 'bbb'], ['aaa', 'ccc', 'ddd'], new Set(['bbb', 'ddd']), 4)).toEqual(['aaa', 'ccc']);
    });

    it('a watcher already seated is not seated twice', () => {
        expect(nextRoster(['aaa'], ['aaa'], new Set(), 4)).toEqual(['aaa']);
    });
});
