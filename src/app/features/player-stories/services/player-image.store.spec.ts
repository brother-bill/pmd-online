import { Blob as NodeBlob } from 'node:buffer';
import { TestBed } from '@angular/core/testing';
import { SCENE_PACK_LIMITS, toHex, type ScenePack } from '@singularity/pmd-contracts';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { PLAYER_STORY_BINDING_BACKEND, PLAYER_STORY_IMAGE_BACKEND, PlayerImageStore, bindingKey, imagesNoPackUses, readPngHeader, type StoredImageRow } from './player-image.store';
import { MemoryRowBackend, UNREADABLE_REPORT_WHERE, type PlayerStoriesRowBackend } from './player-stories-db';
import { PACK_ID_A, PACK_ID_B, blobBytes, pngBytes, scenePack } from './player-stories.testing';

/**
 * PS-7 (doc 90 §6, §8): the picture store over its memory backend. Round
 * trip by content hash, the store's limit, and each kind of row that is
 * skipped and reported. Two tabs over a real IndexedDB are
 * `player-stories-db.spec.ts`.
 */

async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
    return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
}

function setup(backend: PlayerStoriesRowBackend | null = new MemoryRowBackend(), bindings: PlayerStoriesRowBackend | null = new MemoryRowBackend()) {
    const captureMessage = vi.fn();
    TestBed.configureTestingModule({
        providers: [
            { provide: PLAYER_STORY_IMAGE_BACKEND, useValue: backend },
            { provide: PLAYER_STORY_BINDING_BACKEND, useValue: bindings },
            { provide: CrashReportService, useValue: { captureMessage } },
        ],
    });
    return { store: TestBed.inject(PlayerImageStore), captureMessage };
}

