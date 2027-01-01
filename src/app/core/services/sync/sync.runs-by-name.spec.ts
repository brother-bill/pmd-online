import { TestBed } from '@angular/core/testing';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import type { PmdRunState } from '../database/database.service';
import { RUNS_OVER_SETTING, runNameIn, runsOverNames, withRunOver } from '../save/runs-over';
import { MINUTE, OwedItemsWorld, fullHome, itemsIn, itemsOn, newDevice, type Device, type Items, type Page } from './owed-items.testing';
import { writeSaveOwner } from './save-owner';

/**
 * "Use the cloud save" and "Keep this device's save" when the save says by
 * name which runs it ended (`save/runs-over.ts`): what the question says, and
 * every case where the name cannot tell and a run stays as it did before.
 * The orders of events are in `sync.finished-run-once.spec.ts`.
 */

const A = 7;
const RUN = { dungeonId: 'sky-tower', runSeed: 4242, coatSalt: 99, floorNumber: 3, belly: 80, status: 'active' as const, rescueJobId: null };
const BAG = { oran_berry: 3, joy_ribbon: 2 };
const NOTHING: Items = {};

type Parked = Omit<PmdRunState, 'id' | 'updatedAt'>;
const withBag = (bag: Items, over: Partial<Parked> = {}): Parked =>
    ({ ...RUN, inventory: Object.entries(bag).map(([itemKey, count]) => ({ itemKey, count })), ...over });
const loot = (bag: Items) => Object.entries(bag).map(([itemId, qty]) => ({ itemId, qty }));

