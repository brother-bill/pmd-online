import { pieceKind, type DecorMount, type DecorPiece } from './pack-room-decor';

/**
 * Furnishing a room after one the pack arranged: its whole plan, fitted to
 * this room's size. What stood against a wall stands against it, what stood
 * out in the room keeps its share of the way across, and what has no place
 * here is left out. What stands on a piece goes with it. Free of three.js.
 */

/** A piece in its place, and what its place asks of another. */
export interface ArrangedPiece extends DecorPiece {
    readonly mount: DecorMount;
    /** Which way the wall behind it looks, degrees, before its turn. */
    readonly faces: number;
    /** From its middle to that wall. */
    readonly standoff: number;
    /** Across, up and toward the front, meters, before its turn. */
    readonly size: readonly [number, number, number];
}

export interface Box {
    readonly min: { readonly x: number; readonly y: number; readonly z: number };
    readonly max: { readonly x: number; readonly y: number; readonly z: number };
}

/** The floor of a room, inside its walls. */
export interface FloorRect {
    readonly minX: number;
    readonly maxX: number;
    readonly minZ: number;
    readonly maxZ: number;
}

/** A piece on the floor or a wall, with all that stands on it. */
export interface Ensemble {
    readonly root: ArrangedPiece;
    readonly rest: readonly ArrangedPiece[];
}

/** One sort of thing, whatever the pack calls each. */
const SORTS: readonly RegExp[] = [
    /\b(plant|seedling|vase|flower|tree|ivy)\b/, /\b(painting|poster|photoframe|wall decoration|flag|neon)\b/, /\b(carpet|rug|mat)\b/,
    /\b(couch|sofa)\b/, /\b(armchair|ottoman)\b/, /\b(cabinet|dresser|drawer)\b/, /\b(shelf|bookcase|rack)\b/, /\b(basket|storage box|box)\b/,
];
/** What belongs to the room's own walls and stays: never another room's. */
const FITTED = /curtain|blind|\bdoor\b|switch|radiator|socket/;
/** What a balcony is laid out with: a room keeps its own, and never gets another's. */
const OUTDOOR = /barbecue|fence|outdoor|platform|stairs/;
/** Nearer than this to a wall, a piece belongs to it, meters. */
const AT_WALL = 0.7;
/** Lower than this, a rug, others stand on it. */
export const FLAT = 0.09;
/** Two pieces may be this far into each other's boxes: a chair's back over a table's edge. */
const TOUCH = 0.08;
/** Held up by neither floor nor wall, a piece hangs from a ceiling, at least this high, or from what is not here. */
const CEILING = 2.1;
/** Standing higher than this on no piece, it stood on the other room itself, a window sill or a platform, which is not here. */
const PERCHED = 0.08;
/** What small things off a sill go on: no taller than this, and they themselves no larger, meters. */
const TOP = { most: 1.3, small: 0.6, gap: 0.03 } as const;
/** Its top is a rim round a hollow: what stands in the middle of it stands on nothing. */
const HOLLOW = /bath|sink|basket|box\b/;
/** How far a piece is moved to find a place, and by what step. */
const SEEK = { most: 1.2, step: 0.2 } as const;

export function sortOf(name: string): string {
    const kind = pieceKind(name);
    const at = SORTS.findIndex(sort => sort.test(kind));
    return at < 0 ? kind : `sort ${at}`;
}

export function ensembles(pieces: readonly ArrangedPiece[]): Ensemble[] {
    const known = new Map(pieces.map(piece => [piece.id, piece]));
    const rootOf = (piece: ArrangedPiece): ArrangedPiece => {
        // Counted, so two pieces said to hold each other up cannot keep it here.
        let at = piece;
        // What hangs on a wall goes by its wall, whatever is under it: a shelf over a bed is not the bed's.
        for (let n = pieces.length; n > 0 && at.mount !== 'wall' && at.on !== null && known.has(at.on); n--) at = known.get(at.on)!;
        return at;
    };
    const rest = new Map<ArrangedPiece, ArrangedPiece[]>();
    for (const piece of pieces) {
        const root = rootOf(piece);
        const of = rest.get(root) ?? [];
        if (piece !== root) of.push(piece);
        rest.set(root, of);
    }
    return [...rest].map(([root, its]) => ({ root, rest: its }));
}

export interface ArrangeRoom {
    /** Tells its pieces from the other rooms' of the set. */
    readonly id: string;
    readonly room: FloorRect;
    /** The room's own furniture: what is fitted to its walls stays. */
    readonly own: readonly ArrangedPiece[];
    /** The arranged room to do it after, and that one's floor. */
    readonly after: { readonly pieces: readonly ArrangedPiece[]; readonly room: FloorRect };
    /** Its windows and doorways: nothing goes over them. */
    readonly openings: readonly Box[];
    /** A room seen from above has no ceiling: what would hang from it there hangs from nothing, and is left out. */
    readonly open?: boolean;
}

