import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { DatabaseService } from '../database/database.service';
import { SaveService } from '../save/save.service';
import { SceneService } from '../scene/scene.service';
import { LAST_USER_HINT_KEY, PmdAuthService } from '../auth/pmd-auth.service';
import { startPmdAuth } from '../auth/pmd-auth.providers';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { SAVE_SYNC } from '../../../shared/config/balance.config';
import { Scenes } from '../../../shared/enums/scenes';
import { provideFakeAuthSession } from '../../../../testing/fake-auth-session';
import { provideFakePmdSave, type SaveApiRequest } from '../../../../testing/fake-pmd-save';
import type { PmdApiAnswer } from '../../../../testing/pmd-api-testing';
import { FakeCollection, FakeDatabaseService } from './restore-db.testing';
import { clearLastSynced, readLastSynced, writeLastSynced } from './last-synced';
import { writeSaveOwner } from './save-owner';
import { RUN_IN_PLAY } from './run-in-play';
import { SyncService } from './sync.service';

/**
 * An old device never silently overwrites a newer cloud save (player report,
 * user 2321, 2026-12-21). A desktop last synced days before pushed its save
 * over the one the player's tablet had stored since: 177 Pokémon became 121,
 * and nobody was asked. The player had fished on the desktop for a minute
 * before its reconcile got through, which made the old save the later one by
 * the clocks, and the clocks were all that was asked.
 *
 * The rule pinned here: a push replaces only the snapshot this device last
 * agreed with. Anything else in the cloud is another device's, and it is put
 * to the player, on every path a push can take: the boot, the retry after a
 * pull with no answer, a page left open while another device played, and a
 * second tab.
 *
 * Over the real `SyncService` and `SaveService` (an in-memory database), on
 * a fake clock, with api-time's save routes answered by `serve`.
 */

const A = { id: 2321, email: 'a@example.com' };
const MINUTE = 60_000;
const QUIZ_AT = '2026-11-01T10:00:00.000Z';

