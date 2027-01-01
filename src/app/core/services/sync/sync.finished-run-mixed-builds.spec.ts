import { TestBed } from '@angular/core/testing';
import { BAG, EVENTS, FinishedRunWorld, LOOT, RUN, A, orders } from './finished-run.testing';
import { itemsIn, itemsOn, makeRoom, type Device, type Items, type OwedItemsWorld } from './owed-items.testing';

/**
 * `sync.finished-run-once.spec.ts`'s walk over every order of events, with
 * builds from before saves listed the runs they ended (`save/runs-over.ts`)
 * among the devices.
 *
 * An older build cannot say which run it ended, nor at which moment it left
 * one, so its bag can be here twice after that, as before the list. It is
 * never lost, and every other order has it once.
 */
describe('SyncService: a run that ended on this device, and an older build', () => {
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

    describe.each(['the other device', 'this device, until its last page'] as const)('on %s', older => {
        describe.each(['device', 'cloud'] as const)('after "%s"', choice => {
            it.each(EVENTS)('3 events, "%s" first', async first => {
                for (const order of orders(2).map(rest => [first, ...rest])) {
                    newWorld();
                    if (older === 'the other device') there.older = {};
                    const page = await run.play(order, older !== 'the other device');
                    const given = choice === 'cloud' && (await here.db.listRunStates()).length === 0 && !itemsIn(world.clouds.get(A)!)['oran_berry'];
                    if (page.sync.conflict()) await (choice === 'device' ? page.sync.keepLocalSave() : page.sync.keepServerSave());
                    if ((await here.db.listRunStates()).length > 0) await page.save.settleRunBag({ ...RUN }, LOOT, { to: 'bag', round: 1 });
                    await makeRoom(here, page, 3);
                    const want: Items = given ? { joy_ribbon: BAG.joy_ribbon } : BAG;
                    const at = order.join(', ');
                    const has = itemsOn(here);
                    if (order.some(event => event === 'played on there' || event === 'ends there')) {
                        for (const [itemId, qty] of Object.entries(want)) expect(has[itemId], at).toBeGreaterThanOrEqual(qty);
                    } else expect(has, at).toEqual(want);
                    world.close();
                }
            });
        });
    });
});
