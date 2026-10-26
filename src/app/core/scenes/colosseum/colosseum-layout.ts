import type { Direction8 } from '../../../shared/lib/dungeon/dungeon-player/pmd-animation-driver';

/**
 * The arena around a bout's pit (doc 64 §8.1, phase-1 placeholder art):
 * a sunken sand pit (a dungeon floor tileset) ringed by two rock terraces
 * the crowd stands on, with a gate cut through the ring on the west (Red)
 * and east (Blue) sides. Props are shipped CDN objects, the crowd real
 * Pokémon sprites. Pure, so the "nothing overlaps" rules are unit-tested.
 *
 * Coordinates are 24 px tiles; the pit's (0, 0) is `pit` tiles in.
 */

export const TILE = 24;

/** Rings out from the pit edge: lip, terrace A, step, terrace B, rim. */
export const RING = 5;
const TERRACE_A = 1;
const TERRACE_B = 3;

export type Cell = 'floor' | 'wall';

export interface Seat {
    /** Tile of the seat (grid coordinates). */
    tx: number;
    ty: number;
    facing: Direction8;
    /** Which stand: north fans cheer Red, south Blue (doc 64 §8.2's seat rule). */
    stand: 'north' | 'south' | 'west' | 'east';
}

export interface PropPlacement {
    /** CDN object key (`objects/<key>.png`). */
    key: string;
    /** World px of the prop's FEET (bottom centre). */
    x: number;
    y: number;
    /** What the scene does with it. */
    role: 'brazier' | 'torch' | 'flag' | 'banner' | 'statue' | 'gong' | 'drum' | 'board' | 'lantern';
    tint?: number;
    flipX?: boolean;
    /** Tiles it covers (for the overlap rules): inclusive grid rectangle. */
    tiles: { x0: number; y0: number; x1: number; y1: number };
}

export interface ArenaLayout {
    gridW: number;
    gridH: number;
    pit: { x: number; y: number; w: number; h: number };
    cells: Cell[][];
    /** Gate corridor rows (grid y), shared by both gates. */
    gateRows: readonly number[];
    seats: Seat[];
    props: PropPlacement[];
}

const ringOf = (layout: { pit: { x: number; y: number; w: number; h: number } }, tx: number, ty: number): number => {
    const { x, y, w, h } = layout.pit;
    const dx = tx < x ? x - tx : tx >= x + w ? tx - (x + w - 1) : 0;
    const dy = ty < y ? y - ty : ty >= y + h ? ty - (y + h - 1) : 0;
    return Math.max(dx, dy);
};

/** Feet of a prop standing on tile (tx, ty), in world px. */
const feet = (tx: number, ty: number) => ({ x: tx * TILE + TILE / 2, y: ty * TILE + TILE - 2 });

