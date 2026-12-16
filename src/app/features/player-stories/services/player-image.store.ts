import { Injectable, InjectionToken, inject } from '@angular/core';
import { SCENE_PACK_LIMITS, toHex, type ScenePack, type ScenePackImageSlot } from '@singularity/pmd-contracts';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { isQuotaExceededError } from '../../../core/services/database/save-storage-unavailable';
import { BALANCE } from '../../../shared/config/balance.config';
import { isRecord } from '../../../shared/lib/util/is-record';
import {
    PLAYER_STORIES_DATABASE,
    UnreadableReporter,
    type PlayerStoriesRowBackend,
    type UnreadableReason,
    type UnreadableRecord,
} from './player-stories-db';
import type { StoreUsage } from './player-story.store';

/**
 * A picture as it sits in the `images` store (doc 90 §6, §8): the
 * re-encoded PNG's bytes, keyed by their SHA-256. Stored as an
 * `ArrayBuffer`, which every IndexedDB clones alike, and handed out as an
 * `image/png` Blob. `width` and `height` are read from the PNG's own header
 * when it is stored, never taken from the caller.
 */
export interface StoredImageRow {
    readonly hash: string;
    readonly bytes: number;
    readonly png: ArrayBuffer;
    readonly width: number;
    readonly height: number;
    readonly savedAt: number;
}

/** A picture's facts without its bytes: the editor's list of what to delete when the store is full. */
export interface StoredImageInfo {
    readonly hash: string;
    readonly bytes: number;
    readonly width: number;
    readonly height: number;
    readonly savedAt: number;
}

export interface StoredImage extends StoredImageInfo {
    readonly blob: Blob;
}

export interface ImageListing {
    readonly images: readonly StoredImageInfo[];
    readonly unreadable: readonly UnreadableRecord[];
}

export type ImageRead =
    | { readonly ok: true; readonly image: StoredImage }
    | { readonly ok: false; readonly reason: 'missing' | 'unavailable' }
    | { readonly ok: false; readonly reason: 'unreadable'; readonly record: UnreadableRecord };

export type ImagePut =
    /** Stored, or already stored under the same hash (`alreadyStored`), which costs nothing more. */
    | { readonly ok: true; readonly hash: string; readonly width: number; readonly height: number; readonly bytes: number; readonly alreadyStored: boolean }
    /** Not a PNG by its signature and header. The store keeps only what PS-11's re-encode wrote. */
    | { readonly ok: false; readonly reason: 'notPng' }
    /** Larger than a re-encoded picture can be (`SCENE_PACK_LIMITS.imageWidth` × `imageHeight`). */
    | { readonly ok: false; readonly reason: 'tooBig'; readonly width: number; readonly height: number }
    /** Over `BALANCE.playerStories.imageStoreBytes` with the other pictures. */
    | { readonly ok: false; readonly reason: 'quota'; readonly usedBytes: number; readonly limitBytes: number }
    | { readonly ok: false; readonly reason: 'deviceFull' }
    | { readonly ok: false; readonly reason: 'unavailable' };

/** The `images` store's rows: IndexedDB in the browser, `MemoryRowBackend` in specs, null with no IndexedDB. */
export const PLAYER_STORY_IMAGE_BACKEND = new InjectionToken<PlayerStoriesRowBackend | null>('PLAYER_STORY_IMAGE_BACKEND', {
    providedIn: 'root',
    factory: () => inject(PLAYER_STORIES_DATABASE)?.rows('images') ?? null,
});

/** The `bindings` store's rows (PS-11), beside the pictures' own. */
export const PLAYER_STORY_BINDING_BACKEND = new InjectionToken<PlayerStoriesRowBackend | null>('PLAYER_STORY_BINDING_BACKEND', {
    providedIn: 'root',
    factory: () => inject(PLAYER_STORIES_DATABASE)?.rows('bindings') ?? null,
});

/**
 * One of this device's pictures filling a slot of somebody else's pack
 * (doc 90 §6): an importer's or a guest's own choice for a picture that
 * never travels. Keyed by the pack's id and the slot's, so the pack itself,
 * and its hash, stay as they arrived. `hash` is the picture's key in the
 * `images` store, and a binding costs nothing against its limit.
 */
