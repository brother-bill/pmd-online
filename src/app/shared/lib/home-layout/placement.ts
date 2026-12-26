import { BALANCE } from '../../config/balance.config';
import { clampHomeTier } from '../../config/home.config';
import { getFurnitureDef, rotatedFootprint } from '../../config/furniture-registry';
import { YARD_PLOTS, campYardLimit, yardHolds, yardPlotExteriorSlots } from '../../config/home/yard-plots.config';
import type { CampId as BaseTerrainId } from '../../config/camp-id';
import type { YardPlot } from '../../config/home/yard-plots.config';
import type { FurnitureDef, FurnitureLayer } from '../../config/furniture-registry';
import type { SwatchRef } from '../../config/swatch-registry';
import { headingToQuarterTurn, normalizeHeading } from '../grid/heading';
import { furniture3dKind } from './furniture-3d-kind';

/**
 * Home placement rules (design doc 22 §5.4, T2b) — a PURE module.
 *
 * Everything the editor refuses is decided here and nowhere else: the store
 * asks, the store obeys, and the rules can be spec'd without a scene, a
 * database or a browser. Refusals carry an i18n key, never prose, because
 * every refusal is ANNOUNCED (doc 22 §10 / WCAG 4.1.3) rather than merely
 * drawn in red.
 */

/**
 * Per-instance state, as the SAVE stores it (doc 31 §2.1, D4).
 *
 * The mirror of `HomePlacementSchema.state` in pmd-contracts, field for field
 * and just as loosely typed: every field optional, every field a plain
 * string or number. That looseness is the point — this is the shape a save, a peer or
 * a later build may hand us, not the shape a flower actually has.
 *
 * `FlowerState` in `garden.ts` is the VALIDATED form, and `asFlower` is the
 * only thing that produces one. The two are declared apart so that every
 * module which touches placements (the rules, the editor, the snapshot, the
 * renderer) can name the stored shape without importing the garden, and so
 * that a second kind of stateful piece later widens this and nothing else.
 */
export interface PlacedItemState {
    genes?: string;
    stage?: string;
    wateredDay?: string;
    birthDay?: string;
    /**
     * #4607, the contract's two numbers (`HomePlacementSchema.state`): the
     * server instant a bed was planted at, in epoch ms, and the growth
     * watering and Compost took off it, in ms.
     */
    plantedAt?: number;
    boostMs?: number;
}

/** One placed piece, exactly as `pmdHome` stores it (doc 22 §4). */
export interface PlacedItem {
    /** `${furnitureId}-${counter}` — a counter, never Date.now() (doc 22 §4). */
    instanceId: string;
    furnitureId: string;
    /**
     * Top-left corner of the ROTATED footprint, in room tiles. A float since
     * doc 73 (on the 1/16-tile quantum, `placement-pose.ts`); every layout
     * written before it is whole tiles, and a whole tile means what it did.
     */
    x: number;
    y: number;
    /** The nearest quarter-turn: `headingToQuarterTurn(heading)` when there is a heading. */
    rot: 0 | 1 | 2 | 3;
    /**
     * Degrees clockwise from the authored front, `[0, 360)` on a 1° quantum
     * (doc 73 §2.2): `rot × 90` is the same pose. Absent on every layout a
     * pre-doc-73 build wrote, which then turns by `rot` alone.
     */
    heading?: number;
    /**
     * Tiles above the floor the piece stands on (`HomePlacementSchema.z`,
     * doc 73 §2.3). Absent is on the floor, which is every row this build
     * writes. Kept as stored so a later build's raised piece survives a load
     * here; nothing in this build reads it yet.
     */
    z?: number;
    layer: FurnitureLayer;
    /**
     * The placement rules the row was laid out under (`LAYOUT_RULES_VERSION`).
     * Absent means 1, the rules every row was laid out under before decor on
     * tables. A perched placement (a `perch` row on a host's top) carries
     * `PERCH_RULES`, so a build from before perching keeps it as stored
     * rather than evicting it. A row whose rules are newer than this build's
     * is kept exactly as stored and never judged by this build's
     * `validatePlacement` (`isNewerLayoutRules`).
     */
    rules?: number;
    /**
     * Per-instance state (doc 31 §2.1, D4) — what this ONE copy of a piece
     * remembers, as opposed to what the registry says the piece IS.
     *
     * Today exactly one kind of piece has any: a flower, which carries its
     * genotype, its growth stage and the day keys it was born and last watered
     * on. See `PlacedItemState` above for why the stored shape is spelled
     * loosely and where the validated one lives.
     *
     * Nothing in `validatePlacement` reads it. Where a piece may GO is a fact
     * about the piece and the room; how far along it has grown is not, and a
     * placement rule that consulted state would make the editor's refusals
     * depend on the calendar.
     */
    state?: PlacedItemState;
}

