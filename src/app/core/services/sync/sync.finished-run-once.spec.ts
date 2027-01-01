import { TestBed } from '@angular/core/testing';
import type { PmdRunState } from '../database/database.service';
import { MINUTE, OwedItemsWorld, fullHome, itemsIn, itemsOn, makeRoom, newDevice, type Device, type Page } from './owed-items.testing';
import { writeSaveOwner } from './save-owner';

/**
 * A run that ended here is home, whatever the cloud still says (doc 09,
 * "Items on their way home"): the upload's answer was lost, or a device left
 * for days put its own save, with the run in it, over the one that said so.
 * Neither answer to "Which save do you want?" brings its bag home again.
 */

const A = 7;
const RUN = { dungeonId: 'sky-tower', runSeed: 4242, coatSalt: 99, floorNumber: 3, belly: 80, status: 'active' as const, rescueJobId: null };
const BAG = { oran_berry: 3, joy_ribbon: 2 };
const LOOT = Object.entries(BAG).map(([itemId, qty]) => ({ itemId, qty }));
const STACKS: PmdRunState['inventory'] = Object.entries(BAG).map(([itemKey, count]) => ({ itemKey, count }));

const EVENTS = ['push', 'answer lost', 'run ends', 'other device', 'played on there', 'ends there'] as const;
type Event = (typeof EVENTS)[number];

function orders(length: number): Event[][] {
    return length === 0 ? [[]] : orders(length - 1).flatMap(order => EVENTS.map(event => [...order, event]));
}

