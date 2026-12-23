/**
 * A home built of rooms of any size (owner ask 2026-12-21: "maybe i wanted a
 * larger room or smaller room. i should be able to shift the walls"). A room
 * is a rectangle; it has a wall along its left and its back, and is open to
 * the view at its right and front. Where another room touches it, that wall
 * is between the two, and each side of it has a look of its own. Plain
 * numbers, meters, free of three.js.
 */

/** The most ground a home covers, the step its walls move by, and how small and large a room may be. */
export const HOME_GROUND = { w: 24, d: 18 } as const;
export const HOME_STEP = 0.5;
export const HOME_ROOM = { least: 2.5, most: 12 } as const;
export const HOME_WALL_THICK = 0.4;
/** Two rooms touching by less than this have no room for a way between them. */
const CONTACT = 1.5;
const EPS = 1e-6;

/** The looks, by the pack's room they come from, that a new home has. */
export const HOME_LOOK = { wall: 155, floor: 164, window: '256_1' } as const;

export const HOME_SIDES = ['left', 'back', 'right', 'front'] as const;
export type HomeSide = (typeof HOME_SIDES)[number];

/** What a stretch of wall has in it. Only a wall to the outside has a window, and only one between two rooms a way through. */
export const HOME_WAYS = { outside: ['whole', 'window'], between: ['whole', 'door', 'arch', 'none'] } as const;
export type HomeWayKind = 'whole' | 'window' | 'door' | 'arch' | 'none';

export interface HomeWay {
    readonly kind: HomeWayKind;
    /** How far along from the middle of its stretch it is, meters. */
    readonly at: number;
    /** Which of the pack's windows it is. */
    readonly window: string;
}

export interface HomeRoom {
    readonly id: number;
    readonly x: number;
    readonly z: number;
    readonly w: number;
    readonly d: number;
    /** What it is furnished as, one of `HOME_KINDS`. */
    readonly kind: string;
    readonly floor: number;
    /** Each of its sides as seen from inside it. */
    readonly looks: Readonly<Record<HomeSide, number>>;
}

export interface HomePlan {
    readonly rooms: readonly HomeRoom[];
    /** The stretches of wall that are not as they come, by `HomeStretch.key`. */
    readonly ways: Readonly<Record<string, HomeWay>>;
}

/** One stretch of a room's left or back wall: to one neighbor, or to the outside. */
export interface HomeStretch {
    readonly key: string;
    readonly room: HomeRoom;
    readonly side: 'left' | 'back';
    readonly beyond: HomeRoom | null;
    /** Along the wall, the plan's meters. */
    readonly from: number;
    readonly to: number;
    /** Where the wall's far face is: the edge of its room. */
    readonly line: number;
    readonly way: HomeWay;
}

export const HOME_KINDS = [
    'livingRoom', 'bedroom', 'kitchen', 'bathroom', 'kidsRoom', 'nursery', 'study', 'office', 'library', 'gameRoom', 'gardenRoom', 'lounge', 'gym', 'laundry', 'greenhouse',
] as const;

export function makeRoom(id: number, x: number, z: number, w: number, d: number, kind: string = HOME_KINDS[0], wall: number = HOME_LOOK.wall, floor: number = HOME_LOOK.floor): HomeRoom {
    return { id, x, z, w, d, kind, floor, looks: { left: wall, back: wall, right: wall, front: wall } };
}

export const HOME_PLAN_START: HomePlan = {
    rooms: [makeRoom(1, 0, 0, 6, 5, 'livingRoom', 269, 164), makeRoom(2, 6, 0, 4, 5, 'kitchen', 9, 3), makeRoom(3, 0, 5, 6, 4.5, 'bedroom', 163, 12), makeRoom(4, 6, 5, 4, 4.5, 'bathroom', 4, 13)],
    ways: {
        '2.left.1': { kind: 'arch', at: 0.3, window: HOME_LOOK.window }, '4.back.2': { kind: 'whole', at: 0, window: HOME_LOOK.window },
        '4.left.3': { kind: 'door', at: 1, window: HOME_LOOK.window }, '3.back.1': { kind: 'door', at: 1.2, window: HOME_LOOK.window },
    },
};

const right = (room: HomeRoom): number => room.x + room.w;
const front = (room: HomeRoom): number => room.z + room.d;

export function roomById(plan: HomePlan, id: number): HomeRoom | undefined {
    return plan.rooms.find(room => room.id === id);
}

/** The room a point is in, or null outside. */
export function roomAt(plan: HomePlan, x: number, z: number): HomeRoom | null {
    return plan.rooms.find(room => x >= room.x && x < right(room) && z >= room.z && z < front(room)) ?? null;
}