/**
 * The placement rules this build judges a layout by (#4859).
 *
 * A later build may loosen them (a turn that is locked today) and stamp the
 * rows it lays out that way with a higher `rules`. A second device on an
 * older cached build must not undo that: its load would otherwise force the
 * row's layer back, drop the fields it does not know, and its reconcile
 * would send the piece to storage for breaking rules that no longer apply.
 * So a row from newer rules is kept exactly as stored, drawn, left out of
 * the reconcile, and refused by the editor's lift, turn and put away
 * (`story.home.editor.newer-rules`).
 *
 * Raise this when the rules loosen, together with the code that writes the
 * new number. 2 is decor on tables (`PERCH_RULES`).
 */
export const LAYOUT_RULES_VERSION = 2;

/**
 * The rules a perched placement is stamped with (#4859): a `perch` row on a
 * host's top, `layer: 'surface'`. Fixed at the version that brought perching
 * in, not `LAYOUT_RULES_VERSION`, so a later raise does not freeze every
 * perched piece on a build that already understands perching.
 */
export const PERCH_RULES = 2;

/**
 * Was this row laid out under rules newer than this build's? Only a number
 * above `LAYOUT_RULES_VERSION` says so; an absent, older or malformed value
 * is today's rules.
 */
export function isNewerLayoutRules(item: { readonly rules?: unknown }): boolean {
    return typeof item.rules === 'number' && item.rules > LAYOUT_RULES_VERSION;
}

/**
 * May a placement of this row stand on `layer`? Its own layer always; a
 * `perch` row (an object row) also on a host's top, as `'surface'` (#4859).
 */
export function layerAllowed(def: Pick<FurnitureDef, 'layer' | 'perch'>, layer: unknown): layer is FurnitureLayer {
    return layer === def.layer || (layer === 'surface' && def.perch === true && def.layer === 'object');
}

/** Is this placement a `perch` row standing on a host's top? */
export function isPerched(def: Pick<FurnitureDef, 'layer' | 'perch'>, item: Pick<PlacedItem, 'layer'>): boolean {
    return item.layer === 'surface' && def.layer !== 'surface' && layerAllowed(def, item.layer);
}

/** A room in the house, or the yard when `id` is EXTERIOR_ID. */
export interface RoomLayout {
    id: string;
    w: number;
    h: number;
    wallpaper?: SwatchRef;
    floor?: SwatchRef;
    placed: PlacedItem[];
}

/** The yard is a room whose pieces must all be `outdoors`. */
export const EXTERIOR_ID = 'yard';

/** The tier-0 campsite's one room (doc 22 §3.3): drawn, never saved or edited. */
export const TENT_ROOM_ID = 'tent';

/**
 * Transient geometry only: tier-zero saves still have no editable rooms.
 *
 * The plot scene stands it up when there is no saved interior, and the
 * snapshot builder sends it as a tier-0 host's one room, which the canonical
 * contract accepts as exactly this (`HOME_LIMITS.tentSize`, nothing placed).
 */
export function tentRoom(): RoomLayout {
    return { id: TENT_ROOM_ID, ...BALANCE.homeTentSize, placed: [] };
}

/**
 * The yard grid (doc 33 §3, W5a): the ground within `yardRadiusByTier` cells
 * of the door, so the grid is (2r+1)² with the DOOR AT ITS CENTRE.
 *
 * It used to be a fixed 8×4 rectangle, which is what `plot.json` had painted
 * on it; on real terrain there is no painted rectangle to be faithful to, and
 * "the ground around your house" is a radius. The cell the door stands on is
 * `yardDoorCell` below — dead centre — and the pieces are still slot-capped
 * by tier exactly as before.
 *
 * Lives here rather than beside the editor because the snapshot builder
 * (doc 22 §6) needs it too, and a shared constant in a leaf module is the
 * difference between one import and an import cycle.
 */
export function yardRadius(tier: number): number {
    return BALANCE.yardRadiusByTier[clampHomeTier(tier)];
}

/** The yard's grid at a tier — always odd-sided, so the door has a centre. */
export function exteriorSize(tier: number): { w: number; h: number } {
    const side = yardRadius(tier) * 2 + 1;
    return { w: side, h: side };
}

/**
 * The yard's grid as it stands (#4606): the larger, side by side, of the
 * tier's own `exteriorSize` and the saved yard room. A bought yard upgrade
 * is recorded as nothing but the saved room's size, so this is the size the
 * owner has; `exteriorSize(tier)` stays the tier's alone.
 */
export function yardShape(tier: number, saved?: Pick<RoomLayout, 'w' | 'h'> | null): { w: number; h: number } {
    const own = exteriorSize(tier);
    if (!saved) return own;
    const side = (value: number, fallback: number): number =>
        Number.isInteger(value) && value > 0 ? Math.max(value, fallback) : fallback;
    return { w: side(saved.w, own.w), h: side(saved.h, own.h) };
}

/**
 * A saved room's `w`×`h` off its raw record, for `yardShape`: a side that is
 * not a number reads as NaN, which `yardShape` ignores. No record, no size.
 */
