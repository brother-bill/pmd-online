/**
 * How each of the packs' floors and walls is laid over a room of any size.
 * A kit piece is a square cut out of the pack's own room wherever its walls
 * stood, so its edges are not where its pattern ends: laid edge to edge, or
 * mirrored, a seam showed half tiles, diamonds in pairs and boards that broke
 * off. Here each is laid by its own pattern, cut on its joints. Free of three.js.
 */

type Span = readonly [number, number];

/** One whole repeat of a pattern, in the kit piece's own meters. */
export interface GridLay {
    readonly x: Span;
    /** None: a wall, which is laid along only. */
    readonly z?: Span;
    /** Each row starts this much further along: a pattern whose blocks swap places row by row. */
    readonly slide?: number;
    /** Its tiles are colored at random: every repeat is turned about, so no picture comes back. */
    readonly shuffle?: boolean;
}

/** Boards of all lengths: each is taken up by itself, and they are laid row by row in another order. */
export interface BoardLay {
    readonly along: 'x' | 'z';
    /** The kit piece's side. */
    readonly side: number;
    /** From one long joint to the next. */
    readonly rows: readonly number[];
    /** Every whole row's cross joints. */
    readonly joints: readonly (readonly number[])[];
    /** Its boards are of two colors: all are laid, cut ones too, or one color would have fewer. */
    readonly mixed?: boolean;
}

/** Loose spots on a plain ground: those its edge cut through are left out. */
export interface SpotLay {
    readonly spots: true;
    readonly side: number;
}

export type Lay = GridLay | BoardLay | SpotLay;

const grid = (x: Span, z: Span, more: Partial<GridLay> = {}): GridLay => ({ x, z, ...more });
const boards = (along: 'x' | 'z', side: number, rows: readonly number[], joints: readonly (readonly number[])[], mixed = false): BoardLay => ({ along, side, rows, joints, mixed });

