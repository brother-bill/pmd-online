import { BALANCE } from '../../../shared/config/balance.config';
import { CRAFTING_TABLE_ID, getFurnitureDef, rotatedFootprint } from '../../../shared/config/furniture-registry';
import { houseDoorX } from '../../../shared/config/home/house-registry';
import type { HouseDef } from '../../../shared/config/home/house-registry';
import { CELL_PX } from '../../../shared/lib/home-draw/furniture-draw';
import { cellKey, exteriorSize, footprintCells, validatePlacement, yardDoorCell } from '../../../shared/lib/home-layout/placement';
import type { PlacedItem, RoomLayout } from '../../../shared/lib/home-layout/placement';
import type { ColliderSpec, DistrictObject, MapPoint } from '../../../core/scenes/district-kit/district-map';
import { yardLimitSquare } from '../../../shared/lib/home-layout/camp-yard-limit';

/**
 * The ground a base actually owns (design doc 33 §3, W5a) — a PURE module.
 *
 * Three questions, none of which needs Phaser and all of which have to be
 * answerable from a spec against a real map's real geometry:
 *
 *  1. **where is the yard?** — the grid of cells within the tier's radius of
 *     the door, with the door dead centre (`yardOrigin`);
 *  2. **which of those cells are ground?** — a camp is not a rectangle, so a
 *     corner of the grid is in the river, in the tree band, or under the
 *     house (`blockedYardCells`);
 *  3. **what came with the camp?** — PMDO's `Decorations` points that fall
 *     inside the grid, as ordinary yard placements the owner can pick up
 *     (`seedYardPlacements`).
 *
 * The house's own footprint is in (2) rather than being a collider on the
 * map, and that is a decision W5a makes on purpose. A structure collider big
 * enough to read as a building seals the narrow camps outright — the garden
 * is a 72px path, and a 112px house across it is a base with no way out — so
 * the house is drawn, feet-anchored and y-sorted like any tall prop, and the
 * only thing that treats it as solid is the placement rule. W5b makes the
 * interior a map you walk, and the shell can grow real collision with the
 * door as its one opening at that point.
 *
 * **The pilot exception** (ticket #3303 step 3). On a terrain in
 * `PLOT_PROP_COLLIDER_TERRAINS` (`camp-3d-pilot.config.ts`, Forest only),
 * where the camp also has a 3D view and a walker passing through a house
 * reads as broken, the house IS solid: its foot box, with a door-width gap
 * in the doorway band, and every standing yard piece too
 * (`plot-prop-colliders.ts`). Forest is wide enough for that, and the
 * module refuses any box that would cut the door, the sign or the road
 * home, so the reason above still holds everywhere else and still guards
 * the pilot. A terrain joins only with its reach specs flooded with those
 * boxes in (`terrain-station-reach.spec.ts`).
 */

/**
 * The yard grid's top-left in world px, given the door and the tier: each
 * axis centred on the door on its own, so a 13×9 yard (`yardShape`) and a
 * square one share the doorway. The signature is the 3D view's too.
 */
export function yardOrigin(door: MapPoint, tier: number, size = exteriorSize(tier)): MapPoint {
    const centre = yardDoorCell(size);
    // The door point is the CENTRE of the middle cell, so the grid's top-left
    // is half a cell further out than the centre cell. Saved dimensions
    // may exceed the tier minimum; they still share the same doorway.
    return {
        x: Math.round(door.x - centre.x * CELL_PX - CELL_PX / 2),
        y: Math.round(door.y - centre.y * CELL_PX - CELL_PX / 2),
    };
}

/**
 * The art box a structure occupies, feet planted on the door point and its
 * drawn doorway (`houseDoorX`) over it.
 */
export function houseArtBox(
    door: MapPoint,
    house: HouseDef,
): { x: number; y: number; w: number; h: number } {
    return {
        x: door.x - houseDoorX(house),
        y: door.y - house.art.h,
        w: house.art.w,
        h: house.art.h,
    };
}