/** Where a piece goes across a room of another size: it keeps to the wall it was at, or its share of the way. */
function across(at: number, half: number, [from, to]: readonly [number, number], [low, high]: readonly [number, number]): number {
    const [near, far] = [at - half - from, to - at - half];
    const put = near < AT_WALL && near <= far ? low + near + half : far < AT_WALL ? high - far - half : low + ((at - from) / (to - from)) * (high - low);
    return high - low < 2 * half ? (low + high) / 2 : Math.min(high - half, Math.max(low + half, put));
}

/** Furnish one room after another; and how much of that one found a place, 0 to 1. */
export function arrangeRoom({ id, room, own, after, openings, open = false }: ArrangeRoom): { readonly pieces: DecorPiece[]; readonly share: number } {
    const name = (() => {
        const count = new Map<string, number>();
        return (piece: string): string => {
            const n = (count.get(piece) ?? 0) + 1;
            count.set(piece, n);
            return `${id}/${piece}~${n}`;
        };
    })();
    const kept = ensembles(own).filter(({ root }) => isFitted(root));
    const clear = [...openings, ...kept.map(({ root }) => boxOf(root))];
    const out: DecorPiece[] = kept.flatMap(({ root, rest }) => moved(root, rest, 0, 0, name));
    const stood: { readonly was: Box; readonly box: Box }[] = [];
    const offered = ensembles(after.pieces).filter(({ root }) => !isFitted(root));
    const area = ({ root: { size } }: Ensemble): number => size[0] * size[2];
    const tops: Top[] = [];
    let placed = 0;
    const perched = ({ root }: Ensemble): boolean => root.mount === 'stand' && root.y > PERCHED;
    // What stood on the room itself comes last: by then there is something to put it on.
    for (const { root: from, rest: its } of offered.sort((a, b) => Number(perched(a)) - Number(perched(b)) || area(b) - area(a))) {
        const lower = perched({ root: from, rest: its });
        if (lower && !its.length) {
            const top = tops.find(each => (each.spot = freeSpot(each, from)) !== null);
            if (top) {
                const [x, z] = top.spot!;
                const put = { ...from, x, z, y: top.y };
                top.taken.push(boxOf(put));
                out.push({ ...moved(put, [], 0, 0, name)[0], on: top.id });
                placed++;
                continue;
            }
        }
        const down = (piece: ArrangedPiece): ArrangedPiece => (lower ? { ...piece, y: piece.y - from.y } : piece);
        const [root, rest] = [down(from), its.map(down)];
        const [w, , d] = root.size;
        // Along its own wall, and as near to it as it was, or all round where it stands free.
        const back = root.faces % 180 === 0;
        const along = root.mount === 'wall' || (root.mount === 'stand' && root.standoff - (back ? d : w) / 2 < 0.15);
        const off = root.standoff - (root.mount === 'wall' ? gapOf(root, rest, back) : 0);
        const x = along && !back ? room.minX + off : across(root.x, w / 2, [after.room.minX, after.room.maxX], [room.minX, room.maxX]);
        const z = along && back ? room.minZ + off : across(root.z, d / 2, [after.room.minZ, after.room.maxZ], [room.minZ, room.maxZ]);
        if (root.mount === 'free' && (open || root.y + root.size[1] < CEILING)) continue;
        const flat = root.mount === 'stand' && root.size[1] < FLAT;
        const was = boxOf(root);
        if (w > room.maxX - room.minX + 0.05 || d > room.maxZ - room.minZ + 0.05) continue;
        const fits = (dx: number, dz: number): boolean => {
            const at = { ...root, x: root.x + dx, z: root.z + dz };
            const box = boxOf(at);
            if (box.min.x < room.minX - 0.25 || box.max.x > room.maxX + 0.02 || box.min.z < room.minZ - 0.25 || box.max.z > room.maxZ + 0.02) return false;
            if (flat) return true;
            if (clear.some(opening => covers(at, opening) || rest.some(piece => piece.size[1] > 0.5 && covers({ ...piece, x: piece.x + dx, z: piece.z + dz }, opening)))) return false;
            return !stood.some(other => meet(box, other.box) && !meet(was, other.was));
        };
        const ways = along ? (back ? [[1, 0], [-1, 0]] : [[0, 1], [0, -1]]) : [[1, 0], [-1, 0], [0, 1], [0, -1]];
        const tries = [[0, 0], ...Array.from({ length: Math.round(SEEK.most / SEEK.step) }, (_, i) => ways.map(([a, b]) => [a * (i + 1) * SEEK.step, b * (i + 1) * SEEK.step])).flat()];
        const found = tries.find(([a, b]) => fits(x - root.x + a, z - root.z + b));
        if (!found) continue;
        const [dx, dz] = [x - root.x + found[0], z - root.z + found[1]];
        if (!flat) stood.push({ was, box: boxOf({ ...root, x: root.x + dx, z: root.z + dz }) });
        const put = moved(root, rest, dx, dz, name);
        out.push(...put);
        const y = root.y + root.size[1];
        // Only where something stands on it already is its top known to be flat, and not a chair's back.
        const on = rest.filter(piece => piece.on === root.id && Math.abs(piece.y - y) < TOP.gap);
        if (on.length && y <= TOP.most && !HOLLOW.test(pieceKind(root.name))) {
            tops.push({ id: put[0].id, y, box: boxOf({ ...root, x: root.x + dx, z: root.z + dz }), taken: rest.map(piece => boxOf({ ...piece, x: piece.x + dx, z: piece.z + dz })), spot: null });
        }
        placed++;
    }
    return { pieces: out, share: offered.length ? placed / offered.length : 0 };
}

