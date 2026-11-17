import { liveZoneAnimation } from './live-zone-animation';
import { prefersReducedMotion, setReducedMotionOverride } from '../../../../shared/lib/motion/reduced-motion';
import { EventEmitter } from 'node:events';
import type { Scene } from 'phaser';
import { mountPagedZoneAnimation, validZoneAtlas, zoneFrameAt } from './zone-paged-animation';
import type { ZonePagedFrames } from '../../../../shared/config/zones/zone-contract';

const originalCreateUrl = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
const originalRevokeUrl = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');

const frames: ZonePagedFrames = {
    frameW: 16, frameH: 16, count: 3,
    pages: [0, 1].map(page => ({ image: `page-${page}.png`, atlas: `page-${page}.json`, width: 32, height: 16 })),
    locations: [{ page: 0, x: 0, y: 0 }, { page: 0, x: 16, y: 0 }, { page: 1, x: 0, y: 0 }],
    durationsMs: [60, 130, 200],
};
function atlas(page: number) {
    return { frames: Object.fromEntries(frames.locations.flatMap((location, i) => location.page === page ? [[String(i), {
        frame: { x: location.x, y: location.y, w: 16, h: 16 }, rotated: false, trimmed: false, sourceSize: { w: 16, h: 16 },
    }]] : [])) };
}
function harness() {
    const events = new EventEmitter(), textures = new Set<string>();
    const sprite = { setOrigin: vi.fn().mockReturnThis(), setDepth: vi.fn().mockReturnThis(),
        setTexture: vi.fn(), destroy: vi.fn() };
    const scene = { events, textures: { exists: (key: string) => textures.has(key),
        remove: vi.fn((key: string) => textures.delete(key)),
        addAtlas: vi.fn((key: string) => { textures.add(key); return {}; }) },
        add: { sprite: vi.fn(() => sprite) } };
    const request = vi.fn<typeof fetch>(async input => {
        const path = String(input);
        return new Response(path.endsWith('.json') ? JSON.stringify(atlas(path.includes('page-1') ? 1 : 0)) : 'png');
    });
    vi.stubGlobal('fetch', request);
    vi.stubGlobal('Image', class {
        naturalWidth = 32; naturalHeight = 16; crossOrigin = '';
        onload: (() => void) | null = null; onerror: (() => void) | null = null;
        set src(value: string) { if (value) queueMicrotask(() => this.onload?.()); }
    });
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:page') });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    const mount = (opts = {}) => mountPagedZoneAnimation(scene as unknown as Scene, frames, key => key,
        { reducedMotion: false, depth: -1, ...opts });
    return { events, textures, sprite, scene, request, mount };
}
afterEach(() => {
    vi.unstubAllGlobals(); vi.useRealTimers();
    if (originalCreateUrl) Object.defineProperty(URL, 'createObjectURL', originalCreateUrl);
    else Reflect.deleteProperty(URL, 'createObjectURL');
    if (originalRevokeUrl) Object.defineProperty(URL, 'revokeObjectURL', originalRevokeUrl);
    else Reflect.deleteProperty(URL, 'revokeObjectURL');
});

