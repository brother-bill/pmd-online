import type { Scene } from 'phaser';

/**
 * Canvas textures on `fakePhaserScene` (`src/testing/phaser-scene.fake.ts`),
 * for the specs of a spotted Spinda's painted atlases (`spotted-atlas.ts`).
 * Installed on one scene only, so no other spec's texture registry changes
 * shape. It adds `textures.get` (a loaded atlas: by default an untrimmed grid
 * of `FRAME_PX` cells, eight rows of `FRAMES_PER_ROW`, named as SpriteCollab
 * names them, every pixel opaque `fill`; or whatever `atlas` returns for the
 * key) and `textures.createCanvas` (a canvas texture over a real RGBA buffer:
 * `drawImage` copies the stock atlas's pixels in, `getImageData` and
 * `putImageData` read and write it, and `setSize` clears it).
 */

export const FRAME_PX = 24;
export const FRAMES_PER_ROW = 4;
const ROWS = 8;

export interface FakeFrame {
    name: string;
    cutX: number;
    cutY: number;
    cutWidth: number;
    cutHeight: number;
    trimmed: boolean;
    x: number;
    y: number;
    realWidth: number;
    realHeight: number;
    customPivot: boolean;
    pivotX: number;
    pivotY: number;
    setTrim(actualWidth: number, actualHeight: number, destX: number, destY: number, destWidth?: number, destHeight?: number): FakeFrame;
}

/** A loaded stock atlas: its size, its RGBA pixels and its frames. */
export interface FakeAtlas {
    width: number;
    height: number;
    pixels: Uint8ClampedArray;
    frames: readonly FakeFrame[];
}

export interface FakeCanvasTexture {
    key: string;
    /** The canvas's size now (after any `setSize`). */
    width: number;
    height: number;
    frames: Map<string, FakeFrame>;
    /** How many times the stock image was drawn into it. */
    drawn: number;
    /** The canvas's RGBA now. */
    pixels: Uint8ClampedArray;
    /** The pixels last put back (`putImageData`), or null when nothing was. */
    painted: Uint8ClampedArray | null;
    refreshed: number;
}

export interface CanvasTextures {
    /** Every canvas texture made, by key, including any later removed. */
    canvases: Map<string, FakeCanvasTexture>;
}

export function fakeFrame(name: string, x: number, y: number, w: number, h: number): FakeFrame {
    const made: FakeFrame = {
        name, cutX: x, cutY: y, cutWidth: w, cutHeight: h, trimmed: false, x: 0, y: 0,
        realWidth: w, realHeight: h, customPivot: false, pivotX: 0.5, pivotY: 0.5,
        setTrim(actualWidth, actualHeight, destX, destY) {
            Object.assign(made, { trimmed: true, realWidth: actualWidth, realHeight: actualHeight, x: destX, y: destY });
            return made;
        },
    };
    return made;
}

/** A loaded atlas's frames: `<Anim>-Anim_<row>_<index>.png` (or `-Shadow_`), read off its key. */
function stockFrames(key: string): FakeFrame[] {
    const match = /^(.+)_(Anim|Shadow)_\d{4}_/.exec(key);
    const frames: FakeFrame[] = [];
    if (!match) return frames;
    const [, animation, kind] = match;
    for (let row = 0; row < ROWS; row++) {
        for (let index = 0; index < FRAMES_PER_ROW; index++) {
            const name = `${animation}-${kind}_${String(row).padStart(3, '0')}_${String(index).padStart(3, '0')}.png`;
            frames.push(fakeFrame(name, index * FRAME_PX, row * FRAME_PX, FRAME_PX, FRAME_PX));
        }
    }
    return frames;
}

function filled(width: number, height: number, fill: number): Uint8ClampedArray {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < data.length; i += 4) {
        data[i] = (fill >> 16) & 0xff;
        data[i + 1] = (fill >> 8) & 0xff;
        data[i + 2] = fill & 0xff;
        data[i + 3] = 0xff;
    }
    return data;
}

/** Copy a `w`×`h` block of RGBA from `src` (`srcW` wide) at (sx, sy) to `dst` (`dstW` × `dstH`) at (dx, dy), clipped to `dst`. */
function blit(src: Uint8ClampedArray, srcW: number, sx: number, sy: number, w: number, h: number, dst: Uint8ClampedArray, dstW: number, dstH: number, dx: number, dy: number): void {
    for (let row = 0; row < h; row++) {
        const ty = dy + row;
        if (ty < 0 || ty >= dstH) continue;
        for (let col = 0; col < w; col++) {
            const tx = dx + col;
            if (tx < 0 || tx >= dstW) continue;
            const from = ((sy + row) * srcW + sx + col) * 4;
            const to = (ty * dstW + tx) * 4;
            for (let k = 0; k < 4; k++) dst[to + k] = src[from + k] ?? 0;
        }
    }
}

