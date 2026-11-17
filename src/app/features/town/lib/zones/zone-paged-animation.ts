import type { GameObjects, Scene } from 'phaser';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { ZonePagedFrames } from '../../../../shared/config/zones/zone-contract';

let owner = 0;
export interface PagedZoneLayer { sprite: GameObjects.Sprite; destroy(): void; setReducedMotion(reduced: boolean): void }

/** Original delays, without Phaser's additional base msPerFrame duration. */
export function zoneFrameAt(durations: readonly number[], elapsed: number): number {
    const cycle = durations.reduce((sum, duration) => sum + duration, 0);
    let position = ((elapsed % cycle) + cycle) % cycle;
    for (let i = 0; i < durations.length; i++) {
        if (position < durations[i]) return i;
        position -= durations[i];
    }
    return 0;
}

function object(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null;
}

/** Reject trimmed/rotated/cached metadata that disagrees with the native export. */
export function validZoneAtlas(data: unknown, frames: ZonePagedFrames, page: number): data is object {
    if (!object(data) || !object(data['frames']) || Array.isArray(data['frames'])) return false;
    const atlas = data['frames'];
    const size = frames.pages[page];
    if (!size || frames.locations.length !== frames.count) return false;
    const expected = frames.locations.filter(location => location.page === page).length;
    if (Object.keys(atlas).length !== expected) return false;
    for (let i = 0; i < frames.count; i++) {
        const location = frames.locations[i];
        if (!location) return false;
        if (location.page !== page) continue;
        if (!Number.isSafeInteger(location.x) || !Number.isSafeInteger(location.y)
            || location.x < 0 || location.y < 0
            || location.x + frames.frameW > size.width || location.y + frames.frameH > size.height) return false;
        const entry = atlas[String(i)];
        if (!object(entry) || !object(entry['frame']) || !object(entry['sourceSize'])) return false;
        const rect = entry['frame'], source = entry['sourceSize'];
        if (entry['rotated'] !== false || entry['trimmed'] !== false
            || rect['x'] !== location.x || rect['y'] !== location.y
            || rect['w'] !== frames.frameW || rect['h'] !== frames.frameH
            || source['w'] !== frames.frameW || source['h'] !== frames.frameH) return false;
    }
    return true;
}

function decode(blob: Blob, signal: AbortSignal): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const image = new Image();
        const url = URL.createObjectURL(blob);
        let settled = false;
        const finish = (error?: Error) => {
            if (settled) return;
            settled = true;
            image.onload = null; image.onerror = null;
            signal.removeEventListener('abort', abort);
            URL.revokeObjectURL(url);
            if (error) { image.src = ''; reject(error); } else resolve(image);
        };
        const abort = () => finish(new Error('page load cancelled'));
        image.crossOrigin = 'anonymous';
        image.onload = () => finish();
        image.onerror = () => finish(new Error('page decode failed'));
        signal.addEventListener('abort', abort, { once: true });
        if (signal.aborted) abort(); else image.src = url;
    });
}

/** Own fetch/decode/atlas textures: never reset a scene's shared asset loader. */
export async function mountPagedZoneAnimation(
    scene: Scene, frames: ZonePagedFrames, url: (key: string) => string,
    opts: { reducedMotion: boolean; depth: number; signal?: AbortSignal;
        isCurrent?: () => boolean; onFrame?: (sprite: GameObjects.Sprite) => void },
): Promise<PagedZoneLayer | null> {
    // The registry's still is frame zero; reduced motion needs no atlas/GPU pages.
    if (opts.reducedMotion) return null;
    if (frames.count < 1 || frames.locations.length !== frames.count
        || frames.durationsMs.length !== frames.count
        || frames.durationsMs.some(delay => !Number.isFinite(delay) || delay <= 0)) return null;
    const controller = new AbortController();
    const id = ++owner, keys: string[] = [];
    let sprite: GameObjects.Sprite | undefined, destroyed = false, elapsed = 0, current = 0, reduced = false;
    const available = () => !destroyed && (opts.isCurrent?.() ?? true);
    const update = (_time: number, delta: number) => {
        if (!available()) { destroy(); return; }
        if (reduced) return;
        elapsed += delta;
        const next = zoneFrameAt(frames.durationsMs, elapsed);
        if (next === current || !sprite) return;
        current = next;
        sprite.setTexture(keys[frames.locations[next].page], String(next));
        opts.onFrame?.(sprite);
    };
    const destroy = () => {
        if (destroyed) return;
        destroyed = true; controller.abort(); clearTimeout(timer);
        scene.events.off('update', update); scene.events.off('shutdown', destroy);
        opts.signal?.removeEventListener('abort', destroy);
        sprite?.destroy();
        for (const key of keys) if (scene.textures.exists(key)) scene.textures.remove(key);
    };
    const timer = setTimeout(destroy, BALANCE.cutsceneBeatDeadlineMs);
    scene.events.once('shutdown', destroy);
    opts.signal?.addEventListener('abort', destroy, { once: true });
    if (opts.signal?.aborted) destroy();
    try {
        for (let page = 0; page < frames.pages.length; page++) {
            if (!available()) { destroy(); return null; }
            const metadata = frames.pages[page];
            const [png, json] = await Promise.all([
                fetch(url(metadata.image), { signal: controller.signal, mode: 'cors' }),
                fetch(url(metadata.atlas), { signal: controller.signal, mode: 'cors' }),
            ]);
            if (!png.ok || !json.ok) throw new Error('page asset unavailable');
            const data: unknown = await json.json();
            if (!validZoneAtlas(data, frames, page)) throw new Error('invalid native atlas');
            const image = await decode(await png.blob(), controller.signal);
            if (!available()) { destroy(); return null; }
            if (image.naturalWidth !== metadata.width || image.naturalHeight !== metadata.height)
                throw new Error('page image size mismatch');
            const key = `zone-page:${id}:${page}`;
            if (scene.textures.exists(key)) throw new Error('page key collision');
            keys.push(key);
            if (!scene.textures.addAtlas(key, image, data)) throw new Error('atlas creation failed');
        }
        if (!available()) { destroy(); return null; }
        sprite = scene.add.sprite(0, 0, keys[frames.locations[0].page], '0').setOrigin(0).setDepth(opts.depth);
        clearTimeout(timer);
        scene.events.on('update', update);
        return { sprite, destroy, setReducedMotion: value => {
            reduced = value;
            if (!value || !sprite || destroyed) return;
            elapsed = 0; current = 0;
            sprite.setTexture(keys[frames.locations[0].page], '0');
            opts.onFrame?.(sprite);
        } };
    } catch {
        destroy(); return null;
    }
}
