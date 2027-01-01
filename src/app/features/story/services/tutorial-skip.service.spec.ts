import { firstValueFrom, from, Subject } from 'rxjs';
import Phaser from 'phaser';
import { TutorialSkipControlsService, TutorialSkipTerminal } from './tutorial-skip-controls.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { addRxPlugin, createRxDatabase, randomToken, type RxDatabase } from 'rxdb';
import { RxDBMigrationSchemaPlugin } from 'rxdb/plugins/migration-schema';
import { getRxStorageMemory } from 'rxdb/plugins/storage-memory';
import { validatedSaveStorage } from '../../../core/services/database/save-validation';
import { DatabaseService, saveCollections, tutorialSkipCompletedFlag, tutorialSkipGrantId, TUTORIAL_SKIP_ACTIVITY, type TutorialSkipSettlement } from '../../../core/services/database/database.service';
import { HomeDeedsService } from '../../home/services/home-deeds.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { SaveService } from '../../../core/services/save/save.service';
import { RosterIdentityService } from '../../../core/services/save/roster-identity.service';
import { PendingGrantStore } from '../../../core/services/grant/pending-grant.store';
import { ItemGrantService } from '../../../core/services/grant/item-grant.service';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { TutorialSkipService } from './tutorial-skip.service';
import { TUTORIAL_REWARD } from '../config/tutorial.config';
import { PmdSaveBlobSchema } from '@singularity/pmd-contracts';

addRxPlugin(RxDBMigrationSchemaPlugin);
let opened: RxDatabase | undefined;
const storage = validatedSaveStorage(getRxStorageMemory());
const logger = { info: () => {} };
const manifest = (patch: Partial<TutorialSkipSettlement> = {}): TutorialSkipSettlement => ({
    id: crypto.randomUUID(), runInstanceId: crypto.randomUUID(), money: 7,
    goods: [{ itemId: 'oran_berry', qty: 3, stickyQty: 1 }],
    members: [{ id: 'hero', level: 6, xp: 250, moves: ['tackle', 'growl'], pp: [17, 20], moveLinks: [true] }], ...patch,
});
function deferred() { let resolve!: () => void; const promise = new Promise<void>(r => { resolve = r; }); return { promise, resolve }; }
async function harness() {
    const name = `skip_core_${randomToken(10)}`;
    const auth = { accountVersion: 0, isSignedIn: signal(false) };
    const dialog = { open: vi.fn() };
    async function boot() {
        opened = await createRxDatabase({ name, storage, multiInstance: false });
        await opened.addCollections(saveCollections(logger));
        const db = Object.assign(Object.create(DatabaseService.prototype), {
            database: opened, ready: Promise.resolve(), saveEpoch: signal(0), saveOperations: Promise.resolve(),
        }) as DatabaseService;
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [
            { provide: DatabaseService, useValue: db }, { provide: PmdAuthService, useValue: auth },
            { provide: DialogService, useValue: dialog },
            { provide: SyncService, useValue: { markDirty: vi.fn() } },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
        ] });
        return { db, save: TestBed.inject(SaveService), core: TestBed.inject(TutorialSkipService),
            store: TestBed.inject(PendingGrantStore), grants: TestBed.inject(ItemGrantService), auth, dialog,
            collections: await db.collections() };
    }
    const first = await boot();
    const story = { v: 3, beats: { 'spine.unrelated': true }, choices: { 'spine.existing': 'keep' }, witnessed: {} };
    await first.save.updateProfile({ money: 100, rankPoints: 0, heroRosterId: 'hero', partnerRosterId: 'partner',
        story, storyFlags: { existing: true } });
    for (const [id, species, dexNo, partySlot] of [['hero', 'Pikachu', 25, 0], ['partner', 'Charmander', 4, 1]] as const) {
        await first.collections.pmdRoster.insert({ id, species, dexNo, partySlot, level: 5, xp: 125, moves: ['tackle'], isBossRecruit: false, recruitedAt: '2026-10-15T00:00:00Z' });
    }
    return { ...first, reload: async () => { await opened!.close(); return boot(); } };
}
afterEach(async () => { if (opened && !opened.closed) await opened.remove(); opened = undefined; });