export function arenaLayout(pitW: number, pitH: number): ArenaLayout {
    const gridW = pitW + RING * 2;
    const gridH = pitH + RING * 2;
    const pit = { x: RING, y: RING, w: pitW, h: pitH };
    const mid = RING + Math.floor(pitH / 2);
    const gateRows = [mid - 1, mid, mid + 1];
    const base = { pit };

    const cells: Cell[][] = [];
    for (let tx = 0; tx < gridW; tx++) {
        const column: Cell[] = [];
        for (let ty = 0; ty < gridH; ty++) {
            const d = ringOf(base, tx, ty);
            const gate = gateRows.includes(ty) && (tx < RING || tx >= RING + pitW) && d < RING - 1;
            column.push(d === 0 || d === TERRACE_A || d === TERRACE_B || gate ? 'floor' : 'wall');
        }
        cells.push(column);
    }

    const props: PropPlacement[] = [];
    const taken = new Set<string>();
    const claim = (x0: number, y0: number, x1: number, y1: number) => {
        for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) taken.add(`${x},${y}`);
    };
    const place = (p: Omit<PropPlacement, 'x' | 'y'> & { tx: number; ty: number }) => {
        const { tx, ty, ...rest } = p;
        const at = feet(tx, ty);
        props.push({ ...rest, x: at.x, y: at.y });
        claim(p.tiles.x0, p.tiles.y0, p.tiles.x1, p.tiles.y1);
    };

    const left = RING - TERRACE_A - 1; // terrace A's west column
    const right = RING + pitW + TERRACE_A - 1 + 1; // terrace A's east column
    const top = RING - TERRACE_A - 1;
    const bottom = RING + pitH + TERRACE_A - 1 + 1;
    const leftB = RING - TERRACE_B - 1;
    const rightB = RING + pitW + TERRACE_B;
    const topB = RING - TERRACE_B - 1;
    const bottomB = RING + pitH + TERRACE_B;

    // Braziers on terrace A's four corners (doc 64 §8.2: pit corners).
    for (const [tx, ty] of [
        [left, top],
        [right, top],
        [left, bottom],
        [right, bottom],
    ] as const) {
        place({ key: 'Campfire_Set.None', role: 'brazier', tx, ty, tiles: { x0: tx - 1, y0: ty, x1: tx + 1, y1: ty } });
        claim(tx, ty - 1, tx, ty + 1);
    }

    // The gates: a guardian statue each side of each corridor, on terrace A.
    for (const [tx, flipX] of [
        [left, false],
        [right, true],
    ] as const) {
        for (const ty of [gateRows[0]! - 1, gateRows[2]! + 1]) {
            place({ key: 'Statue_Dungeon.None', role: 'statue', tx, ty, flipX, tiles: { x0: tx, y0: ty, x1: tx, y1: ty } });
        }
    }
    // Team banners on terrace B beside each gate: red west, blue east.
    for (const [tx, tint] of [
        [leftB, undefined],
        [rightB, 0x6f9bff],
    ] as const) {
        for (const ty of [gateRows[0]! - 1, gateRows[2]! + 1]) {
            place({
                key: tint ? 'Crafted_Cloth_Banner.None' : 'Banner_Red.None',
                role: 'banner',
                tint,
                tx,
                ty,
                tiles: { x0: tx, y0: ty, x1: tx, y1: ty },
            });
        }
    }

    // North terrace B: the gong in the middle, a drum either side of it.
    const cx = RING + Math.floor(pitW / 2);
    place({ key: 'Bell_Wood.None', role: 'gong', tx: cx, ty: topB, tiles: { x0: cx, y0: topB, x1: cx, y1: topB } });
    place({ key: 'Festival_Drum.None', role: 'drum', tx: cx - 2, ty: topB, tiles: { x0: cx - 2, y0: topB, x1: cx - 2, y1: topB } });
    place({ key: 'Festival_Drum.None', role: 'drum', tx: cx + 2, ty: topB, tiles: { x0: cx + 2, y0: topB, x1: cx + 2, y1: topB } });
    claim(cx - 1, topB, cx + 1, topB);
    // The hosts stand half a tile forward of the gong: keep the seats in
    // front of them empty, so nobody's head sits on Marowak's feet.
    claim(cx - 1, topB + 1, cx + 1, topB + 1);
    // The odds board over the north lip's middle.
    place({ key: 'Sign.None', role: 'board', tx: cx, ty: top, tiles: { x0: cx - 1, y0: top, x1: cx + 1, y1: top } });

    // Torches along terrace A, north and south, every few tiles.
    const torchEvery = pitW >= 28 ? 6 : 5;
    for (let tx = left + 3; tx <= right - 3; tx += torchEvery) {
        for (const ty of [top, bottom]) {
            if (taken.has(`${tx},${ty}`) || taken.has(`${tx - 1},${ty}`) || taken.has(`${tx + 1},${ty}`)) continue;
            place({ key: 'Beach_Tiki_Torch.None', role: 'torch', tx, ty, tiles: { x0: tx, y0: ty, x1: tx, y1: ty } });
            // A torch stands taller than a tile and sits on the lip between
            // seat rows: leave the seats either side of it empty.
            claim(tx, ty - 1, tx, ty + 1);
        }
    }
    // Stone lanterns on terrace B, south, mirroring the torches' rhythm.
    for (let tx = leftB + 4; tx <= rightB - 4; tx += torchEvery + 2) {
        if (taken.has(`${tx},${bottomB}`)) continue;
        place({ key: 'Lantern_Stone.None', role: 'lantern', tx, ty: bottomB, tiles: { x0: tx, y0: bottomB, x1: tx, y1: bottomB } });
    }
    // Flags on the north rim (the outer wall row), every four tiles.
    for (let tx = 2; tx < gridW - 2; tx += 4) {
        // None behind the gong, its drums or its hosts.
        if (Math.abs(tx - cx) <= 2) continue;
        place({ key: 'Festival_Koi_Flag.None', role: 'flag', tx, ty: 0, tiles: { x0: tx, y0: 0, x1: tx, y1: 0 } });
    }

    // Seats: every terrace cell no prop or gate holds, facing the pit.
    const seats: Seat[] = [];
    for (let tx = 0; tx < gridW; tx++) {
        for (let ty = 0; ty < gridH; ty++) {
            const d = ringOf(base, tx, ty);
            if ((d !== TERRACE_A && d !== TERRACE_B) || gateRows.includes(ty) || taken.has(`${tx},${ty}`)) continue;
            // Corners stay clear: a body there faces neither stand.
            const inX = tx >= RING && tx < RING + pitW;
            const inY = ty >= RING && ty < RING + pitH;
            if (!inX && !inY) continue;
            const stand: Seat['stand'] = inX ? (ty < RING ? 'north' : 'south') : tx < RING ? 'west' : 'east';
            const facing: Direction8 = stand === 'north' ? 'down' : stand === 'south' ? 'up' : stand === 'west' ? 'right' : 'left';
            seats.push({ tx, ty, facing, stand });
        }
    }
    return { gridW, gridH, pit, cells, gateRows, seats, props };
}

