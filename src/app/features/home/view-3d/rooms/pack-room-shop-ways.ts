import { boundsOf, sideSeen, stretchesOf, type HomePlan, type HomeSide } from './home-plan';
import { holeOf } from './home-shell';
import { BODY, IN_THE_WAY, PackRoomFloor, STEPPED_OVER, type FloorPoint } from './pack-room';
import { FLAT, boxOf, covers, ensembles, type ArrangedPiece, type Box, type Ensemble, type FloorRect } from './pack-room-arrange';
import { pieceKind } from './pack-room-decor';
import { FRAME } from './pack-room-doorway';

/**
 * The shop's rooms, cleared to be walked about. Each was furnished for the
 * doors its own pack gave it, and the shop has others: in half of them
 * something stood before a doorway, or a row of furniture across the way on
 * (owner 2026-12-26). What is before a doorway, or cuts the room in two,
 * goes to the nearest free place of the same room, with all that is on it
 * and the chairs that are at it; along its wall, or at another one, where it
 * stood at a wall. What has no place is left out.
 *
 * Nothing here is by chance: everyone has the same shop on the same day.
 */

/** A doorway of a room: the side it is in, and what is free of it between its posts, along that side, the set's space. */
export interface WayIn {
    readonly side: HomeSide;
    readonly from: number;
    readonly to: number;
}

/** What a piece fills of its box, seen from above: squares of `SHAPE_CELL` about its middle, each with the `LEVELS` it is at, by bits. */
export interface PieceShape {
    readonly cols: number;
    readonly rows: number;
    readonly levels: Uint8Array;
}

export interface ShopRoom {
    readonly room: FloorRect;
    /** Where they stand, as `arrangeRoom` has them. */
    readonly pieces: readonly ArrangedPiece[];
    readonly ways: readonly WayIn[];
    /** Its windows and doorways: nothing goes over them. */
    readonly openings: readonly Box[];
    /** Whether there is a wall along its right. */
    readonly walled: boolean;
    /** A piece's own shape, or null where its box will do. */
    readonly shapeOf: (piece: ArrangedPiece) => PieceShape | null;
}

export interface ClearedRoom {
    readonly pieces: readonly ArrangedPiece[];
    /** The pieces that went elsewhere, and those that had no place, by their ids; not what is on them. */
    readonly moved: readonly string[];
    readonly left: readonly string[];
}

export const SHAPE_CELL = 0.05;
/** A shape is read in steps, and the walker's floor in others: this far past what it has there may be more of the piece, meters. */
const GRAZE = 0.02;
/** The tops of the heights at which one piece is in another's way, meters; the first is what is stepped over. */
const LEVELS: readonly number[] = [IN_THE_WAY.from, 0.45, 0.8, IN_THE_WAY.to, 2.1, Number.POSITIVE_INFINITY];
/** Those of them that are in a body's way. */
const LOW = 0b1110;

const { CELL } = PackRoomFloor;
/** How far round the room its walls are looked at, cells: through a doorway, to the next room. */
const PAD = 5;
/** Nothing stands this far before a doorway, over so much of its width, meters. */
const BEFORE = { deep: 0.9, wide: 1.6 } as const;
/** Half as wide as the lanes that are kept: a body, and a little. */
const LANE = BODY + CELL;
/** Open floor smaller than this is no part of the room to lead to; and to any but the largest, nothing larger than that is moved. Square meters. */
const PART = { least: 1, moves: 0.7 } as const;
/** Two pieces may be this far into each other, meters: a chair under a table's edge. */
const TOUCH = 0.05;
/** A chair this near a table is at it, meters. */
const AT_TABLE = 0.35;
const SEAT = /\b(chair|armchair|stool|bench|ottoman|pouf)\b/;
const TABLE = /\b(table|desk|island|counter|bar)\b/;
/** This near a wall a piece is against it, meters. */
const AT_WALL = 0.15;
/** A piece may be this much over the room's edge, as the packs have them, meters. */
const EDGE = 0.02;
const EPS = 1e-6;
/** A place that shuts off no more floor than this is a good one, square meters; and after so many others the best of them is taken. */
const SHUT = 0.2;
const LOOKS = 40;
/** Rather than have all of them shut off more than this a piece is left out, square meters. */
const MOST_SHUT = 1.5;
/** One this large is what its room is about, a car in a garage: it may shut off more than that, and this share of the floor. Square meters. */
const LARGE = 1.5;
const LARGE_SHUT = 0.3;
/** But nothing is put where it leaves less of the floor than this to walk on, square meters. */
const ROOM_LEFT = 2.5;
/** What stands free is taken no further than this, meters. */
const FAR = 3;
/** So small a thing is only moved aside: across the room a lone bottle would look dropped. Square meters, and meters. */
const SMALL = { area: 0.1, far: 0.5 } as const;

