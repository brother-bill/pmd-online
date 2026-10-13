import type Phaser from 'phaser';
import { BALANCE } from '../../config/balance.config';
import { duskPixels } from './dusk-pixels';
import type { DerivedResource, Point, TextureLease, WindowSeed } from './lighting.types';
import { softShadowMargin, softShadowPixels } from './soft-shadow';
import { windowMask } from './window-mask';

interface CacheEntry<T> {
    refs: number;
    bytes: number;
    ready: Promise<T | null>;
    resource?: T;
}
/** Reservation includes pending allocations. Live users are never evicted to make room. */
export class LightingTextureCache {
    private readonly entries = new Map<object | string, CacheEntry<DerivedResource>>();
    private dead = false;
    constructor(readonly budget = BALANCE.lighting.derivedBudgetBytes) {}
    get bytes(): number { return [...this.entries.values()].reduce((sum, entry) => sum + entry.bytes, 0); }

    acquire<T extends DerivedResource>(key: object | string, bytes: number, bake: () => T | Promise<T>): TextureLease<T> {
        let entry = this.entries.get(key) as CacheEntry<T> | undefined;
        if (!entry && !this.dead && Number.isSafeInteger(bytes) && bytes > 0 && bytes <= this.budget) {
            // Map insertion order is acquisition order; touching an entry refreshes its position.
            for (const [oldKey, old] of this.entries) {
                if (this.bytes + bytes <= this.budget) break;
                if (old.refs === 0 && old.resource) { this.entries.delete(oldKey); old.resource.destroy(); }
            }
            if (this.bytes + bytes <= this.budget) {
                const created: CacheEntry<T> = { refs: 0, bytes, ready: Promise.resolve(null) };
                this.entries.set(key, created);
                created.ready = Promise.resolve().then(() => {
                    if (this.dead || this.entries.get(key) !== created || created.refs === 0) return null;
                    return bake();
                }).then(resource => {
                    if (!resource) {
                        if (this.entries.get(key) === created) this.entries.delete(key);
                        return null;
                    }
                    if (this.dead || this.entries.get(key) !== created || created.refs === 0
                        || resource.bytes > bytes) {
                        resource.destroy();
                        if (this.entries.get(key) === created) this.entries.delete(key);
                        return null;
                    }
                    created.resource = resource;
                    return resource;
                }).catch(() => {
                    // Readback/CORS/allocation failure is a tint-only fallback, never a failed map boot.
                    if (this.entries.get(key) === created) this.entries.delete(key);
                    return null;
                });
                entry = created;
            }
        }
        if (!entry || this.dead) return { ready: Promise.resolve(null), release: () => {} };
        entry.refs++;
        this.entries.delete(key);
        this.entries.set(key, entry);
        let released = false;
        return {
            ready: entry.ready,
            release: () => {
                if (released) return;
                released = true;
                entry.refs--;
                // Keep pending reservations until settlement: an async allocator may already be running.
            },
        };
    }
    destroy(): void {
        if (this.dead) return;
        this.dead = true;
        for (const entry of this.entries.values()) entry.resource?.destroy();
        this.entries.clear();
    }
}
const caches = new WeakMap<object, LightingTextureCache>();
/** The manager, not the module or scene key, owns resource identity and refcounts. */
export function lightingCache(manager: object): LightingTextureCache {
    let cache = caches.get(manager);
    if (!cache) { cache = new LightingTextureCache(); caches.set(manager, cache); }
    return cache;
}
export interface BakedTexture extends DerivedResource {
    readonly texture: Phaser.Textures.Texture;
    readonly x: number;
    readonly y: number;
}
export type CanvasFactory = (width: number, height: number) => HTMLCanvasElement;
export const lightingCanvas: CanvasFactory = (width, height) => {
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    return canvas;
};
/**
 * `Phaser.Textures.FilterMode`, spelled out because this module imports Phaser
 * for types only. LINEAR is 0 and NEAREST is 1 — the reverse of what this file
 * once assumed: every twin was installed with `setFilter(0)` under a comment
 * reading NEAREST, so the square's night grade sampled each dusk twin
 * bilinearly. At the 3x camera that is a soft edge one screen pixel wide
 * around every bed, every sign and every line of the painting, and the
 * cross-fade ADDS it over the day draw — the pale fringe the owner saw on the
 * square's flowers (2026-10-13), and the reason Persian's two beds were cut.
 * The spec holds both numbers to Phaser's own enum.
 */
export const TEXTURE_FILTER = { linear: 0, nearest: 1 } as const;
type TextureFilter = (typeof TEXTURE_FILTER)[keyof typeof TEXTURE_FILTER];

let serial = 0;
const windows = new WeakMap<object, Map<string, object>>();
const glowKey = {};

