import type { MeshBox } from './pack-room';

/** One bulb: where it hangs, its linear color and how strong it is. */
export interface RoomBulb {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly color: readonly [number, number, number];
    readonly power: number;
}

/** A window with the sky behind it: its pane, the wall it is in, and which way the sun or the moon is from inside. */
export interface RoomWindow {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    /** Which way the wall faces, and which way along it is in. */
    readonly axis: 'x' | 'z';
    readonly inward: 1 | -1;
    /** Half as wide and half as high as the pane. */
    readonly wide: number;
    readonly high: number;
    readonly toward: readonly [number, number, number];
}

/** How the light slants at an hour, for each meter into the room: down, and along the wall. Never so much that a wall as thick as the pack's swallows it. */
export interface SunSlant {
    readonly down: number;
    readonly along: number;
}

/** `RoomWindow.toward` for a wall that faces `axis`: every wall has the sun of its own, or a window would be dark. */
export function sunThrough(axis: 'x' | 'z', inward: 1 | -1, { down, along }: SunSlant): readonly [number, number, number] {
    const long = Math.hypot(1, down, along);
    const into = -inward / long;
    return axis === 'x' ? [into, down / long, along / long] : [along / long, down / long, into];
}

interface Reach {
    readonly bulb: RoomBulb;
    readonly cells: Uint32Array;
    readonly amounts: Float32Array;
}

/** A bulb lights nothing past this, meters. */
const REACH = 5.5;
/** Keeps the light right beside a bulb from running away: as if it were a ball this wide, squared. */
const BALL = 0.3;
/** How much light one solid cell on the way lets by: a shelf dims, a wall's thickness stops it. */
const THROUGH = 0.22;
/** What so little light reaches changes nothing by moving. */
const FAINT = 0.02;
/** How far a window's light fades out at its edges, and how far into the room its own wall and frame reach, meters. */
const SOFT = 0.12;
const FRAME = 0.3;
/** Where on a body its light is read, meters up. */
const BODY_AT = [0.3, 0.7, 1.1];
/** The ways out of a cell that `shade` looks, and how many cells far. */
const ROUND = [-1, 0, 1].flatMap(x => [-1, 0, 1].flatMap(y => [-1, 0, 1].map(z => [x, y, z] as const))).filter(way => way.some(Boolean));
const SHADE_STEPS = 5;

/**
 * The light a set's lamps give, worked out once into a grid over the rooms:
 * how much reaches each cell round what stands in the way, and from where.
 * The materials read it as a 3D texture, so twenty lamps cost what one does,
 * on every graphics setting. Free of three.js.
 */
export class RoomLightGrid {
    static readonly CELL = 0.15;
    readonly cols: number;
    readonly layers: number;
    readonly rows: number;
    readonly min: MeshBox['min'];
    /** Per cell: red, green, blue, unused. */
    readonly light: Float32Array;
    /** Per cell: which way the light comes from, shorter the more it comes from all round; the fourth is for whoever draws it. */
    readonly from: Float32Array;
    /** Per cell: how much of what is round it is open, 0 to 1: corners and the floor under a table are not. */
    readonly open: Float32Array;
    /** Per cell: how much of the sun gets there through a window, 0 to 1. */
    readonly sunny: Float32Array;
    private readonly solid: Uint8Array;
    private readonly reaches: Reach[] = [];
    /** The grid this one is a small change of, and the cells that changed. */
    private before: { readonly grid: RoomLightGrid; readonly changed: readonly number[] } | null = null;

    constructor(box: MeshBox) {
        const { CELL } = RoomLightGrid;
        this.min = box.min;
        this.cols = Math.ceil((box.max.x - box.min.x) / CELL);
        this.layers = Math.ceil((box.max.y - box.min.y) / CELL);
        this.rows = Math.ceil((box.max.z - box.min.z) / CELL);
        const cells = this.cols * this.layers * this.rows;
        this.light = new Float32Array(cells * 4);
        this.from = new Float32Array(cells * 4);
        this.sunny = new Float32Array(cells);
        this.solid = new Uint8Array(cells);
        this.open = new Float32Array(cells).fill(1);
    }

    /** Something stands here. */
    block(x: number, y: number, z: number): void {
        const i = this.index(x, y, z);
        if (i >= 0) this.solid[i] = 1;
    }

