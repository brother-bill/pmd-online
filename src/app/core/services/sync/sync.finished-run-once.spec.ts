import { TestBed } from '@angular/core/testing';
import { A, BAG, EVENTS, FinishedRunWorld, LOOT, RUN, STACKS, orders, type Event } from './finished-run.testing';
import { MINUTE, fullHome, itemsIn, itemsOn, makeRoom, type Device, type OwedItemsWorld, type Page } from './owed-items.testing';
import { writeSaveOwner } from './save-owner';

/**
 * A run that ended here is home, whatever the cloud still says (doc 09,
 * "Items on their way home"): the upload's answer was lost, or a device left
 * for days put its own save, with the run in it, over the one that said so.
 * Neither answer to "Which save do you want?" brings its bag home again.
 */

describe('SyncService: a run that ended on this device', () => {
    let run: FinishedRunWorld;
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
        run = new FinishedRunWorld();
        ({ world, here, there } = run);
    }

    describe.each(['device', 'cloud'] as const)('has its bag once after "%s"', choice => {
        async function everyOrder(all: readonly (readonly Event[])[]): Promise<void> {
            let asked = 0;
            for (const order of all) {
                newWorld();
                const page = await run.play(order);
                const at = order.join(', ');
                // Taking a cloud save that never heard of the run gives up what the end of it brought home
                const given = (await here.db.listRunStates()).length === 0 && !itemsIn(world.clouds.get(A)!)['oran_berry'];
                if (page.sync.conflict()) {
                    asked++;
                    await (choice === 'device' ? page.sync.keepLocalSave() : page.sync.keepServerSave());
                }
                const want = given && choice === 'cloud' ? { joy_ribbon: BAG.joy_ribbon } : BAG;
                expect(itemsOn(here), at).toEqual(want);
                if ((await here.db.listRunStates()).length > 0) await run.end(page);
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
        await run.otherDevice();

        let page = await world.open(here, A, save => save.earnMoney(3).then(() => undefined));
        expect(page.sync.conflict()).not.toBeNull();
        expect(itemsOn(here)).toEqual(BAG);
        await run.end(page);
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
            const page = await run.parked();
            expect(await page.sync.pushSnapshot()).toBe(true);
            await run.end(page);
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
