import { BALANCE } from '../../../../shared/config/balance.config';
import type { PixelBuffer, WaterMask } from './district-water-mask';

/** A stationary, pre-masked frame. No sampling from a shifted coordinate. */
export function waterShimmerFrame(
    pixels: PixelBuffer,
    mask: WaterMask,
    surface: readonly [number, number, number],
    frame: number,
): Uint8ClampedArray {
    if (!mask.bounds) return new Uint8ClampedArray();
    const { x, y, w, h } = mask.bounds;
    const out = new Uint8ClampedArray(w * h * 4);
    for (let row = 0; row < h; row++) {
        for (let column = 0; column < w; column++) {
            const px = x + column;
            const py = y + row;
            const source = py * pixels.width + px;
            if (!mask.data[source]) continue;
            // Coprime coordinate weights scatter phases without gameplay RNG.
            const phase = Math.floor(px / BALANCE.districtWaterShimmerCellPx) * 7
                + Math.floor(py / BALANCE.districtWaterShimmerCellPx) * 11;
            const wave = (1 + Math.cos((frame + phase) * 2 * Math.PI
                / BALANCE.districtWaterShimmerFrames)) / 2;
            const gain = BALANCE.districtWaterShimmerMin
                + (1 - BALANCE.districtWaterShimmerMin) * wave;
            const target = (row * w + column) * 4;
            for (let channel = 0; channel < 3; channel++) {
                out[target + channel] = surface[channel]
                    + (pixels.data[source * 4 + channel] - surface[channel]) * gain;
            }
            out[target + 3] = pixels.data[source * 4 + 3];
        }
    }
    return out;
}