// Real RxDB and save queues: 5 s is too tight on a loaded CI runner (bump in build-sites run 50201270791).
describe('local tutorial skip recovery, actual RxDB and owned save queues', { timeout: 30_000 }, () => {
    it('preserves earned progress and owned goods, all story maps and purchased home without quest rewards', async () => {
        const h = await harness();
        await h.save.updateHome({ tier: 4, terrain: 'safari' });
        const value = manifest();
        expect(await h.core.begin(value)).toBe(true);
        // The stuck copy is credited by its own receipt, then freed: a skip
        // leaves the dungeon, and leaving frees every stuck item (doc 30 §1.4).
        expect(await h.save.getBag()).toEqual([{ itemId: 'oran_berry', qty: 3, stickyQty: 0 }]);
        const profile = await h.save.getProfile();
        expect(profile.money).toBe(107); expect(profile.rankPoints).toBe(0);
        expect(profile.story).toMatchObject({ v: 3 });
        expect(profile.story?.beats).toMatchObject({ 'spine.unrelated': true, 'spine.act1.awakening': true, 'spine.act1.tutorial': true, 'spine.square.plot': true });
        expect(profile.story?.choices).toEqual({ 'spine.existing': 'keep' });
        expect(profile.storyFlags).toMatchObject({ existing: true, 'act1-awakening': true, 'act1-tutorial': true, 'square-plot': true,
            'tutorial-skipped': true, 'tutorial-skip-home-pending': true, [tutorialSkipCompletedFlag(value.id)]: true });
        expect(profile.storyFlags['tutorial-reward-paid']).toBeUndefined();
        expect(profile.storyFlags['tutorial-child-found']).toBeUndefined();
        expect(profile.story?.beats['spine.home.arrival']).toBeUndefined();
        expect((await h.save.getHome()).tier).toBe(4);
        expect((await h.save.getRoster()).find(row => row.id === 'hero')).toMatchObject(value.members[0]);
        expect(await h.db.getTutorialSkipSettlement()).toBeNull();
        expect(await h.core.begin(value)).toBe(false);
        expect((await h.save.getProfile()).money).toBe(107);
    });

    it.each([1, 2, 3, 4, 5, 6, 7, 8])('recovers after actual committed step %s and a database reopen without repeated money/sticky/loose credits', async interrupted => {
        const h = await harness(), value = manifest();
        await h.db.withSaveMutation(h.db.saveGeneration, () => true, () => h.db.beginTutorialSkipSettlement(value));
        const actual = h.db.withSaveMutation.bind(h.db); let steps = 0;
        vi.spyOn(h.db, 'withSaveMutation').mockImplementation((generation, active, write) => actual(generation, active, async owned => {
            const result = await write(owned); if (++steps === interrupted) h.auth.accountVersion++; return result;
        }));
        expect(await h.core.recoverPending()).toBe(false);
        const next = await h.reload();
        expect(await next.core.recoverPending()).toBe(true);
        expect((await next.save.getProfile()).money).toBe(107);
        expect(await next.save.getBag()).toEqual([{ itemId: 'oran_berry', qty: 3, stickyQty: 0 }]);
        expect((await next.save.getRoster()).find(row => row.id === 'hero')).toMatchObject(value.members[0]);
    });

    it('does not restore spent goods when a raw receipt survives zero, normalization and reload', async () => {
        const h = await harness(), value = manifest({ goods: [{ itemId: 'oran_berry', qty: 2, stickyQty: 0 }] });
        await h.db.beginTutorialSkipSettlement(value);
        expect(await h.save.settleTutorialSkipGoods(value, h.db.saveGeneration, () => true)).toBe(true);
        expect(await h.save.removeFromBag('oran_berry', 2)).toBe(true);
        expect(await h.save.getBag()).toEqual([]);
        expect((await h.collections.pmdBag.findOne('oran_berry').exec())?.tutorialSkipReceipts?.[`${value.id}:loose`]).toBe(true);
        const next = await h.reload();
        expect(await next.core.recoverPending()).toBe(true);
        expect(await next.save.getBag()).toEqual([]);
        expect((await next.save.getProfile()).money).toBe(107);
    });

    it('retains all sticky and loose ownership through setBag then recovery without recredit', async () => {
        const h = await harness(), value = manifest(); await h.db.beginTutorialSkipSettlement(value);
        expect(await h.save.settleTutorialSkipGoods(value, h.db.saveGeneration, () => true)).toBe(true);
        await h.save.setBag([]);
        expect((await h.collections.pmdBag.findOne('oran_berry').exec())?.tutorialSkipReceipts?.[`${value.id}:sticky`]).toBe(true);
        expect(await h.core.recoverPending()).toBe(true); expect(await h.save.getBag()).toEqual([]);
    });

    it.each(['import', 'reset'] as const)('waits for an admitted credit then invalidates intent and only skip grants on %s', async replacement => {
        const h = await harness(), value = manifest({ members: [], goods: [{ itemId: 'oran_berry', qty: 1, stickyQty: 0, destination: 'owed' }] });
        await h.db.beginTutorialSkipSettlement(value);
        await h.store.enqueueOwned({ id: tutorialSkipGrantId(value.id, 'oran_berry'), itemId: 'oran_berry', qty: 1 }, () => true);
        await h.store.enqueue({ id: 'unrelated', itemId: 'reviver_seed' });
        const gate = deferred(), entered = deferred();
        let incomingSawRetiredIntent = false;
        const actual = h.collections.pmdBag.insert.bind(h.collections.pmdBag);
        vi.spyOn(h.collections.pmdBag, 'insert').mockImplementation(async row => {
            if ('itemId' in row && row.itemId === 'reviver_seed') {
                expect(await h.db.getTutorialSkipSettlement()).toBeNull();
                expect(await h.store.get(tutorialSkipGrantId(value.id, 'oran_berry'))).toBeNull();
                incomingSawRetiredIntent = true;
            }
            const result = await actual(row); entered.resolve(); await gate.promise; return result;
        });
        const credit = h.save.addToBag('oran_berry', 2); await entered.promise;
        const incoming = PmdSaveBlobSchema.parse({ schemaVersion: 2, savedAt: '2026-10-15T00:00:00Z', profile: { id: 'main', updatedAt: '2026-10-15T00:00:00Z', teamName: 'New', money: 800, rankPoints: 0, storyFlags: {} },
            roster: [], bag: [{ itemId: 'reviver_seed', qty: 4 }], storage: [], missions: [], progress: { id: 'main', updatedAt: '2026-10-15T00:00:00Z', highestUnlockedIndex: 1, clearedIds: [] } });
        // A restore of the account's own save: another save's would take every row with it
        const replacing = replacement === 'import' ? h.save.importBlob(incoming, { grants: 'device' }) : h.save.resetSave();
        gate.resolve(); await credit; await replacing;
        expect(await h.db.getTutorialSkipSettlement()).toBeNull();
        expect(await h.store.get(tutorialSkipGrantId(value.id, 'oran_berry'))).toBeNull();
        if (replacement === 'import') { expect(await h.store.get('unrelated')).not.toBeNull(); expect(incomingSawRetiredIntent).toBe(true); }
        expect(await h.save.getBag()).not.toContainEqual(expect.objectContaining({ itemId: 'oran_berry' }));
        expect((await h.save.getProfile()).money).toBe(replacement === 'import' ? 800 : 0);
    });

    it('does not invalidate intent, queued grant or goods on malformed import', async () => {
        const h = await harness(), value = manifest({ goods: [{ itemId: 'oran_berry', qty: 2, stickyQty: 0, destination: 'owed' }] });
        await h.db.beginTutorialSkipSettlement(value);
        const id = tutorialSkipGrantId(value.id, 'oran_berry'); await h.store.enqueueOwned({ id, itemId: 'oran_berry', qty: 2 }, () => true);
        await expect(h.save.importBlob({} as never)).rejects.toThrow();
        expect(await h.db.getTutorialSkipSettlement()).toEqual(value); expect(await h.store.get(id)).not.toBeNull();
        expect((await h.save.getProfile()).money).toBe(100);
    });

    it('refuses stale account work held inside manifest preparation and permits a fresh account recovery', async () => {
        const h = await harness(), value = manifest(), gate = deferred(), entered = deferred();
        const read = h.save.getProfile.bind(h.save); let once = true;
        vi.spyOn(h.save, 'getProfile').mockImplementation(async () => { const profile = await read(); if (once) { once = false; entered.resolve(); await gate.promise; } return profile; });
        const begin = h.core.begin(value); await entered.promise; h.auth.accountVersion++; gate.resolve();
        expect(await begin).toBe(false); expect(await h.db.getTutorialSkipSettlement()).toBeNull();
        expect((await h.save.getProfile()).money).toBe(100); expect(await h.save.getBag()).toEqual([]);
    });

    it('excludes pending recovery from resume/SOS queries and ordinary clear/save cannot delete it', async () => {
        const h = await harness(), value = manifest(); await h.db.beginTutorialSkipSettlement(value);
        await h.db.saveRunState({ dungeonId: 'tiny-woods', runSeed: 1, floorNumber: 1, belly: 10, inventory: [], status: 'active' });
        expect((await h.db.listRunStates()).map(row => row.dungeonId)).toEqual(['tiny-woods']);
        await h.db.clearRunState(); expect(await h.db.getTutorialSkipSettlement()).toEqual(value);
        expect(await h.db.getRunState()).toBeNull();
        await expect(h.db.saveRunState({ dungeonId: 'tutorial-skip', runSeed: 1, floorNumber: 1, belly: 10, inventory: [], status: 'active' })).rejects.toThrow('Reserved');
    });

    it('protects pending overflow from direct grant, drain and decline, and refuses orphan reserved IDs', async () => {
        const h = await harness(), value = manifest({ goods: [{ itemId: 'oran_berry', qty: 2, stickyQty: 0, destination: 'owed' }] });
        await h.db.beginTutorialSkipSettlement(value); const id = tutorialSkipGrantId(value.id, 'oran_berry');
        expect(await h.store.enqueue({ id, itemId: 'oran_berry', qty: 2 })).toBe('queued');
        expect(await h.grants.grant({ id, itemId: 'oran_berry', qty: 2 })).toBe('pending');
        expect(await h.grants.drain({ interactive: true })).toEqual([]);
        expect(await h.store.settle(id, 'declined')).toBe(false); expect(await h.save.getBag()).toEqual([]);
        expect(await h.store.enqueue({ id: tutorialSkipGrantId(crypto.randomUUID(), 'joy_seed'), itemId: 'joy_seed' })).toBe('settled');
    });

    it('recovers overflow after actual placement-before-settle crash, spend to zero and >64 tombstones without duplicate goods', async () => {
        const h = await harness(), value = manifest({ goods: [{ itemId: 'oran_berry', qty: 2, stickyQty: 0, destination: 'owed' }], members: [] });
        await h.db.beginTutorialSkipSettlement(value); const id = tutorialSkipGrantId(value.id, 'oran_berry');
        await h.store.enqueueOwned({ id, itemId: 'oran_berry', qty: 2 }, () => true);
        expect(await h.core.recoverPending()).toBe(true);
        const settle = vi.spyOn(h.store, 'settle').mockRejectedValueOnce(new Error('tab died before grant settle'));
        await expect(h.save.deliverTutorialSkipGrant(id, h.db.saveGeneration, () => true)).rejects.toThrow('tab died');
        expect(await h.save.removeFromBag('oran_berry', 2)).toBe(true);
        expect((await h.collections.pmdBag.findOne('oran_berry').exec())?.tutorialSkipReceipts?.[id]).toBe(true);
        settle.mockRestore(); const next = await h.reload();
        expect(await next.grants.grant({ id, itemId: 'oran_berry', qty: 2 })).toBe('bag');
        expect(await next.save.getBag()).toEqual([]);
        for (let n = 0; n < 70; n++) { await next.store.enqueue({ id: `later:${n}`, itemId: 'joy_seed' }); await next.store.settle(`later:${n}`, 'declined'); }
        expect(await next.store.get(id)).toBeNull();
        expect(await next.store.enqueue({ id, itemId: 'oran_berry', qty: 2 })).toBe('settled');
        expect(await next.grants.grant({ id, itemId: 'oran_berry', qty: 2 })).toBe('already-granted');
        expect(await next.save.getBag()).toEqual([]);
    });

    it('uses distinct UUIDs for separate same-seed instances and rejects changed admission under a reused UUID', async () => {
        const h = await harness(), one = manifest(); await h.db.beginTutorialSkipSettlement(one);
        expect(await h.db.beginTutorialSkipSettlement({ ...one, money: 999 })).toBe(false);
        expect(await h.core.recoverPending()).toBe(true);
        expect(await h.core.begin({ ...one, id: crypto.randomUUID() })).toBe(false);
        const two = manifest({ members: [], goods: [] }); expect(two.id).not.toBe(one.id);
        expect(await h.core.begin(two)).toBe(true); expect((await h.save.getProfile()).money).toBe(114);
    });
    it('pins a real full-bag return to storage and keeps both receipt maps after complete withdrawal and recovery', async () => {
        const h = await harness(), value = manifest({ members: [], goods: [{ itemId: 'oran_berry', qty: 2, stickyQty: 0 }] });
        await h.save.setBag(Array.from({ length: await h.save.getBagCap() }, (_, i) => ({ itemId: `filler_${i}`, qty: 1 })));
        await h.db.beginTutorialSkipSettlement(value);
        expect(await h.save.settleTutorialSkipGoods(value, h.db.saveGeneration, () => true)).toBe(true);
        expect((await h.db.getTutorialSkipSettlement())?.goods[0].destination).toBe('storage');
        const row = await h.collections.pmdStorage.findOne('oran_berry').exec();
        await row!.incrementalPatch({ collapseReceipts: { 'another-frozen-run': true } });
        await h.save.removeFromBag('filler_0');
        expect(await h.save.withdrawFromStorage('oran_berry', 2)).toBe(true);
        await h.save.normalizeStorageOverflow();
        const empty = await h.collections.pmdStorage.findOne('oran_berry').exec();
        expect(empty?.qty).toBe(0); expect(empty?.collapseReceipts?.['another-frozen-run']).toBe(true);
        expect(empty?.tutorialSkipReceipts?.[`${value.id}:loose`]).toBe(true);
        await h.save.removeFromBag('oran_berry', 2);
        const next = await h.reload(); expect(await next.core.recoverPending()).toBe(true);
        expect((await next.save.getStorage()).find(r => r.itemId === 'oran_berry')).toBeUndefined();
        expect((await next.save.getBag()).find(r => r.itemId === 'oran_berry')).toBeUndefined();
        expect((await next.collections.pmdStorage.findOne('oran_berry').exec())?.collapseReceipts?.['another-frozen-run']).toBe(true);
    });

    it('queues actual full-bag/full-storage loose overflow and no quest items, then delivers once space opens', async () => {
        const h = await harness(), value = manifest({ members: [], goods: [{ itemId: 'oran_berry', qty: 2, stickyQty: 0 }] });
        await h.save.setBag(Array.from({ length: await h.save.getBagCap() }, (_, i) => ({ itemId: `filler_${i}`, qty: 1 })));
        await h.save.bankToStorage('power_band', (await h.save.getStorageCaps()).kangaskhan); // one space each: Power Bands do not stack
        expect(await h.core.begin(value)).toBe(true);
        expect((await h.store.queued()).map(row => [row.id, row.itemId, row.qty])).toEqual([[tutorialSkipGrantId(value.id, 'oran_berry'), 'oran_berry', 2]]);
        await h.save.removeFromBag('filler_0');
        expect(await h.grants.drain()).toEqual([{ id: tutorialSkipGrantId(value.id, 'oran_berry'), itemId: 'oran_berry', qty: 2, destination: 'bag' }]);
        expect((await h.save.getBag()).find(row => row.itemId === 'oran_berry')?.qty).toBe(2);
        expect(await h.grants.drain()).toEqual([]);
    });

    it('cannot resume an old recovery into a validated incoming save after its queued profile read', async () => {
        const h = await harness(), value = manifest(), gate = deferred(), entered = deferred();
        await h.db.beginTutorialSkipSettlement(value);
        const read = h.save.mutateProfile.bind(h.save); let once = true;
        vi.spyOn(h.save, 'mutateProfile').mockImplementation(async mutate => {
            if (once) { once = false; entered.resolve(); await gate.promise; }
            return read(mutate);
        });
        const recovery = h.core.recoverPending(); await entered.promise;
        const incoming = PmdSaveBlobSchema.parse({ schemaVersion: 2, savedAt: '2026-10-15T00:00:00Z',
            profile: { id: 'main', updatedAt: '2026-10-15T00:00:00Z', teamName: 'Incoming', money: 800, rankPoints: 0, storyFlags: {} }, roster: [], bag: [], storage: [], missions: [],
            progress: { id: 'main', updatedAt: '2026-10-15T00:00:00Z', highestUnlockedIndex: 1, clearedIds: [] } });
        const replacement = h.save.importBlob(incoming); gate.resolve();
        // The old pass writes nothing into the incoming save; it re-reads it,
        // finds nothing pending there, and lets Play through.
        expect(await recovery).toBe(true); await replacement;
        expect((await h.save.getProfile()).money).toBe(800);
        expect((await h.save.getProfile()).storyFlags).toEqual({}); expect(await h.save.getBag()).toEqual([]);
        expect(await h.db.getTutorialSkipSettlement()).toBeNull();
    });

    it('a stale direct overflow request cannot write after account replacement while a fresh request can proceed', async () => {
        const h = await harness(), value = manifest({ members: [], goods: [{ itemId: 'oran_berry', qty: 2, stickyQty: 0, destination: 'owed' }] });
        await h.db.beginTutorialSkipSettlement(value); const id = tutorialSkipGrantId(value.id, 'oran_berry');
        await h.store.enqueueOwned({ id, itemId: 'oran_berry', qty: 2 }, () => true);
        expect(await h.core.recoverPending()).toBe(true);
        const gate = deferred(), entered = deferred(), enqueue = h.store.enqueue.bind(h.store); let once = true;
        vi.spyOn(h.store, 'enqueue').mockImplementation(async request => {
            const result = await enqueue(request); if (once) { once = false; entered.resolve(); await gate.promise; } return result;
        });
        const old = h.grants.grant({ id, itemId: 'oran_berry', qty: 2 }); await entered.promise;
        h.auth.accountVersion++;
        expect(await h.grants.grant({ id, itemId: 'oran_berry', qty: 2 })).toBe('bag');
        gate.resolve(); expect(await old).toBe('pending');
        expect(await h.save.getBag()).toEqual([{ itemId: 'oran_berry', qty: 2, stickyQty: 0 }]);
    });

    it.each(['tutorial-child-found', 'tutorial-reward-paid'])('refuses admission after %s without refunding or minting rewards', async flag => {
        const h = await harness(); await h.save.setStoryFlag(flag);
        expect(await h.core.begin(manifest())).toBe(false); expect(await h.db.getTutorialSkipSettlement()).toBeNull();
        expect((await h.save.getProfile()).money).toBe(100); expect(await h.save.getBag()).toEqual([]);
    });


    it('refuses a terminal stamp before actual money and destination receipts exist', async () => {
        const h = await harness(), value = manifest(); await h.db.beginTutorialSkipSettlement(value);
        expect(await h.save.finishTutorialSkip(value, h.db.saveGeneration, () => true)).toBe(false);
        expect(await h.db.getTutorialSkipSettlement()).not.toBeNull();
        expect(await h.save.getStoryFlag(tutorialSkipCompletedFlag(value.id))).toBe(false);
        expect((await h.save.getProfile()).money).toBe(100);
    });

    it('uses the durable destination winner when independent save queues planned different sides concurrently', async () => {
        const h = await harness(), value = manifest({ members: [], goods: [{ itemId: 'oran_berry', qty: 2, stickyQty: 0 }] });
        await h.db.beginTutorialSkipSettlement(value);
        const otherDb = Object.assign(Object.create(DatabaseService.prototype), { database: opened, ready: Promise.resolve(), saveEpoch: signal(0), saveOperations: Promise.resolve() }) as DatabaseService;
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: otherDb }, { provide: PmdAuthService, useValue: h.auth }] });
        const otherSave = TestBed.inject(SaveService);
        const gate = deferred(), entered = deferred();
        vi.spyOn(h.save, 'canAddToBag').mockImplementation(async () => { entered.resolve(); await gate.promise; return false; });
        const storagePlan = h.save.settleTutorialSkipGoods(value, h.db.saveGeneration, () => true);
        await entered.promise;
        expect(await otherSave.settleTutorialSkipGoods(value, otherDb.saveGeneration, () => true)).toBe(true);
        gate.resolve(); expect(await storagePlan).toBe(true);
        expect((await h.db.getTutorialSkipSettlement())?.goods[0].destination).toBe('bag');
        expect(await h.save.getBag()).toEqual([{ itemId: 'oran_berry', qty: 2, stickyQty: 0 }]);
        expect(await h.save.getStorage()).toEqual([]); expect((await h.save.getProfile()).money).toBe(107);
    });

    it.each(['import', 'reset'] as const)('cannot recover old goods after a real crash immediately after %s changes the profile', async replacement => {
        const h = await harness(), value = manifest({ members: [], goods: [{ itemId: 'oran_berry', qty: 2, stickyQty: 0, destination: 'owed' }] });
        await h.db.beginTutorialSkipSettlement(value);
        const id = tutorialSkipGrantId(value.id, 'oran_berry');
        await h.store.enqueueOwned({ id, itemId: 'oran_berry', qty: 2 }, () => true);
        await h.store.enqueue({ id: 'other-source', itemId: 'joy_seed' });
        let retiredAtProfileBoundary = false;
        if (replacement === 'import') {
            const insert = h.collections.pmdProfile.insert.bind(h.collections.pmdProfile);
            vi.spyOn(h.collections.pmdProfile, 'insert').mockImplementation(async row => {
                const written = await insert(row);
                retiredAtProfileBoundary = (await h.db.getTutorialSkipSettlement()) === null && (await h.store.get(id)) === null;
                expect(written.money).toBe(800);
                throw new Error('crash after incoming profile committed');
            });
        } else {
            const storage = h.collections.pmdProfile.storageInstance;
            const write = storage.bulkWrite.bind(storage);
            vi.spyOn(storage, 'bulkWrite').mockImplementation(async (rows, context) => {
                const result = await write(rows, context);
                if (rows.some(row => row.document._deleted)) {
                    retiredAtProfileBoundary = (await h.db.getTutorialSkipSettlement()) === null && (await h.store.get(id)) === null;
                    throw new Error('crash after profile removal committed');
                }
                return result;
            });
        }
        const incoming = PmdSaveBlobSchema.parse({ schemaVersion: 2, savedAt: '2026-10-15T00:00:00Z',
            profile: { id: 'main', updatedAt: '2026-10-15T00:00:00Z', teamName: 'Incoming', money: 800, rankPoints: 0, storyFlags: {} }, roster: [], bag: [], storage: [], missions: [],
            progress: { id: 'main', updatedAt: '2026-10-15T00:00:00Z', highestUnlockedIndex: 1, clearedIds: [] } });
        await expect(replacement === 'import' ? h.save.importBlob(incoming, { grants: 'device' }) : h.save.resetSave()).rejects.toThrow('crash after');
        const next = await h.reload();
        expect(await next.core.recoverPending()).toBe(true);
        expect((await next.save.getProfile()).money).toBe(replacement === 'import' ? 800 : 0);
        expect(await next.db.getTutorialSkipSettlement()).toBeNull(); expect(await next.store.get(id)).toBeNull();
        expect(await next.store.get('other-source')).not.toBeNull();
        expect(await next.save.getBag()).toEqual([]); expect(await next.save.getStorage()).toEqual([]);
        expect(retiredAtProfileBoundary).toBe(true);
    });

    it('a real make-room decline held inside its ownership read cannot discard an owed grant after account retirement', async () => {
        const h = await harness(), value = manifest({ members: [], goods: [{ itemId: 'oran_berry', qty: 2, stickyQty: 0 }] });
        await h.save.setBag(Array.from({ length: await h.save.getBagCap() }, (_, i) => ({ itemId: `filler_${i}`, qty: 1 })));
        await h.save.bankToStorage('power_band', (await h.save.getStorageCaps()).kangaskhan); // one space each: Power Bands do not stack
        expect(await h.core.begin(value)).toBe(true);
        const id = tutorialSkipGrantId(value.id, 'oran_berry'), gate = deferred(), entered = deferred();
        let armed = false;
        h.dialog.open.mockImplementation(() => { armed = true; return { closed: from(Promise.resolve({ declined: [id] })) }; });
        const read = h.db.tutorialSkipGrantDeliverable.bind(h.db);
        vi.spyOn(h.db, 'tutorialSkipGrantDeliverable').mockImplementation(async key => {
            const result = await read(key);
            if (armed && key === id) { armed = false; entered.resolve(); await gate.promise; }
            return result;
        });
        const declining = h.grants['resolveHomeless'](); await entered.promise;
        h.auth.accountVersion++; gate.resolve(); await declining;
        expect((await h.store.get(id))?.status).toBe('queued');
        await h.save.removeFromBag('filler_0');
        expect(await h.grants.grant({ id, itemId: 'oran_berry', qty: 2 })).toBe('bag');
        expect((await h.save.getBag()).find(row => row.itemId === 'oran_berry')?.qty).toBe(2);
    });

    it('checks the initiating scene predicate at queued durable admission without tying admitted recovery to that scene', async () => {
        const h = await harness(), gate = deferred(), entered = deferred();
        const block = h.db.withSaveMutation(h.db.saveGeneration, () => true, async () => { entered.resolve(); await gate.promise; });
        await entered.promise; let visiting = true;
        const skipped = h.core.begin(manifest(), () => visiting);
        visiting = false; gate.resolve(); await block;
        expect(await skipped).toBe(false); expect(await h.db.getTutorialSkipSettlement()).toBeNull();
        visiting = true;
        expect(await h.core.begin(manifest(), () => visiting, () => { visiting = false; })).toBe(true);
        expect(await h.save.getStoryFlag('tutorial-skipped')).toBe(true);
    });
    it('background session rejection without an accountVersion change retires a held core recovery', async () => {
        const h = await harness(), value = manifest(), gate = deferred(), entered = deferred();
        h.auth.isSignedIn.set(true); await h.db.beginTutorialSkipSettlement(value);
        const read = h.db.getTutorialSkipSettlement.bind(h.db); let first = true;
        vi.spyOn(h.db, 'getTutorialSkipSettlement').mockImplementation(async () => {
            const pending = await read(); if (first) { first = false; entered.resolve(); await gate.promise; } return pending;
        });
        const recovering = h.core.recoverPending(); await entered.promise;
        h.auth.isSignedIn.set(false); gate.resolve(); expect(await recovering).toBe(false);
        expect((await h.save.getProfile()).money).toBe(100); expect(await h.save.getBag()).toEqual([]);
    });

    it('a fresh guest recovery does not join a retired signed-in promise at the same account epoch', async () => {
        const h = await harness(), value = manifest(), gate = deferred(), entered = deferred();
        h.auth.isSignedIn.set(true); await h.db.beginTutorialSkipSettlement(value);
        const settle = h.save.settleTutorialSkipGoods.bind(h.save); let first = true;
        vi.spyOn(h.save, 'settleTutorialSkipGoods').mockImplementation(async (...args) => {
            if (first) { first = false; entered.resolve(); await gate.promise; }
            return settle(...args);
        });
        const retired = h.core.recoverPending(); await entered.promise;
        h.auth.isSignedIn.set(false);
        const current = await h.core.recoverPending();
        expect(current).toBe(true); expect(await h.save.getStoryFlag('tutorial-skipped')).toBe(true);
        gate.resolve(); expect(await retired).toBe(false);
        expect((await h.save.getProfile()).money).toBe(107);
    });

    it('never reopens a disposed scene terminal while a real RxDB insert acknowledgement is outstanding', async () => {
        const h = await harness(), value = manifest(), gate = deferred(), entered = deferred();
        const answer = new Subject<boolean>();
        h.dialog.open.mockReturnValue({ closed: answer.asObservable(), close: () => {} });
        const controls = TestBed.inject(TutorialSkipControlsService), terminal = new TutorialSkipTerminal();
        const events = new Phaser.Events.EventEmitter(); let active = true;
        const restore = vi.fn(() => terminal.restore()), retire = vi.fn(() => terminal.commitSkip());
        controls.register({ scene: { events } as Phaser.Scene, isActive: () => active,
            eligible: () => terminal.available, admit: () => terminal.claimSkip(), capture: () => value,
            restore, retire, routeHome: async () => {} });
        const insert = h.collections.pmdRunState.insert.bind(h.collections.pmdRunState);
        vi.spyOn(h.collections.pmdRunState, 'insert').mockImplementation(async doc => {
            entered.resolve(); await gate.promise; return insert(doc);
        });
        const request = controls.request(); answer.next(true); answer.complete(); await entered.promise;
        active = false; events.emit('update');
        expect(restore).not.toHaveBeenCalled(); expect(terminal.pending).toBe(true); expect(terminal.claimNormal()).toBe(false);
        gate.resolve(); await request;
        expect(retire).toHaveBeenCalledOnce(); expect(terminal.skipped).toBe(true);
        active = true; expect(terminal.claimNormal()).toBe(false);
        expect((await h.save.getProfile()).money).toBe(107);
        expect(await h.save.getBag()).toEqual([{ itemId: 'oran_berry', qty: 3, stickyQty: 0 }]);
    });
    it('confirms a genuinely committed insert after a rejected acknowledgement before retiring and recovering once', async () => {
        const h = await harness(), value = manifest();
        const insert = h.collections.pmdRunState.insert.bind(h.collections.pmdRunState);
        vi.spyOn(h.collections.pmdRunState, 'insert').mockImplementationOnce(async doc => {
            await insert(doc); throw new Error('lost local acknowledgement after commit');
        });
        const admitted = vi.fn();
        expect(await h.core.begin(value, () => true, admitted)).toBe(true);
        expect(admitted).toHaveBeenCalledOnce(); expect((await h.save.getProfile()).money).toBe(107);
        expect(await h.core.begin(value)).toBe(false); expect((await h.save.getProfile()).money).toBe(107);
    });
    it('only reports a refused insert when an authoritative local read proves no captured intent committed', async () => {
        const h = await harness(), value = manifest(), admitted = vi.fn();
        vi.spyOn(h.collections.pmdRunState, 'insert').mockRejectedValueOnce(new Error('before commit'));
        expect(await h.core.begin(value, () => true, admitted)).toBe(false);
        expect(admitted).not.toHaveBeenCalled(); expect(await h.db.getTutorialSkipSettlement()).toBeNull();
        expect((await h.save.getProfile()).money).toBe(100);
    });

    it('keeps an actually committed but unreadable admission recoverable under the same UUID', async () => {
        const h = await harness(), value = manifest();
        const insert = h.collections.pmdRunState.insert.bind(h.collections.pmdRunState);
        vi.spyOn(h.collections.pmdRunState, 'insert').mockImplementationOnce(async doc => {
            await insert(doc); throw new Error('lost acknowledgement');
        });
        const read = h.db.getTutorialSkipSettlement.bind(h.db); let reads = 0;
        vi.spyOn(h.db, 'getTutorialSkipSettlement').mockImplementation(async () => {
            if (++reads === 2) throw new Error('confirmation unavailable');
            return read();
        });
        const admitted = vi.fn();
        await expect(h.core.begin(value, () => true, admitted)).rejects.toThrow('confirmation unavailable');
        expect(admitted).not.toHaveBeenCalled(); expect((await h.save.getProfile()).money).toBe(100);
        expect((await read())?.id).toBe(value.id);
        expect(await h.core.begin(value, () => true, admitted)).toBe(true);
        expect(admitted).toHaveBeenCalledOnce(); expect((await h.save.getProfile()).money).toBe(107);
        expect(await h.db.getTutorialSkipSettlement()).toBeNull();
    });

});

