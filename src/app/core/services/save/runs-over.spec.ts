import { PmdProfileSchema, SAVE_LIMITS } from '@singularity/pmd-contracts';
import type { PmdRunState } from '../database/database.service';
import { ENDED_HERE_KEY, namesRunsHere, noteEndedHere, noteEndedTold, owedByRun, readEndedHere, toldEnded } from './ended-here';
import {
    RUNS_OVER_KEPT, RUNS_OVER_MAX_LENGTH, RUNS_OVER_SETTING, RUNS_VOUCHED_KEPT, RunsThere, endedInThisSave, isNameless,
    runNameIn, runsByName, runsOverNames, vouchesFor, withRunOver, withRunsNameless, withRunsVouchedFor,
} from './runs-over';
import { parkedRunItemsFlag } from './suspended-runs';

type Settings = Parameters<typeof withRunOver>[0];

const row = (over: Partial<PmdRunState> = {}): PmdRunState => ({
    id: 'sky-tower', dungeonId: 'sky-tower', runSeed: 42, coatSalt: 9, floorNumber: 3, belly: 80, inventory: [],
    status: 'active', rescueJobId: null, updatedAt: '2026-12-29T10:00:00.000Z', ...over,
});
const later = (run: PmdRunState, hours = 1): PmdRunState =>
    ({ ...run, floorNumber: run.floorNumber + 1, updatedAt: new Date(Date.parse(run.updatedAt) + hours * 3_600_000).toISOString() });
const runs = (count: number) => Array.from({ length: count }, (_, i) => row({ runSeed: i, coatSalt: 1_000 + i }));
const text = (settings: Settings) => String(settings?.[RUNS_OVER_SETTING] ?? '');
/** A cloud save with these settings that has `rows` parked. */
const there = (rows: readonly PmdRunState[] | null, settings?: Settings, storyFlags: Record<string, boolean> = {}) =>
    new RunsThere(rows, { settings: withRunsVouchedFor(settings, rows ?? []), storyFlags });

describe('the runs a save has ended, by name', () => {
    it('names the run, not a moment of it: dungeon, seed and coat salt', () => {
        const name = runNameIn(undefined, row());
        expect(name).toMatch(/^[0-9a-z]{7}$/);
        expect(runNameIn(undefined, later(row({ belly: 3 })))).toBe(name);
        for (const other of [row({ dungeonId: 'mt-steel' }), row({ runSeed: 43 }), row({ coatSalt: 10 })]) expect(runNameIn(undefined, other)).not.toBe(name);
        expect(runNameIn(undefined, row({ coatSalt: undefined }))).toBeNull();
    });

    it('lists it once, the newest last, and keeps every other setting', () => {
        const [a, b] = runs(2);
        const settings = withRunOver(withRunOver(withRunOver({ other: 'kept' }, a), b), a);
        expect(settings).toEqual({ other: 'kept', [RUNS_OVER_SETTING]: `${runNameIn({}, b)}${runNameIn({}, a)}` });
        expect(withRunOver(settings, row({ coatSalt: undefined }))).toBe(settings);
    });

    it('keeps the newest, and the mark of a nameless run for as long as it is parked', () => {
        const nameless = row({ runSeed: -1 });
        let settings = withRunsNameless(undefined, [nameless]);
        for (const run of runs(RUNS_OVER_KEPT + 10)) settings = withRunOver(settings, run, [nameless]);
        expect(runsOverNames(settings).size).toBe(RUNS_OVER_KEPT);
        expect(runNameIn(settings, nameless)).toBeNull();
        expect([...runsOverNames(settings)].at(-1)).toBe(runNameIn({}, runs(RUNS_OVER_KEPT + 10).at(-1)!));
        for (const run of runs(RUNS_OVER_KEPT)) settings = withRunOver(settings, run);
        expect(isNameless(settings, nameless)).toBe(false);
    });

    it('a nameless run leaves no name when it ends, and its mark goes', () => {
        const settings = withRunsNameless({ other: 'kept' }, [row()]);
        expect(runNameIn(settings, row())).toBeNull();
        expect(withRunsNameless(settings, [row()])).toBe(settings);
        expect(withRunOver(settings, row())).toEqual({ other: 'kept' });
    });

    it('a copy vouches for the parked rows that have a name here, each at its moment', () => {
        const [known, nameless] = [row(), row({ dungeonId: 'mt-steel' })];
        const copy = withRunsVouchedFor(withRunOver(withRunsNameless(undefined, [nameless]), runs(1)[0], [nameless]), [known, nameless]);
        expect(vouchesFor(copy, known)).toBe(true);
        expect(vouchesFor(copy, later(known))).toBe(false);
        expect(vouchesFor(copy, nameless)).toBe(false);
        // The next copy says it anew, and what this device writes itself says nothing of it
        expect(vouchesFor(withRunsVouchedFor(copy, []), known)).toBe(false);
        expect(vouchesFor(withRunOver(copy, known), known)).toBe(false);
        expect(runsOverNames(withRunsVouchedFor(copy, []))).toEqual(runsOverNames(copy));
        expect(withRunsVouchedFor(undefined, [])).toBeUndefined();
    });

    it('fits one setting at its fullest, and the contract takes it as an open setting', () => {
        const settings = withRunsVouchedFor(runs(200).reduce<Settings>((all, run) => withRunOver(all, run), undefined), runs(200));
        expect(text(settings)).toHaveLength(RUNS_OVER_MAX_LENGTH);
        expect(RUNS_OVER_MAX_LENGTH).toBeLessThan(SAVE_LIMITS.settingValueMax);
        expect(text(settings).split('.')[1]).toHaveLength(7 * RUNS_VOUCHED_KEPT);
        // What an older build does with it: reads the save through the contract, and sends it back
        const profile = { id: 'main', teamName: 'Team', money: 0, rankPoints: 0, storyFlags: {}, updatedAt: row().updatedAt, settings };
        expect(PmdProfileSchema.parse(profile).settings).toEqual(settings);
    });

    it.each([['a number', 7], ['no names', '!!'], ['half a name', 'abc']])('reads %s as none', (_what, value) => {
        expect(runsOverNames({ [RUNS_OVER_SETTING]: value }).size).toBe(0);
    });
});