/** The room a point is in, or the nearest to it. */
export function nearestRoom(plan: HomePlan, x: number, z: number): HomeRoom {
    const off = (room: HomeRoom): number => Math.hypot(Math.max(room.x - x, 0, x - right(room)), Math.max(room.z - z, 0, z - front(room)));
    return plan.rooms.reduce((best, room) => (off(room) < off(best) ? room : best));
}

export interface HomeBounds {
    readonly x: number;
    readonly z: number;
    readonly w: number;
    readonly d: number;
}

export function boundsOf(plan: HomePlan): HomeBounds {
    const x = Math.min(...plan.rooms.map(room => room.x));
    const z = Math.min(...plan.rooms.map(room => room.z));
    return { x, z, w: Math.max(...plan.rooms.map(right)) - x, d: Math.max(...plan.rooms.map(front)) - z };
}

const overlap = (a: number, b: number, c: number, d: number): number => Math.min(b, d) - Math.max(a, c);

/** The rooms along one side of a room, and how much of it each has. */
function beside(plan: HomePlan, room: HomeRoom, side: HomeSide): { readonly room: HomeRoom; readonly from: number; readonly to: number }[] {
    const level = side === 'left' || side === 'right';
    const line = edgeOf(room, side);
    const [from, to] = level ? [room.z, front(room)] : [room.x, right(room)];
    return plan.rooms.flatMap(other => {
        const [a, b] = level ? [other.z, front(other)] : [other.x, right(other)];
        return other !== room && Math.abs(edgeOf(other, OPPOSITE[side]) - line) < EPS && overlap(from, to, a, b) > EPS
            ? [{ room: other, from: Math.max(from, a), to: Math.min(to, b) }] : [];
    }).sort((a, b) => a.from - b.from);
}

const OPPOSITE: Readonly<Record<HomeSide, HomeSide>> = { left: 'right', right: 'left', back: 'front', front: 'back' };

/** Where a side of a room is, across it. */
export function edgeOf(room: HomeRoom, side: HomeSide): number {
    switch (side) {
        case 'left': return room.x;
        case 'right': return right(room);
        case 'back': return room.z;
        case 'front': return front(room);
    }
}

const WHOLE: HomeWay = { kind: 'whole', at: 0, window: HOME_LOOK.window };

/** What a stretch can have in it: a short one has no room for a window or a doorway. */
export function waysOf({ from, to, beyond }: Pick<HomeStretch, 'from' | 'to' | 'beyond'>): readonly HomeWayKind[] {
    const all: readonly HomeWayKind[] = beyond ? HOME_WAYS.between : HOME_WAYS.outside;
    return to - from >= CONTACT ? all : all.filter(kind => kind === 'whole' || kind === 'none');
}

/** Every stretch of wall there is, with what is in it. */
export function stretches(plan: HomePlan): HomeStretch[] {
    return plan.rooms.flatMap(room => (['left', 'back'] as const).flatMap(side => {
        const [start, end] = side === 'left' ? [room.z, front(room)] : [room.x, right(room)];
        const near = beside(plan, room, side);
        const out: HomeStretch[] = [];
        const add = (from: number, to: number, beyond: HomeRoom | null): void => {
            if (to - from < EPS) return;
            const key = `${room.id}.${side}.${beyond ? beyond.id : `out${out.filter(each => !each.beyond).length}`}`;
            const long = to - from >= CONTACT;
            const usual: HomeWay = long ? { ...WHOLE, kind: beyond ? 'door' : 'window' } : WHOLE;
            const kept = plan.ways[key];
            const way = kept && waysOf({ from, to, beyond }).includes(kept.kind) ? kept : usual;
            out.push({ key, room, side, beyond, from, to, line: edgeOf(room, side), way });
        };
        let at = start;
        for (const each of near) {
            add(at, each.from, null);
            add(each.from, each.to, each.room);
            at = each.to;
        }
        add(at, end, null);
        return out;
    }));
}

/** The stretches along a room, on any of its sides: its own walls, and those its neighbors have to it. */
export function stretchesOf(plan: HomePlan, id: number): HomeStretch[] {
    return stretches(plan).filter(({ room, beyond }) => room.id === id || beyond?.id === id);
}

/** Which side of a room a stretch is, seen from that room. */
export function sideSeen(stretch: HomeStretch, id: number): HomeSide {
    return stretch.room.id === id ? stretch.side : OPPOSITE[stretch.side];
}

