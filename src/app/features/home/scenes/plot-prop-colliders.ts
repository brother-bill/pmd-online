import { BALANCE } from '../../../shared/config/balance.config';
import { cropOf } from '../../../shared/config/crops.config';
import { isFlowerRow } from '../../../shared/config/flower-genetics';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import type { FurnitureDef } from '../../../shared/config/furniture-registry';
import type { HouseDef } from '../../../shared/config/home/house-registry';
import { WALKER_BODY_PX, walkerBodyBox } from '../../../shared/class/walker-body';
import { CELL_PX } from '../../../shared/lib/home-draw/furniture-draw';
import { boxesOverlap, footprintBox, footprintSize } from '../../../shared/lib/home-layout/placement';
import type { PlacedItem } from '../../../shared/lib/home-layout/placement';
import type { ColliderSpec, MapPoint, MapRect } from '../../../core/scenes/district-kit/district-map';
import { houseSolidBox } from './base-ground';
import { houseModelGroundRect, type HouseModelFootprint } from '../lib/house-model-footprint';

/**
 * The pilot camp's prop colliders (ticket #3303 step 3: "no tile collision;
 * use simple colliders on props") — a PURE module.
 *
 * Off the pilot, the plot gives its props no body at all, on purpose
 * (`base-ground.ts`'s header says why). On a terrain in
 * `PLOT_PROP_COLLIDER_TERRAINS` a walker going through a 3D house reads as
 * broken, so two families of box go solid there, in both views at once (the
 * 3D view draws the 2D walker, so they are one simulation):
 *
 *  - **the house**: the ground its 3D MODEL stands on, `houseColliderBoxes`
 *    (owner playtest 2026-11-21): the model's measured width, from the door
 *    line back by its depth (`house-model-footprint.ts`). The walker stops
 *    on the doorstep, in front of the house, which is where the door's
 *    prompt fires, so no part of it ever stands inside the walls. A
 *    structure with no measured model keeps the older foot box: the rows
 *    above the doorway, and the doorway band either side of a door-width
 *    gap the walker steps into.
 *  - **every standing yard piece**: one box inset from its footprint,
 *    `yardPieceBox`. Standing means `layer: 'object'`; a floor tile, a rug, a
 *    flower bed or a crop bed is walked over, as it is indoors.
 *  - **the camp's own pieces** (`camp-dressing.config.ts`, the Forest's
 *    campfire): the same box as a yard piece. One the owner's pieces already
 *    cover yields to them, and one that would cut a route is dropped; a
 *    dropped one is not drawn either, in either view.
 *
 * A yard has no door-path rule (`validatePlacement` skips it outdoors), so
 * the owner may put a crate on the porch. `plotPropColliders` is therefore
 * also the guard: it floods the camp from the arrival spawn and skips any
 * piece whose box would cut a route the bare camp has: the door, the sign,
 * the road home. The piece is still drawn and still
 * the owner's; it just is not solid.
 */

/** A rect a scene's static group can stand up (`buildColliders`). */
export type RectCollider = Extract<ColliderSpec, { kind: 'rect' }>;

/** Does this piece STAND on the ground, rather than lie on it? */
export function isStandingPiece(def: FurnitureDef): boolean {
    if (def.layer !== 'object' || def.walkable) return false;
    // Both are floor rows today; named so a flower or a crop moved onto the
    // object layer for drawing's sake still never becomes a wall.
    return !isFlowerRow(def.id) && cropOf(def.id) === undefined;
}

/** A path or a rug: something may stand on it. A bed of flowers or of crops lies as low, and keeps its ground. */
export function liesFlat(furnitureId: string): boolean {
    return getFurnitureDef(furnitureId)?.layer === 'floor' && !isFlowerRow(furnitureId) && cropOf(furnitureId) === undefined;
}

/** The structure a plot stands, as its colliders read it: its 2D art, and its model's ground when it has one. */
export type PlotHouse = Pick<HouseDef, 'art' | 'footprint'> & Partial<Pick<HouseDef, 'doorX'>> & {
    /** The 3D model's ground footprint (`houseModelFootprintPx`); absent or null, the older foot box. */
    readonly model?: HouseModelFootprint | null;
};

