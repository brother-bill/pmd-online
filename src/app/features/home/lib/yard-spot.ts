import type { Direction8 } from '../../../shared/types/grid';
import { isRecord } from '../../../shared/lib/util/is-record';

/**
 * Where the walker stands on the camp, for a scene staged anew round them
 * (`PlotScene.followSpots`, when the house or the shop has been moved): the
 * spot rides in the scene's data, and the camp stands the walker there,
 * facing as they were, with the 3D camera turned and at the distance it had.
 */

/** The 3D camp camera's own framing (its goal's azimuth and distance). */
export interface CampCameraFraming {
    /** The goal's azimuth, radians. */
    readonly az: number;
    /** The goal's distance, world units. */
    readonly dist: number;
}

/** The walker on the camp, in plot-world px, and the 3D camera when the camp was drawn in 3D. */
export interface YardSpot {
    readonly x: number;
    readonly y: number;
    readonly facing: Direction8;
    /** Degrees clockwise from facing down (`HubWorldPlayer.heading`). */
    readonly heading: number;
    /** Null: the camp was drawn in 2D. */
    readonly camera: CampCameraFraming | null;
}

const DIRECTIONS: readonly Direction8[] = ['down', 'down-right', 'right', 'up-right', 'up', 'up-left', 'left', 'down-left'];

function finite(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value);
}

function parseFraming(value: unknown): CampCameraFraming | null {
    if (!isRecord(value)) return null;
    const { az, dist } = value;
    if (!finite(az) || !finite(dist) || dist <= 0) return null;
    return { az, dist };
}

/** A spot read back from scene data, or null for anything that is not one. */
export function parseYardSpot(value: unknown): YardSpot | null {
    if (!isRecord(value)) return null;
    const { x, y, facing, heading } = value;
    if (!finite(x) || !finite(y)) return null;
    const dir = DIRECTIONS.find(d => d === facing) ?? 'down';
    return {
        x,
        y,
        facing: dir,
        heading: finite(heading) ? heading : 0,
        camera: parseFraming(value['camera']),
    };
}
