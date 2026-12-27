import { runGrantAsk, type RunGrantEntry } from './run-grant-entry';

/**
 * Every dungeon entry sends the bag it carried in with its run grant (#6247),
 * or is one of the entries that ask no grant, each with its reason
 * (`run-grant-entry.ts`'s header). `DungeonScene.openAcquisitionRun` asks
 * through this, once per run instance, after the home bag is carried in.
 */
describe('runGrantAsk: the loadout on every entry', () => {
    const PARTY = '8f14e45f-ceea-4e7a-9d3b-6a1f0e2c1d33';
    const entry = (over: Partial<RunGrantEntry> = {}): RunGrantEntry => ({
        dungeonId: 'sky-tower',
        kind: 'expedition',
        runInstanceId: 'solo-run-1',
        partyRun: false,
        bag: [{ itemKey: 'oran_berry', count: 6 }, { itemKey: 'reviver_seed', count: 2 }],
        requestKey: 'key-1',
        ...over,
    });
    const loadout = [{ itemId: 'oran_berry', qty: 6 }, { itemId: 'reviver_seed', qty: 2 }];

    it('a fresh entry asks with its loadout', () => {
        expect(runGrantAsk(entry())).toEqual({
            ask: { dungeonId: 'sky-tower', loadout, requestKey: 'key-1' },
        });
    });

    it('a resume (Rest and leave, a floor quicksave, a reload mid-floor) asks with the parked bag and what home added', () => {
        // The run store after `resumeRunState` and the carry: the parked
        // stacks first, the home bag's after them.
        const resumed = runGrantAsk(entry({
            bag: [{ itemKey: 'oran_berry', count: 6 }, { itemKey: 'reviver_seed', count: 2 }, { itemKey: 'power_band', count: 1 }],
        }));
        expect(resumed).toEqual({
            ask: { dungeonId: 'sky-tower', loadout: [...loadout, { itemId: 'power_band', qty: 1 }], requestKey: 'key-1' },
        });
    });

    it('a party run, its late joiner and its rejoiner each ask on their own entry, with the shared id', () => {
        expect(runGrantAsk(entry({ partyRun: true, runInstanceId: PARTY }))).toEqual({
            ask: { dungeonId: 'sky-tower', partyRunId: PARTY, loadout, requestKey: 'key-1' },
        });
        // A starter that sent no uuid: the legacy id stays home, the loadout goes.
        expect(runGrantAsk(entry({ partyRun: true, runInstanceId: 'legacy-4242' }))).toEqual({
            ask: { dungeonId: 'sky-tower', loadout, requestKey: 'key-1' },
        });
    });

    it('an empty bag is an empty loadout, still sent', () => {
        expect(runGrantAsk(entry({ bag: [] }))).toEqual({ ask: { dungeonId: 'sky-tower', loadout: [], requestKey: 'key-1' } });
    });

    it('a story descent, the Pit, a raid and a dojo bout ask a loadout-only run, naming their kind', () => {
        for (const kind of ['story', 'pit', 'raid', 'dojo'] as const) {
            expect(runGrantAsk(entry({ kind })), kind).toEqual({
                ask: { dungeonId: 'sky-tower', loadout, entryKind: kind, requestKey: 'key-1' },
            });
        }
        // Under the activity's own id (`savedRunIdFor`), with a party's id as an expedition's.
        expect(runGrantAsk(entry({ kind: 'pit', dungeonId: 'the-pit', partyRun: true, runInstanceId: PARTY }))).toEqual({
            ask: { dungeonId: 'the-pit', partyRunId: PARTY, loadout, entryKind: 'pit', requestKey: 'key-1' },
        });
    });

    it('a run with a number names it, an expedition and the Pit alike; one without says nothing (doc 28 §3.1.4)', () => {
        const numberKey = '0b6f3c1e-7a51-4f0e-9d63-2f1a1d6c9e02'; // gitleaks:allow (a fixture run number, not a secret)
        expect(runGrantAsk(entry({ numberKey }))).toEqual({ ask: { dungeonId: 'sky-tower', loadout, numberKey, requestKey: 'key-1' } });
        expect(runGrantAsk(entry({ kind: 'pit', dungeonId: 'the-pit', numberKey }))).toEqual({
            ask: { dungeonId: 'the-pit', loadout, entryKind: 'pit', numberKey, requestKey: 'key-1' },
        });
        expect(runGrantAsk(entry({ numberKey: null }))).toEqual({ ask: { dungeonId: 'sky-tower', loadout, requestKey: 'key-1' } });
    });

    it("the Pit's run says which order its dungeons come in (doc 106 §5.4)", () => {
        const pit = { kind: 'pit', dungeonId: 'the-pit' } as const;
        const pitOrder = { pitDay: '2027-01-04', pitRule: 1 };
        expect(runGrantAsk(entry({ ...pit, pitOrder }))).toEqual({
            ask: { dungeonId: 'the-pit', loadout, entryKind: 'pit', ...pitOrder, requestKey: 'key-1' },
        });
        expect(runGrantAsk(entry({ ...pit, pitOrder: {} }))).toEqual({ ask: { dungeonId: 'the-pit', loadout, entryKind: 'pit', requestKey: 'key-1' } });
    });

    it('only the tutorial, whose bag is not the save\'s, and a run with no dungeon ask none', () => {
        expect(runGrantAsk(entry({ kind: 'tutorial' }))).toEqual({ skip: 'tutorial' });
        expect(runGrantAsk(entry({ dungeonId: undefined }))).toEqual({ skip: 'no-dungeon' });
    });
});