/**
 * The house as solid boxes.
 *
 * With a model (every structure that ships one): ONE box, the ground the
 * model stands on (`houseModelGroundRect`), front on the door line. The
 * door point is that box's bottom edge, so a body standing on it touches
 * the house without entering it, and the porch below is open.
 *
 * Without: the older foot. The rows above the doorway (`houseSolidBox`,
 * which is also what the yard refuses to pieces), and the doorway band
 * from there down to the art's feet on the door point, cut by a
 * `doorGapPx` opening centred on the door. As wide as the footprint, never
 * wider than the art: a house is mostly roof, and the eaves overhang
 * ground a walker may stand on.
 */
export function houseColliderBoxes(
    door: MapPoint,
    house: PlotHouse,
    gap = BALANCE.plotPropColliders.doorGapPx,
): MapRect[] {
    if (house.model) return [houseModelGroundRect(door, house, house.model)];
    const solid = houseSolidBox(door, house);
    const width = Math.min(solid.w, house.art.w);
    const left = door.x - width / 2;
    const right = door.x + width / 2;
    const boxes: MapRect[] = [];
    if (solid.h > 0) boxes.push({ x: left, y: solid.y, w: width, h: solid.h });
    const band = { y: door.y - CELL_PX / 2, h: CELL_PX / 2 };
    const gapLeft = Math.max(left, door.x - gap / 2);
    const gapRight = Math.min(right, door.x + gap / 2);
    if (gapLeft > left) boxes.push({ x: left, y: band.y, w: gapLeft - left, h: band.h });
    if (right > gapRight) boxes.push({ x: gapRight, y: band.y, w: right - gapRight, h: band.h });
    return boxes;
}

/**
 * One standing piece's box in world px: its ROTATED footprint on the yard
 * grid, inset by `pieceInsetPx` each side. Null for a piece that is walked
 * over, or one this build does not know.
 */
export function yardPieceBox(
    item: Pick<PlacedItem, 'furnitureId' | 'x' | 'y' | 'rot' | 'heading'>,
    origin: MapPoint,
    inset = BALANCE.plotPropColliders.pieceInsetPx,
): MapRect | null {
    const def = getFurnitureDef(item.furnitureId);
    if (!def || !isStandingPiece(def)) return null;
    const { w, h } = footprintSize(def, item);
    const box = {
        x: origin.x + item.x * CELL_PX + inset,
        y: origin.y + item.y * CELL_PX + inset,
        w: w * CELL_PX - inset * 2,
        h: h * CELL_PX - inset * 2,
    };
    return box.w > 0 && box.h > 0 ? box : null;
}

export interface PlotPropColliderInput {
    /** The map's `house` point: the structure's feet, and the door. */
    door: MapPoint;
    /** The structure ON SCREEN, or null when none is drawn (no art yet), with its model's ground (`PlotHouse`). */
    house: PlotHouse | null;
    /** The yard's pieces, in save order — that order decides who yields. */
    placed: readonly PlacedItem[];
    /** Boxes of what stands there besides, by the same rule: one that would cut a route is walked through. */
    besides?: readonly MapRect[];
    /** The yard grid's top-left (`yardOrigin`). */
    origin: MapPoint;
    /** The camp's own collision and size. */
    map: { colliders: readonly ColliderSpec[]; widthPx: number; heightPx: number };
    /** Where the road from the square puts the walker down: the flood's start. */
    spawn: MapPoint;
    /**
     * Walk-up points that must stay walk-up-able: the sign, the
     * pond. The door is always one. Each also keeps the spot one
     * cell below it standable, which is where the game puts a walker that
     * arrives there (out of the house, back from a friend's plot).
     */
    stations: readonly MapPoint[];
    /** The road home, which the walker's body must still be able to overlap. */
    exit?: MapRect;
    /** The camp's own pieces on the yard grid (`campDressingItems`); absent, none. */
    dressing?: readonly PlacedItem[];
}

/** What `fitHouseModel` reads: the bare camp, its routes, and the structure with its model. */
export type HouseFitInput = Pick<PlotPropColliderInput, 'door' | 'house' | 'map' | 'spawn' | 'stations' | 'exit'>;

