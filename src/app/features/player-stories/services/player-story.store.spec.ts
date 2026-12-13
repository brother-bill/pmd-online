import { TestBed } from '@angular/core/testing';
import { SCENE_PACK_VERSION, canonicalHash, canonicalJson, utf8, type ScenePack } from '@singularity/pmd-contracts';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { MemoryRowBackend, UNREADABLE_REPORT_WHERE, type PlayerStoriesRowBackend } from './player-stories-db';
import { PACK_ID_A as ID_A, PACK_ID_B as ID_B, packRowOf as rowOf, scenePack } from './player-stories.testing';
import { PLAYER_STORY_PACK_BACKEND, PlayerStoryStore, type StoredPackRow } from './player-story.store';

/**
 * PS-7 (doc 90 §8): the pack store over its memory backend. Round trip,
 * the store's limit, a save that another tab beat, and each kind of row
 * that is skipped and reported rather than thrown or half-read. The same
 * rules over a real IndexedDB, two tabs at once, are
 * `player-stories-db.spec.ts`.
 */

function setup(backend: PlayerStoriesRowBackend | null = new MemoryRowBackend()) {
    const captureMessage = vi.fn();
    TestBed.configureTestingModule({
        providers: [
            { provide: PLAYER_STORY_PACK_BACKEND, useValue: backend },
            { provide: CrashReportService, useValue: { captureMessage } },
        ],
    });
    return { store: TestBed.inject(PlayerStoryStore), captureMessage, backend };
}

