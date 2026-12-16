import {
    HUB_CAST,
    HUB_CHATTER,
    chatterLineKeys,
    chatterMatches,
    chatterSpeakerAt,
    eligibleChatter,
    hubCast,
    pickChatter,
    suppressedChatterIds,
} from './hub-chatter';
import type { ChatterDef, ChatterState, HubCastId } from './hub-chatter';
import { enNode } from '../../../../testing/en-pack';

/** Everyone present, nothing done, no rank — the blank town. */
function state(overrides: Partial<ChatterState> = {}): ChatterState {
    return {
        rankTier: 1,
        beats: new Set<string>(),
        choices: {},
        standing: {},
        weekday: 1,
        visitor: null,
        partySize: 2,
        partySpecies: new Set<string>(),
        hasCast: true,
        present: new Set<HubCastId>(HUB_CAST.map(member => member.id)),
        ...overrides,
    };
}

const def = (overrides: Partial<ChatterDef> = {}): ChatterDef => ({
    id: 'test',
    speakers: ['shop'],
    keyBase: 'story.chatter.test',
    lines: 1,
    ...overrides,
});

describe('hub-chatter — condition evaluation', () => {
    it('an entry with no requires is always eligible', () => {
        expect(chatterMatches(def(), state())).toBe(true);
    });

    it('a speaker who is not in the square cannot say anything', () => {
        const pair = def({ speakers: ['shop', 'tmshop'] });
        expect(chatterMatches(pair, state())).toBe(true);
        expect(chatterMatches(pair, state({ present: new Set(['shop']) }))).toBe(false);
        expect(chatterMatches(pair, state({ present: new Set() }))).toBe(false);
    });

    it('rank bands are inclusive at both ends', () => {
        const band = def({ requires: { minRankTier: 3, maxRankTier: 4 } });
        expect(chatterMatches(band, state({ rankTier: 2 }))).toBe(false);
        expect(chatterMatches(band, state({ rankTier: 3 }))).toBe(true);
        expect(chatterMatches(band, state({ rankTier: 4 }))).toBe(true);
        expect(chatterMatches(band, state({ rankTier: 5 }))).toBe(false);
    });

    it('beats and notBeats gate in both directions', () => {
        const needs = def({ requires: { beats: ['square.charter'] } });
        const until = def({ requires: { notBeats: ['square.charter'] } });
        const before = state();
        const after = state({ beats: new Set(['square.charter']) });
        expect(chatterMatches(needs, before)).toBe(false);
        expect(chatterMatches(needs, after)).toBe(true);
        expect(chatterMatches(until, before)).toBe(true);
        expect(chatterMatches(until, after)).toBe(false);
    });

    it('every listed beat must be present, not just one', () => {
        const both = def({ requires: { beats: ['act1.lugia', 'square.charter'] } });
        expect(chatterMatches(both, state({ beats: new Set(['act1.lugia']) }))).toBe(false);
        expect(
            chatterMatches(both, state({ beats: new Set(['act1.lugia', 'square.charter']) })),
        ).toBe(true);
    });

    it('a choice condition matches the recorded option only', () => {
        const took = def({ requires: { choice: { id: 'bidoof-savings', is: 'take' } } });
        expect(chatterMatches(took, state())).toBe(false);
        expect(
            chatterMatches(took, state({ choices: { 'bidoof-savings': 'refuse' } })),
        ).toBe(false);
        expect(chatterMatches(took, state({ choices: { 'bidoof-savings': 'take' } }))).toBe(
            true,
        );
    });

    it('standing defaults to 0 for an NPC nobody has scored yet', () => {
        const warm = def({ requires: { standing: { npc: 'bank', atLeast: 1 } } });
        const cool = def({ requires: { standing: { npc: 'bank', atMost: 0 } } });
        expect(chatterMatches(warm, state())).toBe(false);
        expect(chatterMatches(cool, state())).toBe(true);
        expect(chatterMatches(warm, state({ standing: { bank: 2 } }))).toBe(true);
    });

    it('weekday, visitor and party composition each gate independently', () => {
        const market = def({ requires: { weekday: 3 } });
        expect(chatterMatches(market, state({ weekday: 2 }))).toBe(false);
        expect(chatterMatches(market, state({ weekday: 3 }))).toBe(true);

        const anyVisitor = def({ requires: { visitor: true } });
        const named = def({ requires: { visitor: 'Absol' } });
        expect(chatterMatches(anyVisitor, state())).toBe(false);
        expect(chatterMatches(anyVisitor, state({ visitor: 'Eevee' }))).toBe(true);
        expect(chatterMatches(named, state({ visitor: 'Eevee' }))).toBe(false);
        expect(chatterMatches(named, state({ visitor: 'Absol' }))).toBe(true);

        const solo = def({ requires: { maxPartySize: 1 } });
        const crowd = def({ requires: { minPartySize: 3 } });
        expect(chatterMatches(solo, state({ partySize: 1 }))).toBe(true);
        expect(chatterMatches(solo, state({ partySize: 2 }))).toBe(false);
        expect(chatterMatches(crowd, state({ partySize: 2 }))).toBe(false);
        expect(chatterMatches(crowd, state({ partySize: 4 }))).toBe(true);

        const hasOne = def({ requires: { partyHasSpecies: ['Bidoof', 'Meltan'] } });
        expect(chatterMatches(hasOne, state())).toBe(false);
        expect(chatterMatches(hasOne, state({ partySpecies: new Set(['Meltan']) }))).toBe(true);
    });

    it('a line that names the cast waits until the cast resolves', () => {
        const named = def({ requires: { needsCast: true } });
        expect(chatterMatches(named, state({ hasCast: false }))).toBe(false);
        expect(chatterMatches(named, state({ hasCast: true }))).toBe(true);
    });

    it('conditions are AND-ed — one failure is enough', () => {
        const both = def({ requires: { minRankTier: 5, weekday: 3 } });
        expect(chatterMatches(both, state({ rankTier: 9, weekday: 1 }))).toBe(false);
        expect(chatterMatches(both, state({ rankTier: 1, weekday: 3 }))).toBe(false);
        expect(chatterMatches(both, state({ rankTier: 9, weekday: 3 }))).toBe(true);
    });

    it('eligibleChatter keeps registry order (the draw depends on it)', () => {
        const pool = eligibleChatter(state());
        const order = HUB_CHATTER.filter(entry => pool.includes(entry));
        expect(pool.map(entry => entry.id)).toEqual(order.map(entry => entry.id));
    });
});