/** The doorways of a room, the set's space. */
export function waysInto(home: HomePlan, id: number): WayIn[] {
    const { x, z, w, d } = boundsOf(home);
    return stretchesOf(home, id).flatMap(stretch => {
        const { way, side } = stretch;
        const hole = way.kind === 'door' || way.kind === 'arch' ? holeOf(stretch, null) : null;
        const off = side === 'left' ? z + d / 2 : x + w / 2;
        return hole ? [{ side: sideSeen(stretch, id), from: hole.from - off + FRAME, to: hole.to - off - FRAME }] : [];
    });
}

/** Is there a wall along a room's right? Only a neighbor there has one. */
export function walledRight(home: HomePlan, id: number): boolean {
    return stretchesOf(home, id).some(stretch => sideSeen(stretch, id) === 'right');
}

/** The heights from one to another, by bits. */
export function levelsOf(low: number, high: number): number {
    return LEVELS.reduce((bits, top, i) => (high > (i ? LEVELS[i - 1] : Number.NEGATIVE_INFINITY) && low < top ? bits | (1 << i) : bits), 0) & ~1;
}

/** What is moved as one: a piece with all that is on it. */
interface Group extends Ensemble {
    readonly area: number;
    /** The cells a body cannot be over for it. */
    readonly low: readonly number[];
    /** The same, but for what it only just reaches into: a gap that may be one is not to be filled up either. */
    readonly core: readonly number[];
    /** The cells nothing else can be in, and at which levels. */
    readonly body: readonly (readonly [cell: number, levels: number])[];
}

type Reading = 'low' | 'core';

/** Turned about its middle, degrees, and then moved. */
interface Move {
    readonly dx: number;
    readonly dz: number;
    readonly turn: number;
}

/** A place to try: from `base`, so many whole cells on. */
interface Place {
    readonly base: Move;
    readonly cols: number;
    readonly rows: number;
    readonly far: number;
}