describe('SyncService: an old device and a newer cloud save (user 2321)', () => {
    let db: FakeDatabaseService;
    let cloud: PmdSaveBlob | null;
    let puts: PmdSaveBlob[];
    let gets: number;
    /** Is the server unreachable for a GET? */
    let pullsFail: boolean;
    /** Does a PUT store the save and then lose its answer on the way back? */
    let answersLost: boolean;
    let reload: ReturnType<typeof vi.fn>;
    let scene: string;

    function serve({ method, url, body }: SaveApiRequest): PmdApiAnswer {
        if (!url.includes('/pmd/save')) return { status: 200, body: {} };
        if (method === 'GET') {
            gets++;
            return pullsFail ? { status: 503, body: {} } : { status: 200, body: { blob: cloud } };
        }
        if (method !== 'PUT') return { status: 200, body: {} };
        cloud = structuredClone(body as PmdSaveBlob);
        puts.push(cloud);
        return answersLost ? { status: 503, body: {} } : { status: 200, body: { savedAt: cloud.savedAt } };
    }

    function configure(): void {
        TestBed.configureTestingModule({
            providers: [
                provideRouter([]),
                ...provideFakeAuthSession({ user: A, refreshStatus: 401 }),
                ...provideFakePmdSave(serve),
                { provide: PAGE_RELOAD, useValue: reload },
                { provide: DatabaseService, useValue: db },
                { provide: RUN_IN_PLAY, useValue: { inPlay: () => false } },
                { provide: SceneService, useValue: { getCurrentScene: () => ({ scene: { key: scene } }) } },
            ],
        });
    }

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: Date.parse('2026-12-15T12:00:00.000Z') });
        localStorage.clear();
        sessionStorage.clear();
        cloud = null;
        puts = [];
        gets = 0;
        pullsFail = false;
        answersLost = false;
        reload = vi.fn();
        scene = Scenes.Title;
        db = new FakeDatabaseService();
        db.extras['pmdTownRecords'] = new FakeCollection('id');
        configure();
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
        localStorage.clear();
        sessionStorage.clear();
    });

    const save = () => TestBed.inject(SaveService);

    /** Start the page's session and let its reconcile finish. */
    async function start(): Promise<SyncService> {
        localStorage.setItem(LAST_USER_HINT_KEY, JSON.stringify({ id: A.id }));
        TestBed.inject(PmdAuthService);
        TestBed.runInInjectionContext(startPmdAuth);
        const sync = TestBed.inject(SyncService);
        await sync.settled();
        return sync;
    }

    /** This device's first boot: a game of A's with real progress, pushed as S1. */
    async function firstBoot(): Promise<SyncService> {
        await save().updateProfile({ teamName: 'Team Old', quizCompletedAt: QUIZ_AT, money: 1_000 });
        writeSaveOwner(A.id);
        const sync = await start();
        expect(puts, 'S1').toHaveLength(1);
        return sync;
    }

    /** The same device, opened again: same database and storage, a new page. */
    function closePage(): void {
        TestBed.resetTestingModule();
        configure();
    }

    /** Another device takes the cloud save, plays on and pushes it. */
    function otherDevicePushes(money = 9_000): string {
        const savedAt = new Date().toISOString();
        const from = cloud!;
        cloud = structuredClone({ ...from, savedAt, profile: { ...from.profile, teamName: 'Team New', money, updatedAt: savedAt } });
        return savedAt;
    }

    it('the report: fished on the stale desktop before its reconcile, then the pull came back', async () => {
        // The desktop's last sync, then the tablet plays on and stores its save.
        await firstBoot();
        closePage();
        vi.setSystemTime(Date.parse('2026-12-18T01:06:00.000Z'));
        const tabletSavedAt = otherDevicePushes();
        const tablet = cloud!;
        tablet.roster = Array.from({ length: 177 }, (_, i) => ({
            id: `tablet-${i}`, species: 'Bulbasaur', dexNo: 1, level: 20, xp: 0, moves: ['Tackle'],
            partySlot: -1, isBossRecruit: false, recruitedAt: tabletSavedAt,
        }));

        // Days later on the desktop: four Pokémon from the pond, before the
        // server has answered this session.
        vi.setSystemTime(Date.parse('2026-12-21T22:54:13.000Z'));
        for (let i = 0; i < 4; i++) {
            await save().addToRoster('Magikarp', 5);
            await vi.advanceTimersByTimeAsync(10_000);
        }
        await save().earnMoney(50);
        expect((await save().getProfile()).updatedAt > tabletSavedAt, 'newer by the clocks').toBe(true);
        expect(readLastSynced()?.savedAt).not.toBe(tabletSavedAt);

        vi.setSystemTime(Date.parse('2026-12-21T22:56:22.000Z'));
        const sync = await start();

        expect(puts, 'the desktop pushed nothing').toHaveLength(1);
        expect(cloud?.roster).toHaveLength(177);
        expect(sync.conflict()?.server.roster).toHaveLength(177);
        expect(sync.conflict()?.local.roster).toHaveLength(4);
        expect(sync.conflict()?.unsentOnDevice, 'the four are named as unsent').toBe(true);
        // No checkpoint gets past the open question either.
        expect(await sync.pushSnapshot()).toBe(false);
        expect(puts).toHaveLength(1);
    });

    it('boots with a local write later than the other device\'s push: asked, never pushed', async () => {
        await firstBoot();
        closePage();
        await vi.advanceTimersByTimeAsync(60 * MINUTE);
        otherDevicePushes();
        await vi.advanceTimersByTimeAsync(60 * MINUTE);
        // Whatever wrote it, the old save's profile is now the later stamp.
        await save().updateProfile({ money: 1_001 });

        const sync = await start();

        expect(puts, 'nothing went over the newer cloud save').toHaveLength(1);
        expect(cloud?.profile.money).toBe(9_000);
        expect(sync.conflict()?.server.profile.teamName).toBe('Team New');
        expect(sync.conflict()?.local.profile.teamName).toBe('Team Old');
    });

    it('a device that never synced, both saves with real progress, is asked whatever the clocks say', async () => {
        await firstBoot();
        closePage();
        otherDevicePushes();
        clearLastSynced();
        await vi.advanceTimersByTimeAsync(60 * MINUTE);
        await save().updateProfile({ money: 1_001 });

        const sync = await start();

        expect(puts).toHaveLength(1);
        expect(sync.conflict()).not.toBeNull();
    });

    it('a device whose last sync is the server\'s save pushes what it played since, unasked', async () => {
        await firstBoot();
        closePage();
        await vi.advanceTimersByTimeAsync(60 * MINUTE);
        await save().updateProfile({ money: 1_500 });

        const sync = await start();

        expect(sync.conflict()).toBeNull();
        expect(puts).toHaveLength(2);
        expect(cloud?.profile.money).toBe(1_500);
    });

    it('the retry after a pull with no answer asks too', async () => {
        await firstBoot();
        closePage();
        await vi.advanceTimersByTimeAsync(60 * MINUTE);
        otherDevicePushes();
        await vi.advanceTimersByTimeAsync(60 * MINUTE);
        await save().updateProfile({ money: 1_001 });
        pullsFail = true;
        const sync = await start();
        expect(await sync.pushSnapshot()).toBe(false);
        expect(puts).toHaveLength(1);

        pullsFail = false;
        await vi.advanceTimersByTimeAsync(SAVE_SYNC.checkpointWindowMs);
        await vi.waitFor(() => expect(sync.conflict()).not.toBeNull());
        expect(puts).toHaveLength(1);
        expect(cloud?.profile.money).toBe(9_000);
    });

    describe('a page left open while another device plays', () => {
        it('looks at the server again before its next push, and asks', async () => {
            const sync = await firstBoot();
            await vi.advanceTimersByTimeAsync(20 * MINUTE);
            otherDevicePushes();
            await vi.advanceTimersByTimeAsync(20 * MINUTE);

            await save().updateProfile({ money: 1_001 });
            expect(await sync.pushSnapshot()).toBe(false);

            expect(puts).toHaveLength(1);
            expect(sync.conflict()?.server.profile.money).toBe(9_000);
        });

        it('sends nothing while the server does not answer that look', async () => {
            const sync = await firstBoot();
            await vi.advanceTimersByTimeAsync(20 * MINUTE);
            await save().updateProfile({ money: 1_001 });
            pullsFail = true;
            expect(await sync.pushSnapshot()).toBe(false);
            expect(puts).toHaveLength(1);

            pullsFail = false;
            await vi.advanceTimersByTimeAsync(SAVE_SYNC.checkpointWindowMs);
            await vi.waitFor(() => expect(puts).toHaveLength(2));
            expect(sync.conflict()).toBeNull();
        });

        it('a push right after the last agreement costs no second pull', async () => {
            const sync = await firstBoot();
            const before = gets;
            await vi.advanceTimersByTimeAsync(SAVE_SYNC.agreementMs);
            await save().updateProfile({ money: 1_200 });
            expect(await sync.pushSnapshot()).toBe(true);
            expect(gets).toBe(before);
        });

        it('a checkpoint with nothing new to send leaves nothing pending', async () => {
            const sync = await firstBoot();
            await vi.advanceTimersByTimeAsync(20 * MINUTE);
            sync.markDirty();
            await vi.advanceTimersByTimeAsync(0);
            await vi.waitFor(() => expect(sync.pendingLocalChanges()).toBe(false));
            expect(puts).toHaveLength(1);
        });

        it('"Use the cloud save" in the square reloads the page into it', async () => {
            const sync = await firstBoot();
            scene = Scenes.HubWorld;
            await vi.advanceTimersByTimeAsync(20 * MINUTE);
            otherDevicePushes();
            await save().updateProfile({ money: 1_001 });
            await sync.pushSnapshot();

            await sync.keepServerSave();

            expect((await save().getProfile()).money).toBe(9_000);
            expect(reload).toHaveBeenCalledTimes(1);
            expect(await sync.pushSnapshot(), 'nothing the old scene writes goes up').toBe(false);
        });
    });

    it('another tab of this device that pushed is this device: no question', async () => {
        const sync = await firstBoot();
        await vi.advanceTimersByTimeAsync(20 * MINUTE);
        // The other tab shares the database and the stamp.
        await save().updateProfile({ money: 1_300 });
        cloud = { ...(await sync.buildSaveBlob()) };
        writeLastSynced({ savedAt: cloud.savedAt, contentHash: null, userId: A.id });
        await vi.advanceTimersByTimeAsync(20 * MINUTE);

        await save().updateProfile({ money: 1_400 });
        expect(await sync.pushSnapshot()).toBe(true);
        expect(sync.conflict()).toBeNull();
        expect(cloud?.profile.money).toBe(1_400);
    });

    describe('a push that landed and whose answer never came back', () => {
        it('is this device\'s own save on the next boot: nothing is asked', async () => {
            const sync = await firstBoot();
            const s1 = readLastSynced()?.savedAt;
            await vi.advanceTimersByTimeAsync(10_000);
            await save().updateProfile({ money: 2_000 });
            answersLost = true;
            await sync.pushSnapshot();
            expect(puts).toHaveLength(2);
            expect(readLastSynced()?.savedAt, 'never agreed on').toBe(s1);

            answersLost = false;
            closePage();
            await vi.advanceTimersByTimeAsync(60 * MINUTE);
            await save().updateProfile({ money: 2_100 });
            const again = await start();

            expect(again.conflict()).toBeNull();
            expect(cloud?.profile.money).toBe(2_100);
        });

        it('…but another device\'s push after it is still asked about', async () => {
            const sync = await firstBoot();
            await vi.advanceTimersByTimeAsync(10_000);
            await save().updateProfile({ money: 2_000 });
            answersLost = true;
            await sync.pushSnapshot();
            answersLost = false;
            closePage();
            await vi.advanceTimersByTimeAsync(60 * MINUTE);
            otherDevicePushes();
            await vi.advanceTimersByTimeAsync(60 * MINUTE);
            await save().updateProfile({ money: 2_100 });
            const again = await start();

            expect(again.conflict()).not.toBeNull();
            expect(cloud?.profile.money).toBe(9_000);
        });

        describe('with a run in it, and then "Use the cloud save" after another device\'s push', () => {
            const RUN = { dungeonId: 'sky-tower', runSeed: 7, floorNumber: 3, belly: 80, status: 'active' as const, rescueJobId: null };
            const BAG = { oran_berry: 3, apple_red: 2 };
            /** Every copy there is here: the bag, storage and the parked runs. */
            async function items(): Promise<Record<string, number>> {
                const all: Record<string, number> = {};
                const count = (itemId: string, qty: number) => (all[itemId] = (all[itemId] ?? 0) + qty);
                for (const { itemId, qty } of [...(await save().getBag()), ...(await save().getStorage())]) count(itemId, qty);
                for (const run of await db.listRunStates()) for (const { itemKey, count: qty } of run.inventory) count(itemKey, qty);
                return all;
            }
            const park = () => db.saveRunState({ ...RUN, inventory: Object.entries(BAG).map(([itemKey, count]) => ({ itemKey, count })) });

            /** The push lands with no answer, `meanwhile` happens in the cloud, and the player takes the cloud save. */
            async function useTheCloudSave(sync: SyncService, meanwhile: () => void): Promise<void> {
                answersLost = true;
                await sync.pushSnapshot();
                expect(cloud?.suspendedRuns).toHaveLength(1);
                answersLost = false;
                closePage();
                await vi.advanceTimersByTimeAsync(60 * MINUTE);
                otherDevicePushes();
                meanwhile();
                const again = await start();
                expect(again.conflict()).not.toBeNull();
                await again.keepServerSave();
            }

            it('a finished run\'s bag that could not all be put away is there once', async () => {
                const sync = await firstBoot();
                await vi.advanceTimersByTimeAsync(10_000);
                await park();
                // The first item lands, and the second cannot be written
                const bag = db.store['pmdBag'];
                const insert = bag.insert.bind(bag);
                let full = true;
                bag.insert = doc => (full && doc['itemId'] === 'apple_red' ? Promise.reject(new Error('not written')) : insert(doc));
                const bagHome = Object.entries(BAG).map(([itemId, qty]) => ({ itemId, qty }));
                await expect(save().settleRunBag({ ...RUN }, bagHome, { to: 'bag', round: 1 })).rejects.toThrow('not written');

                await useTheCloudSave(sync, () => undefined);
                full = false;
                await save().finishBagReturns();
                expect(await db.listRunStates()).toEqual([]);
                expect(await items()).toEqual(BAG);
            });

            it('a run parked here and untouched there is still parked, once', async () => {
                const sync = await firstBoot();
                await vi.advanceTimersByTimeAsync(10_000);
                await park();
                await useTheCloudSave(sync, () => undefined);
                expect(await db.listRunStates()).toHaveLength(1);
                expect(await items()).toEqual(BAG);
            });

            /**
             * KNOWN GAP (doc 09, "What a cloud save does not know of items on
             * their way home"): the cloud copy has the bag at home and nothing
             * in it names the run. It reads the same as a cloud copy that never
             * heard of the run, whose bag would then be lost, so it stays.
             */
            it.fails('a run played to its end on the other device is not here a second time', async () => {
                const sync = await firstBoot();
                await vi.advanceTimersByTimeAsync(10_000);
                await park();
                await useTheCloudSave(sync, () => {
                    cloud = { ...cloud!, suspendedRuns: [], bag: Object.entries(BAG).map(([itemId, qty]) => ({ itemId, qty })) };
                });
                expect(await items()).toEqual(BAG);
            });
        });
    });

    /**
     * The other thing that made an old save look new, found beside the
     * report (which was real play): the square stamps a save with its
     * once-per-save repairs, and it is entered before any reconcile when the
     * session is signed out or expired, or the server is slow. Those are not
     * play, so they leave the save's date alone, and the question dates it by
     * when it was played.
     */
    it('the square\'s once-per-save repairs do not redate the save', async () => {
        await firstBoot();
        closePage();
        await save().addToRoster('Bulbasaur', 5);
        const played = (await save().getProfile()).updatedAt;
        await vi.advanceTimersByTimeAsync(60 * MINUTE);
        otherDevicePushes();
        await vi.advanceTimersByTimeAsync(60 * MINUTE);

        await save().ensureCampLedger();
        await save().pruneFreedPokemonRecords();
        const profile = await save().getProfile();
        expect(Object.keys(profile.storyFlags).length, 'they did write').toBeGreaterThan(0);
        expect(profile.updatedAt).toBe(played);
    });
});