export function savedSize(raw: Readonly<Record<string, unknown>> | null | undefined): { w: number; h: number } | null {
    if (!raw) return null;
    const side = (value: unknown): number => (typeof value === 'number' ? value : Number.NaN);
    return { w: side(raw['w']), h: side(raw['h']) };
}

/**
 * The largest `YARD_PLOTS` row the yard holds, or none when it holds only
 * the tier's default. Read from `yardShape`, so a tier whose own yard is
 * already as big as a row owns that row with nothing bought.
 */
export function ownedYardPlot(tier: number, yard?: Pick<RoomLayout, 'w' | 'h'> | null): YardPlot | undefined {
    const shape = yardShape(tier, yard);
    let owned: YardPlot | undefined;
    for (const plot of YARD_PLOTS) {
        if (yardHolds(shape, plot)) owned = plot;
    }
    return owned;
}

/**
 * The first row on sale on this camp that the yard does not hold yet, or
 * none. A camp sells rows only up to its own limit (`campYardLimit`, #6142):
 * past it the yard is as large as that ground allows.
 */
export function nextYardPlot(
    tier: number,
    yard: Pick<RoomLayout, 'w' | 'h'> | null | undefined,
    terrain: BaseTerrainId,
): YardPlot | undefined {
    const shape = yardShape(tier, yard);
    const limit = campYardLimit(terrain);
    return YARD_PLOTS.find(plot => plot.offered && yardHolds(limit, plot) && !yardHolds(shape, plot));
}

/**
 * How many outdoor pieces the yard holds: the owned row's cap, and never
 * less than the tier's own (`slotCap(tier, true)`).
 */
export function exteriorSlotCap(tier: number, yard?: Pick<RoomLayout, 'w' | 'h'> | null): number {
    const owned = ownedYardPlot(tier, yard);
    const tierCap = slotCap(tier, true);
    return owned ? Math.max(tierCap, yardPlotExteriorSlots(owned.id)) : tierCap;
}

/** The cell the door stands on: the middle of the yard, whatever its size. */
export function yardDoorCell(room: Pick<RoomLayout, 'w' | 'h'>): Cell {
    return { x: Math.floor(room.w / 2), y: Math.floor(room.h / 2) };
}

export interface Cell {
    x: number;
    y: number;
}

/**
 * Refusal reasons. Each maps to `story.home.editor.blocked.<reason>`; the
 * union is exhaustive so a new rule cannot ship without a line to say it.
 */
export type PlacementReason =
    | 'unknown-piece'
    | 'out-of-bounds'
    | 'occupied'
    | 'wall-only-on-wall'
    | 'not-a-wall-cell'
    | 'needs-surface'
    | 'surface-full'
    | 'outdoors-only'
    | 'indoors-only'
    | 'yard-only'
    | 'bad-rotation'
    | 'slots-full'
    | 'blocks-door'
    /** The yard's grid says here, the TERRAIN says no (doc 33 §3, W5a). */
    | 'not-your-ground';

export type PlacementResult =
    | { ok: true }
    | { ok: false; reason: PlacementReason };

const OK: PlacementResult = { ok: true };
const no = (reason: PlacementReason): PlacementResult => ({ ok: false, reason });

/** i18n key for a refusal — the editor announces this, never the enum. */
export function refusalKey(reason: PlacementReason): string {
    return `story.home.editor.blocked.${reason}`;
}

// ─── geometry ───

export const cellKey = (x: number, y: number): string => `${x},${y}`;

/**
 * A footprint as a box in room tiles: its top-left corner and its size.
 *
 * Since doc 73 (§5, H1) a piece stands at any point and any heading, so its
 * footprint is a box first and cells second. Piece against piece is decided
 * on boxes (`boxesOverlap`), and everything keyed by cell (occupancy, the
 * walls a walker meets, the door path's flood fill, the interact probe)
 * covers the cells the box overlaps (`boxCells`). On whole tiles and
 * quarter-turns the two are the same thing, which is what keeps every
 * layout written before doc 73 exactly as it was.
 */
export interface FootprintBox {
    x: number;
    y: number;
    w: number;
    h: number;
}

/** Where a piece stands and which way it faces: what the geometry reads. */
export type Pose = Pick<PlacedItem, 'x' | 'y' | 'rot' | 'heading'>;

/** Sixteenths: a free-heading box is rounded OUT to the placement quantum (doc 73 §3). */
const BOX_QUANTUM = 16;

/**
 * The footprint's size at a pose: `rotatedFootprint` on a quarter-turn, and
 * the axis-aligned bounds of the turned rectangle on any other heading,
 * rounded out to 1/16 tile so float noise never adds a cell. A heading, when
 * there is one, is the pose; `rot` is only its nearest quarter-turn.
 */