/**
 * Owner prod 2026-10-20: after a tutorial skip, every Play on the main menu
 * said "Your tutorial skip could not finish" and the game never started; it
 * began after a Back from the wiki. The wiki is a full page load, so the way
 * back is a new document over the same IndexedDB: `reload()` here. Play is
 * `recoverPending()` (MainMenuScene.changeScene), pressed after that reload.
 */
describe('Play after a skip and a wiki round trip always gets into the game', { timeout: 30_000 }, () => {
    const play = (core: TutorialSkipService) => core.recoverPending();

    it('a step that fails on every attempt: the first Play says so, the retry finishes with what was credited', async () => {
        const h = await harness(), value = manifest();
        const broken = (deeds: HomeDeedsService) => vi.spyOn(deeds, 'grantTutorialPlot').mockRejectedValue(new Error('plot grant keeps failing'));
        broken(TestBed.inject(HomeDeedsService));
        expect(await h.core.begin(value)).toBe(false);
        const next = await h.reload();
        broken(TestBed.inject(HomeDeedsService));
        const reports = TestBed.inject(CrashReportService);
        const degraded = vi.spyOn(reports, 'captureDegradation'), thrown = vi.spyOn(reports, 'captureException');
        expect(await play(next.core)).toBe(false);
        expect(thrown).toHaveBeenCalledWith(expect.objectContaining({ message: 'plot grant keeps failing' }),
            expect.objectContaining({ tags: expect.objectContaining({ where: 'tutorial-skip/recovery' }) }));
        expect(degraded).toHaveBeenCalledWith('tutorial-skip/recovery', 'Tutorial skip recovery blocked',
            expect.objectContaining({ 'tutorial_skip.stop': 'error', 'tutorial_skip.pass': '1' }));
        expect(await next.db.getTutorialSkipSettlement()).not.toBeNull();
        expect(await play(next.core)).toBe(true);
        expect(degraded).toHaveBeenCalledWith('tutorial-skip/recovery', 'Tutorial skip recovery salvaged',
            expect.objectContaining({ 'tutorial_skip.unpaid': 'plot' }));
        expect(await next.db.getTutorialSkipSettlement()).toBeNull();
        const profile = await next.save.getProfile();
        expect(profile.money).toBe(107);
        expect(profile.storyFlags).toMatchObject({ 'tutorial-skipped': true, 'act1-awakening': true, 'act1-tutorial': true,
            [tutorialSkipCompletedFlag(value.id)]: true });
        expect(await next.save.getBag()).toEqual([{ itemId: 'oran_berry', qty: 3, stickyQty: 0 }]);
        expect(await play(next.core)).toBe(true);
        expect((await next.save.getProfile()).money).toBe(107);
    });

    it('a member no longer in the roster is passed over instead of holding every Play shut', async () => {
        const h = await harness();
        const value = manifest({ members: [...manifest().members, { id: 'sent-away', level: 7, xp: 400, moves: ['ember'] }] });
        await h.db.beginTutorialSkipSettlement(value);
        const next = await h.reload();
        expect(await play(next.core)).toBe(true);
        expect(await next.db.getTutorialSkipSettlement()).toBeNull();
        expect((await next.save.getRoster()).map(row => row.id).sort()).toEqual(['hero', 'partner']);
        expect((await next.save.getRoster()).find(row => row.id === 'hero')).toMatchObject(value.members[0]);
        expect((await next.save.getProfile()).money).toBe(107);
    });

    it('a save generation that moves under the recovery re-reads it instead of failing the Play', async () => {
        const h = await harness(), value = manifest(); await h.db.beginTutorialSkipSettlement(value);
        const next = await h.reload();
        const settle = next.save.settleTutorialSkipGoods.bind(next.save); let once = true;
        vi.spyOn(next.save, 'settleTutorialSkipGoods').mockImplementation(async (...args) => {
            // The save is re-stamped (a boot reconciliation) while this pass holds the old generation.
            if (once) { once = false; next.db['saveEpoch'].update((n: number) => n + 1); }
            return settle(...args);
        });
        expect(await play(next.core)).toBe(true);
        expect(await next.db.getTutorialSkipSettlement()).toBeNull();
        expect((await next.save.getProfile()).money).toBe(107);
    });

    it('a settlement the profile already records as complete is retired without crediting or re-raising the welcome', async () => {
        const h = await harness(), value = manifest(); await h.db.beginTutorialSkipSettlement(value);
        // Another tab finished it, and the welcome has already consumed its flag.
        await h.save.updateProfile({ storyFlags: { ...(await h.save.getProfile()).storyFlags, [tutorialSkipCompletedFlag(value.id)]: true,
            'tutorial-skipped': true, 'tutorial-skip-home-pending': false } });
        const next = await h.reload();
        expect(await play(next.core)).toBe(true);
        expect(await next.db.getTutorialSkipSettlement()).toBeNull();
        const profile = await next.save.getProfile();
        expect(profile.money).toBe(100); expect(profile.storyFlags['tutorial-skip-home-pending']).toBe(false);
        expect(await next.save.getBag()).toEqual([]);
    });

    it('a row this build cannot read is retired and reported, not thrown on every Play', async () => {
        const h = await harness();
        await h.collections.pmdRunState.insert({ id: TUTORIAL_SKIP_ACTIVITY, dungeonId: TUTORIAL_SKIP_ACTIVITY, runSeed: 0, floorNumber: 0, belly: 0,
            inventory: [], status: 'active', updatedAt: '2026-10-20T06:00:00Z',
            tutorialSkipSettlement: { id: 'not-a-uuid', money: 7, goods: [], members: [] } });
        const next = await h.reload();
        await expect(next.db.getTutorialSkipSettlement()).rejects.toThrow();
        const thrown = vi.spyOn(TestBed.inject(CrashReportService), 'captureException');
        expect(await play(next.core)).toBe(true);
        expect(thrown).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
            tags: expect.objectContaining({ 'tutorial_skip.stop': 'unreadable' }), extra: { settlement: expect.objectContaining({ id: 'not-a-uuid' }) } }));
        expect(await next.db.getTutorialSkipSettlement()).toBeNull();
        expect((await next.save.getProfile()).money).toBe(100);
    });

    it('never discards a readable settlement through the unreadable path', async () => {
        const h = await harness(), value = manifest(); await h.db.beginTutorialSkipSettlement(value);
        expect(await h.db.discardUnreadableTutorialSkipSettlement(() => true)).toBeNull();
        expect(await h.db.getTutorialSkipSettlement()).toEqual(value);
    });
});

