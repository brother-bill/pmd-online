import { mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import type { Direction8 } from '../../../shared/types/grid';

/**
 * The arena around a bout's pit (doc 64 §8.1; owner-approved 2026-11-18).
 *
 * Out from the pit, ring by ring (a ring is a square annulus of tiles):
 *
 *  - 0: the pit, a packed-earth floor with its markings (the paint).
 *  - 1: the apron, paved: braziers on its corners, torches along it, the
 *    gate statues, and on the north side the gong, its drums and the hosts.
 *  - 2: the pit wall (a coursed stone barrier).
 *  - 3–8: the stands, six stone tiers packed with the crowd, cut by aisles
 *    on the long sides and by the two gate tunnels.
 *  - 9: the rim wall (red rock again), koi flags along its north run.
 *  - 10+: outside the bowl — dark, so the arena reads enclosed.
 *
 * Red and Blue walk out of tunnels through the west and east sides. Pure:
 * the geometry, the props and the crowd's places are unit-tested here, and
 * `colosseum-arena-paint.ts` paints from the same rings.
 *
 * Coordinates are 24 px tiles; the pit's (0, 0) is `pit` tiles in.
 */

export const TILE = 24;

export const APRON = 1;
export const PIT_WALL = 2;
export const STAND_FROM = 3;
export const STAND_ROWS = 6;
export const RIM = STAND_FROM + STAND_ROWS;
/** Tiles from the pit to the grid's edge: the rim plus two rings of the dark outside. */
export const RING = RIM + 2;
/** Aisles cut the long stands every this many tiles (offset half a period from the gong). */
export const AISLE_EVERY = 8;

export type Cell = 'floor' | 'wall';
export type Stand = 'north' | 'south' | 'west' | 'east';

export const STAND_FACING: Record<Stand, Direction8> = {
    north: 'down',
    south: 'up',
    west: 'right',
    east: 'left',
};

export interface PropPlacement {
    /** CDN object key (`objects/<key>.png`). */
    key: string;
    /** World px of the prop's FEET (bottom centre). */
    x: number;
    y: number;
    role: 'brazier' | 'torch' | 'flag' | 'banner' | 'statue' | 'gong' | 'drum' | 'lantern';
    tint?: number;
    flipX?: boolean;
    /** Tiles it covers (for the overlap rules): inclusive grid rectangle. */
    tiles: { x0: number; y0: number; x1: number; y1: number };
}

/** One tier of one stand: its seat tiles (aisles and tunnels already cut out). */
export interface StandStrip {
    stand: Stand;
    /** 0 is the front tier, by the pit wall. */
    row: number;
    tiles: { tx: number; ty: number }[];
}

export interface ArenaLayout {
    gridW: number;
    gridH: number;
    pit: { x: number; y: number; w: number; h: number };
    cells: Cell[][];
    /** Gate tunnel rows (grid y), shared by both gates. */
    gateRows: readonly number[];
    strips: StandStrip[];
    /** Aisle stair tiles through the stands. */
    aisles: { tx: number; ty: number }[];
    props: PropPlacement[];
    /** Where the hosts stand (world px, feet), either side of the gong. */
    hosts: { x: number; y: number }[];
}

/** One crowd body's place (world px of its feet). */
export interface CrowdSlot {
    x: number;
    y: number;
    /** Index into the crowd's species list (a stable draw, not a roll per build). */
    pick: number;
}

export function ringOf(layout: { pit: { x: number; y: number; w: number; h: number } }, tx: number, ty: number): number {
    const { x, y, w, h } = layout.pit;
    const dx = tx < x ? x - tx : tx >= x + w ? tx - (x + w - 1) : 0;
    const dy = ty < y ? y - ty : ty >= y + h ? ty - (y + h - 1) : 0;
    return Math.max(dx, dy);
}

/** Feet of a prop standing on tile (tx, ty), in world px. */
const feet = (tx: number, ty: number) => ({ x: tx * TILE + TILE / 2, y: ty * TILE + TILE - 2 });

/** Is (tx, ty) in a gate tunnel: a gate row, outside the pit's columns, past the apron? */
export function inTunnel(layout: Pick<ArenaLayout, 'pit' | 'gateRows'>, tx: number, ty: number): boolean {
    const { pit } = layout;
    return layout.gateRows.includes(ty) && (tx < pit.x - APRON || tx >= pit.x + pit.w + APRON);
}

export function arenaLayout(pitW: number, pitH: number): ArenaLayout {
    const gridW = pitW + RING * 2;
    const gridH = pitH + RING * 2;
    const pit = { x: RING, y: RING, w: pitW, h: pitH };
    const mid = RING + Math.floor(pitH / 2);
    const gateRows = [mid - 1, mid, mid + 1];
    const base = { pit, gateRows };
    const cx = RING + Math.floor(pitW / 2);

    const cells: Cell[][] = [];
    for (let tx = 0; tx < gridW; tx++) {
        const column: Cell[] = [];
        for (let ty = 0; ty < gridH; ty++) {
            const d = ringOf(base, tx, ty);
            const floor = d <= APRON || (d >= STAND_FROM && d < RIM) || inTunnel(base, tx, ty);
            column.push(floor ? 'floor' : 'wall');
        }
        cells.push(column);
    }

    // ── The stands: tiers, aisles, tunnels ──
    const isAisle = (tx: number, stand: Stand) =>
        (stand === 'north' || stand === 'south') && (((tx - cx) % AISLE_EVERY) + AISLE_EVERY) % AISLE_EVERY === AISLE_EVERY / 2;
    const strips: StandStrip[] = [];
    const aisles: { tx: number; ty: number }[] = [];
    for (let row = 0; row < STAND_ROWS; row++) {
        const d = STAND_FROM + row;
        const x0 = pit.x - d;
        const x1 = pit.x + pitW - 1 + d;
        const y0 = pit.y - d;
        const y1 = pit.y + pitH - 1 + d;
        for (const stand of ['north', 'south'] as const) {
            const ty = stand === 'north' ? y0 : y1;
            const tiles: StandStrip['tiles'] = [];
            for (let tx = x0; tx <= x1; tx++) {
                if (isAisle(tx, stand)) aisles.push({ tx, ty });
                else tiles.push({ tx, ty });
            }
            strips.push({ stand, row, tiles });
        }
        for (const stand of ['west', 'east'] as const) {
            const tx = stand === 'west' ? x0 : x1;
            const tiles: StandStrip['tiles'] = [];
            // The corners belong to the long stands; the tunnels and, on the
            // front tier, the tiles behind the gate banners stay clear.
            const bannerRows = [gateRows[0]! - 1, gateRows[2]! + 1];
            for (let ty = y0 + 1; ty <= y1 - 1; ty++) {
                if (gateRows.includes(ty) || (row === 0 && bannerRows.includes(ty))) continue;
                tiles.push({ tx, ty });
            }
            strips.push({ stand, row, tiles });
        }
    }

    // ── Props ──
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
    const one = (tx: number, ty: number) => ({ x0: tx, y0: ty, x1: tx, y1: ty });

    const left = pit.x - APRON;
    const right = pit.x + pitW - 1 + APRON;
    const top = pit.y - APRON;
    const bottom = pit.y + pitH - 1 + APRON;

    // The north apron's middle: the gong, a drum either side, the hosts
    // between them. Nothing else stands within three tiles of it.
    place({ key: 'Bell_Wood.None', role: 'gong', tx: cx, ty: top, tiles: one(cx, top) });
    place({ key: 'Festival_Drum.None', role: 'drum', tx: cx - 2, ty: top, tiles: one(cx - 2, top) });
    place({ key: 'Festival_Drum.None', role: 'drum', tx: cx + 2, ty: top, tiles: one(cx + 2, top) });
    claim(cx - 3, top, cx + 3, top);
    const hosts = [feet(cx - 1, top), feet(cx + 1, top)].map(p => ({ x: p.x, y: p.y - 2 }));

    // Braziers on the apron's four corners (doc 64 §8.2: pit corners).
    for (const [tx, ty] of [
        [left, top],
        [right, top],
        [left, bottom],
        [right, bottom],
    ] as const) {
        place({ key: 'Campfire_Set.None', role: 'brazier', tx, ty, tiles: one(tx, ty) });
        claim(tx - 1, ty - 1, tx + 1, ty + 1);
    }

    // The gates: a guardian statue each side of each tunnel mouth, on the
    // apron, and the side's banner on the pit wall beside it.
    for (const [tx, wallX, flipX] of [
        [left, left - 1, false],
        [right, right + 1, true],
    ] as const) {
        for (const ty of [gateRows[0]! - 1, gateRows[2]! + 1]) {
            place({ key: 'Statue_Dungeon.None', role: 'statue', tx, ty, flipX, tiles: one(tx, ty) });
            place({
                key: flipX ? 'Crafted_Cloth_Banner.None' : 'Banner_Red.None',
                role: 'banner',
                tint: flipX ? 0x6f9bff : undefined,
                tx: wallX,
                ty,
                tiles: one(wallX, ty),
            });
        }
    }

    // Torches along the north and south apron, a steady rhythm.
    const torchEvery = pitW >= 28 ? 6 : 5;
    for (let tx = left + 3; tx <= right - 3; tx += torchEvery) {
        for (const ty of [top, bottom]) {
            if (taken.has(`${tx},${ty}`) || taken.has(`${tx - 1},${ty}`) || taken.has(`${tx + 1},${ty}`)) continue;
            place({ key: 'Beach_Tiki_Torch.None', role: 'torch', tx, ty, tiles: one(tx, ty) });
        }
    }
    // Stone lanterns on the west and east apron, between the corners and the statues.
    for (const tx of [left, right]) {
        for (let ty = top + 3; ty <= bottom - 3; ty += 3) {
            if (taken.has(`${tx},${ty}`) || taken.has(`${tx},${ty - 1}`) || taken.has(`${tx},${ty + 1}`) || gateRows.includes(ty)) continue;
            place({ key: 'Lantern_Stone.None', role: 'lantern', tx, ty, tiles: one(tx, ty) });
        }
    }
    // Koi flags along the north rim, every four tiles.
    const rimTop = pit.y - RIM;
    for (let tx = pit.x - RIM + 2; tx <= pit.x + pitW - 1 + RIM - 2; tx += 4) {
        place({ key: 'Festival_Koi_Flag.None', role: 'flag', tx, ty: rimTop, tiles: one(tx, rimTop) });
    }

    return { gridW, gridH, pit, cells, gateRows, strips, aisles, props, hosts };
}

/**
 * Where a tier's crowd stands: shoulder to shoulder along the long stands
 * (`spacingPx` apart, a little jitter so no two rows line up), one file per
 * tier down the short ones. Seeded by the strip, so a pit always seats the
 * same crowd.
 */
export function crowdSlots(strip: StandStrip, spacingPx: number): CrowdSlot[] {
    const seed = (strip.row + 1) * 7919 + ['north', 'south', 'west', 'east'].indexOf(strip.stand) * 104_729;
    const rnd = mulberry32(seed);
    const out: CrowdSlot[] = [];
    const long = strip.stand === 'north' || strip.stand === 'south';
    // Contiguous runs of seat tiles: an aisle or a tunnel breaks a run.
    const runs: { tx: number; ty: number }[][] = [];
    for (const t of strip.tiles) {
        const run = runs[runs.length - 1];
        const prev = run?.[run.length - 1];
        const next = prev && (long ? t.tx === prev.tx + 1 : t.ty === prev.ty + 1);
        if (next) run!.push(t);
        else runs.push([t]);
    }
    for (const run of runs) {
        const first = run[0]!;
        const last = run[run.length - 1]!;
        if (long) {
            const y = first.ty * TILE + TILE - 5;
            const from = first.tx * TILE + 6;
            const to = (last.tx + 1) * TILE - 6;
            for (let x = from; x <= to; x += spacingPx + Math.floor(rnd() * 3) - 1) {
                out.push({ x: Math.round(x), y: y + Math.floor(rnd() * 3) - 1, pick: Math.floor(rnd() * 1_000_000) });
            }
        } else {
            // One file per tier down the short stands, so the tiers read as
            // columns (two staggered files piled into one heap).
            // A touch away from the pit, so the front file never leans on the
            // pit wall; a run starts a full body-height down, so no head
            // rises into the tunnel or the gap above it.
            const away = strip.stand === 'west' ? -3 : 3;
            const cxPx = first.tx * TILE + TILE / 2 + away;
            const from = first.ty * TILE + 22;
            const to = (last.ty + 1) * TILE - 2;
            for (let y = from; y <= to; y += Math.round(spacingPx * 1.25) + Math.floor(rnd() * 3) - 1) {
                const x = cxPx + Math.floor(rnd() * 3) - 1;
                out.push({ x, y: Math.round(y), pick: Math.floor(rnd() * 1_000_000) });
            }
        }
    }
    // Back to front: the lower body on screen is the nearer one.
    return out.sort((a, b) => a.y - b.y || a.x - b.x);
}

/**
 * The ground the Champion screen looks at (tiles): the gong and the hosts
 * in the middle, the north stand's front tiers behind them and the edge of
 * the sand in front. Both cameras frame it, 2D and 3D.
 */
export function championFrame(layout: Pick<ArenaLayout, 'pit'>): { x: number; y: number; w: number; h: number } {
    const { pit } = layout;
    const { w, up, down } = BALANCE.colosseumPresenter.champion.frame;
    // The gong's own column (`arenaLayout`'s `cx`), at its middle.
    const gongX = pit.x + Math.floor(pit.w / 2) + 0.5;
    return { x: gongX - w / 2, y: pit.y - up, w, h: up + down };
}

/**
 * The camera for a world rectangle inside a screen rectangle of a
 * `canvas`-sized game: the largest zoom step that fits, and the world point
 * the camera centres on so the rectangle lands centred in the view. The
 * canvas is the LIVE game size (1920 wide at 16:9, wider on a wider screen),
 * so it has no default: a guessed 1920 frames the pit in the left 1920 px of
 * a wider canvas. Steps
 * keep pixel art on clean multiples where they can (doc 64 §3.7: 3× opener,
 * 2× mid-card, 1.5× late).
 */
export function fitCamera(
    world: { x: number; y: number; w: number; h: number },
    view: { x: number; y: number; w: number; h: number },
    steps: readonly number[],
    canvas: { w: number; h: number },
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
