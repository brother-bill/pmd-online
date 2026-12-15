import { EnvironmentInjector, createEnvironmentInjector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { IDBFactory } from 'fake-indexeddb';
import { toHex } from '@singularity/pmd-contracts';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { PLAYER_STORY_BINDING_BACKEND, PLAYER_STORY_IMAGE_BACKEND, PlayerImageStore } from './player-image.store';
import {
    PLAYER_STORIES_DB_NAME,
    PLAYER_STORIES_DB_VERSION,
    PlayerStoriesDatabase,
} from './player-stories-db';
import { PACK_ID_A, PACK_ID_B, blobBytes, packRowOf, pngBytes, scenePack } from './player-stories.testing';
import { PLAYER_STORY_PACK_BACKEND, PlayerStoryStore } from './player-story.store';

/**
 * PS-7 (doc 90 §8) over a real IndexedDB (fake-indexeddb, which implements
 * the spec's transaction rules): the database's shape, a round trip of each
 * store, two tabs writing at once, and a row planted behind the store's back
 * skipped and reported. A "tab" is its own `PlayerStoriesDatabase`, so its
 * own connection, on one shared `IDBFactory`, as two tabs of one origin are.
 */

interface Tab {
    readonly database: PlayerStoriesDatabase;
    readonly packs: PlayerStoryStore;
    readonly images: PlayerImageStore;
    readonly captureMessage: ReturnType<typeof vi.fn>;
}

function openTab(factory: IDBFactory): Tab {
    const database = new PlayerStoriesDatabase(factory);
    const captureMessage = vi.fn();
    const injector = createEnvironmentInjector([
        { provide: PLAYER_STORY_PACK_BACKEND, useValue: database.rows('packs') },
        { provide: PLAYER_STORY_IMAGE_BACKEND, useValue: database.rows('images') },
        { provide: PLAYER_STORY_BINDING_BACKEND, useValue: database.rows('bindings') },
        { provide: CrashReportService, useValue: { captureMessage } },
        PlayerStoryStore,
        PlayerImageStore,
    ], TestBed.inject(EnvironmentInjector));
    return { database, packs: injector.get(PlayerStoryStore), images: injector.get(PlayerImageStore), captureMessage };
}

/** A raw `put` straight into a store, as damage or an older build would leave it. */
async function plant(factory: IDBFactory, store: string, key: string, value: unknown): Promise<void> {
    const db = await new PlayerStoriesDatabase(factory).open();
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(store, 'readwrite');
        tx.objectStore(store).put(value, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
    db.close();
}

describe('pmd-player-stories over IndexedDB', () => {
    let factory: IDBFactory;
    beforeEach(() => { factory = new IDBFactory(); });

    it('is one database, outside the save, with packs, images and bindings stores sized by a bytes index', async () => {
        const db = await new PlayerStoriesDatabase(factory).open();
        expect(db.name).toBe('pmd-player-stories');
        expect(PLAYER_STORIES_DB_NAME).toBe('pmd-player-stories');
        expect(db.version).toBe(PLAYER_STORIES_DB_VERSION);
        expect(PLAYER_STORIES_DB_VERSION).toBe(2);
        expect([...db.objectStoreNames].sort()).toEqual(['bindings', 'images', 'packs']);
        const tx = db.transaction(['packs', 'images', 'bindings']);
        for (const name of ['packs', 'images', 'bindings']) {
            const store = tx.objectStore(name);
            expect(store.keyPath).toBeNull();
            expect([...store.indexNames]).toEqual(['bytes']);
        }
        db.close();
        // Not slot-scoped: no other database is made beside it.
        expect((await factory.databases()).map(info => info.name)).toEqual(['pmd-player-stories']);
    });

    it('upgrades a version 1 database (PS-7) by adding the bindings store, every row kept', async () => {
        // The database as PS-7 shipped it: two stores, with a pack and a picture written at version 1.
        const v1 = await new Promise<IDBDatabase>((resolve, reject) => {
            const request = factory.open(PLAYER_STORIES_DB_NAME, 1);
            request.onupgradeneeded = () => {
                for (const name of ['packs', 'images']) request.result.createObjectStore(name).createIndex('bytes', 'bytes');
            };
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
        const packRow = await packRowOf(scenePack(PACK_ID_A));
        const png = pngBytes(32, 32, 3);
        const hash = toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', png)));
        const imageRow = { hash, bytes: png.byteLength, png: png.buffer, width: 32, height: 32, savedAt: 1 };
        await new Promise<void>((resolve, reject) => {
            const tx = v1.transaction(['packs', 'images'], 'readwrite');
            tx.objectStore('packs').put(packRow, PACK_ID_A);
            tx.objectStore('images').put(imageRow, hash);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
        v1.close();

        const tab = openTab(factory);
        expect((await tab.packs.list()).packs.map(entry => entry.pack.id)).toEqual([PACK_ID_A]);
        expect((await tab.images.list()).images.map(image => image.hash)).toEqual([hash]);
        const db = await tab.database.open();
        expect(db.version).toBe(2);
        expect([...db.objectStoreNames].sort()).toEqual(['bindings', 'images', 'packs']);
        expect(await tab.images.bindings()).toEqual([]);
        expect(await tab.images.bind(PACK_ID_B, 'picture-1', hash)).toEqual({ ok: true });
        expect(await openTab(factory).images.bindings()).toEqual([{ packId: PACK_ID_B, slotId: 'picture-1', hash }]);
    });

    it('round-trips a pack and a picture, and a second tab reads them', async () => {
        const one = openTab(factory);
        const pack = scenePack();
        const png = pngBytes(64, 36, 5);

        const saved = await one.packs.save(pack, { expect: null });
        const put = await one.images.put(png);
        if (!saved.ok || !put.ok) throw new Error('write refused');

        const two = openTab(factory);
        const read = await two.packs.get(PACK_ID_A);
        expect(read.ok && read.stored.pack).toEqual(pack);
        expect(read.ok && read.stored.hash).toBe(saved.hash);
        const image = await two.images.get(put.hash);
        if (!image.ok) throw new Error(`image refused: ${image.reason}`);
        expect(await blobBytes(image.image.blob)).toEqual(png);
        expect(await two.packs.usage()).toEqual({ usedBytes: saved.bytes, limitBytes: BALANCE.playerStories.packStoreBytes });
        expect(await two.images.usage()).toEqual({ usedBytes: png.byteLength, limitBytes: BALANCE.playerStories.imageStoreBytes });
    });

    describe('two tabs writing at once', () => {
        it('keeps both tabs’ different packs', async () => {
            const [one, two] = [openTab(factory), openTab(factory)];
            const results = await Promise.all([
                one.packs.save(scenePack(PACK_ID_A, 'From one.'), { expect: null }),
                two.packs.save(scenePack(PACK_ID_B, 'From two.'), { expect: null }),
            ]);
            expect(results.map(result => result.ok)).toEqual([true, true]);
            expect((await openTab(factory).packs.list()).packs.map(stored => stored.pack.id).sort()).toEqual([PACK_ID_A, PACK_ID_B].sort());
        });

        it('lets one of two edits to the same pack win, and tells the other it lost', async () => {
            const [one, two] = [openTab(factory), openTab(factory)];
            const base = await one.packs.save(scenePack(PACK_ID_A, 'Base.'), { expect: null });
            if (!base.ok) throw new Error('base refused');

            const [a, b] = await Promise.all([
                one.packs.save(scenePack(PACK_ID_A, 'Edit from one.'), { expect: base.hash }),
                two.packs.save(scenePack(PACK_ID_A, 'Edit from two.'), { expect: base.hash }),
            ]);

            const winners = [a, b].filter(result => result.ok);
            const losers = [a, b].filter(result => !result.ok);
            expect(winners).toHaveLength(1);
            expect(losers).toEqual([{ ok: false, reason: 'conflict', storedHash: winners[0].ok ? winners[0].hash : null }]);
            const stored = await openTab(factory).packs.get(PACK_ID_A);
            expect(stored.ok && stored.stored.hash).toBe(winners[0].ok ? winners[0].hash : null);
        });

        it('lets only one of two pictures into the last room under the limit', async () => {
            const limit = BALANCE.playerStories.imageStoreBytes;
            const [one, two] = [openTab(factory), openTab(factory)];
            const [first, second] = [pngBytes(8, 8, 1), pngBytes(8, 8, 2)];
            // Something already holds all but room for one of them.
            await one.database.rows('images').write('e'.repeat(64), { hash: 'e'.repeat(64), bytes: limit - first.byteLength }, { maxBytes: Infinity });

            const results = await Promise.all([one.images.put(first), two.images.put(second)]);

            expect(results.filter(result => result.ok)).toHaveLength(1);
            expect(results.filter(result => !result.ok)).toEqual([
                { ok: false, reason: 'quota', usedBytes: limit, limitBytes: limit },
            ]);
            expect(await one.images.usage()).toEqual({ usedBytes: limit, limitBytes: limit });
        });

        it('lets only one of two packs into the last room under the limit', async () => {
            const limit = BALANCE.playerStories.packStoreBytes;
            const [one, two] = [openTab(factory), openTab(factory)];
            const [a, b] = [scenePack(PACK_ID_A, 'Same length A.'), scenePack(PACK_ID_B, 'Same length B.')];
            const bytes = (await packRowOf(a)).bytes;
            const filler = '0d6f3c2a-1b4e-4f5a-8c9d-0e1f2a3b4c5d';
            await one.database.rows('packs').write(filler, { ...(await packRowOf(scenePack(filler))), bytes: limit - bytes }, { maxBytes: Infinity });

            const results = await Promise.all([one.packs.save(a, { expect: null }), two.packs.save(b, { expect: null })]);

            expect(results.filter(result => result.ok)).toHaveLength(1);
            expect(results.filter(result => !result.ok)).toEqual([{ ok: false, reason: 'quota', usedBytes: limit, limitBytes: limit }]);
        });
    });

    it('skips and reports a row planted behind the store’s back, and reads the rest', async () => {
        const tab = openTab(factory);
        await tab.packs.save(scenePack(), { expect: null });
        const put = await tab.images.put(pngBytes(4, 4, 9));
        if (!put.ok) throw new Error('put refused');
        await plant(factory, 'packs', PACK_ID_B, 'a string, not a row');
        await plant(factory, 'images', 'c'.repeat(64), { hash: 'c'.repeat(64), png: new ArrayBuffer(4), bytes: 4, width: 1, height: 1, savedAt: 1 });

        const packs = await tab.packs.list();
        const images = await tab.images.list();

        expect(packs.packs.map(stored => stored.pack.id)).toEqual([PACK_ID_A]);
        expect(packs.unreadable).toEqual([{ store: 'packs', key: PACK_ID_B, reason: 'shape' }]);
        expect(images.images.map(image => image.hash)).toEqual([put.hash]);
        expect(images.unreadable).toEqual([{ store: 'images', key: 'c'.repeat(64), reason: 'notPng' }]);
        expect(tab.captureMessage).toHaveBeenCalledTimes(2);
        // A row with no numeric size is outside the index, so the totals ignore it.
        expect((await tab.packs.usage()).usedBytes).toBe((await packRowOf(scenePack())).bytes);
    });

    it('gives way to another tab upgrading the database, and opens again on the next call', async () => {
        const tab = openTab(factory);
        await tab.packs.save(scenePack(), { expect: null });

        // A later build opening a higher version: this tab's connection must
        // close rather than block it.
        await new Promise<void>((resolve, reject) => {
            const request = factory.open(PLAYER_STORIES_DB_NAME, PLAYER_STORIES_DB_VERSION + 1);
            request.onsuccess = () => { request.result.close(); resolve(); };
            request.onerror = () => reject(request.error);
            request.onblocked = () => reject(new Error('blocked by the older tab'));
        });

        // The next call reopens; at the old version the browser refuses it,
        // and the refusal is not cached.
        await expect(tab.packs.list()).rejects.toBeTruthy();
        await expect(tab.packs.list()).rejects.toBeTruthy();
    });
});
