import { SCENE_PACK_FORMAT, SCENE_PACK_VERSION, canonicalHash, canonicalJson, utf8, type ScenePack } from '@singularity/pmd-contracts';
import type { StoredPackRow } from './player-story.store';

/**
 * TEST-ONLY fixtures for the player-story stores' specs (PS-7): a valid
 * pack, a pack row as the store writes it, and PNG bytes with a real
 * header (the store reads the header and hashes the bytes; it never decodes
 * the picture).
 */

export const PACK_ID_A = '3f2b8c1e-9a4d-4e6b-8c2f-1d7a5e9b0c34';
export const PACK_ID_B = '6a1d0c9e-2b3f-4a5c-9d8e-7f6a5b4c3d21';

/** The smallest valid pack: one act, one scene, one narrator line saying `say`. */
export function scenePack(id = PACK_ID_A, say = 'Hello.', extra: Record<string, unknown> = {}): ScenePack {
    return {
        format: SCENE_PACK_FORMAT,
        version: SCENE_PACK_VERSION,
        id,
        title: { text: 'A pack' },
        lang: 'en',
        cast: [],
        premises: [],
        images: [],
        acts: [{
            id: 'a',
            title: { text: 'Act' },
            scenes: [{ id: 's', title: { text: 'Scene' }, stage: { blank: true }, blocks: [{ kind: 'line', who: 'narrator', say: { text: say } }] }],
        }],
        start: { act: 'a', scene: 's' },
        ...extra,
    } as ScenePack;
}

/** A row as `PlayerStoryStore.save` writes it, for planting one directly. */
export async function packRowOf(value: unknown, savedAt = 1): Promise<StoredPackRow> {
    const json = canonicalJson(value);
    return { json, hash: await canonicalHash(value), bytes: utf8(json).length, savedAt };
}

/**
 * PNG bytes: the signature, an IHDR chunk naming `width` × `height`, and
 * `body` bytes of `fill` after it, so two calls with different fills hash
 * differently.
 */
export function pngBytes(width: number, height: number, fill = 0, body = 64): Uint8Array<ArrayBuffer> {
    const bytes = new Uint8Array(8 + 25 + body);
    bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    const view = new DataView(bytes.buffer);
    view.setUint32(8, 13);
    bytes.set([0x49, 0x48, 0x44, 0x52], 12);
    view.setUint32(16, width);
    view.setUint32(20, height);
    bytes.set([8, 6, 0, 0, 0], 24);
    bytes.fill(fill, 33);
    return bytes;
}

/** A Blob's bytes. jsdom's Blob has no `arrayBuffer()`, but its FileReader reads one. */
export function blobBytes(blob: Blob): Promise<Uint8Array> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
        reader.onerror = () => reject(reader.error ?? new Error('blob unreadable'));
        reader.readAsArrayBuffer(blob);
    });
}
