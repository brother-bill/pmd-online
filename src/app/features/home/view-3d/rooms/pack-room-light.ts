import type { MeshBox } from './pack-room';

/** One bulb: where it hangs, its linear color and how strong it is. */
export interface RoomBulb {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly color: readonly [number, number, number];
    readonly power: number;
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
    /** Per cell: which way the light comes from, shorter the more it comes from all round. */
    readonly from: Float32Array;
    /** Per cell: how much of what is round it is open, 0 to 1: corners and the floor under a table are not. */
    readonly open: Float32Array;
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

    /** Lay the light of every bulb at its level now: 0 off, 1 on. */
    mix(levels: readonly number[]): void {
        const { CELL } = RoomLightGrid;
        this.light.fill(0);
        this.from.fill(0);
        const weights = new Float32Array(this.solid.length);
        this.reaches.forEach(({ bulb, cells, amounts }, n) => {
            const level = levels[n] ?? 0;
            if (level <= 0) return;
            const { color } = bulb;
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
    private clear(x: number, y: number, z: number, bulb: RoomBulb, far: number): number {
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