function context(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Lighting canvas unavailable');
    ctx.imageSmoothingEnabled = false;
    return ctx;
}
function free(canvases: readonly HTMLCanvasElement[]): void {
    for (const canvas of canvases) { canvas.width = 0; canvas.height = 0; }
}
/**
 * A twin of pixel art (the dusk grade, a window mask) is drawn over the art it
 * was baked from, frame for frame, so it samples NEAREST exactly as the source
 * does under `pixelArt: true`. The glow and the cast shadows are soft
 * gradients stretched to their footprint and keep LINEAR, which is what they
 * have always shipped with.
 */
function install(
    manager: Phaser.Textures.TextureManager, canvases: HTMLCanvasElement[], filter: TextureFilter, x = 0, y = 0,
): BakedTexture {
    const key = `__outdoor-lighting-${serial++}`;
    const bytes = canvases.reduce((sum, canvas) => sum + canvas.width * canvas.height * BALANCE.lighting.retainedBytesPerPixel, 0);
    const texture = manager.create(key, canvases);
    if (!texture) throw new Error('Lighting texture allocation failed');
    let destroyed = false;
    try {
        texture.add('__BASE', 0, 0, 0, canvases[0].width, canvases[0].height);
        texture.setFilter(filter);
        return { texture, bytes, x, y, destroy: () => {
            if (destroyed) return;
            destroyed = true;
            if (manager.exists(key)) manager.remove(key);
            free(canvases);
        } };
    } catch (error) {
        manager.remove(key);
        throw error;
    }
}
/** Clone all frame metadata, including trim, rotation, custom data and pivots. */
export function preserveLightingFrames(source: Phaser.Textures.Texture, target: Phaser.Textures.Texture): void {
    for (const [name, frame] of Object.entries(source.frames as Record<string, Phaser.Textures.Frame>)) {
        target.remove(name);
        const copy = frame.clone();
        copy.texture = target;
        copy.source = target.source[frame.sourceIndex];
        copy.pivotX = frame.pivotX; copy.pivotY = frame.pivotY; copy.customPivot = frame.customPivot;
        copy.autoRound = frame.autoRound;
        copy.customData = structuredClone(frame.customData);
        copy.updateUVs();
        (target.frames as Record<string, Phaser.Textures.Frame>)[name] = copy;
    }
    target.frameTotal = Object.keys(target.frames).length;
    target.firstFrame = '__BASE';
}
export function acquireDuskTexture(
    manager: Phaser.Textures.TextureManager, source: Phaser.Textures.Texture, makeCanvas = lightingCanvas,
): TextureLease<BakedTexture> {
    const bytes = source.source.reduce((sum, image) => sum + image.width * image.height * BALANCE.lighting.retainedBytesPerPixel, 0);
    return lightingCache(manager).acquire(source, bytes, () => {
        const canvases: HTMLCanvasElement[] = [];
        let resource: BakedTexture | undefined;
        try {
            for (const image of source.source) {
                const canvas = makeCanvas(image.width, image.height);
                canvases.push(canvas);
                const ctx = context(canvas);
                ctx.drawImage(image.image as CanvasImageSource, 0, 0);
                const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
                pixels.data.set(duskPixels(pixels.data));
                ctx.putImageData(pixels, 0, 0);
            }
            resource = install(manager, canvases, TEXTURE_FILTER.nearest);
            preserveLightingFrames(source, resource.texture);
            return resource;
        } catch (error) { resource?.destroy(); free(canvases); throw error; }
    });
}
/** Windows are authored against one source page; returned offsets are source pixels. */
export function acquireWindowTexture(
    manager: Phaser.Textures.TextureManager, source: Phaser.Textures.Texture,
    seeds: readonly WindowSeed[], sourceIndex = 0, makeCanvas = lightingCanvas,
): TextureLease<BakedTexture> {
    const image = source.source[sourceIndex];
    if (!image || !seeds.length) return { ready: Promise.resolve(null), release: () => {} };
    let keys = windows.get(source);
    if (!keys) { keys = new Map(); windows.set(source, keys); }
    const signature = JSON.stringify([sourceIndex, seeds]);
    let key = keys.get(signature);
    if (!key) { key = {}; keys.set(signature, key); }
    // Reserve the authored bounding box, never an unbudgeted full-map retained canvas.
    const left = Math.max(0, Math.min(...seeds.map(seed => seed.opening.x)));
    const top = Math.max(0, Math.min(...seeds.map(seed => seed.opening.y)));
    const right = Math.min(image.width, Math.max(...seeds.map(seed => seed.opening.x + seed.opening.width)));
    const bottom = Math.min(image.height, Math.max(...seeds.map(seed => seed.opening.y + seed.opening.height)));
    return lightingCache(manager).acquire(key, (right - left) * (bottom - top) * BALANCE.lighting.retainedBytesPerPixel, () => {
        const readback = makeCanvas(right - left, bottom - top);
        let crop: HTMLCanvasElement | undefined;
        try {
            const ctx = context(readback);
            ctx.drawImage(image.image as CanvasImageSource, left, top, readback.width, readback.height,
                0, 0, readback.width, readback.height);
            const local = seeds.map(seed => ({ ...seed, x: seed.x - left, y: seed.y - top,
                opening: { ...seed.opening, x: seed.opening.x - left, y: seed.opening.y - top } }));
            const mask = windowMask(ctx.getImageData(0, 0, readback.width, readback.height).data,
                readback.width, readback.height, local);
            if (!mask) throw new Error('No bounded window pixels');
            crop = makeCanvas(mask.width, mask.height);
            const target = context(crop);
            const data = target.createImageData(mask.width, mask.height);
            data.data.set(mask.pixels); target.putImageData(data, 0, 0);
            return install(manager, [crop], TEXTURE_FILTER.nearest, mask.x + left, mask.y + top);
        } catch (error) { if (crop) free([crop]); throw error; }
        finally { free([readback]); }
    });
}
/** One radial source per manager, scaled into both blooms and elliptical ground pools. */
export function acquireGlowTexture(manager: Phaser.Textures.TextureManager, makeCanvas = lightingCanvas): TextureLease<BakedTexture> {
    const glow = BALANCE.lighting.glow;
    return lightingCache(manager).acquire(glowKey, glow.size ** 2 * BALANCE.lighting.retainedBytesPerPixel, () => {
        const canvas = makeCanvas(glow.size, glow.size);
        try {
            const ctx = context(canvas), data = ctx.createImageData(glow.size, glow.size);
            for (let y = 0; y < glow.size; y++) for (let x = 0; x < glow.size; x++) {
                const distance = Math.hypot((x + 0.5) / glow.size * 2 - 1, (y + 0.5) / glow.size * 2 - 1);
                data.data.set([(glow.colour >> 16) & 255, (glow.colour >> 8) & 255, glow.colour & 255,
                    Math.round(Math.max(0, 1 - distance) ** glow.falloffPower * 255)], (y * glow.size + x) * 4);
            }
            ctx.putImageData(data, 0, 0);
            return install(manager, [canvas], TEXTURE_FILTER.linear);
        } catch (error) { free([canvas]); throw error; }
    });
}