export interface StoredBindingRow {
    readonly hash: string;
    readonly bytes: 0;
    readonly packId: string;
    readonly slotId: string;
    readonly savedAt: number;
}

export interface SlotBinding {
    readonly packId: string;
    readonly slotId: string;
    readonly hash: string;
}

/**
 * Where a slot's picture on this device came from: `own` is the very
 * picture the slot names (its maker's device, or a picture this device
 * holds by the same hash), `bound` is one this device's player chose for it.
 */
export type SlotPictureSource = 'own' | 'bound';

export type SlotPictureRead =
    | { readonly ok: true; readonly image: StoredImage; readonly source: SlotPictureSource }
    | { readonly ok: false; readonly reason: 'missing' | 'unavailable' };

export type BindOutcome = { readonly ok: true } | { readonly ok: false; readonly reason: 'deviceFull' | 'unavailable' };

/**
 * The player's own pictures on this device (doc 90 §6, §8, PS-7), and
 * which of them fills a slot of a pack made elsewhere (PS-11). They
 * never leave it: an export and a party carry the pack's slot, never these
 * bytes. Content-addressed, so the same picture in two packs is stored
 * once, and a slot's `hash` is the key it is read by.
 *
 * Reading trusts nothing: a row whose shape, PNG header or hash is wrong is
 * skipped, listed in `unreadable` and filed with the crash reporter once a
 * session, as `PlayerStoryStore` does for packs. The store's byte limit is
 * checked in the write's own transaction, so two tabs adding a picture at
 * once cannot both pass it.
 */
@Injectable({ providedIn: 'root' })
export class PlayerImageStore {
    private readonly backend = inject(PLAYER_STORY_IMAGE_BACKEND);
    private readonly bindingBackend = inject(PLAYER_STORY_BINDING_BACKEND);
    private readonly reporter = new UnreadableReporter(inject(CrashReportService));

    get available(): boolean {
        return this.backend !== null;
    }

    /** Store a re-encoded PNG (doc 90 §6 step 5), under the SHA-256 of its bytes. */
    async put(png: Blob | ArrayBuffer | Uint8Array): Promise<ImagePut> {
        const bytes = await copyBytes(png);
        const header = readPngHeader(bytes);
        if (!header) return { ok: false, reason: 'notPng' };
        if (header.width > SCENE_PACK_LIMITS.imageWidth || header.height > SCENE_PACK_LIMITS.imageHeight) {
            return { ok: false, reason: 'tooBig', width: header.width, height: header.height };
        }
        if (!this.backend) return { ok: false, reason: 'unavailable' };
        const hash = await sha256Hex(bytes);
        const row: StoredImageRow = {
            hash,
            bytes: bytes.byteLength,
            png: bytes.buffer,
            width: header.width,
            height: header.height,
            savedAt: Date.now(),
        };
        const limitBytes = BALANCE.playerStories.imageStoreBytes;
        try {
            const outcome = await this.backend.write(hash, row, { keepExisting: true, maxBytes: limitBytes });
            switch (outcome.kind) {
                case 'written':
                case 'unchanged':
                    return {
                        ok: true,
                        hash,
                        width: header.width,
                        height: header.height,
                        bytes: row.bytes,
                        alreadyStored: outcome.kind === 'unchanged',
                    };
                case 'quota':
                    return { ok: false, reason: 'quota', usedBytes: outcome.usedBytes, limitBytes };
                case 'conflict':
                    // `keepExisting` with no `expect` never conflicts; a row
                    // at this key is the same picture.
                    return { ok: true, hash, width: header.width, height: header.height, bytes: row.bytes, alreadyStored: true };
            }
        } catch (error) {
            if (isQuotaExceededError(error)) return { ok: false, reason: 'deviceFull' };
            throw error;
        }
    }

    async get(hash: string): Promise<ImageRead> {
        if (!this.backend) return { ok: false, reason: 'unavailable' };
        const value = await this.backend.read(hash);
        if (value === undefined) return { ok: false, reason: 'missing' };
        const read = await readImageRow(hash, value);
        if (read.ok) return { ok: true, image: { ...infoOf(read.row), blob: new Blob([read.row.png], { type: 'image/png' }) } };
        const record: UnreadableRecord = { store: 'images', key: hash, reason: read.reason };
        this.reporter.report([record]);
        return { ok: false, reason: 'unreadable', record };
    }

