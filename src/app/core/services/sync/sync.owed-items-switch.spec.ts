import { TestBed } from '@angular/core/testing';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { PAGE_DIED, stopAtWrite } from '../../../../testing/stop-at-write';
import { SIGNED_OUT_ON_PURPOSE_KEY } from '../auth/pmd-auth.service';
import type { PmdPendingGrant } from '../database/database.service';
import type { FakeCollection as WritableCollection } from '../database/database.testing';
import type { SaveService } from '../save/save.service';
import { MINUTE, OwedItemsWorld, fullHome, itemsIn, itemsOn, makeRoom, newDevice, type Device, type Page } from './owed-items.testing';
import { clearSaveOwner, readSaveOwner, writeSaveOwner } from './save-owner';

/**
 * What a save is owed stays that save's when another one comes onto the device
 * (doc 09, "Items on their way home"): another account's, the guest's, a file.
 * The old save's own copy counts it, so it is there when that save comes back.
 */

const A = 7;
const B = 8;
const ITEM = 'joy_ribbon';
const GRANT = { id: 'rank:3:joy_ribbon', itemId: ITEM, qty: 1, source: 'rank' };

describe('SyncService: another save comes onto a device that owes an item', () => {
    let world: OwedItemsWorld;
    let here: Device;

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: Date.parse('2026-12-15T12:00:00.000Z') });
        vi.spyOn(console, 'error').mockReturnValue(undefined);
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

    const open = async (user: number | null, seed?: (save: SaveService) => Promise<void>): Promise<Page> => {
        await vi.advanceTimersByTimeAsync(2 * MINUTE);
        return world.open(here, user, seed);
    };
    const ledger = () => here.db.store['pmdPendingGrants'].rows as unknown as PmdPendingGrant[];
    const team = async (page: Page) => (await page.save.getProfile()).teamName;

    /** B's played game, in the cloud from another device. */
    async function cloudOfB(): Promise<void> {
        await world.open(newDevice(), B, async save => {
            await fullHome(save, 'Team B');
            writeSaveOwner(B);
        });
        expect(world.clouds.get(B)?.profile.teamName).toBe('Team B');
        world.close();
    }

    /** A's game here with a full home, and the item owed; `pushed` says whether the cloud knows. */
    async function owedToA(pushed: boolean): Promise<Page> {
        const page = await open(A, async save => {
            await fullHome(save, 'Team A');
            writeSaveOwner(A);
        });
        expect(await page.grants.grant(GRANT)).toBe('pending');
        await vi.advanceTimersByTimeAsync(2 * MINUTE);
        if (pushed) expect(await page.sync.pushSnapshot()).toBe(true);
        return page;
    }

    describe.each([true, false])('two accounts (the cloud knew of the item: %s)', pushed => {
        it('the item is not delivered into the other account\'s save, and is there once when the first comes back', async () => {
            await cloudOfB();
            await owedToA(pushed);

            let page = await open(B);
            expect(await team(page)).toBe('Team B');
            await makeRoom(here, page, 2);
            expect(itemsOn(here), 'nothing of A\'s in B\'s save').toEqual({});
            await page.sync.pushSnapshot();
            expect(itemsIn(world.clouds.get(B)!)).toEqual({});

            page = await open(A);
            expect(await team(page)).toBe('Team A');
            expect(itemsOn(here)).toEqual({ [ITEM]: 1 });
            await makeRoom(here, page, 2);
            await page.save.normalizeStorageOverflow();
            expect(itemsOn(here), 'nor a second time').toEqual({ [ITEM]: 1 });
            await page.sync.pushSnapshot();
            expect(itemsIn(world.clouds.get(A)!)).toEqual({ [ITEM]: 1 });
        });

        // Every third write, in four tests: the whole walk in one is more than a busy machine does in a test's time.
        it.each([
            { leg: 'to the other account', away: true, back: false, from: 1 },
            { leg: 'to the other account', away: true, back: false, from: 4 },
            { leg: 'back again', away: false, back: true, from: 1 },
            { leg: 'back again', away: false, back: true, from: 4 },
        ])('whichever write of the switch $leg the page dies at (from write $from)', async ({ away, back, from }) => {
            const tables = () => ['pmdBag', 'pmdStorage', 'pmdProfile', 'pmdPendingGrants', 'pmdRunState', 'pmdRoster', 'pmdMissions', 'pmdProgress']
                .map(name => here.db.store[name] as unknown as WritableCollection<Record<string, unknown>>);
            for (let write = from, died = true; died; write += 6) {
                world = new OwedItemsWorld();
                here = newDevice();
                await cloudOfB();
                await owedToA(pushed);
                let stopped = (): void => undefined;
                const page = stopAtWrite(tables(), () => stopped());
                died = false;
                const dying = async (user: number, dies: boolean) => {
                    if (dies) page.dieAt(write);
                    await Promise.race([open(user), new Promise<void>(resolve => (stopped = resolve))]);
                    await vi.advanceTimersByTimeAsync(1_000);
                    died ||= dies && page.died();
                    world.close();
                    page.revive();
                };
                await dying(B, away);
                const b = await open(B);
                expect(await team(b)).toBe('Team B');
                await makeRoom(here, b, 1);
                expect(itemsOn(here), `write ${write}: B`).toEqual({});
                await dying(A, back);
                const a = await open(A);
                expect(await team(a)).toBe('Team A');
                await makeRoom(here, a, 1);
                expect(itemsOn(here), `write ${write}: A`).toEqual({ [ITEM]: 1 });
                world.close();
            }
        });
    });

    it('a reward of the same id is each save\'s own, and neither is refused or paid twice', async () => {
        await cloudOfB();
        const first = await owedToA(true);
        await makeRoom(here, first);
        expect(ledger().map(row => row.status)).toEqual(['settled']);

        const b = await open(B);
        await makeRoom(here, b);
        expect(await b.grants.grant(GRANT)).toBe('bag');

        const a = await open(A);
        expect(itemsOn(here)).toEqual({ [ITEM]: 1 });
        expect(await a.grants.grant(GRANT), 'asked again after a reload').toBe('already-granted');
        expect(itemsOn(here)).toEqual({ [ITEM]: 1 });
    });

    it('the ledger of a trade stays, closed: recovery in the other save pays nothing', async () => {
        await cloudOfB();
        const a = await owedToA(false);
        const trade = { id: 'trade:t-1:oran_berry', itemId: 'oran_berry', qty: 2 };
        expect(await a.grants.grant(trade)).toBe('pending');
        const b = await open(B);
        await makeRoom(here, b, 2);
        expect(await b.grants.grant(trade)).toBe('already-granted');
        expect(itemsOn(here)).toEqual({});
        await open(A);
        expect(itemsOn(here)).toEqual({ [ITEM]: 1, oran_berry: 2 });
    });

    it('the guest\'s item waits with the guest\'s save while an account plays', async () => {
        await cloudOfB();
        const guest = await open(null, async save => {
            await fullHome(save, 'Team Guest');
            clearSaveOwner();
        });
        expect(await guest.grants.grant(GRANT)).toBe('pending');

        const b = await open(B);
        expect(await team(b)).toBe('Team B');
        await makeRoom(here, b, 2);
        expect(itemsOn(here)).toEqual({});

        // Signed out on purpose: the next page finishes the move
        localStorage.setItem(SIGNED_OUT_ON_PURPOSE_KEY, new Date().toISOString());
        const back = await open(null);
        await vi.waitFor(() => expect(readSaveOwner()).toBeNull());
        await back.sync.settled();
        expect(await team(back)).toBe('Team Guest');
        expect(itemsOn(here)).toEqual({ [ITEM]: 1 });
    });

    describe('a save file', () => {
        it('of another game: the item is not delivered into it, and the copy of the old save has it', async () => {
            const page = await owedToA(false);
            const copy = await page.sync.buildSaveBlob();
            const other = structuredClone(copy);
            other.profile = { ...other.profile, teamName: 'Team File', storyFlags: {} };
            other.storage = (other.storage ?? []).filter(row => row.itemId !== ITEM);

            await page.sync.importSaveFile(other);
            const loaded = await open(A);
            expect(await team(loaded)).toBe('Team File');
            await makeRoom(here, loaded, 2);
            expect(itemsOn(here)).toEqual({});

            await loaded.sync.importSaveFile(copy);
            const back = await open(A);
            expect(await team(back)).toBe('Team A');
            await makeRoom(here, back, 2);
            expect(itemsOn(here)).toEqual({ [ITEM]: 1 });
        });
    });

    it('a restore of the account\'s own save that was cut short loses nothing the cloud never heard of', async () => {
        const page = await owedToA(true);
        await page.grants.grant({ id: 'mission:later:reward', itemId: 'oran_berry', qty: 2, source: 'mission' });
        const cloud = structuredClone(world.clouds.get(A)) as PmdSaveBlob;
        const progress = here.db.store['pmdProgress'];
        const insert = progress.insert.bind(progress);
        progress.insert = () => Promise.reject(PAGE_DIED);
        await expect(page.sync.restoreFromServer(cloud, A)).rejects.toBe(PAGE_DIED);
        progress.insert = insert;
        const again = await open(A);
        expect(itemsOn(here)).toEqual({ [ITEM]: 1, oran_berry: 2 });
        await makeRoom(here, again, 2);
        expect(itemsOn(here)).toEqual({ [ITEM]: 1, oran_berry: 2 });
    });
});