/**
 * The size the house's 3D model stands at on this camp (owner playtest
 * 2026-11-21): the largest of `houseFitScales` whose ground keeps every
 * route the bare camp has open — the door, the porch, the signs and the
 * spot below each, the road home. The walker collides with exactly that
 * ground and the camp's 3D view stands the model at exactly that size, so
 * no route is cut and no body stands inside the house. 1 with no model
 * (or no house); the smallest when none fits, and the guard then drops the
 * box (`plotPropColliders`). Deterministic, so a visitor's camp stands the
 * same house; it reads only the map and the structure, never the yard.
 */
export function fitHouseModel(input: HouseFitInput): number {
    const house = input.house;
    if (!house?.model) return 1;
    const flood = new PropFlood({ ...input, placed: [], origin: { x: 0, y: 0 } });
    const goal = flood.routes([]);
    const scales = BALANCE.plotPropColliders.houseFitScales;
    for (const scale of scales) {
        if (covers(flood.routes(houseColliderBoxes(input.door, scaleHouseModel(house, scale))), goal)) return scale;
    }
    return scales[scales.length - 1];
}

/** The structure with its model's ground at `scale` of its size (`fitHouseModel`). */
export function scaleHouseModel<H extends PlotHouse>(house: H, scale: number): H {
    if (!house.model || scale === 1) return house;
    return { ...house, model: { halfW: house.model.halfW * scale, depth: house.model.depth * scale } };
}

export interface PlotPropColliders {
    /** Every solid box, house first, as `buildColliders` takes them. */
    colliders: RectCollider[];
    /** The house's boxes, empty when it would cut a route or is not drawn. */
    house: MapRect[];
    /** The pieces that went solid, in save order. */
    pieces: { instanceId: string; box: MapRect }[];
    /** The camp's own pieces that stand (drawn and solid), in config order. */
    dressing: { instanceId: string; box: MapRect }[];
    /** Standing pieces left walk-through because their box cuts a route. */
    skipped: string[];
}

/**
 * The camp's prop colliders, routes guarded.
 *
 * The routes that must survive are the ones open on the bare camp. The
 * house keeps them all on a pilot camp (its reach specs say so); one that
 * would cut any goes without a box, like a piece. Every piece is tried at once
 * first, the yard nearly always being fine; only when that cuts something
 * are they tried one at a time in save order, each kept only if the routes
 * survive it — deterministic, so the owner and a visitor bump into the same
 * yard.
 */
export function plotPropColliders(input: PlotPropColliderInput): PlotPropColliders {
    const flood = new PropFlood(input);
    const houseBoxes = input.house ? houseColliderBoxes(input.door, input.house) : [];
    const candidates: { instanceId: string; box: MapRect }[] = [];
    for (const item of input.placed) {
        const box = yardPieceBox(item, input.origin);
        if (box) candidates.push({ instanceId: item.instanceId, box });
    }
    input.besides?.forEach((box, index) => candidates.push({ instanceId: `besides:${index}`, box }));

    // Boxes only ever close routes, so "what the house leaves open" is the
    // bare camp's set whenever the house is kept at all.
    const goal = flood.routes([]);
    const house = houseBoxes.length > 0 && covers(flood.routes(houseBoxes), goal) ? houseBoxes : [];

    // The camp's own pieces stand after the house and before the yard: one
    // the owner's pieces already cover yields to them, and each is kept
    // only if the routes survive it.
    const dressing: { instanceId: string; box: MapRect }[] = [];
    const fixed = [...house];
    for (const item of input.dressing ?? []) {
        const box = yardPieceBox(item, input.origin);
        // …and so does one a moved house stands on (`camp-spots-check.ts`), or its doorstep.
        if (!box || input.placed.some(piece => footprintsOverlap(piece, item)) || (input.house && [...houseBoxes, doorstep(input.door)].some(other => overlaps(other, box)))) continue;
        if (!covers(flood.routes([...fixed, box]), goal)) continue;
        fixed.push(box);
        dressing.push({ instanceId: item.instanceId, box });
    }

    let pieces = candidates;
    const skipped: string[] = [];
    if (candidates.length > 0 && !covers(flood.routes([...fixed, ...candidates.map(c => c.box)]), goal)) {
        pieces = [];
        const solid = [...fixed];
        for (const candidate of candidates) {
            if (covers(flood.routes([...solid, candidate.box]), goal)) {
                solid.push(candidate.box);
                pieces.push(candidate);
            } else {
                skipped.push(candidate.instanceId);
            }
        }
    }
    const boxes = [...fixed, ...pieces.map(piece => piece.box)];
    return {
        colliders: boxes.map(box => ({ kind: 'rect', ...box })),
        house,
        pieces,
        dressing,
        skipped,
    };
}