export function clearWays({ room, pieces, ways, openings, walled, shapeOf }: ShopRoom): ClearedRoom {
    const grid = new Grid(room, ways);
    const groupOf = (at: Ensemble): Group => grid.group(at, shapeOf);
    const groups = ensembles(pieces).map(groupOf);
    const still = new Set(groups);
    const up = new Set<Group>();
    const takeUp = (group: Group): void => {
        if (!still.delete(group)) return;
        up.add(group);
        for (const other of [...still]) if (isAt(other, group)) takeUp(other);
    };
    /** Nothing is put on these: before the doorways, and the lanes from one to the next. */
    const kept = grid.before(ways);
    for (const group of groups) if (group.low.some(cell => kept[cell])) takeUp(group);

    const [first, ...others] = ways.map(way => grid.within(way));
    if (first === undefined) return { pieces, moved: [], left: [] };
    const lanes = new Set([first]);
    const lead = (to: ReadonlySet<number>, most = Number.POSITIVE_INFINITY, among: Iterable<Group> = still, keep = kept): void => {
        const { lane, across } = grid.lane(lanes, to, among);
        if (across.reduce((sum, group) => sum + group.area, 0) > most) return;
        across.forEach(takeUp);
        for (const cell of lane) {
            lanes.add(cell);
            grid.around(cell, ROUND_LANE, near => { keep[near] = 1; });
        }
    };
    for (const other of others) lead(new Set([other]));
    // Then to the floor the doorways do not lead to: the largest part of it is the room itself.
    const seen = new Set<number>();
    for (;;) {
        const parts = grid.parts(still).filter(part => part.length * CELL ** 2 >= PART.least);
        const next = parts.find(part => !part.includes(first) && !seen.has(part[0]));
        if (!next) break;
        seen.add(next[0]);
        lead(new Set(next), next === parts[0] ? undefined : PART.moves);
    }
    // A room so full that the floor ends at its door: into the middle of it.
    if (area(grid.reached(first, still)) < ROOM_LEFT) lead(new Set([grid.middle()]));
    if (!up.size) return { pieces, moved: [], left: [] };

    const stands = new Map<Group, Group>([...still].map(group => [group, group]));
    const taken = new Uint8Array(grid.size);
    const fill = ({ body }: Group): void => { for (const [cell, levels] of body) taken[cell] |= levels; };
    still.forEach(fill);
    const fits = ({ root, rest, low, body }: Group, { cols, rows }: Pick<Place, 'cols' | 'rows'>, tight: boolean): boolean => {
        const { min: from, max: to } = boxOf(root);
        const [dx, dz] = [cols * CELL, rows * CELL];
        if (from.x + dx < room.minX - EDGE || to.x + dx > room.maxX + EDGE || from.z + dz < room.minZ - EDGE || to.z + dz > room.maxZ + EDGE) return false;
        for (const cell of low) {
            const at = grid.moved(cell, cols, rows);
            if (at >= 0 && (kept[at] || (!tight && middle[at]))) return false;
        }
        for (const [cell, levels] of body) {
            const at = grid.moved(cell, cols, rows);
            if (at >= 0 && taken[at] & levels) return false;
        }
        return !openings.some(opening => [root, ...rest].some(piece => covers({ ...piece, x: piece.x + dx, z: piece.z + dz }, opening)));
    };
    const moved: string[] = [];
    const left: string[] = [];
    /** The floor there is with none of them back, those that are, and how much of it they shut off besides where they stand. */
    const bare = grid.reached(first, still);
    const open = grid.reached(first, still, 'core');
    const back: Group[] = [];
    let shut = 0;
    const mats = [...still].filter(({ root }) => isMat(root));
    /** Find a group a place, and those at it one beside it as they were. */
    const place = (some: readonly Group[], tight = false): boolean => {
        const [{ root }] = some;
        const based = new Map<Move, readonly Group[]>();
        const roomy = area(grid.reached(first, stands.values())) >= ROOM_LEFT;
        let spare: { readonly there: readonly Group[]; readonly move: Move; readonly lost: number } | null = null;
        let looked = 0;
        for (const { base, cols, rows, far } of placesOf(root, room, walled)) {
            if (far > SMALL.far && root.size[0] * root.size[2] < SMALL.area) break;
            let its = based.get(base);
            if (!its) based.set(base, its = some.map(group => groupOf(shifted(group, root, base))));
            if (!its.every(group => fits(group, { cols, rows }, tight))) continue;
            const move = { turn: base.turn, dx: base.dx + cols * CELL, dz: base.dz + rows * CELL };
            const there = some.map(group => groupOf(shifted(group, root, move)));
            // Not where it shuts off some of the floor: more than it stands on itself.
            const all = [...stands.values(), ...there];
            const now = grid.reached(first, all);
            const lost = roomy && area(now) < ROOM_LEFT
                ? Number.POSITIVE_INFINITY
                : Math.max(grid.lost(bare, now, [...back, ...there]), grid.lost(open, grid.reached(first, all, 'core'), [...back, ...there], 'core'));
            if (!spare || lost < spare.lost) spare = { there, move, lost };
            if (lost <= shut + SHUT || ++looked > LOOKS) break;
        }
        if (!spare || spare.lost > (!roomy ? shut + SHUT : Math.max(shut + SHUT, tight ? area(bare) * LARGE_SHUT : MOST_SHUT))) return false;
        const { there, move } = spare;
        back.push(...there);
        shut = spare.lost;
        there.forEach((group, i) => {
            fill(group);
            stands.set(some[i], group);
            if (move.dx || move.dz || move.turn) moved.push(group.root.id);
        });
        // The rug under it as well, as far as the room goes.
        for (const mat of mats) {
            if (move.turn || !isOver(root, mat.root)) continue;
            const { min: from, max: to } = boxOf(mat.root);
            stands.set(mat, groupOf(shifted(mat, mat.root, {
                turn: 0,
                dx: clamp(move.dx, Math.min(0, room.minX - from.x), Math.max(0, room.maxX - to.x)),
                dz: clamp(move.dz, Math.min(0, room.minZ - from.z), Math.max(0, room.maxZ - to.z)),
            })));
        }
        return true;
    };
    // Nothing is put across the way into the middle of the room, unless there is no place for a large one but there.
    const middle = new Uint8Array(grid.size);
    const leadIn = (): void => lead(new Set([grid.heart(grid.reached(first, stands.values()))]), 0, stands.values(), middle);
    leadIn();
    // The largest first: the small ones go round them.
    for (const group of [...up].sort((a, b) => b.area - a.area || (a.root.id < b.root.id ? -1 : 1))) {
        if (stands.has(group)) continue;
        const its = [...up].filter(other => !stands.has(other) && isAt(other, group));
        if ((its.length && place([group, ...its])) || place([group])) continue;
        if (group.area >= LARGE && place([group], true)) leadIn();
        else left.push(group.root.id);
    }
    return { pieces: groups.flatMap(group => { const at = stands.get(group); return at ? [at.root, ...at.rest] : []; }), moved, left };
}

