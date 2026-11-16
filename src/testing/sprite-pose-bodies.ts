/**
 * What a sprite really draws, pose by pose, as a spec can ask about it.
 *
 * The data is `fixtures/sprite-pose-bodies.json`, frozen off the CDN by
 * `pnpm run emit:sprite-pose-bodies -- <dex id>...`: for each pose, how far
 * the opaque body reaches from the point the sprite is drawn at (its frame's
 * centre), over every frame and all eight directions, because a townsfolk
 * turns to whoever talks to them, and facing down alone (`idleDown`) for a
 * counter's keeper, who never does (`createStationKeeper`).
 */

import type { MapRect } from '../app/features/town/scenes/district/district-map';

/** Px from the draw point: either side, above and below. */
export interface PoseBody {
    halfWidth: number;
    up: number;
    down: number;
}

export interface SpritePoseBodies {
    source: string;
    /** By dex id, `0385`. */
    sprites: Record<string, Record<BodyPose, PoseBody>>;
}

/** `idleDown`: Idle facing down only, the one way a counter's keeper faces. */
export type BodyPose = 'idle' | 'idleDown' | 'walk' | 'sleep';

/** The box a body covers when drawn at (x, y). */
export function bodyBox(body: PoseBody, x: number, y: number): MapRect {
    return { x: x - body.halfWidth, y: y - body.up, w: body.halfWidth * 2, h: body.up + body.down };
}

/** Do two boxes share any area? Touching edges do not. */
export function boxesOverlap(a: MapRect, b: MapRect): boolean {
    return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}
