import { FISHING_3D } from '../../config/fishing-3d.config';
import { FISHING_POOLS } from '../../config/fishing-pools.generated';
import { FISH_TIERS } from '../../../../shared/config/fishing/fishing.config';
import { parsePresence } from '../../../multiplayer/lib/parse';
import { lakePhaseKey, lakePhaseOf } from './lake-phase';
import { EMPTY_WATCH, isLakeOpen, isRareCatch, nextPutAway, pierCatch, watchPier, type PierPeer, type PierWatch } from './pier-anglers';

/** Who is fishing beside you and what they hold up (doc 108 §3-§5), step by step on a clock the test holds. */

const { catchHoldMs, catchGapMs, rareLineGapMs } = FISHING_3D.pier;
const COMMON = FISHING_POOLS.common[0].species;
const RARE = FISHING_POOLS.rare[0].species;

const peer = (peerId: string, fl: number | undefined, extra: Partial<PierPeer> = {}): PierPeer => ({
    peerId, name: `Team ${peerId}`, species: 'Pikachu', badge: '', floor: 0, hp: 1, maxHp: 1, x: 0, y: 0, location: 'south', lastSeen: 0,
    ...(fl === undefined ? {} : { fl }), ...extra,
});
const landed = (peerId: string, fc: string, fcs = 0) => peer(peerId, 5, { fc, fcs });

/** The watch over a run of steps: each is who is visible, and when. */
function watching(party: ReadonlySet<string> = new Set()) {
    let watch: PierWatch = EMPTY_WATCH;
    return {
        see(now: number, ...visible: PierPeer[]): PierWatch {
            watch = watchPier(watch, visible, id => party.has(id), now);
            return watch;
        },
    };
}
const held = (watch: PierWatch) => watch.anglers.map(angler => angler.held?.species ?? null);

describe('who is an angler', () => {
    it('is whoever has their lake open: `fl` 1 or more, never an older game that sends none', () => {
        expect([undefined, 0, 1, 2, 3, 4, 5, 6].map(fl => isLakeOpen(peer('a', fl)))).toEqual([false, false, true, true, true, true, true, true]);
        const w = watching().see(0, peer('a', 0), peer('b', 1), peer('c', undefined), peer('d', 6));
        expect(w.anglers.map(a => [a.peer.peerId, a.phase])).toEqual([['b', 'rest'], ['d', 'missed']]);
    });

    it('keeps the order they were first seen in, ties by peer id, whatever order the peers come in', () => {
        const h = watching();
        h.see(0, peer('c', 1), peer('a', 2));
        const w = h.see(10, peer('b', 1), peer('c', 1), peer('a', 2));
        expect(w.anglers.map(a => a.peer.peerId)).toEqual(['a', 'c', 'b']);
        expect(h.see(20, peer('a', 2), peer('b', 1), peer('c', 1)).anglers.map(a => a.peer.peerId)).toEqual(['a', 'c', 'b']);
    });

    it('is the same object until something about them changes', () => {
        const h = watching();
        const [a, b] = [peer('a', 1), peer('b', 1)];
        const before = h.see(0, a, b);
        const after = h.see(10, a, peer('b', 2));
        expect(after.anglers[0]).toBe(before.anglers[0]);
        expect(after.anglers[1]).not.toBe(before.anglers[1]);
    });

    it('stays one angler, and the same one, when a stranger joins your party and when they leave it', () => {
        const party = new Set<string>();
        const h = watching(party);
        const [first] = h.see(0, peer('w-eve', 1)).anglers;
        party.add('p-eve');
        // Up to a heartbeat the town has both copies; then only the party's.
        h.see(10, peer('p-eve', 1), peer('w-eve', 1));
        const joined = h.see(20, peer('p-eve', 1, { wid: 'w-eve' })).anglers;
        expect(joined.map(a => [a.arrival, a.party])).toEqual([[first.arrival, true]]);
        party.clear();
        const left = h.see(30, peer('w-eve', 1)).anglers;
        expect(left.map(a => [a.arrival, a.party])).toEqual([[first.arrival, false]]);
    });

    it('takes no stranger\'s word for whose world copy they are', () => {
        const h = watching();
        h.see(0, peer('w-eve', 1));
        const w = h.see(10, peer('w-bob', 1, { wid: 'w-eve' }));
        expect(w.anglers.map(a => a.arrival)).toEqual([1]);
    });
});

describe('the lake keys on the wire', () => {
    it('brings every Pokémon the pond holds through the receive gate as itself', () => {
        const record = { name: 'Team', species: 'Pikachu', badge: '', floor: 0, hp: 0, maxHp: 0, x: 0, y: 0 };
        for (const { species } of FISH_TIERS.flatMap(tier => FISHING_POOLS[tier])) {
            const read = parsePresence({ ...record, fl: 5, fc: species, fcs: 1 });
            expect(pierCatch(read?.fc, read?.fcs), species).toMatchObject({ species, shiny: true });
        }
    });

    it('names each phase by the number the sender sends', () => {
        const phases = ['rest', 'line-out', 'bite', 'reeling', 'landed', 'missed'] as const;
        expect(phases.map(lakePhaseKey)).toEqual([1, 2, 3, 4, 5, 6]);
        expect(phases.map(phase => lakePhaseOf(lakePhaseKey(phase)))).toEqual(phases);
    });
});