function sound(plan: HomePlan): boolean {
    const { rooms } = plan;
    const bounds = boundsOf(plan);
    if (bounds.w > HOME_GROUND.w + EPS || bounds.d > HOME_GROUND.d + EPS) return false;
    if (rooms.some(({ w, d }) => Math.min(w, d) < HOME_ROOM.least - EPS || Math.max(w, d) > HOME_ROOM.most + EPS)) return false;
    if (rooms.some((a, i) => rooms.slice(i + 1).some(b => overlap(a.x, right(a), b.x, right(b)) > EPS && overlap(a.z, front(a), b.z, front(b)) > EPS))) return false;
    // Nobody is cut off: each room is reached by a side long enough for a door.
    const reached = new Set([rooms[0]]);
    for (const room of reached) for (const side of HOME_SIDES) for (const near of beside(plan, room, side)) if (near.to - near.from >= CONTACT - EPS) reached.add(near.room);
    return reached.size === rooms.length;
}

/** One side of a room moved out (more) or in (less), and with it whatever shares that wall; null when there is no room for it. */
export function shiftSide(plan: HomePlan, id: number, side: HomeSide, by: number): HomePlan | null {
    const first = roomById(plan, id);
    if (!first || !by) return null;
    const moves = new Map<HomeRoom, HomeSide>([[first, side]]);
    for (const [room, its] of moves) for (const near of beside(plan, room, its)) if (!moves.has(near.room)) moves.set(near.room, OPPOSITE[its]);
    const step = side === 'left' || side === 'back' ? -by : by;
    const rooms = plan.rooms.map(room => {
        switch (moves.get(room)) {
            case 'left': return { ...room, x: room.x + step, w: room.w - step };
            case 'right': return { ...room, w: room.w + step };
            case 'back': return { ...room, z: room.z + step, d: room.d - step };
            case 'front': return { ...room, d: room.d + step };
            case undefined: return room;
        }
    });
    const next = { ...plan, rooms };
    return sound(next) ? next : null;
}

/** A side moved as far of `by` as it goes. */
export function shiftAsFar(plan: HomePlan, id: number, side: HomeSide, by: number): HomePlan | null {
    for (let far = Math.round(Math.abs(by) / HOME_STEP); far > 0; far--) {
        const next = shiftSide(plan, id, side, Math.sign(by) * far * HOME_STEP);
        if (next) return next;
    }
    return null;
}

/** A new room against one side of another, as large as fits up to that one's own size; null when none does. */
export function addRoom(plan: HomePlan, id: number, side: HomeSide): { readonly plan: HomePlan; readonly id: number } | null {
    const by = roomById(plan, id);
    if (!by) return null;
    const next = Math.max(...plan.rooms.map(room => room.id)) + 1;
    const level = side === 'left' || side === 'right';
    const kind = HOME_KINDS.find(each => !plan.rooms.some(room => room.kind === each)) ?? HOME_KINDS[1];
    const [long, spare] = level ? [by.d, 5] : [by.w, 5];
    for (let deep = spare; deep >= HOME_ROOM.least; deep -= HOME_STEP) {
        for (let wide = long; wide >= HOME_ROOM.least; wide -= HOME_STEP) {
            for (let off = 0; off <= long - wide + EPS; off += HOME_STEP) {
                const [w, d] = level ? [deep, wide] : [wide, deep];
                const x = side === 'left' ? by.x - w : side === 'right' ? right(by) : by.x + off;
                const z = side === 'back' ? by.z - d : side === 'front' ? front(by) : by.z + off;
                const made = { ...plan, rooms: [...plan.rooms, makeRoom(next, x, z, w, d, kind, by.looks.back, by.floor)] };
                if (sound(made)) return { plan: made, id: next };
            }
        }
    }
    return null;
}

/** The home less one room, or null: not the last, and nobody is cut off by it. */
export function removeRoom(plan: HomePlan, id: number): HomePlan | null {
    const rooms = plan.rooms.filter(room => room.id !== id);
    if (rooms.length === plan.rooms.length || !rooms.length) return null;
    const next = { rooms, ways: Object.fromEntries(Object.entries(plan.ways).filter(([key]) => !key.startsWith(`${id}.`) && !key.endsWith(`.${id}`))) };
    return sound(next) ? next : null;
}

export function changeRoom(plan: HomePlan, id: number, change: Partial<Pick<HomeRoom, 'kind' | 'floor' | 'looks'>>): HomePlan {
    return { ...plan, rooms: plan.rooms.map(room => (room.id === id ? { ...room, ...change } : room)) };
}

/** One side of a room, or all of it, in another look. */
export function paint(plan: HomePlan, id: number, side: HomeSide | 'all', look: number): HomePlan {
    const room = roomById(plan, id);
    return room ? changeRoom(plan, id, { looks: side === 'all' ? { left: look, back: look, right: look, front: look } : { ...room.looks, [side]: look } }) : plan;
}