export function footprintSize(def: FurnitureDef, pose: Pick<Pose, 'rot' | 'heading'>): { w: number; h: number } {
    const heading = pose.heading;
    if (heading === undefined || !Number.isFinite(heading)) return rotatedFootprint(def, pose.rot);
    const turned = normalizeHeading(heading);
    if (turned % 90 === 0) return rotatedFootprint(def, turned / 90);
    const radians = (turned * Math.PI) / 180;
    const cos = Math.abs(Math.cos(radians));
    const sin = Math.abs(Math.sin(radians));
    const out = (value: number): number => Math.ceil(value * BOX_QUANTUM - 1e-6) / BOX_QUANTUM;
    return {
        w: out(def.footprint.w * cos + def.footprint.h * sin),
        h: out(def.footprint.w * sin + def.footprint.h * cos),
    };
}

/**
 * The heading a pose turns by (doc 73 §2.2): its `heading` when it has a
 * finite one, else `rot × 90`, the same pose on every layout written before
 * doc 73. Wrapped into `[0, 360)`.
 */
export function poseHeading(pose: Pick<Pose, 'rot' | 'heading'>): number {
    const heading = pose.heading;
    return normalizeHeading(heading !== undefined && Number.isFinite(heading) ? heading : pose.rot * 90);
}

/**
 * Where the nearest quarter-turn's footprint is anchored when it is centred
 * on the piece's true footprint box: the pose a picture that has only
 * quarter-turn art stands at (doc 73 §6, "the nearest quarter-turn of a free
 * heading"). It turns about the same middle as the true piece, so it never
 * wanders off it. On a quarter-turn the two boxes are one and this is the
 * placement's own anchor, unchanged.
 */
export function quarterTurnAnchor(def: FurnitureDef, pose: Pose): { x: number; y: number } {
    const size = footprintSize(def, pose);
    const quarter = rotatedFootprint(def, pose.rot);
    return { x: pose.x + (size.w - quarter.w) / 2, y: pose.y + (size.h - quarter.h) / 2 };
}

/** A placement's footprint box: anchored at its top-left, sized by its pose. */
export function footprintBox(def: FurnitureDef, pose: Pose): FootprintBox {
    return { x: pose.x, y: pose.y, ...footprintSize(def, pose) };
}

