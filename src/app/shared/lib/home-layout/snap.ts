import { BALANCE } from '../../config/balance.config';
import { getFurnitureDef } from '../../config/furniture-registry';
import type { FurnitureDef, FurnitureLayer } from '../../config/furniture-registry';
import { isGardenPiece, quantizeTile } from '../home-snapshot/placement-pose';
import { EXTERIOR_ID, boxesOverlap, footprintBox, perchedPlacement, surfaceSlotsOf, validatePlacement } from './placement';
import type { FootprintBox, PlacedItem, PlacementContext, Pose, RoomLayout } from './placement';

/**
 * Free placement's edge snap (#4859, "pieces snap edge-to-edge and against
 * walls") — a PURE module.
 *
 * Free puts a piece on any 1/16-tile point, which is exactly what makes it
 * hard to set a chair flush against a table by pointer: a drag lands an art
 * pixel or two off, and the gap shows. So a POINTED Free pose is pulled onto
 * the nearest line its box edge comes within `BALANCE.homeFreeSnapTiles` of,
 * one axis at a time:
 *
 * - the room's edges, and indoors the back wall line (y = 1, where the floor
 *   meets the wall row) for anything that stands on the floor;
 * - the edges of the other pieces on the same layer, edge to edge AND
 *   aligned (left onto left), but only of a neighbor: a piece whose box
 *   comes within the same distance on the OTHER axis. A whole-tile room has
 *   a piece edge on nearly every grid line, and pulling toward all of them
 *   would turn Free back into Snap;
 * - for a surface piece, the box edges of the host it is over, from inside
 *   (a vase aligned with the table's edge, never hung off it). A `perch`
 *   row over a host snaps as a surface piece there (#4859), and the
 *   snapped pose stands where `perchedPlacement` puts it.
 *
 * The snapped pose is kept only when `validatePlacement` accepts it; any
 * refusal returns the pose as pointed, so a snap never turns a fit into a
 * refusal nor moves a piece somewhere it may not stand. Garden pieces are
 * never snapped: they always sit on their cell (`isGardenPiece`).
 *
 * Only a pointed position comes here (the editor's `onQuantum`). Keyboard
 * and pad nudges stay exact 1/16 steps, so what a screen reader hears per
 * press does not change.
 */

/** What `validatePlacement` needs beyond the room and the moving piece: the bucket, the tier, the ground. */
export type SnapRules = Omit<PlacementContext, 'room' | 'movingInstanceId'>;

/** One axis of a box: where it starts and how long it is. */
interface Span {
    start: number;
    size: number;
}

/**
 * Where the piece in hand should stand: `pose` with its `x` and `y` pulled
 * flush onto the nearest target within `BALANCE.homeFreeSnapTiles`, or `pose`
 * itself when nothing is that near, the piece is a garden piece, or the
 * snapped pose would be refused. `movingId` is the instance being moved (a
 * lifted piece), left out of the targets and judged as itself; absent for a
 * piece new to the room.
 */
export function snapFreePose<P extends Pose>(
    room: RoomLayout,
    def: FurnitureDef,
    pose: P,
    movingId: string | undefined,
    rules: SnapRules,
): P {
    if (isGardenPiece(def.id)) return pose;
    const box = footprintBox(def, pose);
    const reach = BALANCE.homeFreeSnapTiles;
    // A perch row over a host is snapping onto its top (#4859).
    const layer: FurnitureLayer = def.perch && def.layer === 'object' && hostOf(room, box, movingId) ? 'surface' : def.layer;
    const xLines = targetLines(room, layer, box, movingId, 'x', reach);
    const yLines = targetLines(room, layer, box, movingId, 'y', reach);
    const dx = nearestPull({ start: box.x, size: box.w }, xLines, reach);
    const dy = nearestPull({ start: box.y, size: box.h }, yLines, reach);
    if (dx === 0 && dy === 0) return pose;
    const snapped: P = { ...pose, x: quantizeTile(pose.x + dx), y: quantizeTile(pose.y + dy) };
    const candidate: PlacedItem = perchedPlacement(room, {
        instanceId: movingId ?? `${def.id}-snap`,
        furnitureId: def.id,
        layer: def.layer,
        x: snapped.x,
        y: snapped.y,
        rot: snapped.rot,
        ...(snapped.heading !== undefined ? { heading: snapped.heading } : {}),
    }, movingId);
    const verdict = validatePlacement({ ...rules, room, movingInstanceId: movingId }, candidate);
    return verdict.ok ? snapped : pose;
}

