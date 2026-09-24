import { describe, expect, it } from 'vitest';
import type { KitchenSetup } from '../app/shared/lib/kitchen/kitchen-machine';
import { KitchenBot } from '../app/shared/lib/kitchen/kitchen-bot';
import { initKitchen, kitchenHash, stepKitchen } from '../app/shared/lib/kitchen/kitchen-machine';
import { checkpointOf } from '../app/shared/lib/kitchen/kitchen-run';
import type { CkFramePayload } from '../app/shared/lib/kitchen/kitchen-protocol';
import { isHostInput } from '../app/shared/lib/kitchen/kitchen-protocol';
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

// Polled every rig step, so it reads `current()` and `pending` — not
// `stats()`, which hashes the whole state and was most of this file's time.
const ended = (rig: SyncRig, ids: readonly string[]) => () =>
    ids.every(id => {
        const session = rig.session(id);
        return session.current()?.phase === 'ended' && session.pending === 0;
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
        const frozenAt = room.framesBy.get('aaa')!.length;
        // A teammate's tab joins over the results, from the host's snapshot.
        const late = rig.add('bbb', { runId: host.run });
        expect(rig.runUntil(() => late.current()?.phase === 'ended', 5_000)).toBe(true);
        expect(room.framesBy.get('aaa')!.length).toBe(frozenAt);

        expect(late.host({ kind: 'next' })).toBe(false);
        expect(host.host({ kind: 'next' })).toBe(true);
        // Nobody cooked, so the day is lost and `next` ends the run; a won
        // day goes on to planning (below).
        expect(rig.runUntil(() => phases(rig, ['aaa', 'bbb']).every(phase => phase === 'over'), 10_000)).toBe(true);
        expect(room.framesBy.get('aaa')!.length).toBe(frozenAt + 1);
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
        const applied = room.framesBy.get('aaa')!.filter(frame => frame.s <= guest.stats().frameSeq);
        expect(replay(start, applied)).toBe(guest.stats().hash);
        expect(host.current()!.run!.day).toBe(2);
        expect(host.current()!.chefs.map(chef => chef.peer)).toEqual(['aaa', 'bbb']);
        for (const id of ids) expect(rig.session(id).stats().desyncs).toBe(0);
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