/** By the room file the floor is from. One that is not here is plain: any size of it will do. */
export const FLOOR_LAYS: Readonly<Record<number, Lay>> = {
    1: boards('x', 4.03, [0.03, 0.572, 1.122, 1.672, 2.222, 2.772, 3.322, 3.872], [[1.148, 3.088], [1.44, 3.524], [0.384, 2.836], [0.168, 1.672, 3.732], [1.148, 3.528], [0.204, 1.888, 3.632], [0.688, 3.088]], true),
    3: grid([0, 2.88], [0, 3.52]),
    4: grid([0.022, 3.22], [0.45, 3.384]),
    8: grid([0.44, 2.36], [0.36, 3.88]),
    9: grid([1.086, 2.686], [0.214, 3.146]),
    10: boards('x', 4.03, [0.108, 0.736, 1.358, 1.986, 2.616, 3.244, 3.872], [[0.448, 1.784, 2.818], [0.04, 0.984, 2.368, 3.648], [0.336, 1.648, 3.328], [0.522, 2.2, 3.766], [0.828, 1.96, 3.328], [1.04, 2.368, 3.752]], true),
    11: grid([0.12, 3.96], [0.068, 3.588]),
    12: boards('x', 4.03, [0.1, 0.416, 0.736, 1.044, 1.364, 1.672, 1.988, 2.3, 2.616, 2.936, 3.244, 3.564, 3.872], [[0.132, 1.688, 3.068], [0.62, 2.688], [1.088, 3.168], [0.132, 2.852], [1.088, 2.688], [0.132, 2.148, 3.484], [0.62, 2.688], [1.088, 2.904], [0.512, 2.38], [0.62, 2.568, 3.644], [1.088, 3.184], [0.62, 2.94]]),
    13: grid([1.088, 2.688], [0.94, 3.872]),
    14: grid([0, 2.88], [0, 2.92]),
    17: boards('x', 4.03, [0.352, 0.792, 1.232, 1.672, 2.112, 2.552, 2.992, 3.432, 3.872], [[0.552, 3.28], [2.28], [1.088, 2.688], [0.648, 3.184], [1.736], [1.088, 2.688], [0.68, 3.032], [1.748]]),
    18: grid([0.448, 3.328], [0.456, 3.384]),
    20: grid([0.448, 3.808], [0.352, 3.88], { shuffle: true }),
    101: grid([0.48, 2.48], [0.48, 2.48]),
    105: grid([0.66, 3.7], [0.66, 3.7]),
    106: boards('x', 4.23, [0.64, 1.404, 2.172, 2.94, 3.704], [[1.42, 3.59], [0.638, 2.956], [1.42, 3.59], [0.638, 2.956]]),
    108: boards('x', 4.23, [0.036, 0.584, 1.138, 1.694, 2.25, 2.806, 3.368, 3.924], [[0.43, 2.696], [1.062, 3.298], [0.636, 2.904], [1.062, 3.298], [0.43, 2.696], [1.268, 3.504], [0.43, 2.696]]),
    111: boards('x', 4.23, [0.322, 0.742, 1.154, 1.566, 1.978, 2.402, 2.814, 3.226, 3.638, 4.05], [[0.31, 2.814], [1.144, 3.512], [0.31, 2.814], [1.144, 3.512], [0.304, 2.814], [1.144, 3.512], [0.31, 2.814], [1.144, 3.512], [0.31, 2.814]]),
    114: grid([0.546, 3.174], [0.53, 3.158]),
    120: boards('x', 4.23, [0.448, 1.022, 1.604, 2.172, 2.748, 3.322, 3.904], [[0.304, 2.372], [1.916, 4.056], [1.018, 3.558], [0.38, 2.576], [0.642, 3.704], [1.784, 4.044]], true),
    156: grid([0.79, 2.622], [0.79, 2.626]),
    157: grid([0.196, 3.06], [0.222, 2.848]),
    160: grid([1.03, 3.332], [1.022, 3.322]),
    163: grid([0.314, 3.618], [0, 4.19]),
    164: grid([0.988, 4.23], [0.474, 3.982]),
    169: boards('x', 4.225, [0.39, 0.894, 1.406, 1.916, 2.428, 2.946, 3.45, 3.962], [[0.838, 2.942], [2.186, 3.904], [0.59, 3.462], [1.698, 3.846], [0.446, 2.95], [0.786, 3.878], [1.414, 3.162]], true),
    214: grid([0.8, 3.56], [0.742, 3.26]),
    215: grid([0, 4.23], [0.19, 3.046]),
    217: grid([0.482, 3.468], [0.494, 2.482]),
    219: grid([0, 4.21], [0.536, 3.808]),
    220: grid([0, 3.336], [0.288, 2.372], { slide: 1.668 }),
    251: boards('x', 4.23, [0.052, 0.606, 1.16, 1.714, 2.266, 2.82, 3.374, 3.918], [[0.98, 2.488, 3.908], [1.416, 2.888, 4.192], [0.114, 1.194, 2.274, 3.532], [0.666, 1.666, 2.828, 4.076], [1.488, 2.692, 3.854], [0.31, 1.728, 3.06, 3.96], [1.176, 2.31, 3.648]], true),
    252: grid([0.438, 3.774], [0.43, 3.75]),
    253: grid([0.624, 3.956], [0.692, 4.024]),
    254: boards('z', 4.535, [0.516, 1.228, 1.946, 2.658, 3.37, 4.082], [[1.54, 3.2], [1.334, 4.164], [0.484, 3.57], [0.21, 2.618], [1.154, 3.382]]),
    257: grid([0, 3.74], [0, 3.74]),
    258: grid([0.524, 4.082], [0.59, 4.142], { shuffle: true }),
    261: boards('z', 4.535, [0.372, 1.256, 2.14, 3.024, 3.908], [[1.6, 3.628], [0.608, 3.96], [0.392, 2.536], [1.272, 3.524]], true),
    262: boards('x', 4.535, [0.432, 0.988, 1.54, 2.092, 2.648, 3.2, 3.752, 4.308], [[1.284], [2.968], [1.084], [3.384], [1.488], [2.032], [3.092]]),
    268: grid([0.376, 3.908], [0.368, 3.956]),
    269: grid([1.116, 3.612], [1.132, 3.66]),
    271: grid([0.37, 3.89], [1.266, 3.066]),
    301: boards('z', 4.23, [0.036, 0.598, 1.154, 1.71, 2.266, 2.822, 3.378, 3.932], [[0.502, 2.472, 3.598], [1.634, 2.656, 3.984], [0.258, 1.486, 3.484], [0.496, 2.074, 3.892], [1.046, 2.618, 4.094], [0.198, 1.812, 3.77], [1.488, 3.206]]),
    302: grid([0, 4.23], [0.406, 2.94]),
    303: { spots: true, side: 4.23 },
    306: boards('z', 4.23, [0.272, 0.646, 1.038, 1.414, 1.804, 2.188, 2.572, 2.946, 3.338, 3.714, 4.096], [[1.416, 3.558], [0.282, 2.362], [0.838, 2.478, 3.856], [0.622, 2.822], [2.042, 3.568], [0.402, 1.774, 3.742], [1.076, 3.444], [0.866, 2.692], [0.992, 2.434, 4.214], [0.508, 3.558]], true),
    312: grid([0.314, 3.648], [0.312, 2.812]),
    313: grid([0.804, 3.56], [0.794, 3.556]),
    314: grid([0.804, 3.552], [0.788, 3.536]),
    316: grid([0.808, 2.648], [0.792, 2.632]),
    351: grid([0, 4.23], [0.996, 2.646]),
    352: grid([0.4, 3.458], [0.814, 2.65]),
    353: grid([0.464, 3.338], [0.678, 3.428]),
    354: grid([0, 4.23], [0.34, 4.054]),
    360: grid([0.39, 4.026], [0.378, 4.002]),
    361: grid([0.73, 3.238], [0.718, 3.208]),
    363: grid([0.808, 3.568], [0.788, 3.536]),
    367: grid([0.652, 3.704], [0.632, 3.672]),
    369: grid([0.346, 4.01], [0.328, 3.984]),
};