    /** Add a bulb, after everything that stands is in; answers its number for `mix`. */
    add(bulb: RoomBulb): number {
        const known = this.unchanged(bulb);
        if (known) {
            this.reaches.push(known);
            return this.reaches.length - 1;
        }
        const { CELL } = RoomLightGrid;
        const cells: number[] = [];
        const amounts: number[] = [];
        const span = (at: number, min: number, count: number): [number, number] =>
            [Math.max(0, Math.floor((at - REACH - min) / CELL)), Math.min(count - 1, Math.ceil((at + REACH - min) / CELL))];
        const [c0, c1] = span(bulb.x, this.min.x, this.cols);
        const [l0, l1] = span(bulb.y, this.min.y, this.layers);
        const [r0, r1] = span(bulb.z, this.min.z, this.rows);
        for (let row = r0; row <= r1; row++) {
            for (let layer = l0; layer <= l1; layer++) {
                for (let col = c0; col <= c1; col++) {
                    const x = this.min.x + (col + 0.5) * CELL;
                    const y = this.min.y + (layer + 0.5) * CELL;
                    const z = this.min.z + (row + 0.5) * CELL;
                    const far = Math.hypot(bulb.x - x, bulb.y - y, bulb.z - z);
                    if (far >= REACH) continue;
                    const fade = (1 - (far / REACH) ** 4) ** 2;
                    const amount = (bulb.power * fade * this.clear(x, y, z, bulb, far)) / (far * far + BALL);
                    if (amount < 1e-3) continue;
                    cells.push((row * this.layers + layer) * this.cols + col);
                    amounts.push(amount);
                }
            }
        }
        this.reaches.push({ bulb, cells: Uint32Array.from(cells), amounts: Float32Array.from(amounts) });
        return this.reaches.length - 1;
    }

    /**
     * Lay the sun or the moon through the windows, after everything that
     * stands is in, in place of what was laid before. Only for whoever walks through it (`sunAt`): what it falls on in
     * the room is drawn by `SunMap`, far finer than these cells.
     */
    addSun(windows: readonly RoomWindow[]): void {
        this.sunny.fill(0);
        for (const window of windows) this.sunThrough(window);
    }

    private sunThrough(window: RoomWindow): void {
        const { CELL } = RoomLightGrid;
        const { x, y, z, axis, inward, wide, high, toward } = window;
        const [tx, ty, tz] = toward;
        const [slant, plane, middle, sideways] = axis === 'x' ? [tx, x, z, tz] : [tz, z, x, tx];
        // No light goes further in than from the pane's top to the floor.
        const furthest = (y + high + SOFT) / ty;
        const deepest = plane + inward * furthest * Math.abs(slant);
        const aside = [middle - wide - SOFT, middle + wide + SOFT, middle - wide - SOFT - sideways * furthest, middle + wide + SOFT - sideways * furthest];
        const span = (values: readonly number[], min: number, count: number): [number, number] =>
            [Math.max(0, Math.floor((Math.min(...values) - min) / CELL)), Math.min(count - 1, Math.ceil((Math.max(...values) - min) / CELL))];
        const [c0, c1] = span(axis === 'x' ? [plane, deepest] : aside, this.min.x, this.cols);
        const [r0, r1] = span(axis === 'x' ? aside : [plane, deepest], this.min.z, this.rows);
        for (let row = r0; row <= r1; row++) {
            for (let layer = 0; layer < this.layers; layer++) {
                for (let col = c0; col <= c1; col++) {
                    const ax = this.min.x + (col + 0.5) * CELL;
                    const ay = this.min.y + (layer + 0.5) * CELL;
                    const az = this.min.z + (row + 0.5) * CELL;
                    const t = (((axis === 'x' ? ax : az) - plane) * inward) / Math.abs(slant);
                    if (t <= 0) continue;
                    const over = Math.max(Math.abs((axis === 'x' ? az : ax) + sideways * t - middle) - wide, Math.abs(ay + ty * t - y) - high);
                    if (over >= SOFT / 2) continue;
                    // Up to the wall the pane is in, which would stop it.
                    const most = Math.max(0, t - FRAME / Math.abs(slant));
                    const amount = Math.min(1, 0.5 - over / SOFT) * this.clear(ax, ay, az, { x: ax + tx * most, y: ay + ty * most, z: az + tz * most }, most);
                    const i = (row * this.layers + layer) * this.cols + col;
                    this.sunny[i] = Math.max(this.sunny[i], amount);
                }
            }
        }
    }

