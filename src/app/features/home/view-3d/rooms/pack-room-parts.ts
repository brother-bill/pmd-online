import type { FloorPoint, MeshBox } from './pack-room';
import { pieceKind } from './pack-room-decor';

/**
 * What can be used in the furniture pack's rooms, read from its files: the
 * pack has no animations, but every door, drawer, lid, knob and tap is a part
 * of its own, square to the room, with its origin on its hinge or its face.
 * Free of three.js.
 */

export type PartKind = 'drawer' | 'door' | 'lid' | 'knob' | 'handle';
export type SeatKind = 'sit' | 'lie';
type Axis = 'x' | 'y' | 'z';

/** How a part moves from shut to open, about or along its origin. */
export interface PartMotion {
    readonly kind: 'slide' | 'turn';
    readonly axis: Axis;
    /** Meters, or radians. */
    readonly amount: number;
    /** It falls shut again by itself: a pot's loose lid. */
    readonly back?: boolean;
}

/** A name's own number, and the copy mark three.js or Blender put after it. */
const NUMBER = '(_?\\d+)*$';
const KINDS: readonly (readonly [PartKind, RegExp])[] = [
    ['drawer', new RegExp(`_Drawer${NUMBER}`, 'i')],
    ['door', new RegExp(`_Door${NUMBER}`, 'i')],
    ['lid', new RegExp(`(_Lid|(Basket|Teapot|Pot)(_\\d+)?_Cap)${NUMBER}`, 'i')],
    ['knob', new RegExp(`_Knob${NUMBER}`, 'i')],
    ['handle', new RegExp(`(Faucet|Flush).*_Handle${NUMBER}`, 'i')],
];
const DOOR_OPEN = 1.75;
const LID_OPEN = 1.6;
const LID_LIFT = 0.16;
/** How much of its depth a drawer comes out by, and the most. */
const DRAWER_OUT = { share: 0.6, most: 0.45 } as const;

/** What a part is, or null for one that does not move. A window stays shut: there is nothing outside it. */
export function partKind(name: string): PartKind | null {
    if (/wi[nm]dow|sash|divider/i.test(name)) return null;
    return KINDS.find(([, pattern]) => pattern.test(name))?.[0] ?? null;
}

export function isLightSwitch(name: string): boolean {
    return /Light_Switch/i.test(name);
}

/** Is a piece for sitting on or for lying in? */
export function seatKind(name: string): SeatKind | null {
    if (/pillow|drawer|bedside|brush|paper|sheet/i.test(name)) return null;
    if (/(^|_)(Bed|Bunk_Bed|Pet_Bed|Outdoor_Lounger_Chair)(_\d+)*$/i.test(name)) return 'lie';
    return /sofa|couch|chair|beanbag|ottoman|stool|(^|[_-])bench([_-]|$)|(^|_)toilet(_\d+)*$/i.test(name) ? 'sit' : null;
}

/** Can a night be slept on it: any bed, and a couch, but no chair. */
export function sleepsOn(name: string): boolean {
    const seat = seatKind(name);
    return seat === 'lie' || (seat === 'sit' && /(^| )(sofa|couch)$/.test(pieceKind(name)));
}

const middle = (box: MeshBox, axis: Axis): number => (box.min[axis] + box.max[axis]) / 2;
const extent = (box: MeshBox, axis: Axis): number => box.max[axis] - box.min[axis];
/** 0 where the origin lies on one end of the box along an axis, 0.5 where it lies in the middle. */
function centered(box: MeshBox, pivot: MeshBox['min'], axis: Axis): number {
    return Math.min(Math.abs(box.min[axis] - pivot[axis]), Math.abs(box.max[axis] - pivot[axis])) / Math.max(1e-6, extent(box, axis));
}

/**
 * How a part opens, from its box and its origin and the box of what it is part
 * of. A piece that is no part of another (`of` null) is no drawer, whatever
 * its name: a chest of them; and a door only where its origin is its hinge.
 */
export function partMotion(kind: PartKind, box: MeshBox, pivot: MeshBox['min'], of: MeshBox | null): PartMotion | null {
    if (!of && (kind === 'drawer' || (kind === 'door' && Math.min(centered(box, pivot, 'x'), centered(box, pivot, 'z')) > 0.25))) return null;
    const whole = of ?? box;
    const side = (axis: Axis): 1 | -1 => (middle(box, axis) >= pivot[axis] ? 1 : -1);
    if (kind === 'drawer') {
        const axis: Axis = centered(box, pivot, 'x') < centered(box, pivot, 'z') ? 'x' : 'z';
        // Out through the side its front stands proud of, or comes nearest to.
        const out = box.max[axis] - whole.max[axis] >= whole.min[axis] - box.min[axis] ? 1 : -1;
        return { kind: 'slide', axis, amount: out * Math.min(DRAWER_OUT.most, extent(box, axis) * DRAWER_OUT.share) };
    }
    if (kind === 'knob' || kind === 'handle') {
        const [axis] = (['x', 'y', 'z'] as const).slice().sort((a, b) => centered(box, pivot, a) - centered(box, pivot, b));
        return { kind: 'turn', axis, amount: kind === 'knob' ? Math.PI / 2 : Math.PI / 4 };
    }
    // A bottle's cap is too small to be worth a press.
    if (kind === 'lid' && Math.max(extent(box, 'x'), extent(box, 'y'), extent(box, 'z')) < 0.12) return null;
    const wide: Axis = extent(box, 'x') >= extent(box, 'z') ? 'x' : 'z';
    const thin: Axis = wide === 'x' ? 'z' : 'x';
    const flat = extent(box, 'y') < Math.max(extent(box, 'x'), extent(box, 'z')) * 0.5;
    if (kind === 'lid' && flat) {
        const hinge = (['x', 'z'] as const).find(axis => centered(box, pivot, axis) < 0.15);
        if (!hinge) return { kind: 'slide', axis: 'y', amount: LID_LIFT, back: true };
        // The edge across from the hinge comes up.
        return hinge === 'x' ? { kind: 'turn', axis: 'z', amount: side('x') * LID_OPEN } : { kind: 'turn', axis: 'x', amount: -side('z') * LID_OPEN };
    }
    const upright = kind === 'lid';
    // Away from what a door closes; a lid that stands open comes down over it.
    const out = (middle(box, thin) >= middle(whole, thin) ? 1 : -1) * (upright ? -1 : 1);
    if (upright || centered(box, pivot, wide) > 0.25) {
        // Hinged along its bottom, as an oven's.
        const amount = out * side('y') * (upright ? Math.PI / 2 : 1.45);
        return wide === 'x' ? { kind: 'turn', axis: 'x', amount } : { kind: 'turn', axis: 'z', amount: -amount };
    }
    return { kind: 'turn', axis: 'y', amount: (wide === 'x' ? -1 : 1) * side(wide) * out * DOOR_OPEN };
}