describe('PlayerImageStore', () => {
    it('round-trips a PNG under the SHA-256 of its bytes, its size read from its own header', async () => {
        const backend = new MemoryRowBackend();
        const { store } = setup(backend);
        const png = pngBytes(320, 180, 7);
        const hash = await sha256(png);

        const put = await store.put(png);

        expect(put).toEqual({ ok: true, hash, width: 320, height: 180, bytes: png.byteLength, alreadyStored: false });
        expect([...backend.rows.keys()]).toEqual([hash]);
        // The caller's buffer is copied: changing it later changes nothing stored.
        png[40] = 99;

        const read = await store.get(hash);
        if (!read.ok) throw new Error(`read refused: ${read.reason}`);
        expect(read.image).toMatchObject({ hash, width: 320, height: 180, bytes: png.byteLength });
        expect(read.image.blob.type).toBe('image/png');
        const stored = new Uint8Array(await blobBytes(read.image.blob));
        expect(await sha256(stored)).toBe(hash);

        expect((await store.list()).images).toEqual([{ hash, width: 320, height: 180, bytes: png.byteLength, savedAt: read.image.savedAt }]);
    });

    it('stores the same picture once, and takes a Blob or an ArrayBuffer as well as bytes', async () => {
        const backend = new MemoryRowBackend();
        const { store } = setup(backend);
        const png = pngBytes(16, 16, 1);

        const first = await store.put(png);
        // A browser's Blob (OffscreenCanvas.convertToBlob's); jsdom's has no arrayBuffer().
        const again = await store.put(new NodeBlob([png.slice()], { type: 'image/png' }) as unknown as Blob);
        const asBuffer = await store.put(png.slice().buffer);

        expect(first.ok && first.alreadyStored).toBe(false);
        expect(again.ok && again.alreadyStored).toBe(true);
        expect(asBuffer.ok && asBuffer.alreadyStored).toBe(true);
        expect(backend.rows.size).toBe(1);
    });

    it('refuses what is not a PNG, or is bigger than a re-encoded picture can be', async () => {
        const { store } = setup();
        const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array<number>(40).fill(0)]);
        const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
        const noIhdr = pngBytes(10, 10);
        noIhdr.set([0x49, 0x44, 0x41, 0x54], 12);

        expect(await store.put(jpeg)).toEqual({ ok: false, reason: 'notPng' });
        expect(await store.put(svg)).toEqual({ ok: false, reason: 'notPng' });
        expect(await store.put(noIhdr)).toEqual({ ok: false, reason: 'notPng' });
        expect(await store.put(pngBytes(0, 10))).toEqual({ ok: false, reason: 'notPng' });
        expect(await store.put(pngBytes(SCENE_PACK_LIMITS.imageWidth + 1, 10))).toEqual({ ok: false, reason: 'tooBig', width: 641, height: 10 });
        expect(await store.put(pngBytes(10, SCENE_PACK_LIMITS.imageHeight + 1))).toEqual({ ok: false, reason: 'tooBig', width: 10, height: 361 });
        expect((await store.put(pngBytes(SCENE_PACK_LIMITS.imageWidth, SCENE_PACK_LIMITS.imageHeight))).ok).toBe(true);
    });

    it('refuses a picture that would take the store over its limit', async () => {
        const limit = BALANCE.playerStories.imageStoreBytes;
        const backend = new MemoryRowBackend();
        const { store } = setup(backend);
        const png = pngBytes(8, 8, 3);
        backend.rows.set('f'.repeat(64), { hash: 'f'.repeat(64), bytes: limit - png.byteLength + 1 });

        expect(await store.put(png)).toEqual({ ok: false, reason: 'quota', usedBytes: limit - png.byteLength + 1, limitBytes: limit });

        backend.rows.set('f'.repeat(64), { hash: 'f'.repeat(64), bytes: limit - png.byteLength });
        expect((await store.put(png)).ok).toBe(true);
        expect(await store.usage()).toEqual({ usedBytes: limit, limitBytes: limit });
        // A picture already stored costs nothing to put again, even at the limit.
        expect((await store.put(png)).ok).toBe(true);
    });

    it('answers deviceFull when the browser refuses the write for space', async () => {
        const backend = new MemoryRowBackend();
        const { store } = setup(backend);
        vi.spyOn(backend, 'write').mockRejectedValueOnce(new DOMException('full', 'QuotaExceededError'));
        expect(await store.put(pngBytes(4, 4))).toEqual({ ok: false, reason: 'deviceFull' });
    });

    it('skips each kind of unreadable row, keeps it, and reports it once a session by store and reason only', async () => {
        const backend = new MemoryRowBackend();
        const { store, captureMessage } = setup(backend);
        const good = await store.put(pngBytes(4, 4, 1));
        if (!good.ok) throw new Error('put refused');

        const plant = async (fill: number, change: (row: StoredImageRow) => Record<string, unknown>): Promise<string> => {
            const png = pngBytes(4, 4, fill);
            const hash = await sha256(png);
            const row: StoredImageRow = { hash, bytes: png.byteLength, png: png.buffer, width: 4, height: 4, savedAt: 1 };
            backend.rows.set(hash, change(row));
            return hash;
        };
        const shape = await plant(2, row => ({ ...row, png: 'not bytes' }));
        const misfiled = await plant(3, row => ({ ...row, hash: 'a'.repeat(64) }));
        const notPng = await plant(4, row => {
            const bytes = new Uint8Array(row.png.slice(0));
            bytes[1] = 0;
            return { ...row, png: bytes.buffer };
        });
        const flipped = await plant(5, row => {
            const bytes = new Uint8Array(row.png.slice(0));
            bytes[50] ^= 0xff;
            return { ...row, png: bytes.buffer };
        });
        const lies = await plant(6, row => ({ ...row, width: 640 }));

        const listing = await store.list();

        expect(listing.images.map(image => image.hash)).toEqual([good.hash]);
        expect(new Map(listing.unreadable.map(record => [record.key, record.reason]))).toEqual(new Map([
            [shape, 'shape'],
            [misfiled, 'shape'],
            [notPng, 'notPng'],
            [flipped, 'damaged'],
            [lies, 'damaged'],
        ]));
        expect(backend.rows.size).toBe(6);
        expect(captureMessage).toHaveBeenCalledTimes(5);
        for (const [, context] of captureMessage.mock.calls as [string, { tags: Record<string, string> }][]) {
            expect(context.tags).toEqual({ where: UNREADABLE_REPORT_WHERE, store: 'images', reason: expect.any(String) as string });
        }

        expect(await store.get(flipped)).toEqual({ ok: false, reason: 'unreadable', record: { store: 'images', key: flipped, reason: 'damaged' } });
        expect(captureMessage).toHaveBeenCalledTimes(5);
        await store.delete(flipped);
        expect(await store.get(flipped)).toEqual({ ok: false, reason: 'missing' });
    });

    it('is unavailable with no IndexedDB, but still refuses a non-PNG for what it is', async () => {
        const { store } = setup(null);
        expect(store.available).toBe(false);
        expect(await store.put(pngBytes(4, 4))).toEqual({ ok: false, reason: 'unavailable' });
        expect(await store.put(new Uint8Array(40))).toEqual({ ok: false, reason: 'notPng' });
        expect(await store.get('a'.repeat(64))).toEqual({ ok: false, reason: 'unavailable' });
        expect(await store.list()).toEqual({ images: [], unreadable: [] });
    });
});