/** How much floor that is, square meters. */
function area(floor: Uint8Array): number {
    return floor.reduce((sum, on) => sum + on, 0) * CELL ** 2;
}

function clamp(value: number, low: number, high: number): number {
    return Math.min(high, Math.max(low, value));
}

function isMat({ mount, size }: ArrangedPiece): boolean {
    return mount === 'stand' && size[1] < FLAT;
}

/** Is the middle of a rug under a piece? */
function isOver(piece: ArrangedPiece, { x, z }: ArrangedPiece): boolean {
    const { min, max } = boxOf(piece);
    return x > min.x && x < max.x && z > min.z && z < max.z;
}

/** Does a smaller one belong at a larger: a chair at its table, or one that is partly in it? */
function isAt(other: Group, group: Group): boolean {
    if (other === group || other.area >= group.area || isMat(other.root) || other.root.mount !== 'stand') return false;
    if (SEAT.test(pieceKind(other.root.name)) && TABLE.test(pieceKind(group.root.name))) {
        const [a, b] = [boxOf(other.root), boxOf(group.root)];
        return Math.max(a.min.x - b.max.x, b.min.x - a.max.x, a.min.z - b.max.z, b.min.z - a.max.z) < AT_TABLE;
    }
    const its = new Map(group.body);
    return other.body.some(([cell, levels]) => (its.get(cell) ?? 0) & levels);
}

/** A group moved, and turned about a piece's middle; its sizes are then as it stands. */
function shifted({ root, rest }: Ensemble, about: ArrangedPiece, { dx, dz, turn }: Move): Ensemble {
    const [cos, sin] = turn === 90 ? [0, 1] : turn === -90 ? [0, -1] : turn === 180 ? [-1, 0] : [1, 0];
    const to = (piece: ArrangedPiece): ArrangedPiece => {
        const [x, z] = [piece.x - about.x, piece.z - about.z];
        const [w, h, d] = piece.size;
        return { ...piece, x: about.x + x * cos + z * sin + dx, z: about.z - x * sin + z * cos + dz, turn: piece.turn + turn, size: sin ? [d, h, w] : piece.size };
    };
    return { root: to(root), rest: rest.map(to) };
}