/** Can a walker standing there get to the door, or do the pieces, side by side or one in another, wall it in? */
export function reachesDoor(input: PlotPropColliderInput, { colliders }: Pick<PlotPropColliders, 'colliders'>, spot: MapPoint): boolean {
    return new PropFlood(input).joined(colliders, spot, { x: input.door.x, y: input.door.y + CELL_PX });
}

/** The ground in front of a door, which is walked out onto. */
export function doorstep(door: MapPoint): MapRect {
    return { x: door.x - WALKER_BODY_PX / 2, y: door.y, w: WALKER_BODY_PX, h: CELL_PX };
}

function overlaps(a: MapRect, b: MapRect): boolean {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/** Do two placements' footprint boxes share any area (touching edges do not)? */
function footprintsOverlap(
    a: Pick<PlacedItem, 'furnitureId' | 'x' | 'y' | 'rot' | 'heading'>,
    b: Pick<PlacedItem, 'furnitureId' | 'x' | 'y' | 'rot' | 'heading'>,
): boolean {
    const da = getFurnitureDef(a.furnitureId);
    const db = getFurnitureDef(b.furnitureId);
    if (!da || !db) return false;
    return boxesOverlap(footprintBox(da, a), footprintBox(db, b));
}

/** Which routes are open: one flag per requirement, in a fixed order. */
export type Routes = readonly boolean[];

/** Does `now` keep every route `goal` had open? */
function covers(now: Routes, goal: Routes): boolean {
    return goal.every((open, index) => !open || now[index]);
}

/**
 * The guard's flood: the walker's 16px feet box on a `reachStepPx` grid,
 * 4-way, from the spawn, the way `src/testing/station-reach.ts` floods a map
 * at 2px. The camp's own collision is sampled once; a candidate set of boxes
 * only clears the samples it covers, so a flood per piece is cheap.
 *
 * Coarse is safe in one direction only, and it is the right one: two open
 * samples 4px apart are joined by a sweep the 16px body covers, so the grid
 * never calls a sealed gap open; it may call a 17px gap shut, and a piece
 * there is skipped rather than kept.
 */
export class PropFlood {
    private readonly step = BALANCE.plotPropColliders.reachStepPx;
    private readonly body = walkerBodyBox(WALKER_BODY_PX, WALKER_BODY_PX);
    private readonly cols: number;
    private readonly rows: number;
    /** 1 where the body fits on the bare camp. */
    private readonly ground: Uint8Array;
    /** `from`'s own, one for every flood: a sample is queued once at most. */
    private readonly queue: Int32Array;

    constructor(private readonly input: PlotPropColliderInput) {
        const { widthPx, heightPx } = input.map;
        this.cols = Math.floor(widthPx / this.step);
        this.rows = Math.floor(heightPx / this.step);
        this.ground = new Uint8Array(this.cols * this.rows);
        this.queue = new Int32Array(this.ground.length);
        for (let gy = 0; gy < this.rows; gy++) {
            for (let gx = 0; gx < this.cols; gx++) {
                const left = gx * this.step + this.step / 2 - this.body.halfWidth;
                const top = gy * this.step + this.step / 2 - this.body.halfHeight;
                this.ground[gy * this.cols + gx] = this.leavesMap(left, top) ? 0 : 1;
            }
        }
        // A wall closes the samples around it, rather than every sample asking every wall.
        for (const collider of input.map.colliders) this.clear(this.ground, collider);
    }

    /**
     * Each requirement's state with these boxes standing: the spawn, the
     * door's own point, then per walk-up point (the door first) "offered from
     * somewhere reachable" and "the spot below it reachable", then the road
     * home. `at` asks it with the door and the walk-up points elsewhere
     * (`camp-spots-check.ts`).
     */
    routes(boxes: readonly MapRect[], at: Pick<PlotPropColliderInput, 'door' | 'stations'> = this.input): Routes {
        const { open, startOpen } = this.from(this.input.spawn, boxes);
        const stands = (point: MapPoint): boolean => {
            const cell = this.cellAt(point);
            return cell >= 0 && !!open[cell] && !this.blocksExactly(point, boxes);
        };
        const below = (point: MapPoint): MapPoint => ({ x: point.x, y: point.y + CELL_PX });
        // The door twice over: on its own point, which a piece in the
        // doorway would take, and on the porch the walker comes out onto.
        const out: boolean[] = [startOpen, stands(at.door)];
        for (const point of [at.door, ...at.stations]) {
            out.push(this.offered(open, point), stands(below(point)));
        }
        if (this.input.exit) out.push(this.overlapsExit(open, this.input.exit));
        return out;
    }

    /** Can a walker get from one to the other? A spot the coarse grid just misses counts by the open ground beside it. */
    joined(boxes: readonly MapRect[], from: MapPoint, to: MapPoint): boolean {
        const { open, startOpen } = this.from(to, boxes);
        if (!startOpen) return true;
        const near = [0, -this.step, this.step];
        return near.some(dx => near.some(dy => !!open[this.cellAt({ x: from.x + dx, y: from.y + dy })]));
    }

    /** All the ground a walker gets to from there. */
    private from(point: MapPoint, boxes: readonly MapRect[]): { readonly open: Uint8Array; readonly startOpen: boolean } {
        const walkable = this.ground.slice();
        for (const box of boxes) this.clear(walkable, box);
        const open = new Uint8Array(walkable.length);
        const start = this.cellAt(point);
        const startOpen = start >= 0 && !!walkable[start] && !this.blocksExactly(point, boxes);
        if (startOpen) {
            const { queue, cols } = this;
            let tail = 0;
            open[start] = 1;
            queue[tail++] = start;
            // No sample at the map's edge is ever open, the body there reaching
            // past it, so an open one has all four beside it.
            for (let head = 0; head < tail; head++) {
                const cell = queue[head];
                const left = cell - 1;
                const right = cell + 1;
                const up = cell - cols;
                const down = cell + cols;
                if (walkable[left] && !open[left]) { open[left] = 1; queue[tail++] = left; }
                if (walkable[right] && !open[right]) { open[right] = 1; queue[tail++] = right; }
                if (walkable[up] && !open[up]) { open[up] = 1; queue[tail++] = up; }
                if (walkable[down] && !open[down]) { open[down] = 1; queue[tail++] = down; }
            }
        }
        return { open, startOpen };
    }

    /** Is a reachable sample within the walk-up radius of this point? */
    private offered(open: Uint8Array, point: MapPoint): boolean {
        const radius = BALANCE.walkUpPromptRadiusPx;
        return this.anyOpen(open, {
            x: point.x + this.body.dx - radius,
            y: point.y + this.body.dy - radius,
            w: radius * 2,
            h: radius * 2,
        }, (cx, cy) => Math.hypot(cx - this.body.dx - point.x, cy - this.body.dy - point.y) < radius);
    }

    /** Does a reachable body overlap the exit rect (what `maybeDepart` fires on)? */
    private overlapsExit(open: Uint8Array, exit: MapRect): boolean {
        const { halfWidth, halfHeight } = this.body;
        return this.anyOpen(open, {
            x: exit.x - halfWidth,
            y: exit.y - halfHeight,
            w: exit.w + halfWidth * 2,
            h: exit.h + halfHeight * 2,
        }, (cx, cy) =>
            cx + halfWidth > exit.x && cx - halfWidth < exit.x + exit.w &&
            cy + halfHeight > exit.y && cy - halfHeight < exit.y + exit.h);
    }

    /** Any open sample whose body CENTRE lies in `area` and passes `test`. */
    private anyOpen(open: Uint8Array, area: MapRect, test: (cx: number, cy: number) => boolean): boolean {
        const half = this.step / 2;
        const gx0 = Math.max(0, Math.floor((area.x - half) / this.step));
        const gy0 = Math.max(0, Math.floor((area.y - half) / this.step));
        const gx1 = Math.min(this.cols - 1, Math.ceil((area.x + area.w - half) / this.step));
        const gy1 = Math.min(this.rows - 1, Math.ceil((area.y + area.h - half) / this.step));
        for (let gy = gy0; gy <= gy1; gy++) {
            for (let gx = gx0; gx <= gx1; gx++) {
                if (open[gy * this.cols + gx] && test(gx * this.step + half, gy * this.step + half)) return true;
            }
        }
        return false;
    }

    /** Close every sample whose body would overlap a box, or a wall of the map's. */
    private clear(walkable: Uint8Array, solid: MapRect | ColliderSpec): void {
        const circle = 'r' in solid ? solid : null;
        const box = 'r' in solid ? { x: solid.cx - solid.r, y: solid.cy - solid.r, w: solid.r * 2, h: solid.r * 2 } : solid;
        const half = this.step / 2;
        const { halfWidth, halfHeight } = this.body;
        // Centre cx overlaps when box.x - halfWidth < cx < box.x + box.w + halfWidth.
        const gx0 = Math.max(0, Math.floor((box.x - halfWidth - half) / this.step));
        const gx1 = Math.min(this.cols - 1, Math.ceil((box.x + box.w + halfWidth - half) / this.step));
        const gy0 = Math.max(0, Math.floor((box.y - halfHeight - half) / this.step));
        const gy1 = Math.min(this.rows - 1, Math.ceil((box.y + box.h + halfHeight - half) / this.step));
        for (let gy = gy0; gy <= gy1; gy++) {
            const cy = gy * this.step + half;
            if (!(cy + halfHeight > box.y && cy - halfHeight < box.y + box.h)) continue;
            for (let gx = gx0; gx <= gx1; gx++) {
                const cx = gx * this.step + half;
                if (!(cx + halfWidth > box.x && cx - halfWidth < box.x + box.w)) continue;
                if (!circle || this.touches(circle, cx - halfWidth, cy - halfHeight)) walkable[gy * this.cols + gx] = 0;
            }
        }
    }

    /** The grid sample a SPRITE position's body centre falls in, or -1. */
    private cellAt(point: MapPoint): number {
        const gx = Math.floor((point.x + this.body.dx) / this.step);
        const gy = Math.floor((point.y + this.body.dy) / this.step);
        if (gx < 0 || gy < 0 || gx >= this.cols || gy >= this.rows) return -1;
        return gy * this.cols + gx;
    }

    /** The body at exactly this sprite position, against the camp and `boxes`. */
    private blocksExactly(point: MapPoint, boxes: readonly MapRect[]): boolean {
        const left = point.x + this.body.dx - this.body.halfWidth;
        const top = point.y + this.body.dy - this.body.halfHeight;
        if (this.mapBlocks(left, top)) return true;
        const size = WALKER_BODY_PX;
        return boxes.some(box =>
            left < box.x + box.w && left + size > box.x && top < box.y + box.h && top + size > box.y);
    }

    /** The body's box at (left, top) against the map's edge and its colliders. */
    private mapBlocks(left: number, top: number): boolean {
        return this.leavesMap(left, top) || this.input.map.colliders.some(collider => this.touches(collider, left, top));
    }

    private leavesMap(left: number, top: number): boolean {
        const { widthPx, heightPx } = this.input.map;
        return left < 0 || top < 0 || left + this.body.halfWidth * 2 > widthPx || top + this.body.halfHeight * 2 > heightPx;
    }

    /** The body's box at (left, top) against one of the map's walls. */
    private touches(c: ColliderSpec, left: number, top: number): boolean {
        const right = left + this.body.halfWidth * 2;
        const bottom = top + this.body.halfHeight * 2;
        if (c.kind === 'rect') return right > c.x && left < c.x + c.w && bottom > c.y && top < c.y + c.h;
        // Arcade's own circle test, as `station-reach.ts` models it.
        const nx = Math.min(Math.max(c.cx, left), right);
        const ny = Math.min(Math.max(c.cy, top), bottom);
        return (c.cx - nx) ** 2 + (c.cy - ny) ** 2 < c.r * c.r;
    }
}