    /** How much of the sun a body at a point stands in, 0 to 1. */
    sunAt(x: number, y: number, z: number): number {
        const i = this.index(x, y, z);
        return i < 0 ? 0 : this.sunny[i];
    }

    /** How much of a window has nothing right behind it, 0 to 1: a curtain drawn over it leaves little. */
    openShare({ x, y, z, axis, wide, high, toward: [tx, ty, tz] }: RoomWindow): number {
        const at = [-0.75, -0.25, 0.25, 0.75];
        const slant = Math.abs(axis === 'x' ? tx : tz);
        let sum = 0;
        for (const u of at) {
            for (const v of at) {
                const from = { x: x + (axis === 'x' ? 0 : u * wide) - (tx * FRAME) / slant, y: y + v * high - (ty * FRAME) / slant, z: z + (axis === 'x' ? u * wide : 0) - (tz * FRAME) / slant };
                sum += this.clear(from.x - tx * 0.7, from.y - ty * 0.7, from.z - tz * 0.7, from, 0.7);
            }
        }
        return sum / at.length ** 2;
    }

    /** The lamps' light and the sun's share on a body, from its knees to its head, smooth from cell to cell: into `out`. */
    onBody(x: number, y: number, z: number, out: [number, number, number, number]): [number, number, number, number] {
        const { CELL } = RoomLightGrid;
        out.fill(0);
        const [cx, cz] = [(x - this.min.x) / CELL - 0.5, (z - this.min.z) / CELL - 0.5];
        const [col, row] = [Math.floor(cx), Math.floor(cz)];
        for (const [dc, dr] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
            const share = (dc ? cx - col : 1 - cx + col) * (dr ? cz - row : 1 - cz + row) / BODY_AT.length;
            for (const high of BODY_AT) {
                const i = this.index(this.min.x + (col + dc + 0.5) * CELL, y + high, this.min.z + (row + dr + 0.5) * CELL);
                if (i < 0) continue;
                for (let c = 0; c < 3; c++) out[c] += this.light[i * 4 + c] * share;
                out[3] += this.sunny[i] * share;
            }
        }
        return out;
    }

    /**
     * Work out `open`, after everything that stands is in. Below the floor
     * counts as solid. Given the grid of the same rooms before a small
     * change, only what the change touches is worked out, here and in `add`.
     */
    shade(before?: RoomLightGrid): void {
        const { cols, layers, rows, solid, open } = this;
        const near = before ? this.changeFrom(before) : null;
        const ground = Math.round(-this.min.y / RoomLightGrid.CELL);
        for (let row = 0, i = 0; row < rows; row++) {
            for (let layer = 0; layer < layers; layer++) {
                for (let col = 0; col < cols; col++, i++) {
                    if (near && !near[i]) {
                        open[i] = before!.open[i];
                        continue;
                    }
                    let shut = 0;
                    for (const [dc, dl, dr] of ROUND) {
                        for (let step = 1; step <= SHADE_STEPS; step++) {
                            const [c, l, r] = [col + dc * step, layer + dl * step, row + dr * step];
                            if (l >= ground && (c < 0 || r < 0 || l >= layers || c >= cols || r >= rows)) break;
                            if (l >= ground && !solid[(r * layers + l) * cols + c]) continue;
                            shut += 1 - (step - 1) / SHADE_STEPS;
                            break;
                        }
                    }
                    open[i] = 1 - shut / ROUND.length;
                }
            }
        }
    }

    /** The cells whose openness a change can reach, or null when the two are not the same rooms. */
    private changeFrom(before: RoomLightGrid): Uint8Array | null {
        const { cols, layers, rows, solid } = this;
        if (before.cols !== cols || before.layers !== layers || before.rows !== rows) return null;
        const changed: number[] = [];
        const near = new Uint8Array(solid.length);
        for (let i = 0; i < solid.length; i++) {
            if (solid[i] === before.solid[i]) continue;
            changed.push(i);
            const [col, layer, row] = [i % cols, Math.floor(i / cols) % layers, Math.floor(i / (cols * layers))];
            for (const [dc, dl, dr] of ROUND) {
                for (let step = 0; step <= SHADE_STEPS; step++) {
                    const [c, l, r] = [col + dc * step, layer + dl * step, row + dr * step];
                    if (c >= 0 && l >= 0 && r >= 0 && c < cols && l < layers && r < rows) near[(r * layers + l) * cols + c] = 1;
                }
            }
        }
        this.before = { grid: before, changed };
        return near;
    }

