import {
    countCopies,
    duplicateKeepers,
    duplicateKey,
    permanentReason,
    spareDuplicates,
} from './roster-duplicates';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';

const entry = (overrides: Partial<PmdRosterEntry> & { id: string }): PmdRosterEntry => ({
    species: 'Pikachu',
    dexNo: 25,
    level: 10,
    xp: 100,
    moves: [],
    heldItem: null,
    partySlot: -1,
    isBossRecruit: false,
    recruitedAt: '2026-11-01T00:00:00.000Z',
    origin: 'wild',
    ...overrides,
});

const ids = (rows: readonly PmdRosterEntry[]) => rows.map(r => r.id);

describe('duplicateKey', () => {
    it('never calls a shiny a copy of a plain one', () => {
        const plain = entry({ id: 'plain' });
        expect(duplicateKey(entry({ id: 'shiny', shiny: true }))).not.toBe(duplicateKey(plain));
        // Not shiny is absent or false.
        expect(duplicateKey(entry({ id: 'false', shiny: false }))).toBe(duplicateKey(plain));
    });

    it('tells Unown forms apart, and a form from a plain Unown', () => {
        const unown = (id: string, form?: string) =>
            entry({
                id,
                species: 'Unown',
                ...(form ? { arrivedAs: { id: `unown${form}`, name: `Unown-${form}` } } : {}),
            });
        const keys = [unown('1'), unown('2', 'b'), unown('3', 'c')].map(duplicateKey);
        expect(new Set(keys).size).toBe(3);
        expect(duplicateKey(unown('4', 'b'))).toBe(keys[1]);
    });

    it('keeps one group whatever else differs: spots, name, level, seal', () => {
        const spinda = entry({ id: 'a', species: 'Spinda' });
        const other = entry({
            id: 'b',
            species: 'Spinda',
            spotSeed: 12345,
            nickname: 'Dizzy',
            level: 60,
            registered: true,
        });
        expect(duplicateKey(other)).toBe(duplicateKey(spinda));
    });
});

describe('countCopies', () => {
    it('counts every copy, the party included', () => {
        const counts = countCopies([
            entry({ id: 'party', partySlot: 1 }),
            entry({ id: 'stored' }),
            entry({ id: 'shiny', shiny: true }),
        ]);
        expect(counts.get(duplicateKey(entry({ id: 'x' })))).toBe(2);
        expect(counts.get(duplicateKey(entry({ id: 'x', shiny: true })))).toBe(1);
    });
});

describe('permanentReason', () => {
    const anchors = { heroRosterId: 'hero', partnerRosterId: 'partner' };

    it('names each reason', () => {
        expect(permanentReason(entry({ id: 'hero' }), anchors)).toBe('hero');
        expect(permanentReason(entry({ id: 'partner' }), anchors)).toBe('partner');
        expect(permanentReason(entry({ id: 'lead', partySlot: 0 }), anchors)).toBe('leader');
        expect(permanentReason(entry({ id: 'retake', origin: 'quiz' }), anchors)).toBe('starter');
        expect(permanentReason(entry({ id: 'pick', origin: 'partner' }), anchors)).toBe('starter');
    });

    it('is null for everyone else, party members and unfiled ones included', () => {
        expect(permanentReason(entry({ id: 'wild' }), anchors)).toBeNull();
        expect(permanentReason(entry({ id: 'second', partySlot: 1 }), anchors)).toBeNull();
        expect(permanentReason(entry({ id: 'old', origin: undefined }), anchors)).toBeNull();
        // A save with no anchors yet marks nobody as hero or partner.
        expect(permanentReason(entry({ id: 'wild' }), {})).toBeNull();
    });
});