/** One stretch of wall with something else in it, or with it elsewhere along it. */
export function setWay(plan: HomePlan, key: string, change: Partial<HomeWay>): HomePlan {
    const now = stretches(plan).find(stretch => stretch.key === key);
    return now ? { ...plan, ways: { ...plan.ways, [key]: { ...now.way, ...change } } } : plan;
}

/** The floor of a room inside its walls, from the middle of the whole home. */
export function floorOf(plan: HomePlan, { x, z, w, d }: HomeRoom): { readonly minX: number; readonly maxX: number; readonly minZ: number; readonly maxZ: number } {
    const bounds = boundsOf(plan);
    const [left, back] = [x - bounds.x - bounds.w / 2, z - bounds.z - bounds.d / 2];
    return { minX: left + HOME_WALL_THICK, maxX: left + w, minZ: back + HOME_WALL_THICK, maxZ: back + d };
}

/** A home as one part of a set, its middle the set's own. */
export function homePart(plan: HomePlan): { readonly file: number; readonly col: number; readonly row: number; readonly size: readonly [number, number]; readonly empty: true; readonly home: HomePlan } {
    const { w, d } = boundsOf(plan);
    return { file: 0, col: 0, row: 0, size: [w, d], empty: true, home: plan };
}

/** Closer than this to a wall, what stands there goes with the wall. */
const WITH_WALL = 1.2;

/** Furniture as it stands once the home has changed: in the same room and as near the same wall; what stood in a room that is gone is left out. */
export function refitPieces<T extends { readonly id: string; readonly on: string | null; readonly x: number; readonly z: number }>(pieces: readonly T[], from: HomePlan, to: HomePlan): T[] {
    const [a, b] = [boundsOf(from), boundsOf(to)];
    const [ax, az, bx, bz] = [a.x + a.w / 2, a.z + a.d / 2, b.x + b.w / 2, b.z + b.d / 2];
    const moved = new Map<string, readonly [number, number]>();
    const along = (at: number, low: number, size: number, newLow: number, newSize: number): number => {
        const [near, far] = [at - low, low + size - at];
        if (Math.min(near, far) < WITH_WALL) return near <= far ? newLow + near : newLow + newSize - far;
        return newLow + (near / size) * newSize;
    };
    const byId = new Map(pieces.map(piece => [piece.id, piece]));
    const rootOf = (piece: T): T => {
        const seen = new Set<string>();
        let at = piece;
        while (at.on !== null && byId.has(at.on) && !seen.has(at.id)) {
            seen.add(at.id);
            at = byId.get(at.on)!;
        }
        return at;
    };
    for (const piece of pieces) {
        if (rootOf(piece) !== piece) continue;
        const [x, z] = [piece.x + ax, piece.z + az];
        const was = nearestRoom(from, x, z);
        const now = roomById(to, was.id);
        if (now) moved.set(piece.id, [along(x, was.x, was.w, now.x, now.w) - bx - piece.x, along(z, was.z, was.d, now.z, now.d) - bz - piece.z]);
    }
    return pieces.flatMap(piece => {
        const by = moved.get(rootOf(piece).id);
        return by ? [{ ...piece, x: piece.x + by[0], z: piece.z + by[1] }] : [];
    });
}

/** A plan read back from where it was kept, or `start`. */
export function readPlan(value: unknown, start: HomePlan = HOME_PLAN_START): HomePlan {
    const { rooms, ways } = (value ?? {}) as { rooms?: unknown; ways?: unknown };
    if (!Array.isArray(rooms) || !rooms.length || typeof ways !== 'object' || ways === null) return start;
    const read: HomeRoom[] = [];
    for (const each of rooms as readonly Partial<HomeRoom>[]) {
        const { id, x, z, w, d, kind, floor, looks } = each ?? {};
        if (![id, x, z, w, d, floor, ...HOME_SIDES.map(side => looks?.[side])].every(Number.isFinite) || typeof kind !== 'string') return start;
        read.push({ id: id!, x: x!, z: z!, w: w!, d: d!, kind, floor: floor!, looks: { left: looks!.left, back: looks!.back, right: looks!.right, front: looks!.front } });
    }
    const kept: Record<string, HomeWay> = {};
    for (const [key, way] of Object.entries(ways as Record<string, Partial<HomeWay>>)) {
        if (way && typeof way.kind === 'string' && Number.isFinite(way.at) && typeof way.window === 'string') kept[key] = { kind: way.kind, at: way.at!, window: way.window };
    }
    const plan = { rooms: read, ways: kept };
    return new Set(read.map(({ id }) => id)).size === read.length && sound(plan) ? plan : start;
}