/** The air between a wall and what hangs on it: there was a board or a hook of that room's own between them. */
function gapOf(root: ArrangedPiece, rest: readonly ArrangedPiece[], back: boolean): number {
    const wall = (back ? root.z : root.x) - root.standoff;
    const nearest = Math.min(...[root, ...rest].map(({ x, z, size: [w, , d] }) => (back ? z - d / 2 : x - w / 2)));
    return Math.max(0, nearest - wall - TOP.gap);
}

/** The top of a piece that things stand on. */
interface Top {
    readonly id: string;
    readonly y: number;
    readonly box: Box;
    readonly taken: Box[];
    spot: readonly [x: number, z: number] | null;
}

/** Where on a top a small thing stands clear of what is there, nearest its middle, or nowhere. */
function freeSpot({ box: { min, max }, taken, y }: Top, piece: ArrangedPiece): readonly [x: number, z: number] | null {
    const [w, h, d] = piece.size;
    if (Math.max(w, h, d) > TOP.small) return null;
    const steps = (from: number, to: number): number[] => {
        const span = to - from;
        if (span < 0) return [];
        const count = Math.max(1, Math.ceil(span / 0.1));
        return Array.from({ length: count + 1 }, (_, i) => from + (span * i) / count).sort((a, b) => Math.abs(a - (from + to) / 2) - Math.abs(b - (from + to) / 2));
    };
    const zs = steps(min.z + d / 2 + TOP.gap, max.z - d / 2 - TOP.gap);
    for (const x of steps(min.x + w / 2 + TOP.gap, max.x - w / 2 - TOP.gap)) {
        for (const z of zs) {
            const at = boxOf({ ...piece, x, y, z });
            const clear = taken.every(other => at.max.y <= other.min.y || other.max.y <= at.min.y || at.min.x >= other.max.x + TOP.gap || other.min.x >= at.max.x + TOP.gap || at.min.z >= other.max.z + TOP.gap || other.min.z >= at.max.z + TOP.gap);
            if (clear) return [x, z];
        }
    }
    return null;
}

function moved(root: ArrangedPiece, rest: readonly ArrangedPiece[], dx: number, dz: number, name: (piece: string) => string): DecorPiece[] {
    const ids = new Map([root, ...rest].map(piece => [piece.id, name(piece.name)]));
    return [root, ...rest].map(piece => ({
        id: ids.get(piece.id)!, file: piece.file, name: piece.name, x: piece.x + dx, y: piece.y, z: piece.z + dz, turn: piece.turn,
        on: piece === root || piece.on === null ? null : ids.get(piece.on) ?? null,
    }));
}

function meet(a: Box, b: Box): boolean {
    return (['x', 'y', 'z'] as const).every(axis => Math.min(a.max[axis], b.max[axis]) - Math.max(a.min[axis], b.min[axis]) > TOUCH);
}

function isFitted({ name }: ArrangedPiece): boolean {
    const kind = pieceKind(name);
    return FITTED.test(kind) || OUTDOOR.test(kind);
}

export function boxOf({ x, y, z, size: [w, h, d] }: ArrangedPiece): Box {
    return { min: { x: x - w / 2, y, z: z - d / 2 }, max: { x: x + w / 2, y: y + h, z: z + d / 2 } };
}

/** Does a piece hang or stand over a window or a door? A low one under the sill does not. */
export function covers(piece: ArrangedPiece, opening: Box): boolean {
    const { min, max } = boxOf(piece);
    const reach = 0.3;
    const across = (axis: 'x' | 'z', by: number): number => Math.min(max[axis], opening.max[axis] + by) - Math.max(min[axis], opening.min[axis] - by);
    const up = Math.min(max.y, opening.max.y) - Math.max(min.y, opening.min.y);
    // Into the room from it, a hand's breadth; along the wall, only if it is over the opening itself.
    const level = opening.max.x - opening.min.x < opening.max.z - opening.min.z;
    // A shelf is only a board: a third of what is there is enough.
    return across('x', level ? reach : 0) > 0 && across('z', level ? 0 : reach) > 0 && up > Math.min(0.25, piece.size[1] / 3);
}