describe('the keeper of a group', () => {
    // Each row wins on its own rule and LOSES on every later one, so a rule
    // dropped or moved down the order turns its row red.
    const strong: Partial<PmdRosterEntry> = {
        registered: true,
        level: 90,
        xp: 900,
        recruitedAt: '2026-01-01T00:00:00.000Z',
    };
    const cases: [string, Partial<PmdRosterEntry>, Partial<PmdRosterEntry>][] = [
        ['in the party', { partySlot: 1 }, { ...strong, favorite: true, origin: 'quiz' }],
        ['starred', { favorite: true }, { ...strong, origin: 'quiz' }],
        ['permanent', { origin: 'quiz' }, strong],
        ['registered', { registered: true }, { ...strong, registered: undefined }],
        ['the higher level', { level: 11 }, { ...strong, registered: undefined, level: 10 }],
        ['more xp', { xp: 101 }, { xp: 100, recruitedAt: '2026-01-01T00:00:00.000Z' }],
        ['recruited first', { recruitedAt: '2026-10-31T00:00:00.000Z' }, {}],
        ['the lower id', {}, {}],
    ];

    it.each(cases)('is the one %s', (rule, winner, loser) => {
        // Ids lean against the winner, except where the id is the rule.
        const [winnerId, loserId] = rule === 'the lower id' ? ['a', 'b'] : ['b', 'a'];
        const keep = entry({ id: winnerId, ...winner });
        const spare = entry({ id: loserId, ...loser });
        for (const roster of [
            [keep, spare],
            [spare, keep],
        ]) {
            expect([...duplicateKeepers(roster, {}).values()].map(r => r.id)).toEqual([winnerId]);
        }
    });

    it('counts the hero as permanent by the profile, not by how it joined', () => {
        const roster = [entry({ id: 'a', level: 50 }), entry({ id: 'hero', origin: undefined })];
        const keepers = duplicateKeepers(roster, { heroRosterId: 'hero' });
        expect(ids([...keepers.values()])).toEqual(['hero']);
    });
});

describe('spareDuplicates', () => {
    it('offers nothing when nobody has a copy', () => {
        const roster = [
            entry({ id: 'a' }),
            entry({ id: 'b', species: 'Eevee' }),
            entry({ id: 'c', shiny: true }),
        ];
        expect(spareDuplicates(roster, {})).toEqual([]);
    });

    it('leaves exactly one of every plain group, in any roster order', () => {
        const roster = Array.from({ length: 60 }, (_, i) =>
            entry({
                id: `mon-${String(i).padStart(2, '0')}`,
                species: ['Pikachu', 'Eevee', 'Bulbasaur'][i % 3],
                level: (i * 7) % 20,
                ...(i % 10 === 0 ? { shiny: true } : {}),
            }),
        );
        const spares = new Set(ids(spareDuplicates(roster, {})));
        const left = roster.filter(r => !spares.has(r.id));
        expect([...countCopies(left).values()].every(n => n === 1)).toBe(true);
        expect(countCopies(left).size).toBe(countCopies(roster).size);
        expect(new Set(ids(spareDuplicates([...roster].reverse(), {})))).toEqual(spares);
    });

    it('never offers a retake starter, however many there are', () => {
        const roster = [
            entry({ id: 'hero', origin: 'quiz', level: 50 }),
            entry({ id: 'retake-1', origin: 'quiz' }),
            entry({ id: 'retake-2', origin: 'quiz' }),
            entry({ id: 'partner', origin: 'partner' }),
            entry({ id: 'wild' }),
        ];
        const anchors = { heroRosterId: 'hero', partnerRosterId: 'partner' };
        expect(ids(spareDuplicates(roster, anchors))).toEqual(['wild']);
    });

    it('never offers the hero, the partner or the leader beside a better copy', () => {
        // Origins say nothing here, so only the anchors and the slot can.
        const roster = [
            entry({ id: 'kept', partySlot: 1, favorite: true, level: 99 }),
            entry({ id: 'hero' }),
            entry({ id: 'partner' }),
            entry({ id: 'leader', partySlot: 0 }),
            entry({ id: 'spare' }),
        ];
        const anchors = { heroRosterId: 'hero', partnerRosterId: 'partner' };
        expect(ids(spareDuplicates(roster, anchors))).toEqual(['spare']);
    });

    it('leaves out the starred, the party, raid prizes and gifts', () => {
        const roster = [
            entry({ id: 'kept', partySlot: 1, favorite: true }),
            entry({ id: 'party', partySlot: 2 }),
            entry({ id: 'starred', favorite: true }),
            entry({ id: 'raid', origin: 'raid' }),
            entry({ id: 'gift', origin: 'gift' }),
            entry({ id: 'wild' }),
            entry({ id: 'unfiled', origin: undefined }),
        ];
        expect(ids(spareDuplicates(roster, {}))).toEqual(['wild', 'unfiled']);
    });

    it('can offer the only stored copy of a party member', () => {
        const roster = [entry({ id: 'party', partySlot: 1, level: 5 }), entry({ id: 'box', level: 80 })];
        expect(ids(spareDuplicates(roster, {}))).toEqual(['box']);
    });
});