describe('PlayerImageStore: slots and bindings (PS-11)', () => {
    const slotOf = (hash: string, id = 'picture-1') => ({ id, hash });

    it('shows a slot its own picture when this device holds it', async () => {
        const { store } = setup();
        const put = await store.put(pngBytes(320, 180, 1));
        if (!put.ok) throw new Error(put.reason);
        const read = await store.forSlot(PACK_ID_A, slotOf(put.hash));
        expect(read.ok && [read.source, read.image.hash, read.image.width]).toEqual(['own', put.hash, 320]);
    });

    it('fills a slot this device lacks with the picture bound to it by the pack\'s id, and only for that pack', async () => {
        const bindings = new MemoryRowBackend();
        const { store } = setup(new MemoryRowBackend(), bindings);
        const theirs = 'f'.repeat(64);
        expect(await store.forSlot(PACK_ID_A, slotOf(theirs))).toEqual({ ok: false, reason: 'missing' });

        const mine = await store.put(pngBytes(64, 48, 2));
        if (!mine.ok) throw new Error(mine.reason);
        expect(await store.bind(PACK_ID_A, 'picture-1', mine.hash)).toEqual({ ok: true });
        expect([...bindings.rows.keys()]).toEqual([bindingKey(PACK_ID_A, 'picture-1')]);

        const read = await store.forSlot(PACK_ID_A, slotOf(theirs));
        // The bound picture keeps its own size: the stage scales to the picture drawn.
        expect(read.ok && [read.source, read.image.hash, read.image.width, read.image.height]).toEqual(['bound', mine.hash, 64, 48]);
        // Another pack, or another slot, is not filled by it.
        expect(await store.forSlot(PACK_ID_B, slotOf(theirs))).toEqual({ ok: false, reason: 'missing' });
        expect(await store.forSlot(PACK_ID_A, slotOf(theirs, 'picture-2'))).toEqual({ ok: false, reason: 'missing' });
        expect(await store.bindings(PACK_ID_A)).toEqual([{ packId: PACK_ID_A, slotId: 'picture-1', hash: mine.hash }]);
        expect(await store.bindings(PACK_ID_B)).toEqual([]);

        // Binding again replaces; unbinding leaves the picture stored and the slot missing.
        const other = await store.put(pngBytes(8, 8, 3));
        if (!other.ok) throw new Error(other.reason);
        await store.bind(PACK_ID_A, 'picture-1', other.hash);
        const again = await store.forSlot(PACK_ID_A, slotOf(theirs));
        expect(again.ok && again.image.hash).toBe(other.hash);
        await store.unbind(PACK_ID_A, 'picture-1');
        expect(await store.forSlot(PACK_ID_A, slotOf(theirs))).toEqual({ ok: false, reason: 'missing' });
        expect((await store.get(other.hash)).ok).toBe(true);
    });

    it('prefers the slot\'s own picture over a binding, and calls a bound picture since deleted missing', async () => {
        const { store } = setup();
        const own = await store.put(pngBytes(16, 16, 4));
        const bound = await store.put(pngBytes(16, 16, 5));
        if (!own.ok || !bound.ok) throw new Error('put refused');
        await store.bind(PACK_ID_A, 'picture-1', bound.hash);
        const read = await store.forSlot(PACK_ID_A, slotOf(own.hash));
        expect(read.ok && read.source).toBe('own');

        await store.delete(bound.hash);
        expect(await store.forSlot(PACK_ID_A, slotOf('e'.repeat(64)))).toEqual({ ok: false, reason: 'missing' });
    });

    it('skips and reports a binding row that is not one, never its key', async () => {
        const bindings = new MemoryRowBackend();
        const { store, captureMessage } = setup(new MemoryRowBackend(), bindings);
        bindings.rows.set(bindingKey(PACK_ID_A, 'picture-1'), { hash: 'not hex', packId: PACK_ID_A, slotId: 'picture-1' });
        bindings.rows.set(bindingKey(PACK_ID_A, 'picture-2'), { hash: 'a'.repeat(64), packId: PACK_ID_B, slotId: 'picture-2' });
        expect(await store.bindings()).toEqual([]);
        expect(await store.forSlot(PACK_ID_A, slotOf('c'.repeat(64)))).toEqual({ ok: false, reason: 'missing' });
        expect(captureMessage).toHaveBeenCalledTimes(2);
        expect(captureMessage.mock.calls[0]![1]).toMatchObject({ tags: { where: UNREADABLE_REPORT_WHERE, store: 'bindings', reason: 'shape' } });
        expect(JSON.stringify(captureMessage.mock.calls)).not.toContain(PACK_ID_A);
    });

    it('binds nothing where this device keeps no pictures', async () => {
        const { store } = setup(null, null);
        expect(await store.bind(PACK_ID_A, 'picture-1', 'a'.repeat(64))).toEqual({ ok: false, reason: 'unavailable' });
        expect(await store.forSlot(PACK_ID_A, slotOf('a'.repeat(64)))).toEqual({ ok: false, reason: 'unavailable' });
        expect(await store.bindings()).toEqual([]);
    });
});