/**
 * No completion reward on a skip (owner 2026-12-04): a skip keeps what it
 * carried off the floor and nothing else. The thanks reward's Poké, RP and
 * materials are the tutorial's to pay, and so are the floor items the skip
 * did not pick up. The confirmation says so (`story.tutorial.skip.warning`).
 */
describe('tutorial skip pays no completion reward, actual RxDB', { timeout: 30_000 }, () => {
    const count = (bag: readonly { itemId: string; qty: number }[], itemId: string) => bag.find(row => row.itemId === itemId)?.qty ?? 0;

    it('a skip credits only what it carried out, and a later Play adds nothing', async () => {
        const h = await harness();
        expect(await h.core.begin(manifest())).toBe(true);
        const profile = await h.save.getProfile();
        // 100 on the new save plus the 7 the floor gave; never TUTORIAL_REWARD.money.
        expect(profile.money).toBe(107);
        expect(profile.rankPoints).toBe(0);
        expect(profile.storyFlags['tutorial-skipped']).toBe(true);
        expect(profile.storyFlags['tutorial-reward-paid']).not.toBe(true);
        const bag = await h.save.getBag();
        expect(count(bag, 'oran_berry')).toBe(3);
        for (const itemId of ['apple_red', 'reviver_seed', ...TUTORIAL_REWARD.materials.map(row => row.itemId)]) {
            expect(count(bag, itemId), itemId).toBe(0);
        }

        const before = JSON.stringify({ money: profile.money, rp: profile.rankPoints, bag, roster: await h.save.getRoster() });
        const next = await h.reload();
        expect(await next.core.recoverPending()).toBe(true);
        const again = await next.save.getProfile();
        expect(JSON.stringify({ money: again.money, rp: again.rankPoints, bag: await next.save.getBag(), roster: await next.save.getRoster() })).toBe(before);
    });

    it('a save that already skipped is paid nothing on its next Play', async () => {
        const h = await harness();
        await h.save.updateProfile({ storyFlags: { existing: true, 'tutorial-skipped': true } });
        const next = await h.reload();
        expect(await next.core.recoverPending()).toBe(true);
        const profile = await next.save.getProfile();
        expect(profile.money).toBe(100);
        expect(profile.rankPoints).toBe(0);
        expect(await next.save.getBag()).toEqual([]);
    });
});

