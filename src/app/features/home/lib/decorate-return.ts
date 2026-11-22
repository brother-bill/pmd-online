import type { Direction8 } from '../../../shared/types/grid';
import { isRecord } from '../../../shared/lib/util/is-record';

/**
 * Where the yard's Decorate found the player, so closing the editor puts
 * them back there (owner playtest 2026-11-21: "when i leave the 3d editor
 * when outside, it puts me back in my house even though i was never in
 * there decorating").
 *
 * The editor has always decorated the yard from inside the house (doc 77
 * §2.1), so the yard's Decorate walks the player in through the door
 * (`decorate-entry.ts`'s `walk-in`). That walk is the editor's business, not
 * the player's: the spot rides in the room's scene data, and the room hands
 * it back to the camp the moment the editor closes, by any way out (Done,
 * the last Back, a door shut under it). The camp stands the walker there,
 * facing the way they faced, with the 3D camera on the stop and at the
 * distance it had. Decorate pressed inside the house carries no spot, so
 * the player stays inside.
 *
 * Pure: the scene writes and reads it, `decorate-return.spec.ts` pins it.
 */

/** The 3D camp camera's own framing (`StageSetCamera.stop` and its goal's distance). */
export interface CampCameraFraming {
    /** An index into the camera's azimuth stops. */
    readonly stop: number;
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
    const { stop, dist } = value;
    if (!finite(stop) || !Number.isInteger(stop) || stop < 0 || !finite(dist) || dist <= 0) return null;
    return { stop, dist };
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

/**
 * The room's scene data for a walk in: the yard's Decorate carries
 * `decorate: 'yard'` and the spot it was pressed on; anything else, nothing.
 */
export interface DecorateWalkIn {
    /** Open the editor on the Yard once the room stands. */
    readonly onYard: boolean;
    /** Where closing it walks the player back to; null stays in the house. */
    readonly back: YardSpot | null;
}

export function readDecorateWalkIn(data: unknown): DecorateWalkIn {
    if (!isRecord(data) || data['decorate'] !== 'yard') return { onYard: false, back: null };
    return { onYard: true, back: parseYardSpot(data['back']) };
}