describe('hub-chatter — the no-repeat rule', () => {
    const WINDOW = 60_000;

    it('suppresses anything said inside the window', () => {
        const history = [
            { id: 'a', at: 1_000 },
            { id: 'b', at: 50_000 },
        ];
        const suppressed = suppressedChatterIds(history, 65_000, WINDOW, 0);
        expect(suppressed.has('b')).toBe(true);
        // 'a' fell out of the window 5s ago — and memory 0 must not resurrect
        // it (an empty `slice(-0)` would silently suppress everything).
        expect(suppressed.has('a')).toBe(false);
    });

    it('also suppresses the last N regardless of the clock', () => {
        const history = [
            { id: 'a', at: 0 },
            { id: 'b', at: 1 },
            { id: 'c', at: 2 },
        ];
        // An hour later the window has long expired, but the town still
        // remembers the last two things it said.
        const suppressed = suppressedChatterIds(history, 3_600_000, WINDOW, 2);
        expect([...suppressed].sort()).toEqual(['b', 'c']);
    });

    it('a two-entry pool stops ping-ponging', () => {
        const pool = [def({ id: 'a' }), def({ id: 'b' })];
        const history: { id: string; at: number }[] = [];
        const said: (string | null)[] = [];
        for (let round = 0; round < 4; round++) {
            const suppressed = suppressedChatterIds(history, round * 1_000, WINDOW, 1);
            const picked = pickChatter(pool, { seed: `day:${round}`, suppressed });
            said.push(picked?.id ?? null);
            if (picked) history.push({ id: picked.id, at: round * 1_000 });
        }
        // Both get said, and nothing is said twice inside the window: the
        // pool runs dry and the square goes quiet rather than repeating.
        expect(said.filter(Boolean).length).toBe(2);
        expect(new Set(said.filter(Boolean)).size).toBe(2);
        expect(said[2]).toBeNull();
    });

    it('pickChatter returns null when everything eligible is suppressed', () => {
        const pool = [def({ id: 'a' }), def({ id: 'b' })];
        expect(pickChatter(pool, { seed: 'x', suppressed: new Set(['a', 'b']) })).toBeNull();
        expect(pickChatter([], { seed: 'x' })).toBeNull();
    });
});

