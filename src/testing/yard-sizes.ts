import { YARD_PLOT_LARGEST, yardPlotsUpTo } from '../app/shared/config/home/yard-plots.config';
import type { MapPoint, MapRect } from '../app/core/scenes/district-kit/district-map';
import { CELL_PX } from '../app/shared/lib/home-draw/furniture-draw';
import { exteriorSize } from '../app/shared/lib/home-layout/placement';
import { yardOrigin } from '../app/features/home/scenes/base-ground';

/**
 * Every size a base camp's yard can stand at (#4606), for the specs that
 * keep a camp's own points off it: each house tier's default
 * (`exteriorSize`, tiers 1 to 4, one row per distinct size) and every
 * `YARD_PLOTS` row up to `YARD_PLOT_LARGEST`, offered or not. A row past it
 * is in the table but no camp sells it yet (#6142), so no yard stands there;
 * the camp raised to it brings its own ground into this sweep.
 */
export interface YardSweepSize {
    readonly label: string;
    readonly w: number;
    readonly h: number;
}

export const YARD_SWEEP: readonly YardSweepSize[] = (() => {
    const sizes: YardSweepSize[] = [];
    for (const tier of [1, 2, 3, 4]) {
        const size = exteriorSize(tier);
        if (sizes.some(known => known.w === size.w && known.h === size.h)) continue;
        sizes.push({ label: `tier ${tier} default ${size.w}×${size.h}`, ...size });
    }
    for (const plot of yardPlotsUpTo(YARD_PLOT_LARGEST)) sizes.push({ label: `${plot.id} ${plot.w}×${plot.h}`, w: plot.w, h: plot.h });
    return sizes;
})();

/** The yard grid's world rect at this size, centred on the door the way the plot puts it (`yardOrigin`). */
export function yardRect(door: MapPoint, size: { w: number; h: number }): MapRect {
    const origin = yardOrigin(door, 1, size);
    return { x: origin.x, y: origin.y, w: size.w * CELL_PX, h: size.h * CELL_PX };
}

/** Is this point on the yard's ground (its cells, edges inclusive on the top-left as a cell is)? */
export function inYardRect(rect: MapRect, point: MapPoint): boolean {
    return point.x >= rect.x && point.x < rect.x + rect.w && point.y >= rect.y && point.y < rect.y + rect.h;
}

/** Does this rect overlap any of the yard's cells? */
export function overlapsYardRect(rect: MapRect, other: MapRect): boolean {
    return other.x < rect.x + rect.w && other.x + other.w > rect.x && other.y < rect.y + rect.h && other.y + other.h > rect.y;
}