/** By the room file the wall is from. */
export const WALL_LAYS: Readonly<Record<number, GridLay>> = {
    4: { x: [0, 3.424] },
    9: { x: [0, 3.384] },
    12: { x: [0, 3.3] },
    16: { x: [0, 2.936] },
    107: { x: [0, 3.906] },
    // Their trim and their paint end apart, which left a slit at every seam.
    118: { x: [0.08, 4.58] },
    120: { x: [0.08, 4.58] },
    151: { x: [0.08, 4.58] },
    252: { x: [0.14, 5.1] },
    // Between their loose bricks.
    216: { x: [0.255, 4.1] },
    305: { x: [0.01, 2.33] },
    261: { x: [0.13, 4.264] },
    271: { x: [0, 3.32] },
    315: { x: [0, 3.832] },
    368: { x: [0, 2.332] },
};

/** Position, normal and texture place of one corner, in a row. */
export type Corner = readonly number[];
export type Face = readonly [Corner, Corner, Corner];

/** Where a corner of the source goes: mirrored about its span, then moved. */
interface Put {
    readonly from: Span;
    readonly to: number;
    readonly mirror: boolean;
    /** How much wider it is laid than it is. */
    readonly stretch?: number;
}

const X = 0;
const Y = 1;
const Z = 2;
/** A stub is no board. */
const SHORTEST = 0.45;
/** With this many whole boards, those the kit piece's edge cut through are left out. */
const ENOUGH = 3;
/** Each piece reaches this far under the next, meters: edges that only touch leave cracks the slab shines through. */
const LAP = 0.0015;
/** How deep the joints of boards are, meters: less than a home's slab lies under them. */
const JOINT_DEEP = 0.035;
/** The joints of two rows side by side are never nearer than this. */
const STAGGER = 0.22;

/**
 * The faces of a kit piece laid over `long`, and `deep` for a floor, from 0,0.
 * `past` is how much of the pattern came before: a wall in stretches is one wall.
 */
export function layOut(faces: readonly Face[], lay: Lay, long: number, deep: number, past = 0): Face[] {
    const out = 'rows' in lay ? boardsOver(faces, lay, long, deep) : 'spots' in lay ? spotsOver(faces, lay, long, deep) : gridOver(faces, lay, long, deep, past);
    return cut(cut(out, X, 0, long), Z, deep ? 0 : -Infinity, deep || Infinity);
}