describe('hub-chatter — deterministic weighted selection', () => {
    it('the same seed and pool always draw the same entry', () => {
        const pool = HUB_CHATTER.slice(0, 8);
        for (const seed of ['2026-09-11:0', '2026-09-11:1', '2026-09-12:0']) {
            const first = pickChatter(pool, { seed });
            expect(pickChatter(pool, { seed })?.id).toBe(first?.id);
        }
    });

    it('different days draw different entries (the town is not a loop)', () => {
        const pool = HUB_CHATTER.slice(0, 10);
        const drawn = new Set(
            Array.from(
                { length: 20 },
                (_, i) => pickChatter(pool, { seed: `2026-09-${i}:0` })?.id,
            ),
        );
        expect(drawn.size).toBeGreaterThan(2);
    });

    it('weight biases the draw without ever excluding anyone', () => {
        const pool = [def({ id: 'heavy', weight: 9 }), def({ id: 'light' })];
        const counts = { heavy: 0, light: 0 };
        for (let i = 0; i < 400; i++) {
            const picked = pickChatter(pool, { seed: `seed-${i}` });
            counts[picked!.id as 'heavy' | 'light']++;
        }
        expect(counts.heavy).toBeGreaterThan(counts.light * 3);
        expect(counts.light).toBeGreaterThan(0);
    });

    it('a zero or negative weight is treated as 1, never as a crash', () => {
        const pool = [def({ id: 'zero', weight: 0 })];
        expect(pickChatter(pool, { seed: 'x' })?.id).toBe('zero');
    });
});

describe('hub-chatter — content', () => {
    it('lines alternate between the two speakers of an exchange', () => {
        const pair = def({ speakers: ['bank', 'team'], lines: 4 });
        expect([0, 1, 2, 3].map(i => chatterSpeakerAt(pair, i))).toEqual([
            'bank',
            'team',
            'bank',
            'team',
        ]);
        expect(chatterSpeakerAt(def({ lines: 3 }), 2)).toBe('shop');
    });

    it("the Kecleon bargain waits for Act 4's epilogue and alternates shop, TM shop (A4-7e)", () => {
        const bargain = HUB_CHATTER.find(entry => entry.id === 'act4-kecleon-bargain')!;
        expect(chatterMatches(bargain, state())).toBe(false);
        expect(chatterMatches(bargain, state({ beats: new Set(['act4.return', 'act4.two-seats']) }))).toBe(false);
        expect(chatterMatches(bargain, state({ beats: new Set(['act4.epilogue.complete']) }))).toBe(true);
        expect(eligibleChatter(state({ beats: new Set(['act4.epilogue.complete']) })).map(e => e.id))
            .toContain('act4-kecleon-bargain');
        // Every save hears the walk's "Eighty", so no Kecleon dinner gate.
        expect(bargain.requires).toEqual({ beats: ['act4.epilogue.complete'] });
        expect([0, 1, 2, 3].map(i => chatterSpeakerAt(bargain, i))).toEqual(['shop', 'tmshop', 'shop', 'tmshop']);
        expect(chatterLineKeys(bargain).map(key => enNode(key))).toEqual(['Eighty.', 'Seventy-five.', '…Eighty, then.', 'Fine.']);
    });

    it('line keys hang off the keyBase, 1-indexed', () => {
        expect(chatterLineKeys(def({ lines: 2 }))).toEqual([
            'story.chatter.test.1',
            'story.chatter.test.2',
        ]);
    });

    it('entry ids are unique and speakers are real cast members', () => {
        const ids = HUB_CHATTER.map(entry => entry.id);
        expect(new Set(ids).size).toBe(ids.length);
        for (const entry of HUB_CHATTER) {
            expect(entry.lines).toBeGreaterThan(0);
            expect(entry.keyBase).toBe(`story.chatter.${entry.id}`);
            for (const speaker of entry.speakers) {
                expect(hubCast(speaker)).toBeDefined();
            }
        }
    });

    /**
     * Doc 20 §4.4's review gate, made mechanical: an NPC with nothing to say
     * is an NPC with no want and no grudge, which is the thing the ambient
     * layer exists to fix.
     */
    it('every cast member has at least one line', () => {
        const speaking = new Set(HUB_CHATTER.flatMap(entry => [...entry.speakers]));
        const silent = HUB_CAST.filter(member => !speaking.has(member.id));
        expect(silent.map(member => member.id)).toEqual([]);
    });

    it('the whole seed pool is in en.json, cast names included', () => {
        for (const member of HUB_CAST) {
            expect(typeof enNode(`${member.keyBase}.name`)).toBe('string');
        }
        for (const entry of HUB_CHATTER) {
            for (const key of chatterLineKeys(entry)) {
                expect(typeof enNode(key)).toBe('string');
            }
            // …and no stray extra lines the config would never reach
            const subtree = enNode(entry.keyBase) as Record<string, unknown>;
            expect(Object.keys(subtree).length).toBe(entry.lines);
        }
    });
});