describe('SyncService: a run that ended on this device', () => {
    let world: OwedItemsWorld;
    let here: Device;
    let there: Device;

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: Date.parse('2026-12-15T12:00:00.000Z') });
        localStorage.clear();
        sessionStorage.clear();
        newWorld();
    });
    afterEach(() => {
        world.close();
        vi.useRealTimers();
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
        localStorage.clear();
        sessionStorage.clear();
    });

    function newWorld(): void {
        world = new OwedItemsWorld();
        here = newDevice();
        there = newDevice();
    }

    /** A's game here, uploaded, with one free slot at home, and the run parked. */
    async function parked(): Promise<Page> {
        const page = await world.open(here, A, async save => {
            await fullHome(save);
            await save.removeFromBag('filler_0', 1);
            writeSaveOwner(A);
        });
        await vi.advanceTimersByTimeAsync(2 * MINUTE);
        await here.db.saveRunState({ ...RUN, inventory: STACKS });
        await vi.advanceTimersByTimeAsync(2 * MINUTE);
        return page;
    }

    /** The run is played to its end: one item lands, and the other has no room. */
    async function end(page: Page): Promise<void> {
        await page.save.settleRunBag({ ...RUN }, LOOT, { to: 'bag', round: 1 });
        expect(await here.db.listRunStates()).toEqual([]);
        expect(await page.grants.owedCount()).toBe(1);
    }

    /** The other device opens its save, keeps it if it is asked, plays (the run too, when it has it) and pushes. */
    async function otherDevice(event: Event = 'other device'): Promise<void> {
        const { sync, save } = await world.open(there, A);
        if (sync.conflict()) await sync.keepLocalSave();
        await save.earnMoney(5);
        const [run] = await there.db.listRunStates();
        if (run && event === 'played on there') await there.db.saveRunState({ ...run, floorNumber: run.floorNumber + 1 });
        if (run && event === 'ends there') await save.settleRunBag(run, LOOT, { to: 'bag', round: 1 });
        await vi.advanceTimersByTimeAsync(2 * MINUTE);
        expect(await sync.pushSnapshot()).toBe(true);
    }

    async function play(order: readonly Event[]): Promise<Page> {
        let page = await parked();
        for (const event of order) {
            await vi.advanceTimersByTimeAsync(2 * MINUTE);
            if (event === 'run ends') {
                if ((await here.db.listRunStates()).length > 0) await end(page);
            } else if (event !== 'push' && event !== 'answer lost') {
                await otherDevice(event);
                // The question comes up, and the page is closed on it
                page = await world.open(here, A);
            } else {
                world.answer = event === 'push' ? 'heard' : 'lost';
                await page.sync.pushSnapshot();
                world.answer = 'heard';
            }
        }
        await vi.advanceTimersByTimeAsync(2 * MINUTE);
        return world.open(here, A);
    }

    describe.each(['device', 'cloud'] as const)('has its bag once after "%s"', choice => {
        async function everyOrder(all: readonly (readonly Event[])[]): Promise<void> {
            let asked = 0;
            for (const order of all) {
                newWorld();
                const page = await play(order);
                const at = order.join(', ');
                // Taking a cloud save that never heard of the run gives up what the end of it brought home
                const given = (await here.db.listRunStates()).length === 0 && !itemsIn(world.clouds.get(A)!)['oran_berry'];
                if (page.sync.conflict()) {
                    asked++;
                    await (choice === 'device' ? page.sync.keepLocalSave() : page.sync.keepServerSave());
                }
                const want = given && choice === 'cloud' ? { joy_ribbon: BAG.joy_ribbon } : BAG;
                expect(itemsOn(here), at).toEqual(want);
                if ((await here.db.listRunStates()).length > 0) await end(page);
                await makeRoom(here, page, 3);
                expect(itemsOn(here), `${at}, then home with room`).toEqual(want);
                world.close();
            }
            expect(asked).toBeGreaterThan(0);
        }

        it.each([1, 2])('%s events', length => everyOrder(orders(length)));
        it.each(EVENTS)('3 events, "%s" first', first => everyOrder(orders(2).map(order => [first, ...order])));
    });

    it('a run taken over from the cloud, ended here with the question still open, stays ended', async () => {
        // Parked and pushed on the other device, which this one has not heard of
        await world.open(here, A, async save => {
            await fullHome(save);
            await save.removeFromBag('filler_0', 1);
            writeSaveOwner(A);
        });
        await vi.advanceTimersByTimeAsync(2 * MINUTE);
        await world.open(there, A);
        await there.db.saveRunState({ ...RUN, inventory: STACKS });
        await vi.advanceTimersByTimeAsync(2 * MINUTE);
        await otherDevice();

        let page = await world.open(here, A, save => save.earnMoney(3).then(() => undefined));
        expect(page.sync.conflict()).not.toBeNull();
        expect(itemsOn(here)).toEqual(BAG);
        await end(page);
        await vi.advanceTimersByTimeAsync(2 * MINUTE);
        page = await world.open(here, A);
        expect(page.sync.conflict()).not.toBeNull();
        expect(itemsOn(here)).toEqual(BAG);
        await page.sync.keepLocalSave();
        expect(itemsOn(here)).toEqual(BAG);
        expect(itemsIn(world.clouds.get(A)!)).toEqual(BAG);
    });

    describe('and was played on the other device too', () => {
        /** Uploaded while parked, over here before the next upload, and then `played` on the other device. */
        async function endedHere(played: (page: Page) => Promise<unknown>): Promise<Page> {
            const page = await parked();
            expect(await page.sync.pushSnapshot()).toBe(true);
            await end(page);
            await vi.advanceTimersByTimeAsync(2 * MINUTE);
            const other = await world.open(there, A);
            await played(other);
            await vi.advanceTimersByTimeAsync(2 * MINUTE);
            expect(await other.sync.pushSnapshot()).toBe(true);
            const back = await world.open(here, A);
            expect(back.sync.conflict()).not.toBeNull();
            return back;
        }

        it('to its end: "cloud" has its bag once', async () => {
            const page = await endedHere(({ save }) =>
                save.settleRunBag({ ...RUN }, LOOT, { to: 'bag', round: 1 }));
            await page.sync.keepServerSave();
            expect(itemsOn(here)).toEqual(BAG);
        });

        it('one floor on: "device" has its bag once', async () => {
            const page = await endedHere(() => there.db.saveRunState({ ...RUN, floorNumber: 4, inventory: STACKS }));
            await page.sync.keepLocalSave();
            expect(itemsOn(here)).toEqual(BAG);
        });
    });
});