/** From which side a piece's back is to, by where the wall behind it looks. */
const BACK_TO: Readonly<Record<number, HomeSide>> = { 0: 'back', 90: 'left', 180: 'front', 270: 'right' };

/** Where a piece may go, the nearest first: along the wall it is at and at the others, or anywhere near where it stands free. */
function placesOf(root: ArrangedPiece, room: FloorRect, walled: boolean): readonly Place[] {
    const side = BACK_TO[root.faces];
    const { min, max } = boxOf(root);
    const gap = side === 'left' ? min.x - room.minX : side === 'back' ? min.z - room.minZ : side === 'right' ? room.maxX - max.x : room.maxZ - max.z;
    if (root.mount !== 'wall' && gap > AT_WALL) return ANYWHERE;
    const level = side === 'left' || side === 'right';
    const places: Place[] = STEPS.map(step => ({ base: STAY, cols: level ? 0 : step, rows: level ? step : 0, far: Math.abs(step) * CELL }));
    // With its back to another wall. None along the front: nothing but its back would be seen there.
    for (const to of ['left', 'back', 'right'] as const) {
        if (to === side || side === 'front' || side === 'right' || (to === 'right' && !walled)) continue;
        const turn = side === 'back' ? (to === 'left' ? 90 : -90) : to === 'back' ? -90 : 180;
        const [w, , d] = root.size;
        const [wide, deep] = turn === 180 ? [w, d] : [d, w];
        const off = Math.max(0, gap);
        const x = to === 'left' ? room.minX + off + wide / 2 : to === 'right' ? room.maxX - off - wide / 2 : room.minX + wide / 2;
        const z = to === 'back' ? room.minZ + off + deep / 2 : room.minZ + deep / 2;
        const base = { dx: x - root.x, dz: z - root.z, turn };
        const count = Math.floor((to === 'back' ? room.maxX - room.minX - wide : room.maxZ - room.minZ - deep) / CELL + EPS);
        for (let i = 0; i <= count; i++) {
            const [cols, rows] = to === 'back' ? [i, 0] : [0, i];
            places.push({ base, cols, rows, far: Math.hypot(base.dx + cols * CELL, base.dz + rows * CELL) });
        }
    }
    return places.sort(nearer);
}

function nearer(a: Place, b: Place): number {
    return a.far - b.far || Math.abs(a.base.turn) - Math.abs(b.base.turn) || a.rows - b.rows || a.cols - b.cols;
}

/** The cells no further than this from one, as the walker's floor counts it. */
function round(radius: number): readonly (readonly [number, number])[] {
    const reach = Math.ceil(radius / CELL);
    const steps = Array.from({ length: 2 * reach + 1 }, (_, i) => i - reach);
    return steps.flatMap(rows => steps.map(cols => [cols, rows] as const)).filter(([cols, rows]) => Math.hypot(cols, rows) * CELL <= radius);
}
const ROUND_BODY = round(BODY);
const ROUND_LANE = round(LANE);

const STAY: Move = { dx: 0, dz: 0, turn: 0 };
const STEPS = Array.from({ length: 101 }, (_, i) => i - 50);
const ANYWHERE: readonly Place[] = STEPS.flatMap(cols => STEPS.map(rows => ({ base: STAY, cols, rows, far: Math.hypot(cols, rows) * CELL }))).filter(({ far }) => far <= FAR).sort(nearer);

/** A room in the walker's own cells (`PackRoomFloor`), with the walls round it as far as a doorway goes through. */
class Grid {
    readonly size: number;
    private readonly cols: number;
    private readonly rows: number;
    private readonly minX: number;
    private readonly minZ: number;
    private readonly next: readonly (readonly number[])[];
    /** Where the walls keep a body from. */
    private readonly walls: Uint8Array;
    /** Where each group keeps one from. */
    private readonly off = { low: new Map<Group, readonly number[]>(), core: new Map<Group, readonly number[]>() };

