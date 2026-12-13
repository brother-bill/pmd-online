import { BALANCE } from '../../../shared/config/balance.config';
import { clamp } from '../../../shared/lib/util/clamp';

/**
 * Where things stand on a painted stage (doc 90 §1.4; PS-5): the blank
 * stage, one of our paintings, or a player's picture. A pack never names a
 * pixel of the world. A body stands at an anchor the stage publishes, plus
 * a step in whole tiles; art (a cameo, a silhouette, a prop) sits at a point
 * of the painting's own pixels. Both are read here in the painted frame's
 * coordinates: the 320 by 180 of a story painting (`BLANK_STAGE_SIZE`), which
 * a picture of another size is scaled from (`toFrame`).
 *
 * Pure: no Phaser. The stage (`painted-pack-stage.ts`) pins what it draws
 * at the points this file answers.
 */

/** A body's place, as a pack writes it (`ScenePackPlaceSchema`): an anchor and a step in whole tiles. */
export interface PaintedPlace {
    readonly at: string;
    readonly step?: { readonly x: number; readonly y: number };
}

/** A point of the painted frame (`ScenePackArtPointSchema`, `BackdropPoint`). */
export interface PaintedPoint {
    readonly x: number;
    readonly y: number;
}

/** The painted frame: a story painting's own size (`BLANK_STAGE_SIZE`, which a spec holds equal). */
export const PAINTED_STAGE_SIZE = { width: 320, height: 180 } as const;

/**
 * The anchors a painted stage publishes (`SCENE_PACK_PAINTED_ANCHORS`, which
 * a spec holds equal to these keys), as points of the frame: a body's feet.
 *
 * - `keeper` is upstage center, where a converted Keeper scene's guardian
 *   stands, and its cast stands in steps from it (`{ at: 'keeper', step }`);
 * - `center`, `left`, `right`, `front` and `back` are the ground's middle
 *   and its four sides;
 * - the eight facings are the frame's edges and corners, a little inside
 *   them, so a body sent there is still seen (`left` and `right` are both a
 *   named side and an edge, and mean the side).
 */
export const PAINTED_ANCHORS: Readonly<Record<string, PaintedPoint>> = {
    keeper: { x: 160, y: 84 },
    center: { x: 160, y: 120 },
    left: { x: 80, y: 120 },
    right: { x: 240, y: 120 },
    front: { x: 160, y: 150 },
    back: { x: 160, y: 96 },
    up: { x: 160, y: 44 },
    down: { x: 160, y: 172 },
    'up-left': { x: 24, y: 44 },
    'up-right': { x: 296, y: 44 },
    'down-left': { x: 24, y: 172 },
    'down-right': { x: 296, y: 172 },
};

/**
 * Where the hero and the Partner stand when a scene puts them on stage:
 * in front of the Keeper's spot, a step apart, as a boss floor's party
 * stands south of its guardian. A pack's cast has no entry for either;
 * every converted Keeper scene walks, turns and marks them.
 */
export const PAINTED_LEAD_PLACES = {
    hero: { at: 'keeper', step: { x: -1, y: 3 } },
    partner: { at: 'keeper', step: { x: 1, y: 3 } },
} as const satisfies Record<'hero' | 'partner', PaintedPlace>;

/** Where a cast member with no `place` stands: the Keeper's spot, as a converted Keeper is placed. */
export const PAINTED_DEFAULT_PLACE: PaintedPlace = { at: 'keeper' };

/** A whole tile on the painted frame, in frame pixels (`BALANCE.playerStories.paintedTilePx`). */
export function paintedTilePx(): number {
    return BALANCE.playerStories.paintedTilePx;
}

/** A point held to the frame, so no step walks a body off the art. */
export function onFrame(point: PaintedPoint): PaintedPoint {
    return { x: clamp(point.x, 0, PAINTED_STAGE_SIZE.width), y: clamp(point.y, 0, PAINTED_STAGE_SIZE.height) };
}

/**
 * A place as a frame point: its anchor's point, moved by its step in whole
 * tiles, held to the frame. Null for an anchor this stage does not publish
 * (the validator refuses one before a pack plays; a map stage's are PS-6's).
 */
export function paintedPoint(place: PaintedPlace): PaintedPoint | null {
    const anchor = Object.hasOwn(PAINTED_ANCHORS, place.at) ? PAINTED_ANCHORS[place.at] : undefined;
    if (!anchor) return null;
    const tile = paintedTilePx();
    return onFrame({ x: anchor.x + (place.step?.x ?? 0) * tile, y: anchor.y + (place.step?.y ?? 0) * tile });
}

/**
 * A frame point as the tile the staging executor walks a body to
 * (`floor-staging.ts`, whose `StagingHost.origin` is the frame's corner on a
 * painted stage), and back. Tiles here may be fractional: an anchor is not
 * on the tile grid.
 */
export function paintedTile(point: PaintedPoint): { x: number; y: number } {
    const tile = paintedTilePx();
    return { x: point.x / tile, y: point.y / tile };
}

export function tilePoint(tile: { x: number; y: number }): PaintedPoint {
    const px = paintedTilePx();
    return onFrame({ x: tile.x * px, y: tile.y * px });
}

/**
 * A frame point on a picture of another size (a player's own, up to 640 by
 * 360): the same place on it, scaled.
 */
export function toFrame(point: PaintedPoint, size: { readonly width: number; readonly height: number }): PaintedPoint {
    return { x: (point.x * size.width) / PAINTED_STAGE_SIZE.width, y: (point.y * size.height) / PAINTED_STAGE_SIZE.height };
}

/**
 * How much bigger a sprite is drawn on a picture of `size` than its pixels,
 * so it matches a painting's: a painting's pixel is a sprite's pixel, and a
 * picture twice as wide is shown at half the scale.
 */
export function spriteScaleOn(size: { readonly width: number }): number {
    return size.width / PAINTED_STAGE_SIZE.width;
}