describe('native paged zone animation', () => {
    it('honors exact 60/130/200ms boundaries and loops without a synthetic fps', () => {
        expect([0, 59, 60, 189, 190, 389, 390, 450].map(time => zoneFrameAt(frames.durationsMs, time)))
            .toEqual([0, 0, 1, 1, 2, 2, 0, 1]);
    });
    it('switches pages at exact delays, invokes crop restoration, and releases owned textures once', async () => {
        const h = harness(), onFrame = vi.fn(), layer = await h.mount({ onFrame });
        expect(layer).not.toBeNull(); expect(h.textures.size).toBe(2);
        h.events.emit('update', 0, 60);
        expect(h.sprite.setTexture).toHaveBeenLastCalledWith(expect.stringMatching(/:0$/), '1');
        h.events.emit('update', 0, 130);
        expect(h.sprite.setTexture).toHaveBeenLastCalledWith(expect.stringMatching(/:1$/), '2');
        h.events.emit('update', 0, 200);
        expect(h.sprite.setTexture).toHaveBeenLastCalledWith(expect.stringMatching(/:0$/), '0');
        expect(onFrame).toHaveBeenCalledTimes(3);
        layer!.destroy(); layer!.destroy();
        expect(h.textures.size).toBe(0); expect(h.sprite.destroy).toHaveBeenCalledOnce();
        expect(h.events.listenerCount('update')).toBe(0);
        expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
    });
    it('freezes an already-mounted native layer at frame zero and resumes its original delays', async () => {
        const h = harness(), layer = await h.mount();
        h.events.emit('update', 0, 190);
        expect(h.sprite.setTexture).toHaveBeenLastCalledWith(expect.stringMatching(/:1$/), '2');
        layer!.setReducedMotion(true);
        expect(h.sprite.setTexture).toHaveBeenLastCalledWith(expect.stringMatching(/:0$/), '0');
        const frozenCalls = h.sprite.setTexture.mock.calls.length;
        h.events.emit('update', 0, 999);
        expect(h.sprite.setTexture).toHaveBeenCalledTimes(frozenCalls);
        layer!.setReducedMotion(false); h.events.emit('update', 0, 60);
        expect(h.sprite.setTexture).toHaveBeenLastCalledWith(expect.stringMatching(/:0$/), '1');
        layer!.destroy(); expect(h.textures.size).toBe(0);
    });
    it('mounts native pages only after an initially reduced in-game choice is disabled, then freezes live', async () => {
        setReducedMotionOverride(true);
        const h = harness();
        const owner = liveZoneAnimation(h.scene as unknown as Scene, {
            reducedMotion: prefersReducedMotion,
            load: (signal, isCurrent) => h.mount({ signal, isCurrent }),
        });
        await owner.ready;
        expect(h.request).not.toHaveBeenCalled();
        setReducedMotionOverride(false);
        await vi.waitFor(() => expect(h.textures.size).toBe(2));
        h.events.emit('update', 0, 190);
        expect(h.sprite.setTexture).toHaveBeenLastCalledWith(expect.stringMatching(/:1$/), '2');
        setReducedMotionOverride(true);
        expect(h.sprite.setTexture).toHaveBeenLastCalledWith(expect.stringMatching(/:0$/), '0');
        const frozenCalls = h.sprite.setTexture.mock.calls.length;
        h.events.emit('update', 0, 1000);
        expect(h.sprite.setTexture).toHaveBeenCalledTimes(frozenCalls);
        setReducedMotionOverride(false); h.events.emit('update', 0, 60);
        expect(h.sprite.setTexture).toHaveBeenLastCalledWith(expect.stringMatching(/:0$/), '1');
        h.events.emit('shutdown'); owner.destroy();
        expect(h.textures.size).toBe(0); expect(h.sprite.destroy).toHaveBeenCalledOnce();
        const requests = h.request.mock.calls.length;
        setReducedMotionOverride(true); setReducedMotionOverride(false);
        expect(h.request).toHaveBeenCalledTimes(requests);
    });
    it('leaves the still frame zero untouched under reduced motion', async () => {
        const h = harness(); expect(await h.mount({ reducedMotion: true })).toBeNull();
        expect(h.request).not.toHaveBeenCalled(); expect(h.scene.add.sprite).not.toHaveBeenCalled();
    });
    it('rejects mismatched native atlas rectangles', async () => {
        const h = harness(), bad = atlas(0); bad.frames['0'].frame.w = 15;
        expect(validZoneAtlas(bad, frames, 0)).toBe(false);
        expect(validZoneAtlas({ frames: { ...atlas(0).frames, unexpected: atlas(0).frames['0'] } }, frames, 0)).toBe(false);
        h.request.mockResolvedValue(new Response(JSON.stringify(bad)));
        expect(await h.mount()).toBeNull(); expect(h.textures.size).toBe(0);
    });
    it('cleans the first page when a later page fails', async () => {
        const h = harness(); h.request.mockImplementation(async input => {
            const path = String(input);
            if (path.includes('page-1')) return new Response('', { status: 404 });
            return new Response(path.endsWith('.json') ? JSON.stringify(atlas(0)) : 'png');
        });
        expect(await h.mount()).toBeNull(); expect(h.scene.textures.addAtlas).toHaveBeenCalledOnce();
        expect(h.textures.size).toBe(0); expect(h.scene.add.sprite).not.toHaveBeenCalled();
    });
    it('cancels a pending fetch on shutdown and never adds an atlas afterward', async () => {
        const h = harness(); h.request.mockImplementation((_input, init) => new Promise((_resolve, reject) => {
            init!.signal!.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
        }));
        const pending = h.mount(); h.events.emit('shutdown');
        expect(await pending).toBeNull(); expect(h.scene.textures.addAtlas).not.toHaveBeenCalled();
        expect(h.events.listenerCount('shutdown')).toBe(0);
    });
    it('cancels image decoding and ignores a late decode callback', async () => {
        const h = harness();
        let lateDecode: (() => void) | undefined;
        vi.stubGlobal('Image', class {
            naturalWidth = 32; naturalHeight = 16; crossOrigin = '';
            onload: (() => void) | null = null; onerror: (() => void) | null = null;
            set src(value: string) { if (value) lateDecode = this.onload ?? undefined; }
        });
        const pending = h.mount();
        await vi.waitFor(() => expect(lateDecode).toBeDefined());
        h.events.emit('shutdown');
        expect(await pending).toBeNull();
        lateDecode?.();
        expect(h.scene.textures.addAtlas).not.toHaveBeenCalled();
        expect(URL.revokeObjectURL).toHaveBeenCalledOnce();
    });

    it('rejects a stale scene visit after decode without retaining a page', async () => {
        const h = harness(); let current = true;
        h.request.mockImplementation(async input => {
            current = false;
            const path = String(input);
            return new Response(path.endsWith('.json') ? JSON.stringify(atlas(0)) : 'png');
        });
        expect(await h.mount({ isCurrent: () => current })).toBeNull();
        expect(h.scene.textures.addAtlas).not.toHaveBeenCalled(); expect(h.textures.size).toBe(0);
    });
    it('bounds a stalled fetch at the existing eight-second asset deadline', async () => {
        vi.useFakeTimers(); const h = harness();
        h.request.mockImplementation((_input, init) => new Promise((_resolve, reject) => {
            init!.signal!.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
        }));
        const pending = h.mount(); await vi.advanceTimersByTimeAsync(8000);
        expect(await pending).toBeNull(); expect(h.events.listenerCount('shutdown')).toBe(0);
    });
});
