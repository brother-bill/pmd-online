import { mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { FURNITURE_REGISTRY, getFurnitureDef, rotatedFootprint } from '../../../shared/config/furniture-registry';
import type { FurnitureDef, FurnitureLayer } from '../../../shared/config/furniture-registry';
import { sanitizeFlowerState } from '../../../shared/lib/garden/garden';
import { resolveHomeInteract, seatCell } from './home-interact';
import { sanitizePlaced } from '../../../shared/lib/home-snapshot/home-snapshot';
import { reconcileRooms } from './layout-reconcile';
import {
    EXTERIOR_ID,
    blockedCells,
    cellKey,
    footprintCells,
    isWallCell,
    itemAt,
    layerOccupancy,
    reachableFrom,
    roomBlocked,
    roomDoor,
    roomSlotCap,
    surfaceHostAt,
    surfaceSlotsFree,
    surfaceSlotsOf,
    unreachableCells,
    validatePlacement,
} from '../../../shared/lib/home-layout/placement';
import type { Cell, PlacedItem, PlacementContext, PlacementResult, RoomLayout } from '../../../shared/lib/home-layout/placement';

/**
 * Doc 73 §5 H1: "every integer layout must behave exactly as today".
 *
 * The home rules moved from cells to boxes (rasterized footprints, AABB
 * overlap, a host box that holds a surface box, the 1/16-tile quantizer).
 * This spec keeps a FROZEN copy of the cell rules they replaced (`legacy`,
 * below, copied from placement.ts, home-snapshot.ts, layout-reconcile.ts
 * and home-interact.ts as they stood before H1) and drives both with the
 * same seeded layouts of real registry pieces on whole tiles and
 * quarter-turns, asserting the same answer every time: each refusal and its
 * reason, every cell-keyed structure, the snapshot clamp and the load
 * reconcile. Leave the legacy copy as it is: it is the oracle, not code.
 */

// ─── the legacy rules, frozen ───

const legacy = (() => {
    const footprint = (def: FurnitureDef, item: Pick<PlacedItem, 'x' | 'y' | 'rot'>): Cell[] => {
        const { w, h } = rotatedFootprint(def, item.rot);
        const cells: Cell[] = [];
        for (let dy = 0; dy < h; dy++) {
            for (let dx = 0; dx < w; dx++) cells.push({ x: item.x + dx, y: item.y + dy });
        }
        return cells;
    };
    const inBounds = (room: Pick<RoomLayout, 'w' | 'h'>, cell: Cell): boolean =>
        cell.x >= 0 && cell.y >= 0 && cell.x < room.w && cell.y < room.h;
    const occupancy = (placed: readonly PlacedItem[], layer: FurnitureLayer, ignore?: string) => {
        const out = new Map<string, PlacedItem>();
        for (const item of placed) {
            if (item.layer !== layer || item.instanceId === ignore) continue;
            const def = getFurnitureDef(item.furnitureId);
            if (!def) continue;
            for (const cell of footprint(def, item)) out.set(cellKey(cell.x, cell.y), item);
        }
        return out;
    };
    const blocked = (placed: readonly PlacedItem[], ignore?: string): Set<string> => {
        const out = new Set<string>();
        for (const item of placed) {
            if (item.instanceId === ignore) continue;
            const def = getFurnitureDef(item.furnitureId);
            if (!def || def.walkable) continue;
            if (def.layer === 'surface' || def.layer === 'wall') continue;
            for (const cell of footprint(def, item)) out.add(cellKey(cell.x, cell.y));
        }
        return out;
    };
    const roomBlockedL = (room: RoomLayout, ignore?: string): Set<string> => {
        const out = blocked(room.placed, ignore);
        if (room.id !== EXTERIOR_ID) for (let x = 0; x < room.w; x++) out.add(cellKey(x, 0));
        return out;
    };
    const hostAt = (room: RoomLayout, cell: Cell, ignore?: string): PlacedItem | undefined => {
        const host = occupancy(room.placed, 'object', ignore).get(cellKey(cell.x, cell.y));
        if (!host) return undefined;
        const def = getFurnitureDef(host.furnitureId);
        return def && surfaceSlotsOf(def) > 0 ? host : undefined;
    };
    const slotsFree = (room: RoomLayout, host: PlacedItem, ignore?: string): number => {
        const hostDef = getFurnitureDef(host.furnitureId);
        if (!hostDef) return 0;
        const capacity = surfaceSlotsOf(hostDef);
        if (capacity <= 0) return 0;
        const hostCells = new Set(footprint(hostDef, host).map(c => cellKey(c.x, c.y)));
        let used = 0;
        for (const item of room.placed) {
            if (item.layer !== 'surface' || item.instanceId === ignore) continue;
            const def = getFurnitureDef(item.furnitureId);
            if (!def) continue;
            if (footprint(def, item).some(c => hostCells.has(cellKey(c.x, c.y)))) used++;
        }
        return capacity - used;
    };
    const doorPath = (room: RoomLayout, candidate: PlacedItem, moving?: string): boolean => {
        const door = roomDoor(room);
        const before = roomBlockedL(room, moving);
        const beforeReach = reachableFrom(room, before, door);
        const after = new Set(before);
        const def = getFurnitureDef(candidate.furnitureId);
        if (!def) return true;
        for (const cell of footprint(def, candidate)) after.add(cellKey(cell.x, cell.y));
        if (after.has(cellKey(door.x, door.y))) return false;
        const afterReach = reachableFrom(room, after, door);
        for (const key of beforeReach) {
            if (after.has(key)) continue;
            if (!afterReach.has(key)) return false;
        }
        return true;
    };
    const no = (reason: string): PlacementResult => ({ ok: false, reason } as PlacementResult);
    const validate = (ctx: PlacementContext, candidate: PlacedItem): PlacementResult => {
        const def = getFurnitureDef(candidate.furnitureId);
        if (!def) return no('unknown-piece');
        if (candidate.layer !== def.layer) return no('unknown-piece');
        if (candidate.rot < 0 || candidate.rot >= def.rotations) return no('bad-rotation');
        const { room, movingInstanceId } = ctx;
        const exterior = room.id === EXTERIOR_ID;
        if (exterior && def.layer === 'wall') return no('indoors-only');
        if (exterior && !def.outdoors) return no('outdoors-only');
        if (!exterior && def.yardOnly) return no('yard-only');
        const cells = footprint(def, candidate);
        for (const cell of cells) if (!inBounds(room, cell)) return no('out-of-bounds');
        if (ctx.blockedGround) {
            for (const cell of cells) if (ctx.blockedGround.has(cellKey(cell.x, cell.y))) return no('not-your-ground');
        }
        if (!exterior) {
            const touchesWall = cells.some(cell => isWallCell(room, cell));
            if (def.layer === 'wall' && !cells.every(cell => isWallCell(room, cell))) return no('not-a-wall-cell');
            if (def.layer !== 'wall' && touchesWall) return no('wall-only-on-wall');
        }
        const occupied = occupancy(room.placed, def.layer, movingInstanceId);
        for (const cell of cells) if (occupied.has(cellKey(cell.x, cell.y))) return no('occupied');
        if (def.layer === 'surface') {
            const host = hostAt(room, cells[0], movingInstanceId);
            if (!host) return no('needs-surface');
            if (!cells.every(cell => hostAt(room, cell, movingInstanceId)?.instanceId === host.instanceId)) {
                return no('needs-surface');
            }
            if (slotsFree(room, host, movingInstanceId) <= 0) return no('surface-full');
        }
        const adding = movingInstanceId ? 0 : 1;
        // The cap is today's rule (`roomSlotCap`: a yard's size can raise its cap, #4606), not doc 73's subject.
        if (ctx.placedInBucket + adding > (ctx.cap ?? roomSlotCap(ctx.tier, room))) return no('slots-full');
        if (!exterior && !def.walkable && def.layer !== 'surface' && def.layer !== 'wall') {
            if (!doorPath(room, candidate, movingInstanceId)) return no('blocks-door');
        }
        return { ok: true };
    };
    const reconcile = (rooms: RoomLayout[], tier: number) => {
        const evicted: PlacedItem[] = [];
        let interiorCount = 0;
        let yardCount = 0;
        let changed = false;
        const reconciled = rooms.map(room => {
            const acceptedRoom: RoomLayout = { ...room, placed: [] };
            const exterior = room.id === EXTERIOR_ID;
            let roomChanged = false;
            for (const original of room.placed) {
                const def = getFurnitureDef(original.furnitureId);
                const candidate = def && original.rot >= def.rotations ? { ...original, rot: 0 as const } : original;
                const result = validate({ room: acceptedRoom, tier, placedInBucket: exterior ? yardCount : interiorCount }, candidate);
                if (result.ok) {
                    acceptedRoom.placed.push(candidate);
                    if (exterior) yardCount++;
                    else interiorCount++;
                    if (candidate !== original) roomChanged = true;
                } else {
                    evicted.push(original);
                    roomChanged = true;
                }
            }
            if (roomChanged) changed = true;
            return roomChanged ? acceptedRoom : room;
        });
        return { rooms: changed ? reconciled : rooms, evicted };
    };
    const int = (value: unknown, fallback = 0): number =>
        typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : fallback;
    const sanitize = (value: unknown, room: { w: number; h: number }): PlacedItem | null => {
        if (typeof value !== 'object' || value === null) return null;
        const raw = value as Record<string, unknown>;
        const def = getFurnitureDef(typeof raw['furnitureId'] === 'string' ? raw['furnitureId'].slice(0, 64) : '');
        if (!def) return null;
        const x = int(raw['x'], -1);
        const y = int(raw['y'], -1);
        if (x < 0 || y < 0 || x >= room.w || y >= room.h) return null;
        const rot = int(raw['rot'], 0);
        const state = sanitizeFlowerState(raw['state'], def.id);
        return {
            instanceId: (typeof raw['instanceId'] === 'string' ? raw['instanceId'].slice(0, 64) : '') || `${def.id}-0`,
            furnitureId: def.id,
            x,
            y,
            rot: (rot >= 0 && rot < def.rotations ? rot : 0) as 0 | 1 | 2 | 3,
            layer: def.layer,
            ...(state ? { state } : {}),
        };
    };
    const seat = (def: FurnitureDef, item: PlacedItem): Cell => {
        const size = rotatedFootprint(def, item.rot);
        return { x: item.x + Math.floor(size.w / 2), y: item.y + size.h - 1 };
    };
    return { footprint, occupancy, blocked, roomBlocked: roomBlockedL, hostAt, slotsFree, validate, reconcile, sanitize, seat };
})();

// ─── seeded integer layouts ───

const IDS = Object.keys(FURNITURE_REGISTRY).sort();
/**
 * The pieces the seeded layouts are built from: every row but the `perch`
 * rows. Since #4859 a perch row may also stand on a host's top, a rule that
 * came after doc 73 and that the frozen oracle above never had (as the back
 * room's door, `randomRoom`). Their own specs are placement.spec.ts,
 * home-snapshot.spec.ts and layout-reconcile.spec.ts; this one compares
 * geometry.
 */
const FUZZ_IDS = IDS.filter(id => !getFurnitureDef(id)!.perch);
const LAYERS: FurnitureLayer[] = ['floor', 'rug', 'object', 'wall', 'surface'];

function stream(seed: number) {
    const rng = mulberry32(seed);
    const int = (lo: number, hi: number): number => lo + Math.floor(rng() * (hi - lo + 1));
    const pick = <T>(list: readonly T[]): T => list[Math.floor(rng() * list.length)];
    return { rng, int, pick };
}

function randomRoom(r: ReturnType<typeof stream>): RoomLayout {
    if (r.rng() < 0.3) {
        const side = r.pick([5, 7, 9, 11]);
        return { id: EXTERIOR_ID, w: side, h: side, placed: [] };
    }
    // Not the main room: from tier 3 its back-room door reserves two cells
    // (owner playtest 2026-11-21, `backRoomDoor`), a rule that came after
    // doc 73 and that the frozen oracle above never had. Its own spec is
    // placement.spec.ts; this one compares geometry.
    return { id: 'den', w: r.int(5, 12), h: r.int(4, 8), placed: [] };
}

function randomPiece(r: ReturnType<typeof stream>, room: RoomLayout, n: number): PlacedItem {
    const def = getFurnitureDef(r.pick(FUZZ_IDS))!;
    return {
        instanceId: `${def.id}-${n}`,
        furnitureId: def.id,
        x: r.int(-1, room.w),
        // Wall pieces want row 0, and everything else wants to miss it.
        y: def.layer === 'wall' && r.rng() < 0.7 ? 0 : r.int(-1, room.h),
        rot: (r.rng() < 0.9 ? r.int(0, def.rotations - 1) : r.int(0, 3)) as 0 | 1 | 2 | 3,
        layer: r.rng() < 0.97 ? def.layer : r.pick(LAYERS),
    };
}

/** A room grown the way the editor grows one: every accepted placement kept. */
function grownRoom(seed: number, attempts = 60): { room: RoomLayout; tier: number; ground?: Set<string> } {
    const r = stream(seed);
    let room = randomRoom(r);
    const tier = r.int(1, 4);
    const ground = r.rng() < 0.3 ? new Set([cellKey(r.int(0, room.w - 1), r.int(0, room.h - 1))]) : undefined;
    for (let n = 0; n < attempts; n++) {
        const moving = room.placed.length > 0 && r.rng() < 0.2 ? r.pick(room.placed) : undefined;
        const candidate = moving
            ? { ...moving, x: r.int(-1, room.w), y: r.int(-1, room.h) }
            : randomPiece(r, room, n);
        const ctx: PlacementContext = {
            room,
            tier,
            placedInBucket: room.placed.length,
            movingInstanceId: moving?.instanceId,
            blockedGround: ground,
        };
        const now = validatePlacement(ctx, candidate);
        expect(now, `seed ${seed}, attempt ${n}: ${JSON.stringify(candidate)}`).toEqual(legacy.validate(ctx, candidate));
        if (!now.ok) continue;
        room = {
            ...room,
            placed: moving
                ? room.placed.map(item => item.instanceId === moving.instanceId ? candidate : item)
                : [...room.placed, candidate],
        };
    }
    return { room, tier, ground };
}

const ids = (map: Map<string, PlacedItem>): [string, string][] =>
    [...map].map(([key, item]) => [key, item.instanceId] as [string, string]).sort();

const SEEDS = Array.from({ length: 120 }, (_, i) => 0x7300 + i);

describe('integer layouts behave exactly as before doc 73 H1', () => {
    it('rasterizes every registry piece on whole tiles to the cells, in the order, it covered', () => {
        for (const id of IDS) {
            const def = getFurnitureDef(id)!;
            for (let rot = 0; rot < 4; rot++) {
                for (const [x, y] of [[0, 0], [3, 1], [7, 5]]) {
                    const pose = { x, y, rot: rot as 0 | 1 | 2 | 3 };
                    expect(footprintCells(def, pose)).toEqual(legacy.footprint(def, pose));
                    // A heading on a quarter-turn is the same footprint as its rot.
                    expect(footprintCells(def, { ...pose, heading: rot * 90 })).toEqual(legacy.footprint(def, pose));
                }
            }
        }
    });

    it.each(SEEDS)('refuses and accepts as before, for the same reasons (seed %s)', seed => {
        grownRoom(seed);
    });

    it.each(SEEDS)('derives the same cell-keyed structures from a grown room (seed %s)', seed => {
        const { room } = grownRoom(seed);
        expect([...blockedCells(room.placed)].sort()).toEqual([...legacy.blocked(room.placed)].sort());
        expect([...roomBlocked(room)].sort()).toEqual([...legacy.roomBlocked(room)].sort());
        for (const layer of LAYERS) {
            expect(ids(layerOccupancy(room.placed, layer))).toEqual(ids(legacy.occupancy(room.placed, layer)));
        }
        const door = roomDoor(room);
        expect([...reachableFrom(room, roomBlocked(room), door)].sort())
            .toEqual([...reachableFrom(room, legacy.roomBlocked(room), door)].sort());
        const legacyBlocked = legacy.roomBlocked(room);
        const legacyReach = reachableFrom(room, legacyBlocked, door);
        const legacyUnreachable: string[] = [];
        for (let y = 0; y < room.h; y++) {
            for (let x = 0; x < room.w; x++) {
                const key = cellKey(x, y);
                if (!legacyReach.has(key) && !legacyBlocked.has(key)) legacyUnreachable.push(key);
            }
        }
        expect(unreachableCells(room)).toEqual(legacyUnreachable);
        for (let y = 0; y < room.h; y++) {
            for (let x = 0; x < room.w; x++) {
                const cell = { x, y };
                expect(surfaceHostAt(room, cell)?.instanceId).toBe(legacy.hostAt(room, cell)?.instanceId);
                const drawn = legacy.occupancy(room.placed, 'surface').get(cellKey(x, y))
                    ?? legacy.occupancy(room.placed, 'wall').get(cellKey(x, y))
                    ?? legacy.occupancy(room.placed, 'object').get(cellKey(x, y))
                    ?? legacy.occupancy(room.placed, 'rug').get(cellKey(x, y))
                    ?? legacy.occupancy(room.placed, 'floor').get(cellKey(x, y));
                expect(itemAt(room, cell)?.instanceId).toBe(drawn?.instanceId);
                const hit = resolveHomeInteract(room, cell, { readOnly: false });
                if (hit) {
                    const def = hit.target.def;
                    expect(legacy.footprint(def, hit.target.item).some(c => c.x === hit.target.cell.x && c.y === hit.target.cell.y))
                        .toBe(true);
                    expect(seatCell(hit.target)).toEqual(legacy.seat(def, hit.target.item));
                }
            }
        }
        for (const host of room.placed) {
            expect(surfaceSlotsFree(room, host)).toBe(legacy.slotsFree(room, host));
        }
    });

    it.each(SEEDS)('reconciles an unvalidated saved layout to the same rooms and evictions (seed %s)', seed => {
        const r = stream(seed ^ 0x5a5a);
        const rooms: RoomLayout[] = [randomRoom(r), { id: EXTERIOR_ID, w: 9, h: 9, placed: [] }];
        for (const room of rooms) {
            const count = r.int(0, 18);
            for (let n = 0; n < count; n++) room.placed.push(randomPiece(r, room, n));
        }
        const tier = r.int(1, 4);
        // `doorway` names evictions from the back room's door, which the oracle predates (and no room here has).
        const { rooms: reconciled, evicted, doorway } = reconcileRooms(rooms, tier);
        expect({ rooms: reconciled, evicted }).toEqual(legacy.reconcile(rooms, tier));
        expect(doorway.size).toBe(0);
    });

    it.each(SEEDS)('clamps a snapshot row to the same piece (seed %s)', seed => {
        const r = stream(seed ^ 0x3c3c);
        const room = { w: r.int(4, 12), h: r.int(4, 12) };
        for (let n = 0; n < 40; n++) {
            const raw: Record<string, unknown> = {
                instanceId: `piece-${n}`,
                furnitureId: r.rng() < 0.95 ? r.pick(FUZZ_IDS) : 'not-a-piece',
                x: r.int(-2, room.w + 1),
                y: r.int(-2, room.h + 1),
                rot: r.int(-1, 5),
                layer: r.pick(LAYERS),
            };
            if (r.rng() < 0.2) delete raw['rot'];
            expect(sanitizePlaced(raw, room)).toEqual(legacy.sanitize(raw, room));
        }
    });

    it('covers the real catalogue and the real caps', () => {
        // Guards the fuzz from going vacuous: the registry is the real one.
        expect(IDS.length).toBeGreaterThan(100);
        expect(FUZZ_IDS.length).toBeGreaterThan(100);
        expect(BALANCE.homeSlotsByTier.length).toBeGreaterThan(1);
    });
});