/**
 * `count` seats spread evenly over the stands, front terrace first, so a
 * small crowd still rings the pit instead of bunching in one corner. Seats
 * are at least two tiles apart, so neighbouring bodies never overlap.
 */
export function pickSeats(layout: ArenaLayout, count: number): Seat[] {
    const front = layout.seats.filter(s => ringOf(layout, s.tx, s.ty) === TERRACE_A);
    const back = layout.seats.filter(s => ringOf(layout, s.tx, s.ty) === TERRACE_B);
    const spaced = (seats: Seat[]) => seats.filter(s => (s.stand === 'north' || s.stand === 'south' ? s.tx : s.ty) % 2 === 0);
    const pool = [...spaced(front), ...spaced(back)];
    if (count >= pool.length) return pool;
    // Even spread: take every k-th seat of the pool.
    const out: Seat[] = [];
    const step = pool.length / count;
    for (let i = 0; i < count; i++) out.push(pool[Math.floor(i * step)]!);
    return out;
}

/**
 * The camera for a world rectangle inside a screen rectangle of a
 * `canvas`-sized game: the largest zoom step that fits, and the world point
 * the camera centres on so the rectangle lands centred in the view. Steps
 * keep pixel art on clean multiples where they can (doc 64 §3.7: 3× opener,
 * 2× mid-card, 1.5× late).
 */
export function fitCamera(
    world: { x: number; y: number; w: number; h: number },
    view: { x: number; y: number; w: number; h: number },
    steps: readonly number[],
    canvas: { w: number; h: number } = { w: 1920, h: 1080 },
): { zoom: number; centerX: number; centerY: number } {
    const fit = Math.min(view.w / world.w, view.h / world.h);
    const zoom = steps.find(s => s <= fit + 1e-9) ?? fit;
    const viewCx = view.x + view.w / 2;
    const viewCy = view.y + view.h / 2;
    return {
        zoom,
        centerX: world.x + world.w / 2 - (viewCx - canvas.w / 2) / zoom,
        centerY: world.y + world.h / 2 - (viewCy - canvas.h / 2) / zoom,
    };
}
