import type { Scene } from 'phaser';

/**
 * Canvas textures on `fakePhaserScene` (`src/testing/phaser-scene.fake.ts`),
 * for the specs of a spotted Spinda's painted atlases (`spotted-atlas.ts`).
 * Installed on one scene only, so no other spec's texture registry changes
 * shape. It adds `textures.get` (a loaded atlas is an untrimmed grid of
 * `FRAME_PX` cells, eight rows of `FRAMES_PER_ROW`, named as SpriteCollab
 * names them) and `textures.createCanvas` (a canvas texture whose context
 * hands out `fill`-colored pixels and records what is put back).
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
    setTrim(actualWidth: number, actualHeight: number, destX: number, destY: number): FakeFrame;
}

export interface FakeCanvasTexture {
    key: string;
    width: number;
    height: number;
    frames: Map<string, FakeFrame>;
    /** How many times the stock image was drawn into it. */
    drawn: number;
    /** The pixels put back after painting, or null when nothing was painted. */
    painted: Uint8ClampedArray | null;
    refreshed: number;
}

export interface CanvasTextures {
    /** Every canvas texture made, by key, including any later removed. */
    canvases: Map<string, FakeCanvasTexture>;
}

function frame(name: string, x: number, y: number, w: number, h: number): FakeFrame {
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
function stockFrames(key: string): Map<string, FakeFrame> {
    const match = /^(.+)_(Anim|Shadow)_\d{4}_/.exec(key);
    const frames = new Map<string, FakeFrame>();
    if (!match) return frames;
    const [, animation, kind] = match;
    for (let row = 0; row < ROWS; row++) {
        for (let index = 0; index < FRAMES_PER_ROW; index++) {
            const name = `${animation}-${kind}_${String(row).padStart(3, '0')}_${String(index).padStart(3, '0')}.png`;
            frames.set(name, frame(name, index * FRAME_PX, row * FRAME_PX, FRAME_PX, FRAME_PX));
        }
    }
    return frames;
}

/** Give `scene` (a `fakePhaserScene`'s) canvas textures; `fill` is the RGB every pixel read back has, opaque. */
export function installCanvasTextures(scene: Scene, opts: { fill?: number } = {}): CanvasTextures {
    const fill = opts.fill ?? 0x000000;
    const canvases = new Map<string, FakeCanvasTexture>();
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
        return remove(key) || had;
    };
    textures.get = key => {
        const canvas = live.has(key) ? canvases.get(key) : undefined;
        const frames = canvas?.frames ?? stockFrames(key);
        return {
            key,
            getSourceImage: () => ({ width: FRAMES_PER_ROW * FRAME_PX, height: ROWS * FRAME_PX }),
            getFrameNames: () => [...frames.keys()],
            get: (name: string) => frames.get(name),
        };
    };
    textures.createCanvas = (key, width, height) => {
        if (textures.exists(key)) return null;
        const canvas: FakeCanvasTexture = { key, width, height, frames: new Map(), drawn: 0, painted: null, refreshed: 0 };
        canvases.set(key, canvas);
        live.add(key);
        const context = {
            drawImage: () => { canvas.drawn++; },
            getImageData: (_x: number, _y: number, w: number, h: number) => {
                const data = new Uint8ClampedArray(w * h * 4);
                for (let i = 0; i < data.length; i += 4) {
                    data[i] = (fill >> 16) & 0xff;
                    data[i + 1] = (fill >> 8) & 0xff;
                    data[i + 2] = fill & 0xff;
                    data[i + 3] = 0xff;
                }
                return { data, width: w, height: h };
            },
            putImageData: (image: { data: Uint8ClampedArray }) => { canvas.painted = new Uint8ClampedArray(image.data); },
        };
        return {
            key,
            getContext: () => context,
            add: (name: string, _source: number, x: number, y: number, w: number, h: number) => {
                if (canvas.frames.has(name)) return null;
                const added = frame(name, x, y, w, h);
                canvas.frames.set(name, added);
                return added;
            },
            refresh: () => { canvas.refreshed++; },
        };
    };
    return { canvases };
}
