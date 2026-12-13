import { campYardLimit, yardPlotsUpTo } from '../app/shared/config/home/yard-plots.config';
import type { CampId } from '../app/shared/config/camp-id';
import type { MapPoint, MapRect } from '../app/core/scenes/district-kit/district-map';
import { CELL_PX } from '../app/shared/lib/home-draw/furniture-draw';
import { exteriorSize } from '../app/shared/lib/home-layout/placement';
import { yardOrigin } from '../app/features/home/scenes/base-ground';

/**
 * Every size a yard can stand at on this camp (#4606), for the specs that
 * keep a camp's own points off it: each house tier's default
 * (`exteriorSize`, tiers 1 to 4, one row per distinct size) and every
 * `YARD_PLOTS` row up to the camp's own limit (`campYardLimit`, #6142),
 * offered or not. A row past that limit is never sold on this camp, so no
 * yard stands there.
 */
export interface YardSweepSize {
    readonly label: string;
    readonly w: number;
    readonly h: number;
}

export function yardSweep(camp: CampId): readonly YardSweepSize[] {
    const sizes: YardSweepSize[] = [];
    for (const tier of [1, 2, 3, 4]) {
        const size = exteriorSize(tier);
        if (sizes.some(known => known.w === size.w && known.h === size.h)) continue;
        sizes.push({ label: `tier ${tier} default ${size.w}×${size.h}`, ...size });
    }
    for (const plot of yardPlotsUpTo(campYardLimit(camp))) sizes.push({ label: `${plot.id} ${plot.w}×${plot.h}`, w: plot.w, h: plot.h });
    return sizes;
}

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