/**
 * Give `scene` (a `fakePhaserScene`'s) canvas textures. `fill` is the RGB of
 * every pixel of a default grid atlas, opaque; `atlas` replaces the default
 * for the keys it answers.
 */
export function installCanvasTextures(scene: Scene, opts: { fill?: number; atlas?: (key: string) => FakeAtlas | undefined } = {}): CanvasTextures {
    const fill = opts.fill ?? 0x000000;
    const canvases = new Map<string, FakeCanvasTexture>();
    const atlases = new Map<string, FakeAtlas>();
    const atlasOf = (key: string): FakeAtlas => {
        let atlas = atlases.get(key);
        if (!atlas) {
            const width = FRAMES_PER_ROW * FRAME_PX;
            const height = ROWS * FRAME_PX;
            atlas = opts.atlas?.(key) ?? { width, height, pixels: filled(width, height, fill), frames: stockFrames(key) };
            atlases.set(key, atlas);
        }
        return atlas;
    };
    const textures = scene.textures as unknown as {
        exists(key: string): boolean;
        remove(key: string): boolean;
        getFrame(key: string, frame: string): unknown;
        get?: (key: string) => unknown;
        createCanvas?: (key: string, width: number, height: number) => unknown;
    };
    const exists = textures.exists.bind(textures);
    const remove = textures.remove.bind(textures);
    const getFrame = textures.getFrame.bind(textures);
    const live = new Set<string>();
    textures.getFrame = (key, name) => (live.has(key) ? canvases.get(key)?.frames.get(name) : getFrame(key, name));
    textures.exists = key => live.has(key) || exists(key);
    textures.remove = key => {
        const had = live.delete(key);
        atlases.delete(key);
        return remove(key) || had;
    };
    textures.get = key => {
        const canvas = live.has(key) ? canvases.get(key) : undefined;
        if (canvas) {
            return {
                key,
                getSourceImage: () => ({ width: canvas.width, height: canvas.height, pixels: canvas.pixels }),
                getFrameNames: () => [...canvas.frames.keys()],
                get: (name: string) => canvas.frames.get(name),
                has: (name: string) => canvas.frames.has(name),
            };
        }
        const atlas = atlasOf(key);
        const frames = new Map(atlas.frames.map(f => [f.name, f]));
        return {
            key,
            getSourceImage: () => ({ width: atlas.width, height: atlas.height, pixels: atlas.pixels }),
            getFrameNames: () => [...frames.keys()],
            get: (name: string) => frames.get(name),
            has: (name: string) => frames.has(name),
        };
    };
    textures.createCanvas = (key, width, height) => {
        if (textures.exists(key)) return null;
        const canvas: FakeCanvasTexture = {
            key, width, height, frames: new Map(), drawn: 0, pixels: new Uint8ClampedArray(width * height * 4), painted: null, refreshed: 0,
        };
        canvases.set(key, canvas);
        live.add(key);
        const context = {
            drawImage: (image: { width: number; height: number; pixels?: Uint8ClampedArray }, dx = 0, dy = 0) => {
                canvas.drawn++;
                if (image.pixels) blit(image.pixels, image.width, 0, 0, image.width, image.height, canvas.pixels, canvas.width, canvas.height, dx, dy);
            },
            getImageData: (x: number, y: number, w: number, h: number) => {
                const data = new Uint8ClampedArray(w * h * 4);
                blit(canvas.pixels, canvas.width, x, y, w, h, data, w, h, 0, 0);
                return { data, width: w, height: h };
            },
            createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
            putImageData: (image: { data: Uint8ClampedArray; width: number; height: number }, dx = 0, dy = 0) => {
                canvas.painted = new Uint8ClampedArray(image.data);
                blit(image.data, image.width, 0, 0, image.width, image.height, canvas.pixels, canvas.width, canvas.height, dx, dy);
            },
        };
        return {
            key,
            getContext: () => context,
            setSize: (w: number, h: number) => {
                canvas.width = w;
                canvas.height = h;
                canvas.pixels = new Uint8ClampedArray(w * h * 4);
            },
            add: (name: string, _source: number, x: number, y: number, w: number, h: number) => {
                if (canvas.frames.has(name)) return null;
                const added = fakeFrame(name, x, y, w, h);
                canvas.frames.set(name, added);
                return added;
            },
            refresh: () => { canvas.refreshed++; },
        };
    };
    return { canvases };
}