/**
 * A line on one axis and which of the box's edges may land on it: `lead`
 * (the start edge: left or top), `trail` (the end edge: right or bottom),
 * or both.
 */
interface Line {
    at: number;
    lead: boolean;
    trail: boolean;
}

/** The lines a box may be pulled onto along `axis`, in a fixed order (ties go to the first). */
function targetLines(
    room: RoomLayout,
    layer: FurnitureLayer,
    box: FootprintBox,
    movingId: string | undefined,
    axis: 'x' | 'y',
    reach: number,
): Line[] {
    const lines: Line[] = [];
    const exterior = room.id === EXTERIOR_ID;
    if (axis === 'x') {
        lines.push({ at: 0, lead: true, trail: false }, { at: room.w, lead: false, trail: true });
    } else {
        // Indoors the top row is the wall: a wall piece hangs from its top
        // edge, and everything else stands with its back to the wall line.
        if (exterior || layer === 'wall') lines.push({ at: 0, lead: true, trail: false });
        if (!exterior && layer !== 'wall') lines.push({ at: 1, lead: true, trail: false });
        lines.push({ at: room.h, lead: false, trail: true });
    }
    if (layer === 'surface') {
        const host = hostOf(room, box, movingId);
        if (host) {
            const [start, size] = axis === 'x' ? [host.x, host.w] : [host.y, host.h];
            lines.push({ at: start, lead: true, trail: false }, { at: start + size, lead: false, trail: true });
        }
    }
    for (const item of room.placed) {
        if (item.layer !== layer || item.instanceId === movingId) continue;
        const other = getFurnitureDef(item.furnitureId);
        if (!other) continue;
        const theirs = footprintBox(other, item);
        if (!neighbors(box, theirs, axis, reach)) continue;
        const [start, size] = axis === 'x' ? [theirs.x, theirs.w] : [theirs.y, theirs.h];
        lines.push({ at: start, lead: true, trail: true }, { at: start + size, lead: true, trail: true });
    }
    return lines;
}

/**
 * Do two boxes sit close enough across `axis` for one's edges along it to
 * matter to the other? Their spans on the OTHER axis overlap, or the gap
 * between them is within `reach`.
 */
function neighbors(a: FootprintBox, b: FootprintBox, axis: 'x' | 'y', reach: number): boolean {
    const [aStart, aSize, bStart, bSize] = axis === 'x' ? [a.y, a.h, b.y, b.h] : [a.x, a.w, b.x, b.w];
    const gap = Math.max(bStart - (aStart + aSize), aStart - (bStart + bSize));
    return gap <= reach;
}

/**
 * The host a surface piece is over: the box-holding object its box overlaps
 * most. Not `surfaceHostUnder`, which wants the host to hold ALL of the
 * box: a vase pointed a sliver past a table's edge is exactly the one the
 * snap should pull back on.
 */
function hostOf(room: RoomLayout, box: FootprintBox, movingId: string | undefined): FootprintBox | null {
    let best: FootprintBox | null = null;
    let bestArea = 0;
    for (const item of room.placed) {
        if (item.layer !== 'object' || item.instanceId === movingId) continue;
        const def = getFurnitureDef(item.furnitureId);
        if (!def || surfaceSlotsOf(def) <= 0) continue;
        const host = footprintBox(def, item);
        if (!boxesOverlap(host, box)) continue;
        const area = (Math.min(host.x + host.w, box.x + box.w) - Math.max(host.x, box.x))
            * (Math.min(host.y + host.h, box.y + box.h) - Math.max(host.y, box.y));
        if (area > bestArea) {
            best = host;
            bestArea = area;
        }
    }
    return best;
}

/**
 * The smallest move along one axis that lands one of the span's edges on a
 * line, if it is within `reach`; 0 when none is (or the span is already
 * flush on one: a 0 pull is the nearest of all). Ties go to the line listed
 * first.
 */
function nearestPull(span: Span, lines: readonly Line[], reach: number): number {
    let best = 0;
    let bestDistance = Infinity;
    for (const line of lines) {
        const pulls: number[] = [];
        if (line.lead) pulls.push(line.at - span.start);
        if (line.trail) pulls.push(line.at - (span.start + span.size));
        for (const pull of pulls) {
            const distance = Math.abs(pull);
            if (distance <= reach && distance < bestDistance) {
                best = pull;
                bestDistance = distance;
            }
        }
    }
    return best + 0;
}