describe('SyncService: runs by name', () => {
    let world: OwedItemsWorld;
    let here: Device;
    let there: Device;

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: Date.parse('2026-12-15T12:00:00.000Z') });
        localStorage.clear();
        sessionStorage.clear();
        world = new OwedItemsWorld();
        here = newDevice();
        there = newDevice();
    });
    afterEach(() => {
        world.close();
        vi.useRealTimers();
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
        localStorage.clear();
        sessionStorage.clear();
    });

    const wait = () => vi.advanceTimersByTimeAsync(2 * MINUTE);
    const cloud = () => world.clouds.get(A)!;
    const edit = (change: (blob: PmdSaveBlob) => PmdSaveBlob) => world.clouds.set(A, change(structuredClone(cloud())));

    /** A's game here with one free slot. */
    async function playing(): Promise<Page> {
        const page = await world.open(here, A, async save => {
            await fullHome(save);
            await save.removeFromBag('filler_0', 1);
            writeSaveOwner(A);
        });
        await wait();
        return page;
    }

    /** `run` parked here and uploaded. */
    async function parkedHere(run: Parked, started?: Page): Promise<Page> {
        const page = started ?? (await playing());
        await here.db.saveRunState(run);
        await wait();
        expect(await page.sync.pushSnapshot()).toBe(true);
        return page;
    }

    /** The other device takes the save, and `play`s. */
    async function otherDevice(play: (page: Page) => Promise<unknown>): Promise<void> {
        await wait();
        const page = await world.open(there, A);
        await play(page);
        await wait();
        expect(await page.sync.pushSnapshot()).toBe(true);
        await wait();
    }

    /** This device played on, and is asked. */
    async function asked(): Promise<Page> {
        const page = await world.open(here, A, save => save.earnMoney(3).then(() => undefined));
        expect(page.sync.conflict()).not.toBeNull();
        return page;
    }

    it('a run played on here after it ended there: the question says so, and "cloud" has its bag once', async () => {
        await parkedHere(withBag(BAG));
        await here.db.saveRunState(withBag(BAG, { floorNumber: 4 }));
        await otherDevice(({ save }) => save.settleRunBag({ ...RUN }, loot(BAG), { to: 'bag', round: 1 }));
        const page = await asked();
        expect(page.sync.conflict()?.suspendedRuns).toEqual([{ dungeonId: 'sky-tower', floor: 4, items: 5, keptOnCloudChoice: false, endedElsewhere: true }]);
        await page.sync.keepServerSave();
        expect(itemsOn(here)).toEqual(BAG);
    });

    it('…and "device" keeps the run, with a list of its own', async () => {
        await parkedHere(withBag(BAG));
        await otherDevice(({ save }) => save.settleRunBag({ ...RUN }, loot(BAG), { to: 'bag', round: 1 }));
        expect(runsOverNames(cloud().profile.settings).size).toBe(1);
        const page = await asked();
        await page.sync.keepLocalSave();
        expect(itemsOn(here)).toEqual(BAG);
        expect(itemsIn(cloud())).toEqual(BAG);
        expect(runsOverNames(cloud().profile.settings).size).toBe(0);
    });

    it.each([['ended from town', 'bag'], ['given up', 'storage']] as const)('a run %s there is over, its empty bag too', async (_how, to) => {
        await parkedHere(withBag({}));
        await here.db.saveRunState(withBag({ apple_red: 1 }, { floorNumber: 4 }));
        await otherDevice(async ({ save }) => {
            const [row] = await there.db.listRunStates();
            await save.returnParkedItems(row, to);
            await there.db.clearRunState(row.dungeonId);
        });
        const page = await asked();
        await page.sync.keepServerSave();
        expect(await here.db.listRunStates()).toEqual([]);
    });

    it('a run played on there takes the place of this device\'s, and a run played on here last stays', async () => {
        await parkedHere(withBag(BAG));
        await here.db.saveRunState(withBag(BAG, { floorNumber: 4 }));
        await otherDevice(() => there.db.saveRunState(withBag({ ...BAG, apple_red: 1 }, { floorNumber: 9 })));
        let page = await asked();
        await page.sync.keepServerSave();
        expect((await here.db.listRunStates()).map(({ floorNumber }) => floorNumber)).toEqual([9]);
        expect(itemsOn(here)).toEqual({ ...BAG, apple_red: 1 });

        await otherDevice(() => there.db.saveRunState(withBag(BAG, { floorNumber: 10 })));
        await here.db.saveRunState(withBag({ ...BAG, apple_red: 1 }, { floorNumber: 11 }));
        page = await asked();
        await page.sync.keepServerSave();
        expect((await here.db.listRunStates()).map(({ floorNumber }) => floorNumber)).toEqual([11]);
    });

    describe('stays as before, so no bag is lost, when', () => {
        it('its row has no salt: a seed can be played twice', async () => {
            const { coatSalt: _none, ...saltless } = withBag(BAG);
            await parkedHere(saltless);
            await here.db.saveRunState({ ...saltless, floorNumber: 4 });
            await otherDevice(({ save }) => save.settleRunBag({ ...saltless }, loot(BAG), { to: 'bag', round: 1 }));
            expect(cloud().profile.settings?.[RUNS_OVER_SETTING] ?? '').toBe('');
            const page = await asked();
            await page.sync.keepServerSave();
            expect(await here.db.listRunStates()).toHaveLength(1);
        });

        describe('it is a party\'s run gone into again', () => {
            const again = { apple_red: 1 };
            /** Over here, and said so in the cloud. */
            async function endedHere(started?: Page): Promise<void> {
                const page = await parkedHere(withBag(BAG), started);
                await page.save.settleRunBag({ ...RUN }, loot(BAG), { to: 'bag', round: 1 });
                await wait();
                expect(await page.sync.pushSnapshot()).toBe(true);
            }
            /** Late to the party's run, as the dungeon's door notes it (`DungeonScene.noteLateEntry`). */
            async function goneIn({ save }: Page): Promise<void> {
                await save.noteRunsNameless([RUN]);
                await there.db.saveRunState(withBag(again));
            }

            it('on the other device, after it ended here: it is taken over as a run of its own', async () => {
                await endedHere();
                // That device never heard it had ended
                edit(({ profile: { settings: _over, ...profile }, ...blob }) => ({ ...blob, profile }));
                await otherDevice(goneIn);
                const page = await asked();
                expect(itemsOn(here)).toEqual({ ...BAG, ...again });
                await page.sync.keepLocalSave();
                expect(itemsIn(cloud())).toEqual({ ...BAG, ...again });
            });

            it('on a device whose cloud save lists the visit before: its row stays', async () => {
                expect(await (await playing()).sync.pushSnapshot()).toBe(true);
                // It has the save from before that visit
                await world.open(there, A);
                await endedHere(await world.open(here, A));
                await wait();
                const page = await world.open(there, A, save => goneIn({ save } as Page));
                expect(page.sync.conflict()?.suspendedRuns).toEqual([{ dungeonId: 'sky-tower', floor: 3, items: 1, keptOnCloudChoice: true }]);
                await page.sync.keepServerSave();
                expect(itemsOn(there)).toEqual({ ...BAG, ...again });
                // …and has no name there either, once it is kept beside that list
                expect((await world.open(there, A)).sync.conflict()).toBeNull();
                expect(runNameIn((await there.db.store['pmdProfile'].findOne('main').exec())!.toJSON()['settings'] as never, RUN)).toBeNull();
            });
        });

        it('an older build parked it there: it cannot say which visit that is', async () => {
            const page = await parkedHere(withBag(BAG));
            await page.save.settleRunBag({ ...RUN }, loot(BAG), { to: 'bag', round: 1 });
            await wait();
            // The older build leaves the text as it was, and its row is vouched for by nobody
            edit(blob => ({
                ...blob,
                savedAt: new Date().toISOString(),
                suspendedRuns: [{ ...withBag({ apple_red: 1 }), id: RUN.dungeonId, updatedAt: new Date().toISOString() }],
            }));
            await wait();
            const back = await asked();
            await back.sync.keepLocalSave();
            expect(itemsOn(here)).toEqual({ ...BAG, apple_red: 1 });
            // From here on too: when that run ends, it does not pass for the one that ended before
            await back.save.settleRunBag({ ...RUN }, loot({ apple_red: 1 }), { to: 'bag', round: 1 });
            expect(runsOverNames((await back.save.getProfile()).settings).size).toBe(1);
        });

        it('this device has said that it ended: what was in no copy is owed here alone', async () => {
            const page = await parkedHere(withBag(BAG));
            await page.save.settleRunBag({ ...RUN }, loot(BAG), { to: 'bag', round: 1 });
            // Never in a copy, as what is owed past the most a copy counts
            vi.spyOn(page.save, 'owedForCopy').mockResolvedValue({ counted: [], paid: [], ledger: [] });
            await wait();
            expect(await page.sync.pushSnapshot()).toBe(true);
            await otherDevice(({ save }) => save.earnMoney(5));
            const back = await asked();
            await back.sync.keepServerSave();
            expect(itemsOn(here)).toEqual(BAG);
        });

        it('the save never heard of it', async () => {
            const page = await parkedHere(withBag(NOTHING, { dungeonId: 'mt-steel' }));
            await here.db.saveRunState(withBag(BAG));
            await otherDevice(({ save }) => save.earnMoney(5));
            void page;
            const back = await asked();
            await back.sync.keepServerSave();
            expect(itemsOn(here)).toEqual(BAG);
        });
    });

    it('an older save brought back brings its own list, and the run is a run again', async () => {
        const page = await parkedHere(withBag(BAG));
        const file = await page.sync.buildSaveBlob();
        await page.save.settleRunBag({ ...RUN }, loot(BAG), { to: 'bag', round: 1 });
        await wait();
        expect(await page.sync.pushSnapshot()).toBe(true);
        expect(runsOverNames(cloud().profile.settings).size).toBe(1);

        await page.save.importBlob(file);
        expect(itemsOn(here)).toEqual(BAG);
        expect(await here.db.listRunStates()).toHaveLength(1);
        expect(runsOverNames((await page.save.getProfile()).settings).size).toBe(0);
    });

    it('a list goes through an import and the next copy as it came', async () => {
        const page = await parkedHere(withBag(BAG));
        const ended = { ...RUN, runSeed: 1 };
        const blob = await page.sync.buildSaveBlob();
        const settings = { ...withRunOver(blob.profile.settings, ended), other: 'kept' };
        await page.save.importBlob({ ...blob, profile: { ...blob.profile, settings }, suspendedRuns: [] });
        expect((await page.sync.buildSaveBlob()).profile.settings).toEqual(settings);
    });
});