    /** Every readable picture's facts, newest first, and every row that was skipped. */
    async list(): Promise<ImageListing> {
        if (!this.backend) return { images: [], unreadable: [] };
        const images: StoredImageInfo[] = [];
        const unreadable: UnreadableRecord[] = [];
        for (const row of await this.backend.readAll()) {
            const read = await readImageRow(row.key, row.value);
            if (read.ok) images.push(infoOf(read.row));
            else unreadable.push({ store: 'images', key: row.key, reason: read.reason });
        }
        this.reporter.report(unreadable);
        images.sort((a, b) => b.savedAt - a.savedAt || a.hash.localeCompare(b.hash));
        return { images, unreadable };
    }

    /** Remove a picture, readable or not, by its hash. */
    async delete(hash: string): Promise<void> {
        await this.backend?.delete(hash);
    }

    async usage(): Promise<StoreUsage> {
        return { usedBytes: (await this.backend?.usedBytes()) ?? 0, limitBytes: BALANCE.playerStories.imageStoreBytes };
    }

    // ── slots and bindings (PS-11) ─────────────────────────────────────

    /**
     * The picture this device shows for `slot` of pack `packId` (doc 90
     * §6): the slot's own picture when this device holds it, else the one
     * its player bound to the slot, else `missing`, which the stage draws
     * as the empty frame with the slot's words. A picture whose row is
     * unreadable counts as missing here, and is reported by `get`.
     */
    async forSlot(packId: string, slot: Pick<ScenePackImageSlot, 'id' | 'hash'>): Promise<SlotPictureRead> {
        if (!this.backend) return { ok: false, reason: 'unavailable' };
        const own = await this.get(slot.hash);
        if (own.ok) return { ok: true, image: own.image, source: 'own' };
        const bound = await this.boundHash(packId, slot.id);
        if (bound === null || bound === slot.hash) return { ok: false, reason: 'missing' };
        const read = await this.get(bound);
        return read.ok ? { ok: true, image: read.image, source: 'bound' } : { ok: false, reason: 'missing' };
    }

    /**
     * Fill slot `slotId` of pack `packId` with this device's picture `hash`
     * (already `put`), replacing any picture bound there before. The pack is
     * not touched.
     */
    async bind(packId: string, slotId: string, hash: string): Promise<BindOutcome> {
        if (!this.bindingBackend) return { ok: false, reason: 'unavailable' };
        const row: StoredBindingRow = { hash, bytes: 0, packId, slotId, savedAt: Date.now() };
        try {
            await this.bindingBackend.write(bindingKey(packId, slotId), row, { maxBytes: Number.MAX_SAFE_INTEGER });
            return { ok: true };
        } catch (error) {
            if (isQuotaExceededError(error)) return { ok: false, reason: 'deviceFull' };
            throw error;
        }
    }

    /** Take this device's picture off slot `slotId` of pack `packId`; the picture itself stays stored. */
    async unbind(packId: string, slotId: string): Promise<void> {
        await this.bindingBackend?.delete(bindingKey(packId, slotId));
    }

    /** Every readable binding, or only pack `packId`'s; a row that is not one is skipped and reported. */
    async bindings(packId?: string): Promise<SlotBinding[]> {
        if (!this.bindingBackend) return [];
        const found: SlotBinding[] = [];
        const unreadable: UnreadableRecord[] = [];
        for (const row of await this.bindingBackend.readAll()) {
            const binding = readBindingRow(row.key, row.value);
            if (!binding) unreadable.push({ store: 'bindings', key: row.key, reason: 'shape' });
            else if (packId === undefined || binding.packId === packId) found.push(binding);
        }
        this.reporter.report(unreadable);
        return found;
    }

    private async boundHash(packId: string, slotId: string): Promise<string | null> {
        if (!this.bindingBackend) return null;
        const key = bindingKey(packId, slotId);
        const value = await this.bindingBackend.read(key);
        if (value === undefined) return null;
        const binding = readBindingRow(key, value);
        if (!binding) this.reporter.report([{ store: 'bindings', key, reason: 'shape' }]);
        return binding?.hash ?? null;
    }
}

/** A binding's key: the pack's id (a UUID) and the slot's id, which neither holds a `/`. */
export function bindingKey(packId: string, slotId: string): string {
    return `${packId}/${slotId}`;
}