/** Do two boxes share any area? Touching edges do not: two pieces may stand flush. */
export function boxesOverlap(a: FootprintBox, b: FootprintBox): boolean {
    return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** Does `outer` hold all of `inner`? Edges may coincide. */
export function boxContains(outer: FootprintBox, inner: FootprintBox): boolean {
    return inner.x >= outer.x && inner.y >= outer.y
        && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;
}

/**
 * Every cell a box overlaps with positive area, rows top to bottom and each
 * row left to right. A box on whole tiles covers exactly its own cells; one
 * that starts or ends inside a cell covers that cell too, because a walker
 * cannot stand in half of a cell.
 */
export function boxCells(box: FootprintBox): Cell[] {
    const cells: Cell[] = [];
    const right = Math.ceil(box.x + box.w);
    const bottom = Math.ceil(box.y + box.h);
    for (let y = Math.floor(box.y); y < bottom; y++) {
        for (let x = Math.floor(box.x); x < right; x++) cells.push({ x, y });
    }
    return cells;
}

/** Every cell a placement covers, at its pose: its footprint box, rasterized. */
export function footprintCells(def: FurnitureDef, item: Pose): Cell[] {
    return boxCells(footprintBox(def, item));
}

/**
 * The door cell, derived from the room rather than stored.
 *
 * A stored door would be one more thing a corrupt or hand-edited save can
 * put outside the room; deriving it means the door-path rule below can
 * never be defeated by moving the door. Bottom edge, left of centre for
 * even widths — the same cell the interior set draws the doorway on.
 */
export function roomDoor(room: Pick<RoomLayout, 'w' | 'h'>): Cell {
    return { x: Math.floor((room.w - 1) / 2), y: room.h - 1 };
}

/** The house's first room, and the room the back room deed adds (`growHomeRooms`). */
export const MAIN_ROOM_ID = 'main';
export const BACK_ROOM_ID = 'ext';

/**
 * The door between the main room and the back room (owner playtest
 * 2026-11-21: "there should be a door to the backroom … on the edge of the
 * home somewhere in the interior that you can walk to").
 *
 * In the main room it is a door in the BACK wall: `wall` is the wall cell
 * it is drawn on, three cells in from the right corner, clear of the left
 * wall's window and of the front door's column, and `threshold` the floor
 * cell in front of it, where walking up goes through. Both are derived,
 * never stored, for `roomDoor`'s reason.
 *
 * The back room's way back is its own `roomDoor`, on its front edge: you
 * walk north through the main room's back wall and come in at the back
 * room's south side, so walking south out of it is the way you came.
 */
export interface BackRoomDoor {
    wall: Cell;
    threshold: Cell;
}

/** The back-room door's cells in a main room of this size (`BackRoomDoor`). */
export function backRoomDoorCells(room: Pick<RoomLayout, 'w' | 'h'>): BackRoomDoor {
    const x = Math.max(0, Math.min(room.w - 1, room.w - 3));
    return { wall: { x, y: 0 }, threshold: { x, y: 1 } };
}

/**
 * The back-room door in `room`, or null when it has none: only the main
 * room has one, and only once the house has a back room. That is a fact
 * about the TIER (the back room is the third deed's, `roomsForTier`), so
 * the placement rules, which know the tier and not the other rooms, and
 * the scene, which knows the rooms, read the same answer.
 */
export function backRoomDoor(room: Pick<RoomLayout, 'id' | 'w' | 'h'>, tier: number): BackRoomDoor | null {
    if (room.id !== MAIN_ROOM_ID || roomsForTier(tier).length < 2) return null;
    return backRoomDoorCells(room);
}

/** The cells no piece may cover in `room` at `tier`: the back-room door's wall cell and threshold. */
export function reservedDoorCells(room: Pick<RoomLayout, 'id' | 'w' | 'h'>, tier: number): Set<string> {
    const door = backRoomDoor(room, tier);
    if (!door) return new Set();
    return new Set([cellKey(door.wall.x, door.wall.y), cellKey(door.threshold.x, door.threshold.y)]);
}

/**
 * The top row of an interior IS the back wall (doc 22 §5.1): wall pieces
 * hang there, nothing else stands there, and nobody walks there. Treating
 * it as a wall rather than as "floor with a rule attached" is what keeps
 * the door-path BFS honest — a hung painting must not read as a barricade.
 */
export function isWallCell(room: Pick<RoomLayout, 'w' | 'h'>, cell: Cell): boolean {
    return cell.y === 0 && cell.x >= 0 && cell.x < room.w;
}

function inBounds(room: Pick<RoomLayout, 'w' | 'h'>, cell: Cell): boolean {
    return cell.x >= 0 && cell.y >= 0 && cell.x < room.w && cell.y < room.h;
}

// ─── occupancy ───

/** Cells taken on one layer, mapped to the instance that took them. */
export function layerOccupancy(
    placed: readonly PlacedItem[],
    layer: FurnitureLayer,
    ignoreInstanceId?: string,
): Map<string, PlacedItem> {
    const out = new Map<string, PlacedItem>();
    for (const item of placed) {
        if (item.layer !== layer) continue;
        if (item.instanceId === ignoreInstanceId) continue;
        const def = getFurnitureDef(item.furnitureId);
        if (!def) continue;
        for (const cell of footprintCells(def, item)) out.set(cellKey(cell.x, cell.y), item);
    }
    return out;
}

/**
 * Cells a walker cannot enter because something STANDS there. Rugs, mats
 * and flower beds declare `walkable`, so they never block; a surface piece
 * rides on its host and a wall piece hangs above the floor, so neither adds
 * a barrier of its own.
 */
export function blockedCells(
    placed: readonly PlacedItem[],
    ignoreInstanceId?: string,
): Set<string> {
    const out = new Set<string>();
    for (const item of placed) {
        if (item.instanceId === ignoreInstanceId) continue;
        const def = getFurnitureDef(item.furnitureId);
        if (!def || def.walkable) continue;
        // A perched piece stands on its host, not the floor (#4859): the placement says so.
        if (def.layer === 'surface' || item.layer === 'surface' || def.layer === 'wall') continue;
        for (const cell of footprintCells(def, item)) out.add(cellKey(cell.x, cell.y));
    }
    return out;
}

/**
 * Everything a walker cannot cross in this room: the back wall plus the
 * furniture standing on the floor. The yard has no wall row.
 */
export function roomBlocked(room: RoomLayout, ignoreInstanceId?: string): Set<string> {
    const out = blockedCells(room.placed, ignoreInstanceId);
    if (room.id !== EXTERIOR_ID) {
        for (let x = 0; x < room.w; x++) out.add(cellKey(x, 0));
    }
    return out;
}

/** Flood fill from a cell over everything not in `blocked`, 4-directional. */
export function reachableFrom(
    room: Pick<RoomLayout, 'w' | 'h'>,
    blocked: ReadonlySet<string>,
    from: Cell,
): Set<string> {
    const seen = new Set<string>();
    if (!inBounds(room, from) || blocked.has(cellKey(from.x, from.y))) return seen;
    const queue: Cell[] = [from];
    seen.add(cellKey(from.x, from.y));
    while (queue.length > 0) {
        const cell = queue.shift()!;
        for (const [dx, dy] of [
            [0, -1],
            [0, 1],
            [-1, 0],
            [1, 0],
        ]) {
            const next = { x: cell.x + dx, y: cell.y + dy };
            const key = cellKey(next.x, next.y);
            if (!inBounds(room, next) || seen.has(key) || blocked.has(key)) continue;
            seen.add(key);
            queue.push(next);
        }
    }
    return seen;
}

// ─── the rules ───

/** What the tier allows. Caps live in BALANCE, indexed by tier (doc 22 §9). */
export function slotCap(tier: number, exterior: boolean): number {
    const table = exterior ? BALANCE.homeExteriorSlotsByTier : BALANCE.homeSlotsByTier;
    return table[clampHomeTier(tier)];
}

/**
 * A room's own bucket cap: the yard's is `exteriorSlotCap` over the yard as
 * it stands (a bought size raises it, #4606), every interior room's the
 * tier's. What `validatePlacement` applies when its context names no `cap`.
 */
export function roomSlotCap(tier: number, room: Pick<RoomLayout, 'id' | 'w' | 'h'>): number {
    return room.id === EXTERIOR_ID ? exteriorSlotCap(tier, room) : slotCap(tier, false);
}

export interface PlacementContext {
    room: RoomLayout;
    /** Owned home tier — drives the slot cap. */
    tier: number;
    /**
     * Total pieces already placed across the WHOLE home for this cap's
     * bucket (interior rooms share one cap; the yard has its own).
     */
    placedInBucket: number;
    /** Editing an existing instance: it does not block or count against itself. */
    movingInstanceId?: string;
    /**
     * The bucket's cap when it is not the tier's: given by the
     * caller. Absent means the room's own (`roomSlotCap`): the
     * tier's indoors, `exteriorSlotCap` over the yard's size outdoors.
     */
    cap?: number;
    /**
     * Cells of this room the GROUND refuses (doc 33 §3, W5a) — `"x,y"` keys.
     *
     * The yard is a square of cells around the door, and a real camp is not a
     * square: a corner of it is in the river, or under the house, or inside
     * the tree band the converter turned into collision. Those cells are in
     * the grid (the grid is derived from the tier, not from the map) and they
     * are not ground you own.
     *
     * Passed IN rather than read here on purpose. This module is pure and
     * knows nothing about Tiled, and what "not ground" means is a fact about
     * the terrain the scene is standing on — so the scene floods its own map
     * and hands the answer over, and a spec can hand over a set by hand.
     * Absent means "every cell in the grid is ground", which is what the old
     * painted 8×4 yard was and what every interior room still is.
     */
    blockedGround?: ReadonlySet<string>;
    /** The middles, in cells, of what stands in the yard besides the room's layout: the art packs' pieces. A bed may overlap one, but not be where it is. */
    coveredSpots?: readonly Cell[];
}

/** Two middles nearer than this are one spot, cells: the same as between the packs' own pieces (`pack-room-decor.ts`). */
const SAME_SPOT = 0.08;

/**
 * Can this piece go here? The single source of refusal for the editor.
 *
 * Rules, in the order a player would discover them (doc 22 §5.4):
 *  1. footprint inside the room, cells free on that layer
 *  2. wall pieces on wall cells; non-wall pieces off them
 *  3. surface pieces only over a host with a free slot: a surface row, or
 *     a `perch` row placed on a top (`layer: 'surface'`, #4859)
 *  4. the yard takes `outdoors` pieces only, and `yardOnly` pieces take
 *     the yard only
 *  5. rotation is one the piece actually has
 *  6. the tier's slot cap
 *  7. **the door path stays open** — no sealing yourself out, no sealing a
 *     resident in; and nothing covers the back room's door (`backRoomDoor`)
 */
export function validatePlacement(
    ctx: PlacementContext,
    candidate: PlacedItem,
): PlacementResult {
    const def = getFurnitureDef(candidate.furnitureId);
    if (!def) return no('unknown-piece');
    // The placement's layer: the row's own, or a top for a `perch` row (#4859).
    // Every rule below reads this, never `def.layer`.
    const layer = candidate.layer;
    if (!layerAllowed(def, layer)) return no('unknown-piece');
    if (!Number.isInteger(candidate.rot) || candidate.rot < 0 || candidate.rot >= def.rotations) {
        return no('bad-rotation');
    }
    // A heading is the pose and `rot` its nearest quarter-turn (doc 73 §2.2):
    // a row where the two name different turns is drawn one way in 2D and
    // another in 3D, so it is refused rather than guessed at.
    if (candidate.heading !== undefined && !headingAgrees(candidate.heading, candidate.rot)) {
        return no('bad-rotation');
    }

    const { room, movingInstanceId } = ctx;
    const exterior = room.id === EXTERIOR_ID;
    // The specific reason first: outdoors there is no wall to hang on, which
    // is a better thing to announce than "this piece is indoors-only".
    if (exterior && layer === 'wall') return no('indoors-only');
    if (exterior && !def.outdoors) return no('outdoors-only');
    // The mirror of the rule above, for the handful of pieces that are
    // scenery rather than furniture (doc 31 §4 D1): a whole house belongs in
    // the yard and nowhere else, which `outdoors` cannot say — it widens
    // where a piece may go, it never narrows it.
    if (!exterior && def.yardOnly) return no('yard-only');

    const cells = footprintCells(def, candidate);
    for (const cell of cells) {
        if (!inBounds(room, cell)) return no('out-of-bounds');
    }

    // The terrain's own veto, before any rule about furniture: a cell under
    // the house or out in the river is not somewhere a piece "does not fit",
    // it is somewhere that is not the yard (doc 33 §3, W5a).
    if (ctx.blockedGround) {
        for (const cell of cells) {
            if (ctx.blockedGround.has(cellKey(cell.x, cell.y))) return no('not-your-ground');
        }
    }
    if (ctx.coveredSpots?.length) {
        const { x, y, w, h } = footprintBox(def, candidate);
        if (ctx.coveredSpots.some(spot => Math.hypot(spot.x - x - w / 2, spot.y - y - h / 2) < SAME_SPOT)) return no('occupied');
    }

    // The back room's door (`backRoomDoor`): its wall cell and the floor in
    // front of it are the door's, whatever the layer — a painting over it or
    // a rug on its step would be a piece in a doorway.
    if (!exterior) {
        const reserved = reservedDoorCells(room, ctx.tier);
        if (reserved.size > 0 && cells.some(cell => reserved.has(cellKey(cell.x, cell.y)))) return no('blocks-door');
    }

    // (2) the wall row belongs to wall pieces, and only to them
    if (!exterior) {
        const touchesWall = cells.some(cell => isWallCell(room, cell));
        if (layer === 'wall' && !cells.every(cell => isWallCell(room, cell))) {
            return no('not-a-wall-cell');
        }
        if (layer !== 'wall' && touchesWall) {
            return no('wall-only-on-wall');
        }
    }

    // (1) one item per layer per place: no two boxes on a layer share area,
    //     and two that only touch stand flush (doc 73 §5, H1)
    const box = footprintBox(def, candidate);
    for (const item of room.placed) {
        if (item.layer !== layer || item.instanceId === movingInstanceId) continue;
        const other = getFurnitureDef(item.furnitureId);
        if (other && boxesOverlap(box, footprintBox(other, item))) {
            // A perch row aimed at a full top is set on the floor's layer
            // (`perchedPlacement`), where the host itself is in the way: the
            // true reason is the top's.
            if (def.perch && layer === 'object' && topIsFull(room, box, movingInstanceId)) return no('surface-full');
            return no('occupied');
        }
    }

    // (3) a surface piece needs ONE host under the whole of it, and the host
    //     must have a slot left
    if (layer === 'surface') {
        const host = surfaceHostUnder(room, box, movingInstanceId);
        if (!host) return no('needs-surface');
        if (surfaceSlotsFree(room, host, movingInstanceId) <= 0) return no('surface-full');
    }

    // (6) the tier's slot cap — moving an existing piece does not add one
    const adding = movingInstanceId ? 0 : 1;
    if (ctx.placedInBucket + adding > (ctx.cap ?? roomSlotCap(ctx.tier, room))) return no('slots-full');

    // (7) the door path. The yard has no door to seal, and only pieces that
    //     STAND on the floor can seal one.
    if (!exterior && !def.walkable && layer !== 'surface' && layer !== 'wall') {
        if (!doorPathSurvives(room, candidate, movingInstanceId)) return no('blocks-door');
    }

    return OK;
}

/** Is there a host holding all of `box` with no slot left? */
function topIsFull(room: RoomLayout, box: FootprintBox, movingInstanceId?: string): boolean {
    const host = surfaceHostUnder(room, box, movingInstanceId);
    return !!host && surfaceSlotsFree(room, host, movingInstanceId) <= 0;
}

/**
 * Where a placement of a `perch` row stands (#4859): on the top of the host
 * whose box holds all of the candidate's, when that host has a slot free
 * (`layer: 'surface'`, stamped `rules: PERCH_RULES`), and on the floor
 * otherwise (its own `object` layer, with no `rules`, so a floor piece reads
 * as it always did on every build). Any other row comes back unchanged.
 * `movingInstanceId` is the piece being moved: it never holds its own slot.
 *
 * The editor's one reading of "aimed at a table", so the ghost, the live
 * verdict and the commit cannot disagree. The rules still judge the result
 * (`validatePlacement`).
 */
export function perchedPlacement<T extends PlacedItem>(room: RoomLayout, candidate: T, movingInstanceId?: string): T {
    const def = getFurnitureDef(candidate.furnitureId);
    if (!def?.perch || def.layer !== 'object' || isNewerLayoutRules(candidate)) return candidate;
    const box = footprintBox(def, candidate);
    const host = surfaceHostUnder(room, box, movingInstanceId);
    const { rules: _rules, ...rest } = candidate;
    if (host && surfaceSlotsFree(room, host, movingInstanceId) > 0) {
        return { ...rest, layer: 'surface', rules: PERCH_RULES } as T;
    }
    return { ...rest, layer: 'object' } as T;
}

/** Is `heading` a normalised heading whose nearest quarter-turn is `rot`? */
function headingAgrees(heading: number, rot: number): boolean {
    return Number.isFinite(heading) && heading >= 0 && heading < 360 && headingToQuarterTurn(heading) === rot;
}

/** Explicit capacity wins; otherwise every box holds one item per footprint cell. */
export function surfaceSlotsOf(def: FurnitureDef): number {
    if (def.surfaceSlots !== undefined) return def.surfaceSlots;
    return furniture3dKind(def) === 'box' ? def.footprint.w * def.footprint.h : 0;
}

/** The object under a cell that can hold surface items. */
export function surfaceHostAt(
    room: RoomLayout,
    cell: Cell,
    ignoreInstanceId?: string,
): PlacedItem | undefined {
    const objects = layerOccupancy(room.placed, 'object', ignoreInstanceId);
    const host = objects.get(cellKey(Math.floor(cell.x), Math.floor(cell.y)));
    if (!host) return undefined;
    const def = getFurnitureDef(host.furnitureId);
    return def && surfaceSlotsOf(def) > 0 ? host : undefined;
}

/**
 * The object a surface box rests on: a host whose own box holds all of it.
 * On whole tiles that is "the same host under every cell", which is the rule
 * this replaced; off them it is the only reading that keeps a vase from
 * hanging off a table's edge.
 */
export function surfaceHostUnder(
    room: RoomLayout,
    box: FootprintBox,
    ignoreInstanceId?: string,
): PlacedItem | undefined {
    for (const item of room.placed) {
        if (item.layer !== 'object' || item.instanceId === ignoreInstanceId) continue;
        const def = getFurnitureDef(item.furnitureId);
        if (def && surfaceSlotsOf(def) > 0 && boxContains(footprintBox(def, item), box)) return item;
    }
    return undefined;
}

/** Slots left on a host after the surface items already sitting on it. */
export function surfaceSlotsFree(
    room: RoomLayout,
    host: PlacedItem,
    ignoreInstanceId?: string,
): number {
    const hostDef = getFurnitureDef(host.furnitureId);
    if (!hostDef) return 0;
    const capacity = surfaceSlotsOf(hostDef);
    if (capacity <= 0) return 0;
    const hostBox = footprintBox(hostDef, host);
    let used = 0;
    for (const item of room.placed) {
        if (item.layer !== 'surface' || item.instanceId === ignoreInstanceId) continue;
        const def = getFurnitureDef(item.furnitureId);
        if (!def) continue;
        if (boxesOverlap(hostBox, footprintBox(def, item))) used++;
    }
    return capacity - used;
}

/**
 * The door-path rule (doc 22 §5.4 rule 2).
 *
 * Not "the door is still reachable" — that would let a placement wall off a
 * corner with a resident in it. The rule is: **every cell that was reachable
 * from the door before must still be reachable**, except the cells the new
 * piece itself now occupies. Anything else is a room you can see and cannot
 * walk to.
 */
export function doorPathSurvives(
    room: RoomLayout,
    candidate: PlacedItem,
    movingInstanceId?: string,
): boolean {
    const door = roomDoor(room);
    const before = roomBlocked(room, movingInstanceId);
    const beforeReach = reachableFrom(room, before, door);

    const after = new Set(before);
    const def = getFurnitureDef(candidate.furnitureId);
    if (!def) return true;
    for (const cell of footprintCells(def, candidate)) after.add(cellKey(cell.x, cell.y));

    // Standing on the doorway itself is the shortest way to seal a house
    if (after.has(cellKey(door.x, door.y))) return false;

    const afterReach = reachableFrom(room, after, door);
    for (const key of beforeReach) {
        if (after.has(key)) continue; // the piece is standing there now — fine
        if (!afterReach.has(key)) return false;
    }
    return true;
}

/** Floor cells you can see but cannot walk to — specs and the debug menu. */
export function unreachableCells(room: RoomLayout): string[] {
    const blocked = roomBlocked(room);
    const reach = reachableFrom(room, blocked, roomDoor(room));
    const out: string[] = [];
    for (let y = 0; y < room.h; y++) {
        for (let x = 0; x < room.w; x++) {
            const key = cellKey(x, y);
            if (!reach.has(key) && !blocked.has(key)) out.push(key);
        }
    }
    return out;
}

/**
 * The instance whose footprint covers a cell, topmost layer first. A point
 * between grid lines (the editor's Free cursor) asks about the cell it is in.
 *
 * Last, a row on a layer this build has no name for: only a row from newer
 * placement rules keeps its stored layer (#4859), and the editor has to
 * find it to say why it will not move it.
 */
export function itemAt(room: RoomLayout, cell: Cell): PlacedItem | undefined {
    const order: FurnitureLayer[] = ['surface', 'wall', 'object', 'rug', 'floor'];
    const key = cellKey(Math.floor(cell.x), Math.floor(cell.y));
    for (const layer of order) {
        const hit = layerOccupancy(room.placed, layer).get(key);
        if (hit) return hit;
    }
    return room.placed.find(item => {
        if (order.includes(item.layer)) return false;
        const def = getFurnitureDef(item.furnitureId);
        return !!def && footprintCells(def, item).some(at => cellKey(at.x, at.y) === key);
    });
}

/** Room shapes for a tier (doc 22 §1.1): tier 0 is a tent, with no grid. */
export function roomsForTier(tier: number): { w: number; h: number }[] {
    return BALANCE.homeRoomsByTier[clampHomeTier(tier)].map(([w, h]) => ({ w, h }));
}