    constructor(private readonly room: FloorRect, ways: readonly WayIn[]) {
        this.minX = room.minX - PAD * CELL;
        this.minZ = room.minZ - PAD * CELL;
        this.cols = Math.round((room.maxX - room.minX) / CELL) + 2 * PAD;
        this.rows = Math.round((room.maxZ - room.minZ) / CELL) + 2 * PAD;
        this.size = this.cols * this.rows;
        this.next = Array.from({ length: this.size }, (_, cell) => [this.moved(cell, 0, -1), this.moved(cell, -1, 0), this.moved(cell, 1, 0), this.moved(cell, 0, 1)].filter(at => at >= 0));
        const solid: number[] = [];
        for (let i = 0; i < this.size; i++) if (!this.inside(i) && !ways.some(way => this.through(way, i))) solid.push(i);
        this.walls = new Uint8Array(this.size);
        for (const cell of this.spread(solid)) this.walls[cell] = 1;
    }

    group({ root, rest }: Ensemble, shapeOf: ShopRoom['shapeOf']): Group {
        const low = new Set<number>();
        const core = new Set<number>();
        const body = new Map<number, number>();
        for (const piece of [root, ...rest]) {
            const { min, max } = boxOf(piece);
            const levels = levelsOf(min.y, max.y);
            if (!levels) continue;
            const steppedOver = Math.max(...piece.size) < STEPPED_OVER;
            const add = (cell: number, at: number): void => { body.set(cell, (body.get(cell) ?? 0) | at); };
            const shape = shapeOf(piece);
            if (!shape) {
                if (levels & LOW && !steppedOver) {
                    this.over(min.x - GRAZE, max.x + GRAZE, min.z - GRAZE, max.z + GRAZE, cell => low.add(cell));
                    this.over(min.x + TOUCH, max.x - TOUCH, min.z + TOUCH, max.z - TOUCH, cell => core.add(cell));
                }
                this.over(min.x + TOUCH, max.x - TOUCH, min.z + TOUCH, max.z - TOUCH, cell => add(cell, levels));
                continue;
            }
            const turn = (((piece.turn % 360) + 360) % 360) / 90;
            shape.levels.forEach((at, i) => {
                if (!at) return;
                let [x, z] = [((i % shape.cols) + 0.5 - shape.cols / 2) * SHAPE_CELL, (Math.floor(i / shape.cols) + 0.5 - shape.rows / 2) * SHAPE_CELL];
                for (let n = 0; n < turn; n++) [x, z] = [z, -x];
                [x, z] = [x + piece.x, z + piece.z];
                const half = SHAPE_CELL / 2 + GRAZE;
                if (at & LOW) this.over(x - half, x + half, z - half, z + half, cell => low.add(cell));
                this.over(x, x, z, z, cell => {
                    add(cell, at);
                    if (at & LOW) core.add(cell);
                });
            });
        }
        return { root, rest, area: root.size[0] * root.size[2], low: [...low], core: [...core], body: [...body] };
    }

    /** The middle of a doorway, in the wall. */
    within({ side, from, to }: WayIn): number {
        const { minX, maxX, minZ, maxZ } = this.room;
        const [along, deep] = [(from + to) / 2, 2 * CELL];
        return this.at(side === 'left' ? { x: minX - deep, z: along } : side === 'right' ? { x: maxX + deep, z: along } : side === 'back' ? { x: along, z: minZ - deep } : { x: along, z: maxZ + deep });
    }

