import { TestBed } from '@angular/core/testing';
import { SAVE_LIMITS } from '@singularity/pmd-contracts';
import { useBagLimits } from '../../../../testing/bag-limits-switch';
import { PAGE_DIED, stopAtWrite } from '../../../../testing/stop-at-write';
import type { FakeCollection as WritableCollection } from '../database/database.testing';
import { OWED_COUNTED_MAX } from '../save/owed-upload';
import { MINUTE, OwedItemsWorld, fullHome, itemsIn, itemsOn, makeRoom, newDevice, type Device } from './owed-items.testing';
import { writeSaveOwner } from './save-owner';

/**
 * An item with no room at home goes up with the cloud save and is never
 * there twice (doc 09, "Items on their way home"). Every order of the events
 * below, over real services and two devices of one player.
 */

const A = 7;
const B = 8;
const ITEM = 'joy_ribbon';
const GRANT = { id: 'mission:job-1:reward', itemId: ITEM, qty: 1, source: 'mission' };

/** What can happen to an owed item between the moment it is owed and the next question. */
const EVENTS = ['push', 'answer lost', 'not stored', 'delivered', 'other device', 'other device uses it'] as const;
type Event = (typeof EVENTS)[number];

/** Every order of `length` events. */
function orders(length: number): Event[][] {
    return length === 0 ? [[]] : orders(length - 1).flatMap(order => EVENTS.map(event => [...order, event]));
}