export interface SeatSpot extends FloorPoint {
    readonly y: number;
    /** Level, the way a body on it faces: away from its back. Zero where it has none. */
    readonly faceX: number;
    readonly faceZ: number;
}

/**
 * Where a body sits or lies on a piece: the piece's top, read as a grid of
 * heights, and the lowest wide level of it a seat's height up.
 */
export class SeatTop {
    static readonly CELL = 0.05;
    private readonly cols: number;
    private readonly rows: number;
    private readonly tops: Float32Array;

    constructor(private readonly box: MeshBox) {
        this.cols = Math.max(1, Math.ceil(extent(box, 'x') / SeatTop.CELL));
        this.rows = Math.max(1, Math.ceil(extent(box, 'z') / SeatTop.CELL));
        this.tops = new Float32Array(this.cols * this.rows);
    }

    /** One point of the piece's surface. Above `most` (a canopy, an upper bunk) is not a seat. */
    add(x: number, y: number, z: number, most: number): void {
        if (y > most) return;
        const col = Math.min(this.cols - 1, Math.max(0, Math.floor((x - this.box.min.x) / SeatTop.CELL)));
        const row = Math.min(this.rows - 1, Math.max(0, Math.floor((z - this.box.min.z) / SeatTop.CELL)));
        const i = row * this.cols + col;
        this.tops[i] = Math.max(this.tops[i], y);
    }

    /** The spot nearest to `at`, or the middle of the bed for a sleeper. */
    spot(kind: SeatKind, at: FloorPoint, bottom = 0.15): SeatSpot | null {
        const bins = new Map<number, number>();
        for (const y of this.tops) if (y >= bottom) bins.set(Math.floor(y / 0.06), (bins.get(Math.floor(y / 0.06)) ?? 0) + 1);
        const count = (bin: number): number => (bins.get(bin) ?? 0) + (bins.get(bin + 1) ?? 0);
        const most = Math.max(0, ...[...bins.keys()].map(count));
        // Wide arms and a back may cover more than the seat between them: the lowest wide level is the seat.
        const [level] = [...bins.keys()].filter(bin => count(bin) >= most * 0.35).sort((a, b) => a - b);
        if (level === undefined) return null;
        const y = (level + 1) * 0.06;
        const seat = (col: number, row: number): boolean =>
            col >= 0 && row >= 0 && col < this.cols && row < this.rows && Math.abs(this.tops[row * this.cols + col] - y) <= 0.09;
        for (const reach of [5, 3, 1, 0]) {
            const cells: FloorPoint[] = [];
            for (let row = 0; row < this.rows; row++) {
                for (let col = 0; col < this.cols; col++) {
                    if ([[0, 0], [reach, 0], [-reach, 0], [0, reach], [0, -reach]].every(([dc, dr]) => seat(col + dc, row + dr))) cells.push(this.point(col, row));
                }
            }
            if (!cells.length) continue;
            const goal = kind === 'sit' ? at : {
                x: cells.reduce((sum, cell) => sum + cell.x, 0) / cells.length,
                z: cells.reduce((sum, cell) => sum + cell.z, 0) / cells.length,
            };
            const far = (cell: FloorPoint): number => Math.hypot(cell.x - goal.x, cell.z - goal.z);
            const best = cells.reduce((a, b) => (far(b) < far(a) ? b : a));
            return { ...best, y, ...this.facing(best, y) };
        }
        return null;
    }

    private point(col: number, row: number): FloorPoint {
        return { x: this.box.min.x + (col + 0.5) * SeatTop.CELL, z: this.box.min.z + (row + 0.5) * SeatTop.CELL };
    }

    /** Away from whatever stands up behind the seat, both arms balancing out. */
    private facing(at: FloorPoint, y: number): { faceX: number; faceZ: number } {
        let faceX = 0;
        let faceZ = 0;
        for (let row = 0; row < this.rows; row++) {
            for (let col = 0; col < this.cols; col++) {
                const rise = this.tops[row * this.cols + col] - y;
                const point = this.point(col, row);
                const far = Math.hypot(point.x - at.x, point.z - at.z);
                if (rise < 0.15 || far > 0.9 || far < 1e-3) continue;
                faceX -= ((point.x - at.x) / far) * rise;
                faceZ -= ((point.z - at.z) / far) * rise;
            }
        }
        const length = Math.hypot(faceX, faceZ);
        return length < 0.5 ? { faceX: 0, faceZ: 0 } : { faceX: faceX / length, faceZ: faceZ / length };
    }
}