/**
 * The part of the structure a yard piece may not stand in.
 *
 * The FOOTPRINT, not the art box — a house is mostly roof, and a yard that
 * lost every cell the eaves hang over would be a garden you could only plant
 * at arm's length. And not the whole footprint either: its bottom row is the
 * doorway and the ground you walk in from, so a piece may stand there. (Which
 * is also what keeps the middle of the yard explicable: the one cell the
 * player is aiming at when they walk up to their own door is not a cell that
 * silently refuses everything.)
 */
export function houseSolidBox(
    door: MapPoint,
    house: Pick<HouseDef, 'footprint'>,
): { x: number; y: number; w: number; h: number } {
    const width = house.footprint.w * CELL_PX;
    const height = Math.max(0, (house.footprint.h - 1) * CELL_PX);
    return {
        x: door.x - width / 2,
        // Up from the doorway row, which stays walkable.
        y: door.y - CELL_PX / 2 - height,
        w: width,
        h: height,
    };
}

function rectsOverlap(
    a: { x: number; y: number; w: number; h: number },
    b: { x: number; y: number; w: number; h: number },
): boolean {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/** Does this world rect touch any of the map's collision shapes? A yard cell that does is refused (`blockedYardCells`). */
export function hitsColliders(
    rect: { x: number; y: number; w: number; h: number },
    colliders: readonly ColliderSpec[],
): boolean {
    for (const collider of colliders) {
        if (collider.kind === 'rect') {
            if (rectsOverlap(rect, collider)) return true;
        } else {
            // Nearest point on the cell to the circle's centre — Arcade's own
            // separation test, and the same one `station-reach.ts` uses.
            const nx = Math.min(Math.max(collider.cx, rect.x), rect.x + rect.w);
            const ny = Math.min(Math.max(collider.cy, rect.y), rect.y + rect.h);
            const dx = collider.cx - nx;
            const dy = collider.cy - ny;
            if (dx * dx + dy * dy < collider.r * collider.r) return true;
        }
    }
    return false;
}

export interface YardGroundOptions {
    /** Yard grid size in cells: odd sides, square or not (`yardShape`: a bought 13×9 strip is the rectangle case). */
    size: { w: number; h: number };
    origin: MapPoint;
    door: MapPoint;
    /** Null: the ground as it is with no house on it. */
    house: HouseDef | null;
    colliders: readonly ColliderSpec[];
    /** Map bounds; a cell hanging off the edge is not ground either. */
    mapWidthPx: number;
    mapHeightPx: number;
    /**
     * The largest yard the camp holds (`campYardLimit`, #6142). A cell outside
     * that square round the door is refused, so a yard bigger than its camp
     * keeps its size but builds only on the camp's ground. Absent: no limit.
     */
    limit?: { w: number; h: number };
}

/**
 * Which yard cells the TERRAIN refuses — `"x,y"` keys for `blockedGround`.
 *
 * A cell is refused when it overlaps the map's own collision, hangs off the
 * map, stands inside the structure, or lies outside the camp's yard limit
 * (`limit`: a yard moved onto a camp that holds less, #6142). Measured on the cell's full 16px
 * square rather than its centre: a flowerbed half inside a boulder reads as a
 * bug whichever half you sample.
 */
export function blockedYardCells(options: YardGroundOptions): Set<string> {
    const { size, origin, door, house, colliders, mapWidthPx, mapHeightPx, limit } = options;
    const solid = house && houseSolidBox(door, house);
    const square = limit ? yardLimitSquare(size, limit) : null;
    const blocked = new Set<string>();
    for (let y = 0; y < size.h; y++) {
        for (let x = 0; x < size.w; x++) {
            if (square && (x < square.x0 || x > square.x1 || y < square.y0 || y > square.y1)) {
                blocked.add(cellKey(x, y));
                continue;
            }
            const rect = {
                x: origin.x + x * CELL_PX,
                y: origin.y + y * CELL_PX,
                w: CELL_PX,
                h: CELL_PX,
            };
            if (
                rect.x < 0 ||
                rect.y < 0 ||
                rect.x + rect.w > mapWidthPx ||
                rect.y + rect.h > mapHeightPx ||
                (solid && rectsOverlap(rect, solid)) ||
                hitsColliders(rect, colliders)
            ) {
                blocked.add(cellKey(x, y));
            }
        }
    }
    return blocked;
}

/**
 * Every yard cell these pieces' footprints cover, `"x,y"` keys like
 * `blockedYardCells`'s. Cells off the grid are kept too; nothing is placed
 * there anyway.
 *
 * Two callers. The camp's own pieces (`campDressingItems`): refused to the
 * owner's, so a yard and its camp's campfire never share a cell. And the
 * yard's own placements, as `seedYardPlacements`' `taken`: a bed is 2×2, so
 * the cell a piece is anchored on is a quarter of the ground it stands on.
 */
export function footprintYardCells(items: readonly PlacedItem[]): Set<string> {
    const cells = new Set<string>();
    for (const item of items) {
        const def = getFurnitureDef(item.furnitureId);
        if (!def) continue;
        for (const cell of footprintCells(def, item)) cells.add(cellKey(cell.x, cell.y));
    }
    return cells;
}

/**
 * The camp's own flower beds, as yard placements (doc 33 §2).
 *
 * PMDO names each `Decorations` entity after its sheet (`Flowers_Town_3`),
 * and the furniture registry's rows are the same names lower-cased — so the
 * translation is exact and a decoration with no matching row is simply left
 * as scenery. Only the ones whose whole footprint is inside the grid, only
 * onto ground the yard allows, only onto free cells, and never more than
 * `terrainSeedFlowerCap` of them: they count against the tier's slot cap,
 * and a camp that fills the yard is a camp you have to clear before you can
 * decorate.
 *
 * Deterministic — map order, no draw — so the owner and a visitor see the
 * same beds and a re-seed would produce the same yard.
 */
export function seedYardPlacements(options: {
    decorations: readonly DistrictObject[];
    size: { w: number; h: number };
    origin: MapPoint;
    /** Cells the terrain refuses. */
    blocked: ReadonlySet<string>;
    /** Cells the yard's pieces already cover (`footprintYardCells`). */
    taken: ReadonlySet<string>;
    /** Free slots left in the yard's bucket this tier. */
    freeSlots: number;
    cap?: number;
}): PlacedItem[] {
    const { decorations, size, origin, blocked, taken, freeSlots } = options;
    const cap = Math.min(options.cap ?? BALANCE.terrainSeedFlowerCap, Math.max(0, freeSlots));
    const out: PlacedItem[] = [];
    const used = new Set(taken);
    for (const decoration of decorations) {
        if (out.length >= cap) break;
        const def = getFurnitureDef(decoration.name.toLowerCase());
        // Only what this build knows AND allows outdoors: a stump table the
        // camp happens to own is not something the yard rules would let the
        // owner place, so seeding one would create a piece they could remove
        // and never put back.
        if (!def || !def.outdoors) continue;
        const cx = Math.floor((decoration.x - origin.x) / CELL_PX);
        const cy = Math.floor((decoration.y - origin.y) / CELL_PX);
        const seed: PlacedItem = {
            // Stable and derived, never a counter: seeding twice would
            // otherwise mint two ids for one flower bed.
            instanceId: `${def.id}-camp-${cx}-${cy}`,
            furnitureId: def.id,
            x: cx,
            y: cy,
            rot: 0,
            layer: def.layer,
        };
        // The WHOLE footprint, not the anchor cell: a 2×2 bed anchored on
        // the grid's last column, or one cell from another bed, is a piece
        // `validatePlacement` refuses — and the next load's reconcile
        // (`reconcileRooms`) would put it in storage behind the owner's back.
        const { w, h } = rotatedFootprint(def, seed.rot);
        if (cx < 0 || cy < 0 || cx + w > size.w || cy + h > size.h) continue;
        const cells = footprintYardCells([seed]);
        if ([...cells].some(key => blocked.has(key) || used.has(key))) continue;
        for (const key of cells) used.add(key);
        out.push(seed);
    }
    return out;
}

/** The Crafting Table on the simple camp: no piece of the save, so its id is no saved one's. */
export const PLAIN_CAMP_TABLE_ID = 'plain-camp-table';

/**
 * Where a player's Crafting Table stands on the simple camp, which shows
 * nothing they placed: as near the door as it fits, with free ground in front
 * of it to stand on, and never on the way out of the door. Null on a yard
 * with no such place.
 */
export function plainCampTable(size: { w: number; h: number }, blocked: ReadonlySet<string>): PlacedItem | null {
    const def = getFurnitureDef(CRAFTING_TABLE_ID);
    if (!def) return null;
    const door = yardDoorCell(size);
    const { w, h } = rotatedFootprint(def, 0);
    let best: PlacedItem | null = null;
    let least = Infinity;
    for (let y = 0; y + h < size.h; y++) {
        for (let x = 0; x + w <= size.w; x++) {
            if (x <= door.x && x + w > door.x) continue;
            const free = Array.from({ length: w * (h + 1) }, (_, i) => cellKey(x + (i % w), y + Math.floor(i / w))).every(key => !blocked.has(key));
            const far = Math.hypot(x + (w - 1) / 2 - door.x, y - door.y - 1);
            if (!free || far >= least) continue;
            least = far;
            best = { instanceId: PLAIN_CAMP_TABLE_ID, furnitureId: def.id, x, y, rot: 0, layer: def.layer };
        }
    }
    return best;
}

/**
 * The `?debug` starter garden's beds (`BALANCE.debugStarterGarden`), as
 * yard placements: each row's beds on the first cells, in reading order,
 * where `validatePlacement` takes them — the same validator the editor
 * places with and a load reconciles with (`reconcileRooms`).
 *
 * That last part is the point. Picking "the next free cell" for a 2×2 bed
 * laid the beds one cell apart, overlapping; the write took them, and the
 * next load evicted every other one into storage.
 *
 * Reading order keeps each species' beds in a touching run (`flowersTouch`
 * is the 8-neighbourhood of the footprints), so they can cross, not merely
 * clone. Unstamped: the scene stamps them (`plantedFlower`) with its day.
 */
export function starterGardenPlacements(options: {
    room: RoomLayout;
    tier: number;
    /** Cells the terrain refuses (`HomeEditorStore.blockedGround`). */
    blocked: ReadonlySet<string>;
    rows: readonly { furnitureId: string; count: number }[];
}): PlacedItem[] {
    const { room, tier, blocked, rows } = options;
    const planted: PlacedItem[] = [];
    for (const row of rows) {
        const def = getFurnitureDef(row.furnitureId);
        if (!def) continue;
        for (let n = 0; n < row.count; n++) {
            const bed = firstFit(room, planted, tier, blocked, cell => ({
                // Derived from the CELL, like the camp's own seeding: a
                // second planting must not mint a second id for one bed.
                instanceId: `${def.id}-debug-${cell.x}-${cell.y}`,
                furnitureId: def.id,
                x: cell.x,
                y: cell.y,
                rot: 0,
                layer: def.layer,
            }));
            if (!bed) return planted;
            planted.push(bed);
        }
    }
    return planted;
}

/** The first cell, in reading order, where `validatePlacement` takes the piece. */
function firstFit(
    room: RoomLayout,
    planted: readonly PlacedItem[],
    tier: number,
    blocked: ReadonlySet<string>,
    piece: (cell: { x: number; y: number }) => PlacedItem,
): PlacedItem | null {
    const ctx = {
        room: { ...room, placed: [...room.placed, ...planted] },
        tier,
        placedInBucket: room.placed.length + planted.length,
        blockedGround: blocked,
    };
    for (let y = 0; y < room.h; y++) {
        for (let x = 0; x < room.w; x++) {
            const candidate = piece({ x, y });
            if (validatePlacement(ctx, candidate).ok) return candidate;
        }
    }
    return null;
}