/** The register's receipt re-keys a member while its skip is still pending. */
describe('a pending skip follows a member to its register id, actual RxDB', { timeout: 30_000 }, () => {
    const SERVER_ID = '00000000-0000-4000-8000-000000000001';
    type Page = Awaited<ReturnType<typeof harness>>;
    const register = (page: Page) => page.save.adoptRegisteredId('hero', SERVER_ID, '2026-12-26T00:00:00.000Z');
    const pendingIds = async (page: Pick<Page, 'db'>) => (await page.db.getTutorialSkipSettlement())?.members.map(member => member.id);
    /** The next page knows no rename (`RosterIdentityService.currentId`), only what the record says. */
    async function reloadAndRecover(page: Page, value: TutorialSkipSettlement): Promise<void> {
        const next = await page.reload();
        expect(TestBed.inject(RosterIdentityService).currentId('hero')).toBe('hero');
        expect(await pendingIds(next)).toEqual([SERVER_ID, 'partner']);
        expect(await next.core.recoverPending()).toBe(true);
        const roster = await next.save.getRoster();
        expect(roster.map(row => row.id).sort()).toEqual([SERVER_ID, 'partner'].sort());
        for (const [id, member] of [[SERVER_ID, value.members[0]], ['partner', value.members[1]]] as const) {
            expect(roster.find(row => row.id === id)).toMatchObject({ level: member.level, xp: member.xp, moves: member.moves });
        }
        expect((await next.save.getProfile()).money).toBe(107);
    }
    const team = () => manifest({ members: [...manifest().members, { id: 'partner', level: 7, xp: 343, moves: ['ember'] }] });

    it('registered while the record waits, then the page reloads', async () => {
        const h = await harness(), value = team();
        await h.db.beginTutorialSkipSettlement(value);
        await register(h);
        await reloadAndRecover(h, value);
    });

    it('registered between the capture and the record, then the page reloads', async () => {
        const h = await harness(), value = team();
        await register(h);
        // The session changes as the record lands: this page recovers nothing.
        expect(await h.core.begin(value, () => true, () => { h.auth.accountVersion++; })).toBe(false);
        await reloadAndRecover(h, value);
    });

    it('registered as the record is written: a rejected acknowledgement still knows it for its own', async () => {
        const h = await harness(), value = team(), admitted = vi.fn();
        const insert = h.collections.pmdRunState.insert.bind(h.collections.pmdRunState);
        let registering: Promise<unknown> | undefined;
        vi.spyOn(h.collections.pmdRunState, 'insert').mockImplementationOnce(async row => {
            await insert(row);
            const renamed = firstValueFrom(TestBed.inject(RosterIdentityService).renames);
            registering = register(h);
            await renamed;
            throw new Error('acknowledgement lost');
        });
        expect(await h.core.begin(value, () => true, admitted)).toBe(true);
        await registering;
        expect(admitted).toHaveBeenCalledOnce();
        expect((await h.save.getRoster()).find(row => row.id === SERVER_ID)).toMatchObject({ level: 6, xp: 250 });
    });

    it('registered after an attempt nobody could confirm: the same skip again is the same record', async () => {
        const h = await harness(), value = team();
        await h.db.beginTutorialSkipSettlement(value);
        await register(h);
        expect(await h.core.begin(value)).toBe(true);
        expect((await h.save.getProfile()).money).toBe(107);
        expect((await h.save.getRoster()).find(row => row.id === SERVER_ID)).toMatchObject({ level: 6, xp: 250 });
    });
});