    /** The same bulb's reach from before, if nothing it can see has changed. */
    private unchanged(bulb: RoomBulb): Reach | null {
        if (!this.before) return null;
        const { grid, changed } = this.before;
        const same = (a: number, b: number): boolean => Math.abs(a - b) < 1e-4;
        const known = grid.reaches.find(({ bulb: its }) => same(its.x, bulb.x) && same(its.y, bulb.y) && same(its.z, bulb.z) && same(its.power, bulb.power));
        if (!known) return null;
        for (const i of changed) {
            const { x, y, z } = this.middle(i);
            const far = Math.hypot(bulb.x - x, bulb.y - y, bulb.z - z);
            if (far < REACH && (this.clear(x, y, z, bulb, far) > FAINT || grid.clear(x, y, z, bulb, far) > FAINT)) return null;
        }
        return { ...known, bulb };
    }

    private middle(i: number): { readonly x: number; readonly y: number; readonly z: number } {
        const { CELL } = RoomLightGrid;
        return {
            x: this.min.x + ((i % this.cols) + 0.5) * CELL,
            y: this.min.y + ((Math.floor(i / this.cols) % this.layers) + 0.5) * CELL,
            z: this.min.z + (Math.floor(i / (this.cols * this.layers)) + 0.5) * CELL,
        };
    }

    /** Lay the light of every bulb at its level now, 0 off and 1 on, or in the color given instead of its own. */
    mix(levels: readonly (number | RoomBulb['color'])[]): void {
        const { CELL } = RoomLightGrid;
        this.light.fill(0);
        this.from.fill(0);
        const weights = new Float32Array(this.solid.length);
        this.reaches.forEach(({ bulb, cells, amounts }, n) => {
            const given = levels[n] ?? 0;
            const [level, color] = typeof given === 'number' ? [given, bulb.color] : [1, given];
            if (level <= 0) return;
            const luma = (color[0] + color[1] + color[2]) / 3;
            for (let k = 0; k < cells.length; k++) {
                const i = cells[k];
                const amount = amounts[k] * level;
                for (let c = 0; c < 3; c++) this.light[i * 4 + c] += color[c] * amount;
                const dx = bulb.x - (this.min.x + ((i % this.cols) + 0.5) * CELL);
                const dy = bulb.y - (this.min.y + ((Math.floor(i / this.cols) % this.layers) + 0.5) * CELL);
                const dz = bulb.z - (this.min.z + (Math.floor(i / (this.cols * this.layers)) + 0.5) * CELL);
                const share = (amount * luma) / Math.max(0.05, Math.hypot(dx, dy, dz));
                this.from[i * 4] += dx * share;
                this.from[i * 4 + 1] += dy * share;
                this.from[i * 4 + 2] += dz * share;
                weights[i] += amount * luma;
            }
        });
        for (let i = 0; i < weights.length; i++) {
            if (!weights[i]) continue;
            for (let c = 0; c < 3; c++) this.from[i * 4 + c] /= weights[i];
        }
    }

    /** The light at a point, into `out`. */
    at(x: number, y: number, z: number, out: [number, number, number]): [number, number, number] {
        const i = this.index(x, y, z);
        for (let c = 0; c < 3; c++) out[c] = i < 0 ? 0 : this.light[i * 4 + c];
        return out;
    }

    private index(x: number, y: number, z: number): number {
        const { CELL } = RoomLightGrid;
        const col = Math.floor((x - this.min.x) / CELL);
        const layer = Math.floor((y - this.min.y) / CELL);
        const row = Math.floor((z - this.min.z) / CELL);
        if (col < 0 || layer < 0 || row < 0 || col >= this.cols || layer >= this.layers || row >= this.rows) return -1;
        return (row * this.layers + layer) * this.cols + col;
    }

    /** How much of a bulb's light gets through to a point, the cell it stands in and the lamp's own body left out. */
    private clear(x: number, y: number, z: number, bulb: Pick<RoomBulb, 'x' | 'y' | 'z'>, far: number): number {
        const { CELL } = RoomLightGrid;
        let left = 1;
        for (let step = CELL * 1.2; step < far - 0.2 && left > 0.01; step += CELL) {
            const t = step / far;
            const i = this.index(x + (bulb.x - x) * t, y + (bulb.y - y) * t, z + (bulb.z - z) * t);
            if (i >= 0 && this.solid[i]) left *= THROUGH;
        }
        return left;
    }
}