function gridOver(faces: readonly Face[], { x, z, slide = 0, shuffle }: GridLay, long: number, deep: number, past = 0): Face[] {
    const unit = cut(cut(faces, X, ...x), Z, ...(z ?? [-Infinity, Infinity]));
    const wide = x[1] - x[0];
    const high = z ? z[1] - z[0] : 1;
    const rows = z ? Math.ceil(deep / high - 1e-6) : 1;
    const out: Face[] = [];
    for (let row = 0; row < rows; row++) {
        const start = -((past + slide * row) % wide);
        for (let col = 0; start + col * wide < long - 1e-6; col++) {
            const way = shuffle ? Math.floor(chance(row, col, 1) * 4) : 0;
            put(unit, { from: x, to: start + col * wide, mirror: way % 2 === 1 }, z ? { from: z, to: row * high, mirror: way > 1 } : null, X, out);
        }
    }
    return out;
}

interface Board {
    readonly faces: readonly Face[];
    readonly row: Span;
    readonly reach: Span;
    /** Its joint is at its start: it is turned about, so that all have theirs at the end. */
    readonly turned: boolean;
}

function boardsOver(faces: readonly Face[], { along, side, rows, joints, mixed }: BoardLay, long: number, deep: number): Face[] {
    const [on, over] = along === 'x' ? [X, Z] : [Z, X];
    const [length, width] = along === 'x' ? [long, deep] : [deep, long];
    const found: Board[] = [];
    joints.forEach((ends, i) => {
        const row: Span = [rows[i], rows[i + 1]];
        const strip = cut(faces, over, ...row);
        const marks = [0, ...ends, side];
        for (let k = 0; k + 1 < marks.length; k++) {
            const reach: Span = [marks[k], marks[k + 1]];
            if (reach[1] - reach[0] < SHORTEST) continue;
            found.push({ faces: bedded(cut(strip, on, ...reach)), row, reach, turned: k === marks.length - 2 });
        }
    });
    const whole = found.filter(({ reach }) => reach[0] > 0 && reach[1] < side);
    const boards = mixed || whole.length < ENOUGH ? found : whole;
    // Each is laid once before any is laid again: the colors stay as mixed as they were.
    let left: Board[] = [];
    const pitch = (rows[rows.length - 1] - rows[0]) / joints.length;
    const out: Face[] = [];
    let above: readonly number[] = [];
    for (let row = 0; row * pitch < width - 1e-6; row++) {
        const mine: number[] = [];
        let at = -chance(row, 0, 2) * 2;
        for (let n = 0; at < length - 1e-6; n++) {
            if (!left.length) left = [...boards].sort((a, b) => chance(row, n, a.reach[1] + a.row[0]) - chance(row, n, b.reach[1] + b.row[0]));
            const endOf = ({ reach }: Board): number => at + reach[1] - reach[0];
            const fits = left.findIndex(board => above.every(joint => Math.abs(joint - endOf(board)) >= STAGGER));
            const [board] = left.splice(Math.max(0, fits), 1);
            const { reach, row: across } = board;
            put(board.faces, { from: reach, to: at, mirror: board.turned }, { from: across, to: row * pitch, mirror: false, stretch: pitch / (across[1] - across[0]) }, on, out);
            mine.push(at = endOf(board));
        }
        above = mine;
    }
    return out;
}

/**
 * Boards lie a little askew over a pale sheet, and a home's plaster slab is
 * nearer than that: both shone through wide joints. Under each board the sheet
 * comes up over the slab and takes the board's color.
 */
function bedded(faces: readonly Face[]): readonly Face[] {
    const top = Math.max(...faces.flatMap(face => face.map(at => at[Y])));
    const board = faces.find(face => face.every(at => at[Y] > top * 0.8));
    if (!board || top < 0.02) return faces;
    const color = board[0].slice(6);
    return faces.map((face): Face => (face.every(at => at[Y] < top * 0.2) ? face.map(at => [at[X], top - JOINT_DEEP, ...at.slice(Z, 6), ...color]) as unknown as Face : face));
}