    /** The floor before the doorways. */
    before(ways: readonly WayIn[]): Uint8Array {
        const { minX, maxX, minZ, maxZ } = this.room;
        const out = new Uint8Array(this.size);
        for (const { side, from, to } of ways) {
            const [middle, half] = [(from + to) / 2, Math.min(BEFORE.wide, to - from) / 2];
            const [a, b] = [middle - half, middle + half];
            const keep = (cell: number): void => { out[cell] = 1; };
            if (side === 'left' || side === 'right') this.over(side === 'left' ? minX : maxX - BEFORE.deep, side === 'left' ? minX + BEFORE.deep : maxX, a, b, keep);
            else this.over(a, b, side === 'back' ? minZ : maxZ - BEFORE.deep, side === 'back' ? minZ + BEFORE.deep : maxZ, keep);
        }
        return out;
    }

    around(cell: number, round: readonly (readonly [cols: number, rows: number])[], visit: (cell: number) => void): void {
        for (const [cols, rows] of round) {
            const at = this.moved(cell, cols, rows);
            if (at >= 0) visit(at);
        }
    }

    /** A cell so many on, or -1 past the edge. */
    moved(cell: number, cols: number, rows: number): number {
        const [col, row] = [(cell % this.cols) + cols, Math.floor(cell / this.cols) + rows];
        return col < 0 || row < 0 || col >= this.cols || row >= this.rows ? -1 : row * this.cols + col;
    }

    /** The floor that is walked to from a cell. */
    reached(from: number, groups: Iterable<Group>, by?: Reading): Uint8Array {
        const shut = this.shut(groups, by);
        const out = new Uint8Array(this.size);
        const queue = [from];
        out[from] = 1;
        for (let head = 0; head < queue.length; head++) {
            for (const next of this.beside(queue[head])) {
                if (shut[next] || out[next]) continue;
                out[next] = 1;
                queue.push(next);
            }
        }
        return out;
    }

    /** The room's own middle. */
    middle(): number {
        const { minX, maxX, minZ, maxZ } = this.room;
        return this.at({ x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 });
    }

    /** Where of some floor there is the most room all round. */
    heart(floor: Uint8Array): number {
        const deep = new Uint16Array(this.size);
        const queue: number[] = [];
        floor.forEach((on, cell) => { if (!on) queue.push(cell); });
        let last = 0;
        for (let head = 0; head < queue.length; head++) {
            last = queue[head];
            for (const next of this.beside(last)) {
                if (!floor[next] || deep[next]) continue;
                deep[next] = deep[last] + 1;
                queue.push(next);
            }
        }
        return last;
    }

    /** How much of the floor is no longer walked to, but for where the groups themselves stand, square meters. */
    lost(was: Uint8Array, now: Uint8Array, groups: readonly Group[], by?: Reading): number {
        const own = new Set(groups.flatMap(group => this.offOf(group, by)));
        return was.reduce((sum, on, cell) => (on && !now[cell] && !own.has(cell) ? sum + 1 : sum), 0) * CELL ** 2;
    }

    private shut(groups: Iterable<Group>, by?: Reading): Uint8Array {
        const shut = this.walls.slice();
        for (const group of groups) for (const cell of this.offOf(group, by)) shut[cell] = 1;
        return shut;
    }

    /** The parts of the floor a body can walk about, the largest first. */
    parts(groups: Iterable<Group>): number[][] {
        const shut = this.shut(groups);
        const out: number[][] = [];
        for (let i = 0; i < this.size; i++) {
            if (shut[i]) continue;
            shut[i] = 1;
            const part = [i];
            for (let head = 0; head < part.length; head++) {
                for (const next of this.beside(part[head])) {
                    if (shut[next]) continue;
                    shut[next] = 1;
                    part.push(next);
                }
            }
            out.push(part);
        }
        return out.sort((a, b) => b.length - a.length);
    }

