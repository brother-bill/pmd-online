import { tileToWorld } from '../../../../shared/config/dungeon-grid/dungeon.config';
import { deltaToDir } from '../../../../shared/lib/grid/grid-util';
import type { Direction8 } from '../../../../shared/types/grid';
import type { GridPosition } from '../../../../shared/types/grid';

/**
 * Beam geometry (design doc 30 §3.3), kept pure so it can be asserted
 * without a scene — `BeamRenderer` only turns this into sprites.
 *
 * ## Which way the art points
 *
 * The sheets are authored along their own **vertical** axis: `Lightning`'s
 * body is 32×128, "a 128-tall vertical bolt", and every stretch body is
 * `<tile>×1` — one tile ACROSS the beam, one pixel ALONG it. So a layer's
 * local +Y is the direction of travel, and a sprite rotated by
 * `rotation = angle - π/2` maps that onto the source→target line.
 *
 * ## Rotation uses the true line angle, not the snapped one
 *
 * Beams are cast along the 8 directions, and for those the true angle IS
 * the 8-direction angle — the two only differ for an off-axis pair (a peer
 * replay whose tiles arrived clamped, a gallery preview). Rotating to the
 * snapped angle there would lay straight body segments along a line they
 * are no longer parallel to, i.e. a staircase; keeping the true angle draws
 * a straight beam. `direction` carries the snapped 8-direction for anything
 * that needs the row/label.
 */

/** The per-layer geometry the layout needs, read off the manifest. */
export interface BeamLayerGeometry {
    frame_width: number;
    frame_height: number;
    stretch: boolean;
}

export interface BeamBodySegment {
    x: number;
    y: number;
    /** Scale along the beam so `count` segments exactly span source→target. */
    scaleY: number;
}

export interface BeamLayout {
    /** World-space angle of the source→target line, radians. */
    angleRad: number;
    /** Sprite rotation for every layer (the art points along its own +Y). */
    rotation: number;
    /** The line snapped to the 8 directions. */
    direction: Direction8;
    /** Source→target distance in world px. */
    lengthPx: number;
    /** Source tile centre, or null when the beam has no tail layer. */
    tail: { x: number; y: number } | null;
    /** Impact tile centre, or null when the beam has no head layer. */
    head: { x: number; y: number } | null;
    /** Body segments from source to target; empty when there is no body. */
    body: BeamBodySegment[];
}

/**
 * Compose Tail (source tile) + Body (tiled/stretched along the line) +
 * Head (impact tile) for a beam from `from` to `to`, both in GRID tiles.
 *
 * A 1px-tall body is one stretched segment; a solid body (Lightning's
 * 32×128) is tiled. The segment count is ROUNDED and then each segment is
 * scaled to `length / count`, so the body lands exactly on the impact tile
 * instead of overshooting it by up to a whole segment.
 */
export function beamLayout(
    from: GridPosition,
    to: GridPosition,
    layers: {
        tail?: BeamLayerGeometry;
        body?: BeamLayerGeometry;
        head?: BeamLayerGeometry;
    },
): BeamLayout {
    const fromWorld = { x: tileToWorld(from.x), y: tileToWorld(from.y) };
    const toWorld = { x: tileToWorld(to.x), y: tileToWorld(to.y) };
    const dx = toWorld.x - fromWorld.x;
    const dy = toWorld.y - fromWorld.y;
    const lengthPx = Math.hypot(dx, dy);
    const angleRad = lengthPx > 0 ? Math.atan2(dy, dx) : 0;

    const body: BeamBodySegment[] = [];
    if (layers.body && lengthPx > 0) {
        const frameLen = Math.max(1, layers.body.frame_height);
        const count = layers.body.stretch ? 1 : Math.max(1, Math.round(lengthPx / frameLen));
        const segmentLen = lengthPx / count;
        const ux = dx / lengthPx;
        const uy = dy / lengthPx;
        for (let i = 0; i < count; i++) {
            const along = (i + 0.5) * segmentLen;
            body.push({
                x: fromWorld.x + ux * along,
                y: fromWorld.y + uy * along,
                scaleY: segmentLen / frameLen,
            });
        }
    }

    return {
        angleRad,
        rotation: angleRad - Math.PI / 2,
        direction: deltaToDir(to.x - from.x, to.y - from.y),
        lengthPx,
        tail: layers.tail ? { ...fromWorld } : null,
        head: layers.head ? { ...toWorld } : null,
        body,
    };
}
