import { BALANCE } from '../../config/balance.config';
import { mixTint } from './lighting-clock';
import type { OpeningRegion, WindowSeed } from './lighting.types';

export interface WindowMask extends OpeningRegion { readonly pixels: Uint8ClampedArray }
/** Cropped output only. A too-large component is rejected whole, never partially lit. */
export function windowMask(
    source: Uint8ClampedArray, width: number, height: number, seeds: readonly WindowSeed[],
): WindowMask | null {
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0
        || source.length !== width * height * 4) throw new RangeError('Invalid RGBA dimensions');
    const config = BALANCE.lighting.windows;
    const painted = new Map<number, readonly [number, number]>();
    for (const seed of seeds) {
        const r = seed.opening;
        if (![seed.x, seed.y, r.x, r.y, r.width, r.height].every(Number.isSafeInteger)
            || r.width <= 0 || r.height <= 0 || r.width * r.height > config.maxRegionPixels) continue;
        const left = Math.max(0, r.x), top = Math.max(0, r.y);
        const right = Math.min(width, r.x + r.width), bottom = Math.min(height, r.y + r.height);
        const inside = (x: number, y: number): boolean => x >= left && x < right && y >= top && y < bottom;
        if (!inside(seed.x, seed.y)) continue;
        const luminance = (index: number): number => BALANCE.lighting.grade.luma.reduce(
            (sum, weight, channel) => sum + weight * source[index * 4 + channel], 0) / 255;
        const dark = (index: number): boolean => source[index * 4 + 3] >= config.minAlpha
            && (seed.darkLuminance === undefined
                ? Math.max(source[index * 4], source[index * 4 + 1], source[index * 4 + 2]) <= config.darkThreshold
                : luminance(index) < seed.darkLuminance);
        const first = seed.y * width + seed.x;
        if (!dark(first)) continue;
        const limit = Math.min(config.maxFillPixels, seed.maxPixels ?? config.maxFillPixels);
        if (!Number.isSafeInteger(limit) || limit <= 0) continue;
        const filled = new Set<number>([first]);
        const queue = [first];
        for (let cursor = 0; cursor < queue.length && filled.size <= limit; cursor++) {
            const index = queue[cursor], x = index % width, y = Math.floor(index / width);
            for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
                const nx = x + dx, ny = y + dy, next = ny * width + nx;
                if (inside(nx, ny) && !filled.has(next) && dark(next)) { filled.add(next); queue.push(next); }
            }
        }
        if (filled.size > limit) continue;
        if (seed.rims) {
            const put = (index: number, colour: number, strength: number): void => {
                const alpha = Math.round(source[index * 4 + 3] * strength);
                if (alpha > (painted.get(index)?.[1] ?? 0)) painted.set(index, [colour, alpha]);
            };
            for (const index of filled) put(index, mixTint(config.topColour, config.bottomColour,
                (Math.floor(index / width) - r.y) / Math.max(1, r.height - 1)), 1);
            const taken = new Set(filled);
            let edge = filled;
            for (const ring of seed.rims) {
                const nextEdge = new Set<number>();
                for (const index of edge) {
                    const x = index % width, y = Math.floor(index / width);
                    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
                        const nx = x + dx, ny = y + dy, next = ny * width + nx;
                        if (!inside(nx, ny) || taken.has(next) || source[next * 4 + 3] < config.minAlpha
                            || luminance(next) >= ring.luminance) continue;
                        nextEdge.add(next);
                        put(next, ring.colour, ring.alpha);
                    }
                }
                for (const index of nextEdge) taken.add(index);
                edge = nextEdge;
            }
            continue;
        }
        const rim = Math.max(1, Math.min(2, seed.rimPixels ?? config.rimPixels));
        for (const index of filled) {
            const x = index % width, y = Math.floor(index / width);
            for (let dy = -rim; dy <= rim; dy++) for (let dx = -rim; dx <= rim; dx++) {
                const nx = x + dx, ny = y + dy;
                if (!inside(nx, ny)) continue;
                const next = ny * width + nx;
                const distance = Math.max(Math.abs(dx), Math.abs(dy));
                const strength = filled.has(next) ? 1 : config.rimAlpha * (rim + 1 - distance) / rim;
                const alpha = Math.round(source[next * 4 + 3] * strength);
                const colour = mixTint(config.topColour, config.bottomColour, (ny - r.y) / Math.max(1, r.height - 1));
                if (alpha > (painted.get(next)?.[1] ?? 0)) painted.set(next, [colour, alpha]);
            }
        }
    }
    if (!painted.size) return null;
    let x = width, y = height, right = 0, bottom = 0;
    for (const index of painted.keys()) {
        const px = index % width, py = Math.floor(index / width);
        x = Math.min(x, px); y = Math.min(y, py); right = Math.max(right, px + 1); bottom = Math.max(bottom, py + 1);
    }
    const w = right - x, h = bottom - y;
    const pixels = new Uint8ClampedArray(w * h * 4);
    for (const [index, [colour, alpha]] of painted) {
        const offset = ((Math.floor(index / width) - y) * w + index % width - x) * 4;
        pixels.set([(colour >> 16) & 255, (colour >> 8) & 255, colour & 255, alpha], offset);
    }
    return { x, y, width: w, height: h, pixels };
}
