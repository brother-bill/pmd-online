import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { addRxPlugin, createRxDatabase, randomToken, type RxDatabase } from 'rxdb';
import { RxDBMigrationSchemaPlugin } from 'rxdb/plugins/migration-schema';
import { getRxStorageMemory } from 'rxdb/plugins/storage-memory';
import { validatedSaveStorage } from '../database/save-validation';
import { SaveService } from './save.service';
import { DatabaseService, saveCollections } from '../database/database.service';
import { localRows } from '../database/local-rows';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { provideFakeAuthSession, type FakeAuthServer } from '../../../../testing/fake-auth-session';
import { startPmdAuth } from '../auth/pmd-auth.providers';

addRxPlugin(RxDBMigrationSchemaPlugin);
let opened: RxDatabase | undefined;
function deferred() { let resolve!: () => void; const promise = new Promise<void>(done => { resolve = done; }); return { promise, resolve }; }

async function harness() {
    // The real cookie session (ngx-auth's SessionStore + PmdAuthService)
    // over api-time stand-ins: current-user names account 7; a refresh
    // answers what `refresh(status)` says.
    const server: FakeAuthServer = { user: { id: 7, email: 'local@example.test', name: 'Local' }, refreshStatus: 401 };
    opened = await createRxDatabase({ name: `return_${randomToken(10)}`,
        storage: validatedSaveStorage(getRxStorageMemory()), multiInstance: false });
    await opened.addCollections(saveCollections({ info: () => {} }));
    const db = Object.assign(Object.create(DatabaseService.prototype), {
        database: opened, ready: Promise.resolve(), saveEpoch: signal(0), saveOperations: Promise.resolve(),
    }) as DatabaseService;
    TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: db }, ...provideFakeAuthSession(server)] });
    const auth = TestBed.inject(PmdAuthService); TestBed.runInInjectionContext(startPmdAuth); await auth.sessionReady;
    expect(auth.isSignedIn()).toBe(true);
    const account = auth.accountVersion;
    const save = TestBed.inject(SaveService);
    await save.updateProfile({ money: 100, storyFlags: {} });
    const member = await save.completeQuiz('Docile', 'Charmander');
    const collections = await db.collections();
    // A request refused with a 401 renews the session: a refused renewal
    // (401) ends it, a healthy one (200) keeps the same account.
    const refresh = async (status = 401) => {
        server.refreshStatus = status;
        await auth.renewSession();
        expect(auth.accountVersion).toBe(account);
        expect(auth.isSignedIn()).toBe(status === 200);
    };
    return { db, save, auth, collections, member, refresh };
}

/** Hold a real query result, rather than substituting a collection/document. */
function holdRead(collection: { findOne: (...args: any[]) => any }) {
    const entered = deferred(), release = deferred();
    const find = collection.findOne.bind(collection);
    let held = false;
    vi.spyOn(collection, 'findOne').mockImplementation((...args: any[]) => {
        const query = find(...args);
        if (held) return query;
        held = true;
        const exec = query.exec.bind(query);
        vi.spyOn(query, 'exec').mockImplementation(async () => {
            const result = await exec(); entered.resolve(); await release.promise; return result;
        });
        return query;
    });
    return { entered: entered.promise, release: release.resolve };
}

afterEach(async () => {
    vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear();
    TestBed.resetTestingModule();
    if (opened && !opened.closed) await opened.remove(); opened = undefined;
});