describe('SyncService: an item with no room at home', () => {
    let world: OwedItemsWorld;
    let here: Device;

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: Date.parse('2026-12-15T12:00:00.000Z') });
        localStorage.clear();
        sessionStorage.clear();
        world = new OwedItemsWorld();
        here = newDevice();
    });
    afterEach(() => {
        world.close();
        vi.useRealTimers();
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
        localStorage.clear();
        sessionStorage.clear();
    });

    /** A's game on this device with a full home, uploaded, and then the item owed. */
    async function owed() {
        const page = await world.open(here, A, async save => {
            await fullHome(save);
            writeSaveOwner(A);
        });
        await vi.advanceTimersByTimeAsync(MINUTE);
        expect(await page.grants.grant(GRANT)).toBe('pending');
        return page;
    }

    it('is a withdraw-only copy in the uploaded storage, and the device\'s own rows are as they were', async () => {
        const page = await owed();
        const before = JSON.stringify(Object.values(here.db.store).map(collection => collection.rows));
        const blob = await page.sync.buildSaveBlob();
        expect(blob.storage?.find(row => row.itemId === ITEM)).toEqual({ itemId: ITEM, qty: 0, lockedQty: 1 });
        expect(JSON.stringify(Object.values(here.db.store).map(collection => collection.rows))).toBe(before);
    });

    it('comes with the save to another device, and can be taken out there', async () => {
        await (await owed()).sync.pushSnapshot();
        const there = newDevice();
        const page = await world.open(there, A);
        expect(itemsOn(there)).toEqual({ [ITEM]: 1 });
        await page.save.removeFromBag('filler_0', 1);
        expect(await page.save.withdrawLockedFromStorage(ITEM)).toBe(true);
        expect(itemsOn(there)).toEqual({ [ITEM]: 1 });
    });

    it('a save with years of receipts is still one the server takes, with every kind that grows past the limit', async () => {
        const page = await owed();
        const KINDS = ['parked.items.a@', 'parked.money.a@', 'collapse.completed.', 'collapse.penalty.', 'raid.claimed.', 'guild.night.', 'gift.money.'];
        const catalog = Object.fromEntries(Array.from({ length: 3_800 }, (_, i) => [`catalog-${i}`, true]));
        await page.save.updateProfile({ storyFlags: { ...catalog, ...Object.fromEntries(KINDS.flatMap(kind => Array.from({ length: 1_000 }, (_, i) => [`${kind}${i}`, true]))) } });
        const local = Object.keys((await page.save.getProfile()).storyFlags).length;

        const { storyFlags } = (await page.sync.buildSaveBlob()).profile;

        expect(Object.keys(storyFlags)).toHaveLength(SAVE_LIMITS.recordEntriesMax);
        expect(Object.keys(storyFlags).filter(flag => flag.startsWith('catalog-'))).toHaveLength(3_800);
        expect(Object.keys(storyFlags).some(flag => flag.startsWith('due.'))).toBe(true);
        expect(Object.keys((await page.save.getProfile()).storyFlags), 'the device keeps them all').toHaveLength(local);
    });

    it('more owed than a copy counts: the rest stays owed here, and each is there once', async () => {
        const page = await owed();
        for (let n = 0; n < OWED_COUNTED_MAX; n++) {
            await vi.advanceTimersByTimeAsync(10);
            await page.grants.grant({ id: `mission:more-${n}:reward`, itemId: 'oran_berry', qty: 1 });
        }
        const blob = await page.sync.buildSaveBlob();
        expect(itemsIn(blob)).toEqual({ [ITEM]: 1, oran_berry: OWED_COUNTED_MAX - 1 });
        await page.sync.restoreFromServer(blob, A);
        expect(itemsOn(here)).toEqual({ [ITEM]: 1, oran_berry: OWED_COUNTED_MAX });
        expect(await page.grants.owedCount()).toBe(1);
    });

    it('once delivered here it is not counted a second time', async () => {
        const page = await owed();
        await page.sync.pushSnapshot();
        await makeRoom(here, page);
        await page.sync.pushSnapshot();
        expect(itemsIn(world.clouds.get(A)!)).toEqual({ [ITEM]: 1 });
        expect(world.clouds.get(A)!.bag.some(row => row.itemId === ITEM)).toBe(true);
    });

    describe.each([true, false])('while it is being delivered (bag limits %s)', limits => {
        useBagLimits(limits);

        /** Two copies owed, and room for one of them or for both. */
        async function twoOwed(room: number) {
            const page = await owed();
            await page.grants.grant({ id: 'mission:job-2:reward', itemId: 'oran_berry', qty: 2, source: 'mission' });
            for (let i = 0; i < room; i++) await page.save.removeFromBag(`filler_${i}`, 1);
            return page;
        }
        const BOTH = { [ITEM]: 1, oran_berry: 2 };

        it.each([1, 2])('an upload built at any moment of it has every copy once (%s slots free)', async room => {
            for (let wait = 0; wait < 120; wait += 3) {
                world = new OwedItemsWorld();
                here = newDevice();
                const page = await twoOwed(room);
                const delivery = page.grants.drain();
                for (let tick = 0; tick < wait; tick++) await Promise.resolve();
                const blob = await page.sync.buildSaveBlob();
                expect(itemsIn(blob), `after ${wait} ticks`).toEqual(BOTH);
                await delivery;
                expect(itemsIn(await page.sync.buildSaveBlob())).toEqual(BOTH);
                world.close();
            }
        });

        it.each([
            [1, 'goes on'], [2, 'goes on'], [1, 'takes that upload back'], [2, 'takes that upload back'], [2, 'plays another account between'],
        ] as const)('and so has one built after the page died at any write of it (%s slots free), and the device that %s', async (room, next) => {
            let writes = 0;
            for (let died = true; died;) {
                world = new OwedItemsWorld();
                here = newDevice();
                let page = await twoOwed(room);
                const tab = stopAtWrite(['pmdBag', 'pmdStorage', 'pmdProfile', 'pmdPendingGrants']
                    .map(name => here.db.store[name] as unknown as WritableCollection<Record<string, unknown>>));
                tab.dieAt(++writes);
                await page.grants.drain().catch((error: unknown) => expect(error).toBe(PAGE_DIED));
                died = tab.died();
                const blob = await page.sync.buildSaveBlob();
                expect(itemsIn(blob), `write ${writes}`).toEqual(BOTH);
                tab.revive();
                if (next === 'takes that upload back') await page.sync.restoreFromServer(blob, A);
                await vi.advanceTimersByTimeAsync(2 * MINUTE);
                if (next.startsWith('plays')) {
                    await world.open(here, B);
                    expect(itemsOn(here)).toEqual({});
                    await vi.advanceTimersByTimeAsync(2 * MINUTE);
                }
                page = await world.open(here, A);
                await makeRoom(here, page, 2);
                expect(itemsOn(here), `write ${writes}, delivered`).toEqual(BOTH);
                world.close();
            }
            expect(writes).toBeGreaterThan(3);
        });
    });

    describe.each(['cloud', 'device'] as const)('is there once after "%s", whatever happened before', choice => {
        /** Run one order, answer the question if there is one, and say what should be left. */
        async function play(order: readonly Event[]): Promise<{ expected: number; asked: boolean }> {
            let page = await owed();
            /** Does the cloud's save know of the item, and is it still in it? */
            let cloud: 'unknown' | 'has it' | 'used' = 'unknown';
            let delivered = false;
            for (const event of order) {
                await vi.advanceTimersByTimeAsync(2 * MINUTE);
                if (event === 'delivered') {
                    await makeRoom(here, page);
                    delivered = true;
                } else if (event === 'other device' || event === 'other device uses it') {
                    world.close();
                    const there = newDevice();
                    const other = await world.open(there, A);
                    await other.save.earnMoney(5);
                    if (event === 'other device uses it' && itemsOn(there)[ITEM]) {
                        await other.save.removeFromBag('filler_5', 1);
                        await other.save.withdrawLockedFromStorage(ITEM);
                        expect(await other.save.removeFromBag(ITEM, 1)).toBe(true);
                        cloud = 'used';
                    }
                    await vi.advanceTimersByTimeAsync(2 * MINUTE);
                    expect(await other.sync.pushSnapshot()).toBe(true);
                    page = await world.open(here, A);
                } else {
                    world.answer = event === 'push' ? 'heard' : event === 'answer lost' ? 'lost' : 'unsent';
                    const before = world.clouds.get(A)!.savedAt;
                    await page.sync.pushSnapshot();
                    world.answer = 'heard';
                    // With a question open, nothing goes up
                    if (world.clouds.get(A)!.savedAt !== before) cloud = 'has it';
                }
            }
            await vi.advanceTimersByTimeAsync(2 * MINUTE);
            const before = world.clouds.get(A)!.savedAt;
            page = await world.open(here, A);
            if (world.clouds.get(A)!.savedAt !== before) cloud = 'has it';
            const asked = page.sync.conflict() !== null;
            if (asked) await (choice === 'cloud' ? page.sync.keepServerSave() : page.sync.keepLocalSave());
            // The bag it was delivered into is the one the player gave up
            const gone = cloud === 'used' || (cloud === 'unknown' && delivered);
            return { expected: asked && choice === 'cloud' && gone ? 0 : 1, asked };
        }

        async function everyOrder(all: readonly (readonly Event[])[]): Promise<void> {
            let asked = 0;
            for (const order of all) {
                world = new OwedItemsWorld();
                here = newDevice();
                const outcome = await play(order);
                if (outcome.asked) asked++;
                const want = outcome.expected ? { [ITEM]: 1 } : {};
                expect(itemsOn(here), order.join(', ')).toEqual(want);
                // The next visit to town, with room: what is owed lands, once
                const page = await world.open(here, A);
                await makeRoom(here, page, 2);
                expect(itemsOn(here), `${order.join(', ')}, then room`).toEqual(want);
                await page.sync.pushSnapshot();
                expect(itemsIn(world.clouds.get(A)!), `${order.join(', ')}, then uploaded`).toEqual(want);
                world.close();
            }
            expect(asked).toBeGreaterThan(0);
        }

        it('one event, or two', () => everyOrder([...orders(1), ...orders(2)]));
        // An upload that is not stored changes nothing by itself: the pairs above have it
        const three = orders(3).filter(order => !order.includes('not stored') && order.every((event, i) => event !== order[i - 1]));
        // "Keep this device's save" was walked through these too, and adds nothing to the pairs
        if (choice === 'device') return;
        it('three', () => everyOrder(three.filter(order => order[0].startsWith('other'))));
        it('three, from this device first', () => everyOrder(three.filter(order => !order[0].startsWith('other'))));
    });
});