describe('a cast', () => {
    it('is news in the step the line goes out, and only then', () => {
        const h = watching();
        expect(h.see(0, peer('a', 2)).casts.size).toBe(0);
        h.see(10, peer('a', 1));
        expect([...h.see(20, peer('a', 2)).casts]).toEqual([0]);
        expect(h.see(30, peer('a', 2)).casts.size).toBe(0);
    });
});

describe('a held catch', () => {
    it('takes its rarity from the pond\'s own table, and shows nothing the pond does not hold', () => {
        expect(pierCatch(RARE, 0)).toEqual({ species: RARE, tier: 'rare', shiny: false });
        expect(pierCatch(COMMON, 1)).toEqual({ species: COMMON, tier: 'common', shiny: true });
        for (const fake of ['Kyogre', 'constructor', '__proto__', '', undefined]) expect(pierCatch(fake, 1)).toBeNull();
        const h = watching();
        h.see(0, peer('a', 4));
        const w = h.see(10, landed('a', 'Kyogre', 1));
        expect(w.anglers[0].phase).toBe('landed');
        expect(held(w)).toEqual([null]);
        expect(w.rare).toBeNull();
    });

    it('is shown when `fl` turns to 5 while we watch, never for an angler first seen at 5', () => {
        const h = watching();
        expect(held(h.see(0, landed('a', COMMON), peer('b', 4)))).toEqual([null, null]);
        expect(held(h.see(10, landed('a', COMMON), landed('b', COMMON)))).toEqual([null, COMMON]);
    });

    it('is held for six seconds, or until the angler\'s next phase', () => {
        const h = watching();
        h.see(0, peer('a', 4), peer('b', 4));
        const up = h.see(100, landed('a', COMMON), landed('b', COMMON));
        expect(nextPutAway(up.anglers)).toBe(100 + catchHoldMs);
        const recast = h.see(200, landed('a', COMMON), peer('b', 2));
        expect(held(recast)).toEqual([COMMON, null]);
        expect(held(h.see(99 + catchHoldMs, landed('a', COMMON), peer('b', 2)))).toEqual([COMMON, null]);
        const down = h.see(100 + catchHoldMs, landed('a', COMMON), peer('b', 2));
        expect(held(down)).toEqual([null, null]);
        expect(nextPutAway(down.anglers)).toBeNull();
    });

    it('is let through once every five seconds an angler, and one that came too soon never shows later', () => {
        const h = watching();
        h.see(0, peer('a', 4), peer('b', 4));
        h.see(0, landed('a', COMMON), peer('b', 4));
        h.see(1000, peer('a', 4), peer('b', 4));
        // Too soon for a; b has a gap of their own.
        expect(held(h.see(2000, landed('a', RARE), landed('b', COMMON)))).toEqual([null, COMMON]);
        expect(held(h.see(catchGapMs + 10, landed('a', RARE), landed('b', COMMON)))).toEqual([null, COMMON]);
        h.see(catchGapMs + 20, peer('a', 4));
        expect(held(h.see(catchGapMs + 30, landed('a', RARE)))).toEqual([RARE]);
    });

    it('cannot be hurried by leaving the lake and coming back', () => {
        const h = watching();
        h.see(0, peer('a', 4));
        h.see(0, landed('a', COMMON));
        h.see(100, peer('a', 0));
        h.see(200, peer('a', 4));
        expect(held(h.see(300, landed('a', COMMON)))).toEqual([null]);
    });
});

describe('the rare line', () => {
    it('is for rare, very rare and shiny', () => {
        const of = (tier: keyof typeof FISHING_POOLS, shiny = 0) => isRareCatch(pierCatch(FISHING_POOLS[tier][0].species, shiny)!);
        expect([of('common'), of('uncommon'), of('rare'), of('veryRare'), of('common', 1)]).toEqual([false, false, true, true, true]);
    });

    it('says one every ten seconds, whoever landed it, while each catch is still held up', () => {
        const h = watching();
        h.see(0, peer('a', 4), peer('b', 4), peer('c', 4));
        const first = h.see(0, landed('a', COMMON), landed('b', RARE), peer('c', 4));
        expect(first.rare).toEqual({ angler: 1, name: 'Team b', caught: { species: RARE, tier: 'rare', shiny: false }, at: 0 });
        const second = h.see(1000, landed('a', COMMON), landed('b', RARE), landed('c', COMMON, 1));
        expect(held(second)).toEqual([COMMON, RARE, COMMON]);
        expect(second.rare).toBe(first.rare);
        h.see(rareLineGapMs - 1000, peer('a', 4), peer('b', 1), peer('c', 1));
        const third = h.see(rareLineGapMs, landed('a', RARE), peer('b', 1), peer('c', 1));
        expect(third.rare).toMatchObject({ angler: 0, at: rareLineGapMs });
    });

    it('goes with its angler, and the gap still holds', () => {
        const h = watching();
        h.see(0, peer('a', 4), peer('b', 4));
        h.see(0, landed('a', RARE), peer('b', 4));
        expect(h.see(10, peer('b', 4)).rare).toBeNull();
        expect(h.see(20, landed('b', RARE)).rare).toBeNull();
    });
});