const SHA256_HEX = /^[0-9a-f]{64}$/;

/** A stored binding back to its facts, or null when the row is not one or does not match its key. */
export function readBindingRow(key: string, value: unknown): SlotBinding | null {
    if (!isRecord(value)) return null;
    const { hash, packId, slotId } = value;
    if (typeof hash !== 'string' || !SHA256_HEX.test(hash)) return null;
    if (typeof packId !== 'string' || typeof slotId !== 'string' || bindingKey(packId, slotId) !== key) return null;
    return { packId, slotId, hash };
}

/**
 * The pictures no pack names in a slot, or fills a slot of through a
 * binding: what the editor offers to delete when the store is over its
 * limit (doc 90 §6 step 6). A binding counts only while its pack is
 * stored, so a deleted pack's bindings free their pictures.
 */
export function imagesNoPackUses<T extends { readonly hash: string }>(
    images: readonly T[],
    packs: readonly ScenePack[],
    bindings: readonly SlotBinding[] = [],
): T[] {
    const packIds = new Set(packs.map(pack => pack.id));
    const used = new Set([
        ...packs.flatMap(pack => pack.images.map(slot => slot.hash)),
        ...bindings.filter(binding => packIds.has(binding.packId)).map(binding => binding.hash),
    ]);
    return images.filter(image => !used.has(image.hash));
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
/** The signature, then the IHDR chunk's length (13), its type and its width and height. */
const PNG_HEADER_BYTES = 8 + 4 + 4 + 8;

/**
 * A PNG's size from its header: the eight-byte signature, then IHDR first
 * with its length of 13 (the PNG spec puts it first), its width and height
 * big-endian and neither zero. Null for anything else.
 */
export function readPngHeader(bytes: Uint8Array): { width: number; height: number } | null {
    if (bytes.byteLength < PNG_HEADER_BYTES) return null;
    if (PNG_SIGNATURE.some((byte, i) => bytes[i] !== byte)) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (view.getUint32(8) !== 13) return null;
    if (String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]) !== 'IHDR') return null;
    const width = view.getUint32(16);
    const height = view.getUint32(20);
    return width > 0 && height > 0 ? { width, height } : null;
}

type ImageRowRead = { readonly ok: true; readonly row: StoredImageRow } | { readonly ok: false; readonly reason: UnreadableReason };

/** A stored row back to a picture: its shape, its PNG header against its facts, and its bytes against its key. */
export async function readImageRow(key: string, value: unknown): Promise<ImageRowRead> {
    if (!isRecord(value) || !isArrayBuffer(value['png']) || value['hash'] !== key) return { ok: false, reason: 'shape' };
    const { png, bytes, width, height, savedAt } = value;
    if (typeof savedAt !== 'number' || !Number.isFinite(savedAt)) return { ok: false, reason: 'shape' };
    const view = new Uint8Array(png);
    const header = readPngHeader(view);
    if (!header) return { ok: false, reason: 'notPng' };
    if (bytes !== view.byteLength || width !== header.width || height !== header.height) return { ok: false, reason: 'damaged' };
    if ((await sha256Hex(view)) !== key) return { ok: false, reason: 'damaged' };
    return { ok: true, row: { hash: key, bytes: view.byteLength, png, width: header.width, height: header.height, savedAt } };
}

/** A copy of the bytes in a buffer of their own, so the stored row holds nothing else and nothing the caller later changes. */
async function copyBytes(source: Blob | ArrayBuffer | Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
    if (ArrayBuffer.isView(source)) return new Uint8Array(source);
    if (isArrayBuffer(source)) return new Uint8Array(source.slice(0));
    return new Uint8Array(await source.arrayBuffer());
}

/**
 * By its tag, not `instanceof`: a buffer cloned out of IndexedDB can come
 * from another realm's constructor (a worker, fake-indexeddb under jsdom).
 */
function isArrayBuffer(value: unknown): value is ArrayBuffer {
    return Object.prototype.toString.call(value) === '[object ArrayBuffer]';
}

function infoOf(row: StoredImageRow): StoredImageInfo {
    return { hash: row.hash, bytes: row.bytes, width: row.width, height: row.height, savedAt: row.savedAt };
}

async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
    return toHex(new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes)));
}
