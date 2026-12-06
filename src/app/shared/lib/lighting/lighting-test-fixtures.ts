import type Phaser from 'phaser';
import { vi } from 'vitest';
import { TestEventEmitter } from '../../../../testing/phaser.mock';
import type { CanvasFactory } from './lighting-textures';

/**
 * `count` pixels of the fixture's opaque green, filled by doubling copies.
 * A camp's painting is up to 1152 x 624 (720k pixels), and a `set([...])`
 * per pixel allocated an array for each: 55ms of garbage a canvas, twice
 * the real dusk grade it fed, and the share of a "darkens at midnight"
 * case that a loaded CI worker stretched past its 5s (2026-12-06).
 */
function greenPixels(count: number): Uint8ClampedArray {
    const data = new Uint8ClampedArray(count * 4);
    if (!data.length) return data;
    data.set([30, 50, 30, 255]);
    for (let filled = 4; filled < data.length; filled *= 2) data.copyWithin(filled, 0, Math.min(filled, data.length - filled));
    return data;
}

/** Minimal canvas/texture seam: real production pixels/frames/cache execute against these stores. */
export function canvasFixture(): { make: CanvasFactory; read: ReturnType<typeof vi.fn>; canvases: HTMLCanvasElement[] } {
    const read = vi.fn();
    const canvases: HTMLCanvasElement[] = [];
    const make: CanvasFactory = (width, height) => {
        let data = greenPixels(width * height);
        const ctx = {
            imageSmoothingEnabled: true,
            drawImage: vi.fn(),
            getImageData: () => {
                read();
                if (data.length !== canvas.width * canvas.height * 4) data = greenPixels(canvas.width * canvas.height);
                return { data };
            },
            createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
            putImageData: (image: { data: Uint8ClampedArray }) => { data = image.data; },
        };
        const canvas = { width, height, getContext: () => ctx } as unknown as HTMLCanvasElement;
        canvases.push(canvas);
        return canvas;
    };
    return { make, read, canvases };
}
export function textureFixture(key = 'source', width = 8, height = 8): Phaser.Textures.Texture {
    const frames: Record<string, Phaser.Textures.Frame> = {};
    const texture = {
        key, source: [{ width, height, image: {} }], frames, frameTotal: 0, firstFrame: '__BASE',
        get: (name: string) => frames[name],
        has: (name: string) => name in frames,
        remove: (name: string) => { delete frames[name]; },
        add: (name: string, sourceIndex: number, x: number, y: number, w: number, h: number) => {
            const frame = {
                name, texture, sourceIndex, source: texture.source[sourceIndex],
                cutX: x, cutY: y, cutWidth: w, cutHeight: h, width: w, height: h,
                x: 0, y: 0, pivotX: 0, pivotY: 0, customPivot: false, rotated: false, autoRound: -1,
                data: { trim: false }, customData: {}, updateUVs: vi.fn(),
                clone: () => ({ ...frame, data: structuredClone(frame.data) }),
            };
            frames[name] = frame as unknown as Phaser.Textures.Frame;
            return frame;
        },
        setFilter: vi.fn(),
    };
    texture.add('__BASE', 0, 0, 0, width, height);
    return texture as unknown as Phaser.Textures.Texture;
}
export function managerFixture(): Phaser.Textures.TextureManager {
    const textures = new Map<string, Phaser.Textures.Texture>();
    return {
        create: vi.fn((key: string, canvases: HTMLCanvasElement[]) => {
            const texture = textureFixture(key, canvases[0].width, canvases[0].height);
            texture.source = canvases.map(canvas => ({ width: canvas.width, height: canvas.height, image: canvas })) as Phaser.Textures.TextureSource[];
            textures.set(key, texture); return texture;
        }),
        exists: (key: string) => textures.has(key),
        get: (key: string) => textures.get(key),
        remove: vi.fn((key: string) => textures.delete(key)),
    } as unknown as Phaser.Textures.TextureManager;
}
export class LightingSpriteFixture extends TestEventEmitter {
    x = 10; y = 20; width = 8; height = 8; scaleX = 1; scaleY = 1;
    originX = 0.5; originY = 0.5; rotation = 0; depth = 7; alpha = 1; visible = true;
    flipX = false; flipY = false; scrollFactorX = 1; scrollFactorY = 1;
    tintTopLeft = 0xffffff; tintTopRight = 0xffffff; tintBottomLeft = 0xffffff; tintBottomRight = 0xffffff;
    blendMode = 0; tintMode = 0; parentContainer = null;
    frame = { name: '__BASE' };
    readonly destroy = vi.fn(() => { this.emit('destroy'); });
    constructor(public texture = textureFixture()) { super(); }
    setFrame(name: string): this { this.frame = { name }; return this; }
    setName(): this { return this; }
    setPosition(x: number, y: number): this { this.x = x; this.y = y; return this; }
    setOrigin(x: number, y = x): this { this.originX = x; this.originY = y; return this; }
    setScale(x: number, y = x): this { this.scaleX = x; this.scaleY = y; return this; }
    setDisplaySize(x: number, y: number): this { this.width = x; this.height = y; return this; }
    setRotation(value: number): this { this.rotation = value; return this; }
    setFlip(x: boolean, y: boolean): this { this.flipX = x; this.flipY = y; return this; }
    setScrollFactor(x: number, y: number): this { this.scrollFactorX = x; this.scrollFactorY = y; return this; }
    setDepth(value: number): this { this.depth = value; return this; }
    setAlpha(value: number): this { this.alpha = value; return this; }
    setVisible(value: boolean): this { this.visible = value; return this; }
    setBlendMode(value: number): this { this.blendMode = value; return this; }
    setTint(a: number, b = a, c = a, d = a): this {
        this.tintTopLeft = a; this.tintTopRight = b; this.tintBottomLeft = c; this.tintBottomRight = d; return this;
    }
    setTintMode(value: number): this { this.tintMode = value; return this; }
    asSprite(): Phaser.GameObjects.Sprite { return this as unknown as Phaser.GameObjects.Sprite; }
}
export function sceneFixture(): { scene: Phaser.Scene; draws: LightingSpriteFixture[]; events: TestEventEmitter; gameEvents: TestEventEmitter; polygons: ReturnType<typeof vi.fn> } {
    const events = new TestEventEmitter(), gameEvents = new TestEventEmitter();
    const textures = managerFixture();
    const draws: LightingSpriteFixture[] = [];
    const polygons = vi.fn();
    const scene = {
        textures, events, game: { events: gameEvents, renderer: {
            gl: { ONE: 1, ZERO: 0 }, blendModes: [{ enabled: true, equation: [32774, 32774], func: [1, 771, 1, 771] }],
        } },
        children: { moveAbove: vi.fn(), moveBelow: vi.fn() },
        add: {
            image: (_x: number, _y: number, key: string) => {
                const sprite = new LightingSpriteFixture(textures.get(key)); draws.push(sprite); return sprite;
            },
            graphics: () => {
                let points: { x: number; y: number }[] = [];
                const g = { beginPath: () => { points = []; return g; },
                    moveTo: (x: number, y: number) => { points.push({ x, y }); return g; },
                    lineTo: (x: number, y: number) => { points.push({ x, y }); return g; },
                    closePath: () => g, fillPath: () => { polygons(points, true); return g; }, clear: () => g, setDepth: () => g, setVisible: () => g, setScrollFactor: () => g,
                    fillStyle: () => g, fillPoints: polygons, destroy: vi.fn() };
                return g;
            },
        },
    } as unknown as Phaser.Scene;
    return { scene, draws, events, gameEvents, polygons };
}