    /** The way with the least to move from where the lanes are to somewhere else, and what is in it. */
    lane(from: Iterable<number>, to: ReadonlySet<number>, groups: Iterable<Group>): { readonly lane: readonly number[]; readonly across: readonly Group[] } {
        const cost = new Uint32Array(this.size).fill(1);
        const all = [...groups];
        for (const group of all) {
            // As far round as moving a chair saves some meters, and a bed is gone round if it can be.
            const more = 2 + Math.round(14 * group.area);
            for (const cell of this.offOf(group)) cost[cell] += more;
        }
        const far = new Uint32Array(this.size).fill(0xffffffff);
        const came = new Int32Array(this.size).fill(-1);
        const queue: number[][] = [[...from]];
        for (const cell of queue[0]) far[cell] = 0;
        let end = -1;
        for (let at = 0; at < queue.length && end < 0; at++) {
            for (const cell of queue[at] ?? []) {
                if (far[cell] !== at) continue;
                if (to.has(cell)) {
                    end = cell;
                    break;
                }
                for (const next of this.beside(cell)) {
                    const total = at + cost[next];
                    if (this.walls[next] || total >= far[next]) continue;
                    far[next] = total;
                    came[next] = cell;
                    (queue[total] ??= []).push(next);
                }
            }
        }
        const lane: number[] = [];
        for (let cell = end; cell >= 0; cell = came[cell]) lane.push(cell);
        const on = new Set(lane);
        return { lane, across: all.filter(group => this.offOf(group).some(cell => on.has(cell))) };
    }

    private offOf(group: Group, by: Reading = 'low'): readonly number[] {
        let off = this.off[by].get(group);
        if (!off) this.off[by].set(group, off = this.spread(group[by]));
        return off;
    }

    /** Everywhere a body is over some cells. */
    private spread(cells: readonly number[]): readonly number[] {
        const seen = new Uint8Array(this.size);
        const out: number[] = [];
        for (const cell of cells) {
            this.around(cell, ROUND_BODY, near => {
                if (!seen[near]) out.push(near);
                seen[near] = 1;
            });
        }
        return out;
    }

    /** The four beside a cell: a way that has them needs no corner cut. */
    private beside(cell: number): readonly number[] {
        return this.next[cell];
    }

    /** Every cell a stretch of floor is over any of. */
    private over(fromX: number, toX: number, fromZ: number, toZ: number, visit: (cell: number) => void): void {
        const cell = (value: number, start: number): number => Math.floor((value - start) / CELL + EPS);
        const last = (value: number, start: number): number => Math.max(cell(value, start), Math.ceil((value - start) / CELL - EPS) - 1);
        const [c0, c1] = [Math.max(0, cell(fromX, this.minX)), Math.min(this.cols - 1, toX > fromX ? last(toX, this.minX) : cell(toX, this.minX))];
        const [r0, r1] = [Math.max(0, cell(fromZ, this.minZ)), Math.min(this.rows - 1, toZ > fromZ ? last(toZ, this.minZ) : cell(toZ, this.minZ))];
        for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) visit(r * this.cols + c);
    }

    private point(cell: number): FloorPoint {
        return { x: this.minX + ((cell % this.cols) + 0.5) * CELL, z: this.minZ + (Math.floor(cell / this.cols) + 0.5) * CELL };
    }

    private at({ x, z }: FloorPoint): number {
        return Math.floor((z - this.minZ) / CELL) * this.cols + Math.floor((x - this.minX) / CELL);
    }

    private inside(cell: number): boolean {
        const { x, z } = this.point(cell);
        const { minX, maxX, minZ, maxZ } = this.room;
        // A wall's own face is read as in the cell before it.
        return x > minX + CELL && x < maxX - CELL && z > minZ + CELL && z < maxZ - CELL;
    }

    /** Is a cell of the wall in a doorway, and not at its posts? */
    private through({ side, from, to }: WayIn, cell: number): boolean {
        const { x, z } = this.point(cell);
        const { minX, maxX, minZ, maxZ } = this.room;
        const along = side === 'left' || side === 'right' ? z : x;
        if (along - CELL / 2 < from + EDGE || along + CELL / 2 > to - EDGE) return false;
        return side === 'left' ? x < minX + CELL : side === 'right' ? x > maxX - CELL : side === 'back' ? z < minZ + CELL : z > maxZ - CELL;
    }
}