function spotsOver(faces: readonly Face[], { side }: SpotLay, long: number, deep: number): Face[] {
    const whole = pieces(faces).filter(piece => {
        const [w, e, n, s] = reachOf(piece);
        const edges = [w < 0.01, e > side - 0.01, n < 0.01, s > side - 0.01].filter(Boolean).length;
        return edges === 0 || edges === 4;
    }).flat();
    return gridOver(whole, { x: [0, side], z: [0, side], slide: side * 0.38, shuffle: true }, long, deep);
}

/** The faces apart that share no corner. */
function pieces(faces: readonly Face[]): Face[][] {
    const known = new Map<string, number>();
    const up: number[] = [];
    const top = (i: number): number => {
        while (up[i] !== i) i = up[i];
        return i;
    };
    const spot = (at: Corner): number => {
        const key = at.slice(0, 3).map(value => value.toFixed(3)).join();
        if (!known.has(key)) known.set(key, up.push(up.length) - 1);
        return known.get(key)!;
    };
    for (const face of faces) {
        const [a, b, c] = face.map(spot);
        up[top(a)] = top(b);
        up[top(b)] = top(c);
    }
    const found = new Map<number, Face[]>();
    for (const face of faces) {
        const key = top(spot(face[0]));
        const piece = found.get(key);
        if (piece) piece.push(face);
        else found.set(key, [face]);
    }
    return [...found.values()];
}

function reachOf(faces: readonly Face[]): readonly [number, number, number, number] {
    const [x, z] = [X, Z].map(axis => faces.flatMap(face => face.map(at => at[axis])));
    return [Math.min(...x), Math.max(...x), Math.min(...z), Math.max(...z)];
}

/** `one` is along `on`, `two` along the other way over the floor. */
function put(faces: readonly Face[], one: Put, two: Put | null, on: number, out: Face[]): void {
    const over = on === X ? Z : X;
    const place = (value: number, { from, to, mirror, stretch = 1 }: Put): number => {
        const long = (from[1] - from[0]) * stretch;
        return to - LAP + (mirror ? from[1] - value : value - from[0]) * stretch * (1 + (2 * LAP) / long);
    };
    const flips = one.mirror !== !!two?.mirror;
    const corner = (from: Corner): Corner => {
        const at = [...from];
        at[on] = place(from[on], one);
        if (one.mirror) at[on + 3] = -from[on + 3];
        if (two) {
            at[over] = place(from[over], two);
            if (two.mirror) at[over + 3] = -from[over + 3];
        }
        return at;
    };
    for (const [a, b, c] of faces) out.push(flips ? [corner(a), corner(c), corner(b)] : [corner(a), corner(b), corner(c)]);
}

/** What of the faces is between two places along an axis. */
export function cut(faces: readonly Face[], axis: number, from: number, to: number): Face[] {
    return faces.flatMap((face): Face[] => {
        const [low, high] = [Math.min(face[0][axis], face[1][axis], face[2][axis]), Math.max(face[0][axis], face[1][axis], face[2][axis])];
        if (low >= from && high <= to) return [face];
        if (high <= from || low >= to) return [];
        const kept = clip(clip(face, axis, from, 1), axis, to, -1);
        return kept.slice(2).map((last, i): Face => [kept[0], kept[i + 1], last]);
    });
}

function clip(face: readonly Corner[], axis: number, limit: number, side: 1 | -1): readonly Corner[] {
    if (!Number.isFinite(limit)) return face;
    const out: Corner[] = [];
    face.forEach((from, i) => {
        const to = face[(i + 1) % face.length];
        const [a, b] = [(from[axis] - limit) * side, (to[axis] - limit) * side];
        if (a >= 0) out.push(from);
        if ((a > 0 && b < 0) || (a < 0 && b > 0)) out.push(from.map((value, k) => value + ((to[k] - value) * a) / (a - b)));
    });
    return out;
}

/** The same draw from 0 to 1 each time for the same place: a floor is the same floor whenever it is built. */
function chance(row: number, col: number, salt: number): number {
    let n = Math.imul(row + 1, 374761393) ^ Math.imul(col + 1, 668265263) ^ Math.imul(Math.round(salt * 1000), 1911520717);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