describe('ordinary tutorial return writer ownership', () => {
    it('refuses a held roster read after actual refresh401 without an accountVersion change', async () => {
        const h = await harness(), gate = holdRead(h.collections.pmdRoster);
        const work = h.save.updateRosterEntry(h.member.id, { level: 30, xp: 123 }, () => true);
        await gate.entered; await h.refresh(); gate.release(); await work;
        expect(await h.save.getLeader()).toMatchObject({ level: h.member.level, xp: h.member.xp });
    });

    it('checks ownership inside the real queued roster incrementalModify callback', async () => {
        const h = await harness(), entered = deferred(), release = deferred();
        const doc = await h.collections.pmdRoster.findOne(h.member.id).exec();
        const modify = doc!.incrementalModify.bind(doc!);
        vi.spyOn(doc!, 'incrementalModify').mockImplementation(async mutation => {
            entered.resolve(); await release.promise; return modify(mutation);
        });
        const work = h.save.updateRosterEntry(h.member.id, { level: 30 }, () => true);
        await entered.promise; await h.refresh(); release.resolve(); await work;
        expect(await h.save.getLeader()).toMatchObject({ level: h.member.level });
    });

    it('checks the real queued profile mutator after refresh401', async () => {
        const h = await harness(), entered = deferred(), release = deferred();
        const upsert = h.collections.pmdProfile.upsert.bind(h.collections.pmdProfile);
        let first = true;
        vi.spyOn(h.collections.pmdProfile, 'upsert').mockImplementation(async row => {
            if (first) { first = false; entered.resolve(); await release.promise; }
            return upsert(row);
        });
        const blocker = h.save.updateProfile({ teamName: 'Still here' }); await entered.promise;
        const money = h.save.earnMoney(50, () => true);
        await h.refresh(); release.resolve(); await Promise.all([blocker, money]);
        expect((await h.save.getProfile()).money).toBe(100);
    });

    it('does not land sticky loot after a held bag read loses its real session', async () => {
        const h = await harness(); await h.save.addToBag('oran_berry', 1);
        const gate = holdRead(h.collections.pmdBag);
        const work = h.save.returnLootToBag([{ itemId: 'oran_berry', qty: 2, stickyQty: 1 }], 'owned-run', () => true);
        await gate.entered; await h.refresh(); gate.release(); await work;
        expect(await h.save.getBag()).toEqual([{ itemId: 'oran_berry', qty: 1, stickyQty: 0 }]);
    });

    it('commits sticky quantity and stickiness together on the actual RxDB row', async () => {
        const h = await harness(); await h.save.addToBag('oran_berry', 1);
        const doc = await h.collections.pmdBag.findOne('oran_berry').exec();
        const seen: { qty: number; stickyQty?: number }[] = [];
        const subscription = doc!.$.subscribe(row => seen.push({ qty: row.qty, stickyQty: row.stickyQty }));
        await h.save.returnLootToBag([{ itemId: 'oran_berry', qty: 1, stickyQty: 1 }], 'owned-run', () => true);
        subscription.unsubscribe();
        expect(seen.some(row => row.qty === 2)).toBe(true);
        expect(seen.filter(row => row.qty === 2).every(row => row.stickyQty === 1)).toBe(true);
        expect(await h.save.getBag()).toEqual([{ itemId: 'oran_berry', qty: 2, stickyQty: 1 }]);
    });

    it('rechecks a queued sticky bag mutation before applying either field', async () => {
        const h = await harness(), entered = deferred(), release = deferred();
        await h.save.addToBag('oran_berry', 1);
        const doc = await h.collections.pmdBag.findOne('oran_berry').exec();
        const modify = doc!.incrementalModify.bind(doc!);
        vi.spyOn(doc!, 'incrementalModify').mockImplementation(async mutation => {
            entered.resolve(); await release.promise; return modify(mutation);
        });
        const work = h.save.returnLootToBag([{ itemId: 'oran_berry', qty: 1, stickyQty: 1 }], 'owned-run', () => true);
        await entered.promise; await h.refresh(); release.resolve(); await work;
        expect(await h.save.getBag()).toEqual([{ itemId: 'oran_berry', qty: 1, stickyQty: 0 }]);
    });

    it('refuses a held storage destination after refresh401', async () => {
        const h = await harness();
        vi.spyOn(h.save, 'getBagCap').mockResolvedValue(0);
        vi.spyOn(h.save, 'getStorageCaps').mockResolvedValue({ kangaskhan: 64, home: 64, materials: 64, exclusive: 64 });
        await h.collections.pmdStorage.insert({ itemId: 'oran_berry', qty: 1 });
        const gate = holdRead(h.collections.pmdStorage);
        const work = h.save.returnLootToBag([{ itemId: 'oran_berry', qty: 2 }], 'owned-run', () => true);
        await gate.entered; await h.refresh(); gate.release(); await work;
        expect((await h.save.getStorage())[0].qty).toBe(1);
        expect(await localRows(h.collections.pmdLocal, 'grant').find()).toHaveLength(0);
    });

    it('does not enqueue an overflow grant from a captured owner retired during the real ledger read', async () => {
        const h = await harness();
        vi.spyOn(h.save, 'getBagCap').mockResolvedValue(0);
        vi.spyOn(h.save, 'getStorageCaps').mockResolvedValue({ kangaskhan: 0, home: 0, materials: 0, exclusive: 0 });
        const gate = holdRead(h.collections.pmdLocal);
        const work = h.save.returnLootToBag([{ itemId: 'oran_berry', qty: 2 }], 'owned-run', () => true);
        await gate.entered; await h.refresh(); gate.release(); await work;
        expect(await localRows(h.collections.pmdLocal, 'grant').find()).toHaveLength(0);
    });

    it('keeps a healthy ordinary same-account refresh from discarding a held return', async () => {
        const h = await harness(); await h.save.addToBag('oran_berry', 1);
        const gate = holdRead(h.collections.pmdBag);
        const work = h.save.returnLootToBag([{ itemId: 'oran_berry', qty: 1, stickyQty: 1 }], 'owned-run', () => true);
        await gate.entered; await h.refresh(200); gate.release(); await work;
        expect(await h.save.getBag()).toEqual([{ itemId: 'oran_berry', qty: 2, stickyQty: 1 }]);
    });

    it('refuses captured roster work across real save replacement', async () => {
        const h = await harness();
        const doc = await h.collections.pmdRoster.findOne(h.member.id).exec();
        const levels: number[] = []; const subscription = doc!.$.subscribe(row => levels.push(row.level));
        const gate = holdRead(h.collections.pmdRoster);
        const work = h.save.updateRosterEntry(h.member.id, { level: 30 }, () => true);
        await gate.entered;
        const replacement = h.db.replaceSave(async () => {
            await h.save.updateProfile({ money: 7 });
            const doc = await h.collections.pmdRoster.findOne(h.member.id).exec();
            await doc!.incrementalPatch({ level: 2 });
        });
        gate.release(); await Promise.all([work, replacement]);
        subscription.unsubscribe();
        expect(levels).not.toContain(30);
        expect(await h.save.getLeader()).toMatchObject({ level: 2 });
        expect((await h.save.getProfile()).money).toBe(7);
    });

    it('does not credit queued money after real replacement invalidates its admission', async () => {
        const h = await harness(), entered = deferred(), release = deferred();
        const doc = await h.collections.pmdProfile.findOne('main').exec();
        const balances: number[] = []; const subscription = doc!.$.subscribe(row => balances.push(row.money));
        const blocker = h.db.withSaveMutation(h.db.saveGeneration, () => true, async () => {
            entered.resolve(); await release.promise;
        });
        await entered.promise;
        const money = h.save.earnMoney(50, () => true);
        const replacement = h.db.replaceSave(() => h.save.updateProfile({ money: 7 }));
        release.resolve(); await Promise.all([blocker, money, replacement]);
        subscription.unsubscribe();
        expect(balances).not.toContain(150);
        expect((await h.save.getProfile()).money).toBe(7);
    });

    it('does not create a profile for a refused old-owner money call on an empty replacement save', async () => {
        const h = await harness();
        const generation = h.db.saveGeneration;
        const oldOwner = () => h.db.saveGeneration === generation;
        await h.save.resetSave();
        expect(await h.collections.pmdProfile.findOne('main').exec()).toBeNull();
        const result = await h.save.earnMoney(7, oldOwner);
        expect(await h.collections.pmdProfile.findOne('main').exec()).toBeNull();
        expect(result).toBe(0);
    });

});
