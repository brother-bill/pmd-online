import { TUTORIAL_SKIP_ACTIVITY, type PmdRunState } from '../database/database.service';
import { isKeepableSuspendedRun, suspendedRunKey, suspendedRunNote, suspendedRunsToKeep } from './suspended-runs';

/** Which parked runs a same-account restore keeps (`suspended-runs.ts`, Discord report 2026-12-09). */
describe('suspended runs across a restore', () => {
    const run = (over: Partial<PmdRunState> = {}): PmdRunState => ({
        id: 'sky-tower',
        dungeonId: 'sky-tower',
        runSeed: 1,
        floorNumber: 12,
        belly: 61,
        inventory: [{ itemKey: 'oran-berry', count: 6 }, { itemKey: 'gold-ribbon', count: 1, sticky: true }],
        status: 'active',
        updatedAt: '2026-12-09T13:40:00.000Z',
        ...over,
    });

    it('keeps a plain parked run: a Rest, a floor quicksave, the Pit, a raid', () => {
        expect(isKeepableSuspendedRun(run())).toBe(true);
        expect(isKeepableSuspendedRun(run({ id: 'the-pit', dungeonId: 'the-pit', mode: 'pit' }))).toBe(true);
        expect(isKeepableSuspendedRun(run({ id: 'weekly-raid', dungeonId: 'weekly-raid' }))).toBe(true);
    });

    it('never keeps a run frozen awaiting rescue, or the tutorial’s recovery row', () => {
        expect(isKeepableSuspendedRun(run({ status: 'awaiting-rescue' }))).toBe(false);
        expect(isKeepableSuspendedRun(run({ id: TUTORIAL_SKIP_ACTIVITY, dungeonId: TUTORIAL_SKIP_ACTIVITY }))).toBe(false);
        expect(isKeepableSuspendedRun(run({ tutorialSkipSettlement: { id: 'x' } as PmdRunState['tutorialSkipSettlement'] }))).toBe(false);
    });

    it('leaves a run the server already holds to the server copy', () => {
        const parked = run();
        const other = run({ id: 'magma-cavern', dungeonId: 'magma-cavern' });
        expect(suspendedRunsToKeep([parked, other])).toEqual([parked, other]);
        expect(suspendedRunsToKeep([parked, other], new Set([suspendedRunKey(parked)]))).toEqual([other]);
    });

    it('a later park of the same run is a different key', () => {
        expect(suspendedRunKey(run())).not.toBe(suspendedRunKey(run({ updatedAt: '2026-12-09T14:00:00.000Z' })));
    });

    it('notes the floor and every item in the bag', () => {
        expect(suspendedRunNote(run(), true)).toEqual({ dungeonId: 'sky-tower', floor: 12, items: 7, keptOnCloudChoice: true });
        expect(suspendedRunNote(run({ inventory: [] }), false).items).toBe(0);
    });
});