describe('PlayerStoryStore', () => {
    it('round-trips a pack as canonical JSON keyed by its id', async () => {
        const backend = new MemoryRowBackend();
        const { store } = setup(backend);
        const pack = scenePack();

        const saved = await store.save(pack, { expect: null });

        expect(saved.ok).toBe(true);
        if (!saved.ok) return;
        expect(saved.hash).toBe(await canonicalHash(pack));
        const row = backend.rows.get(ID_A) as StoredPackRow;
        expect(row.json).toBe(canonicalJson(pack));
        expect(row.bytes).toBe(utf8(row.json).length);

        const read = await store.get(ID_A);
        expect(read).toEqual({
            ok: true,
            stored: { pack, hash: saved.hash, bytes: saved.bytes, savedAt: saved.savedAt, writtenVersion: SCENE_PACK_VERSION },
        });
        expect((await store.list()).packs.map(stored => stored.pack)).toEqual([pack]);
    });

    it('lists packs newest first, and answers missing for an id it does not hold', async () => {
        const { store, backend } = setup();
        await backend!.write(ID_A, await rowOf(scenePack(ID_A), 100), { maxBytes: Infinity });
        await backend!.write(ID_B, await rowOf(scenePack(ID_B), 200), { maxBytes: Infinity });

        expect((await store.list()).packs.map(stored => stored.pack.id)).toEqual([ID_B, ID_A]);
        expect(await store.get('0d6f3c2a-1b4e-4f5a-8c9d-0e1f2a3b4c5d')).toEqual({ ok: false, reason: 'missing' });
    });

    it('replaces a pack only when the save names the hash it read', async () => {
        const { store } = setup();
        const first = await store.save(scenePack(ID_A, 'One.'), { expect: null });
        if (!first.ok) throw new Error('first save refused');

        // Another tab saved its own edit since this one read the pack.
        const other = await store.save(scenePack(ID_A, 'Two.'), { expect: first.hash });
        if (!other.ok) throw new Error('other save refused');
        const stale = await store.save(scenePack(ID_A, 'Three.'), { expect: first.hash });

        expect(stale).toEqual({ ok: false, reason: 'conflict', storedHash: other.hash });
        // A second "new" pack under a taken id is the same conflict.
        expect(await store.save(scenePack(ID_A, 'Four.'), { expect: null })).toEqual({ ok: false, reason: 'conflict', storedHash: other.hash });
        const read = await store.get(ID_A);
        expect(read.ok && read.stored.hash).toBe(other.hash);
        // Leaving `expect` out overwrites whatever is there.
        expect((await store.save(scenePack(ID_A, 'Five.'))).ok).toBe(true);
    });

    it('refuses a save that would take the store over its limit, counting every other pack but not the one replaced', async () => {
        const limit = BALANCE.playerStories.packStoreBytes;
        const backend = new MemoryRowBackend();
        const { store } = setup(backend);
        const pack = scenePack(ID_A);
        const bytes = utf8(canonicalJson(pack)).length;
        // Another pack (its content does not matter to the total) fills all
        // but one byte short of room for this one.
        backend.rows.set(ID_B, { ...(await rowOf(scenePack(ID_B))), bytes: limit - bytes + 1 });

        expect(await store.save(pack, { expect: null })).toEqual({ ok: false, reason: 'quota', usedBytes: limit - bytes + 1, limitBytes: limit });
        expect(backend.rows.has(ID_A)).toBe(false);

        backend.rows.set(ID_B, { ...(await rowOf(scenePack(ID_B))), bytes: limit - bytes });
        const saved = await store.save(pack, { expect: null });
        expect(saved.ok).toBe(true);
        expect(await store.usage()).toEqual({ usedBytes: limit, limitBytes: limit });
        // Saving it again replaces its own bytes; it is not counted twice.
        expect((await store.save(scenePack(ID_A), { expect: saved.ok ? saved.hash : null })).ok).toBe(true);
    });

    it('answers deviceFull when the browser refuses the write for space, and rethrows anything else', async () => {
        const backend = new MemoryRowBackend();
        const { store } = setup(backend);
        vi.spyOn(backend, 'write').mockRejectedValueOnce(new DOMException('full', 'QuotaExceededError'));
        expect(await store.save(scenePack())).toEqual({ ok: false, reason: 'deviceFull' });

        vi.spyOn(backend, 'write').mockRejectedValueOnce(new DOMException('gone', 'InvalidStateError'));
        await expect(store.save(scenePack())).rejects.toThrow('gone');
    });

    it('never stores a pack the contract refuses', async () => {
        const backend = new MemoryRowBackend();
        const { store } = setup(backend);
        const broken = { ...scenePack(), start: { act: 'a', scene: 'nowhere', extra: true } } as unknown as ScenePack;

        const saved = await store.save(broken);

        expect(saved.ok).toBe(false);
        expect(!saved.ok && saved.reason).toBe('invalid');
        expect(backend.rows.size).toBe(0);
    });

    it('skips each kind of unreadable row, keeps it, and reports it once a session by store and reason only', async () => {
        const backend = new MemoryRowBackend();
        const { store, captureMessage } = setup(backend);
        const good = scenePack(ID_A, 'A secret line the player wrote.');
        backend.rows.set(ID_A, await rowOf(good));

        const ids = {
            shape: '11111111-1111-4111-8111-111111111111',
            notJson: '22222222-2222-4222-8222-222222222222',
            damaged: '33333333-3333-4333-8333-333333333333',
            newer: '44444444-4444-4444-8444-444444444444',
            invalid: '55555555-5555-4555-8555-555555555555',
            misfiled: '66666666-6666-4666-8666-666666666666',
        };
        backend.rows.set(ids.shape, { json: 42 });
        backend.rows.set(ids.notJson, { json: '{not json', hash: 'x', bytes: 9, savedAt: 1 });
        // A byte changed under the hash.
        const damaged = await rowOf(scenePack(ids.damaged, 'Before.'));
        backend.rows.set(ids.damaged, { ...damaged, json: damaged.json.replace('Before.', 'After!.') });
        // Written by a newer build; it reads again once this device runs one.
        backend.rows.set(ids.newer, await rowOf({ ...scenePack(ids.newer), version: SCENE_PACK_VERSION + 1 }));
        backend.rows.set(ids.invalid, await rowOf({ ...scenePack(ids.invalid), title: { text: 'x'.repeat(65) } }));
        // A pack filed under another pack's id.
        backend.rows.set(ids.misfiled, await rowOf(scenePack(ID_B)));

        const listing = await store.list();

        expect(listing.packs.map(stored => stored.pack)).toEqual([good]);
        expect(new Map(listing.unreadable.map(record => [record.key, record.reason]))).toEqual(new Map([
            [ids.shape, 'shape'],
            [ids.notJson, 'notJson'],
            [ids.damaged, 'damaged'],
            [ids.newer, 'newer'],
            [ids.invalid, 'invalid'],
            [ids.misfiled, 'shape'],
        ]));
        expect(listing.unreadable.every(record => record.store === 'packs')).toBe(true);
        expect(backend.rows.size).toBe(7);

        expect(captureMessage).toHaveBeenCalledTimes(6);
        for (const [, context] of captureMessage.mock.calls as [string, { tags: Record<string, string>; level: string }][]) {
            expect(context.level).toBe('warning');
            expect(context.tags['where']).toBe(UNREADABLE_REPORT_WHERE);
            expect(context.tags['store']).toBe('packs');
        }
        const sent = JSON.stringify(captureMessage.mock.calls);
        expect(sent).not.toContain('secret');
        for (const id of Object.values(ids)) expect(sent).not.toContain(id);

        // Listing again, or reading one directly, reports nothing new.
        await store.list();
        expect(await store.get(ids.newer)).toEqual({ ok: false, reason: 'unreadable', record: { store: 'packs', key: ids.newer, reason: 'newer' } });
        expect(captureMessage).toHaveBeenCalledTimes(6);

        // The player can still delete one by its key.
        await store.delete(ids.shape);
        expect(backend.rows.has(ids.shape)).toBe(false);
    });

    it('is unavailable, and empty, with no IndexedDB', async () => {
        const { store } = setup(null);
        expect(store.available).toBe(false);
        expect(await store.list()).toEqual({ packs: [], unreadable: [] });
        expect(await store.get(ID_A)).toEqual({ ok: false, reason: 'unavailable' });
        expect(await store.save(scenePack())).toEqual({ ok: false, reason: 'unavailable' });
        expect(await store.usage()).toEqual({ usedBytes: 0, limitBytes: BALANCE.playerStories.packStoreBytes });
        await expect(store.delete(ID_A)).resolves.toBeUndefined();
    });
});