describe('what a cloud save says of a run by name', () => {
    const over = withRunOver(undefined, row());
    const said = (cloud: RunsThere, mine = row(), here?: Settings, told: ReadonlySet<string> = new Set()) => {
        const byName = runsByName(cloud, here, told);
        return byName.over(mine) ? 'over' : byName.later(mine) ? 'later' : 'nothing';
    };

    it.each([
        ['over, by its list', there([], over), 'over'],
        ['over, also for a later moment here', there([], over), 'over', later(row())],
        ['over, with another run of that dungeon parked', there([row({ runSeed: 1 })], over), 'over'],
        ['over, when all that is left is to delete its row', there([row()], undefined, { [parkedRunItemsFlag(row())]: true }), 'over'],
        ['later on', there([later(row())]), 'later'],
        ['earlier on: nothing', there([row()]), 'nothing', later(row())],
        ['parked, whatever the list says', there([row()], over), 'nothing', later(row())],
        ['never heard of it', there([]), 'nothing'],
        ['a save from before runs travelled', there(null, over), 'nothing'],
        ['no salt', there([], over), 'nothing', row({ coatSalt: undefined })],
        ['a later moment nobody vouches for', new RunsThere([later(row())], { settings: undefined, storyFlags: {} }), 'nothing'],
    ])('%s', (_what, cloud, answer, mine = row()) => expect(said(cloud, mine)).toBe(answer));

    it('says nothing of a run that is nameless here, or that this device said it ended', () => {
        expect(said(there([], over), row(), withRunsNameless(undefined, [row()]))).toBe('nothing');
        expect(said(there([], over), row(), undefined, runsOverNames(over))).toBe('nothing');
    });

    it('a run this save ended is not written back, unless anything is in doubt', () => {
        expect(endedInThisSave(later(row()), there([later(row())]), over, [])).toBe(true);
        expect(endedInThisSave(later(row()), there([later(row())]), undefined, [])).toBe(false);
        expect(endedInThisSave(later(row()), there([later(row())], over), over, [])).toBe(false);
        expect(endedInThisSave(later(row()), there([later(row())]), over, [row()])).toBe(false);
        expect(endedInThisSave(row(), new RunsThere([row()], { settings: undefined, storyFlags: {} }), over, [])).toBe(false);
    });
});

describe('the runs that ended on this device', () => {
    const note = (name: string, owed: string | null = 'loot:sky-tower:42:') => ({ name, owed, at: '2026-12-29T10:00:00.000Z' });

    it('remembers a word that left, also when the run ends here again', () => {
        noteEndedHere(note('aaaaaaa'));
        noteEndedHere(note('bbbbbbb'));
        noteEndedTold(new Set(['aaaaaaa']));
        noteEndedHere(note('aaaaaaa'));
        expect(toldEnded()).toEqual(new Set(['aaaaaaa']));
        expect(readEndedHere().map(({ name }) => name)).toEqual(['bbbbbbb', 'aaaaaaa']);
    });

    it('owes what that end left, not what a later run on the same seed does', () => {
        const mine = owedByRun(note('aaaaaaa'));
        expect(mine({ id: 'loot:sky-tower:42:oran_berry', createdAt: '2026-12-29T09:59:59.000Z' })).toBe(true);
        expect(mine({ id: 'loot:sky-tower:42:oran_berry', createdAt: '2026-12-29T10:00:01.000Z' })).toBe(false);
        expect(mine({ id: 'loot:sky-tower:42#2:oran_berry', createdAt: '2026-12-29T09:00:00.000Z' })).toBe(false);
        expect(owedByRun(note('aaaaaaa', null))({ id: 'loot:', createdAt: '' })).toBe(false);
    });

    it('a full browser leaves no note rather than one that does not say it was told', () => {
        noteEndedHere(note('aaaaaaa'));
        const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
        noteEndedTold(new Set(['aaaaaaa']));
        full.mockRestore();
        expect(readEndedHere()).toEqual([]);
    });

    it('an older build\'s parked runs lose their names once, before the first note', async () => {
        const nameless = vi.fn(() => Promise.resolve());
        await namesRunsHere(nameless);
        await namesRunsHere(nameless);
        expect(nameless).toHaveBeenCalledTimes(1);
        expect(localStorage.getItem(ENDED_HERE_KEY)).toBe('[]');
    });
});