describe('imagesNoPackUses', () => {
    it('counts a picture bound to a stored pack\'s slot as used, and one bound to a deleted pack as not', () => {
        const packs: ScenePack[] = [scenePack(PACK_ID_A, 'One.')];
        const images = ['a', 'b', 'c'].map(c => ({ hash: c.repeat(64) }));
        const bindings = [
            { packId: PACK_ID_A, slotId: 'picture-1', hash: 'a'.repeat(64) },
            { packId: PACK_ID_B, slotId: 'picture-1', hash: 'b'.repeat(64) },
        ];
        expect(imagesNoPackUses(images, packs, bindings)).toEqual([{ hash: 'b'.repeat(64) }, { hash: 'c'.repeat(64) }]);
    });

    it('lists the pictures no pack names in a slot', () => {
        const slot = (id: string, hash: string) => ({ id, hash, alt: { text: 'A picture' }, width: 4, height: 4 });
        const packs: ScenePack[] = [
            scenePack(undefined, 'One.', { images: [slot('p', 'a'.repeat(64))] }),
            scenePack('6a1d0c9e-2b3f-4a5c-9d8e-7f6a5b4c3d21', 'Two.', { images: [slot('q', 'b'.repeat(64))] }),
        ];
        const images = ['a', 'b', 'c'].map(c => ({ hash: c.repeat(64) }));

        expect(imagesNoPackUses(images, packs)).toEqual([{ hash: 'c'.repeat(64) }]);
    });
});

describe('readPngHeader', () => {
    it('reads the width and height a PNG names, and nothing from a short or foreign file', () => {
        expect(readPngHeader(pngBytes(640, 360))).toEqual({ width: 640, height: 360 });
        expect(readPngHeader(pngBytes(640, 360).subarray(0, 20))).toBeNull();
        expect(readPngHeader(new Uint8Array(0))).toBeNull();
    });
});
