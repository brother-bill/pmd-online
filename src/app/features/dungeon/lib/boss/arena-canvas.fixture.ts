import type Phaser from 'phaser';
import type { ArenaCell, ArenaTiles } from './arena-paint';

/** Canvas textures over real RGBA buffers, for the specs of the inverted arena's painting. Art is one flat color an image. */
export interface PaintedCanvas {
    width: number;
    height: number;
    pixels: Uint8ClampedArray;
    refreshed: number;
}

interface FlatImage {
    width: number;
    height: number;
    color: readonly [number, number, number];
}

export const FLOOR_ART: FlatImage = { width: 24, height: 24, color: [29, 17, 31] };
export const WALL_ART: FlatImage = { width: 24, height: 24, color: [200, 100, 50] };

export function canvasTextures(opts: { loaded?: (key: string) => boolean; canvas?: boolean; readable?: boolean } = {}) {
    const made = new Map<string, PaintedCanvas>();
    const removed: string[] = [];
    const textures = {
        exists: (key: string) => made.has(key) || (opts.loaded?.(key) ?? false),
        get: () => ({ getSourceImage: () => ({ width: 2, height: 2, color: [100, 100, 100] }) }),
        remove: (key: string) => {
            made.delete(key);
            removed.push(key);
        },
        createCanvas: (key: string, width: number, height: number) => {
            if (opts.canvas === false) return null;
            const canvas: PaintedCanvas = { width, height, pixels: new Uint8ClampedArray(width * height * 4), refreshed: 0 };
            made.set(key, canvas);
            const fill = (x: number, y: number, w: number, h: number, color: readonly number[]) => {
                for (let row = y; row < y + h; row++) {
                    for (let col = x; col < x + w; col++) canvas.pixels.set([...color, 255], (row * width + col) * 4);
                }
            };
            const context = {
                fillStyle: '#000000',
                drawImage: (image: FlatImage, ...at: number[]) => {
                    const [x, y, w, h] = at.length === 2 ? [at[0], at[1], image.width, image.height] : at.slice(4);
                    fill(x, y, w, h, image.color);
                },
                getImageData: (x: number, y: number, w: number, h: number) => {
                    if (opts.readable === false) throw new Error('tainted');
                    const data = new Uint8ClampedArray(w * h * 4);
                    for (let row = 0; row < h; row++) {
                        data.set(canvas.pixels.subarray(((y + row) * width + x) * 4, ((y + row) * width + x + w) * 4), row * w * 4);
                    }
                    return { data, width: w, height: h };
                },
                putImageData: (block: { data: Uint8ClampedArray; width: number; height: number }, x: number, y: number) => {
                    for (let row = 0; row < block.height; row++) {
                        canvas.pixels.set(block.data.subarray(row * block.width * 4, (row + 1) * block.width * 4), ((y + row) * width + x) * 4);
                    }
                },
                fillRect: (x: number, y: number, w: number, h: number) => {
                    const n = parseInt(context.fillStyle.slice(1), 16);
                    fill(x, y, w, h, [n >> 16, (n >> 8) & 255, n & 255]);
                },
            };
            return { getContext: () => context, refresh: () => void canvas.refreshed++ };
        },
    };
    return { textures: textures as unknown as Phaser.Textures.TextureManager, made, removed };
}

/** A walled room: `width` x `height` tiles, floor from (`wall`, `wall`) inward. */
export function roomTiles(width = 7, height = 6, wall = 2): ArenaTiles & { laid: Phaser.GameObjects.Image[] } {
    const cells: ArenaCell[] = [];
    for (let x = 0; x < width; x++) {
        for (let y = 0; y < height; y++) {
            const floor = x >= wall && x < width - wall && y >= wall && y < height - wall;
            const image = floor ? FLOOR_ART : WALL_ART;
            cells.push({ x, y, floor, frame: { cutX: 0, cutY: 0, cutWidth: 24, cutHeight: 24, source: { image } } as unknown as ArenaCell['frame'] });
        }
    }
    const laid: Phaser.GameObjects.Image[] = [];
    return { drawnCells: () => cells, layOver: picture => void laid.push(picture), laid };
}