/** A cast shadow that can be redrawn in place when the sun's vector moves. */
export interface ShadowTexture extends BakedTexture {
    /** The vector the pixels currently show; null before the first draw. */
    readonly vector: Point | null;
    /** Re-bake into the same canvas and re-upload it. A no-op for the same vector. */
    draw(vector: Point): void;
}

/**
 * One canvas per footprint (`key`), sized once for the longest vector it can
 * ever be asked for in any direction, so a redraw never reallocates and the
 * cache's reservation is the whole cost. `x`/`y` place the canvas in the
 * footprint's own space: world pixels for a building, the sprite's feet for
 * an actor (every actor of one size shares one key and one redraw).
 */
export function acquireShadowTexture(
    manager: Phaser.Textures.TextureManager, key: object | string, footprint: readonly Point[], height: number,
    cutFootprint: boolean, makeCanvas = lightingCanvas,
): TextureLease<ShadowTexture> {
    if (footprint.length < 3) return { ready: Promise.resolve(null), release: () => {} };
    const margin = softShadowMargin(height);
    const left = Math.floor(Math.min(...footprint.map(p => p.x))) - margin;
    const top = Math.floor(Math.min(...footprint.map(p => p.y))) - margin;
    const width = Math.ceil(Math.max(...footprint.map(p => p.x))) + margin - left;
    const tall = Math.ceil(Math.max(...footprint.map(p => p.y))) + margin - top;
    const local = footprint.map(p => ({ x: p.x - left, y: p.y - top }));
    return lightingCache(manager).acquire(key, width * tall * BALANCE.lighting.retainedBytesPerPixel, () => {
        const canvas = makeCanvas(width, tall);
        try {
            const ctx = context(canvas);
            const resource = install(manager, [canvas], TEXTURE_FILTER.linear, left, top);
            let vector: Point | null = null;
            return { ...resource, get vector() { return vector; }, draw(next: Point) {
                if (vector && vector.x === next.x && vector.y === next.y) return;
                vector = { x: next.x, y: next.y };
                const data = ctx.createImageData(width, tall);
                data.data.set(softShadowPixels(width, tall, local, next, { cutFootprint }));
                ctx.putImageData(data, 0, 0);
                // Re-upload the canvas; a texture without a GPU copy has nothing to refresh.
                (resource.texture.source[0] as { update?: () => void } | undefined)?.update?.();
            } };
        } catch (error) { free([canvas]); throw error; }
    });
}
