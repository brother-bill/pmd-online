import { MIN_GAME_ASPECT, gameWidthForViewport } from '../../components/phaser-game/game-aspect';

/**
 * How a dungeon floor uses a phone held upright: three previews behind the
 * Dev tools switches (docs/reference/dungeon-upright-phone), off by default.
 * With no option on, nothing here applies and the layout is today's.
 *
 * - `a`: the picture takes the room, the log keeps a few lines;
 * - `b`: today's wide picture, the log (or the band panel) takes the room;
 * - `c`: a 5:4 picture, the log (or the band panel) takes what is left.
 *
 * On a TALL phone all three stand in one order: picture, log, the row of
 * L / ! / START / R, then the stick and the face buttons (owner 2026-12-26).
 * A shorter one keeps today's: picture, row, log, stick and buttons.
 *
 * The heights themselves are the stylesheet's (phaser-game.component.scss).
 */
export type UprightOption = 'a' | 'b' | 'c';

export const UPRIGHT = {
    /**
     * The SMALL viewport height (100svh) a phone is tall from. The row's
     * controls take about 300, the log 160, and under 720 what is left for
     * the picture is hardly more than today's strip.
     */
    tallFromPx: 720,
    /** A tablet has the room as it is, and keeps today's layout. */
    maxWidthPx: 500,
} as const;

/**
 * The screen the layout is decided on: its width, and its height with the
 * browser's bars SHOWING (100svh), which hiding the address bar does not
 * change. Never `innerHeight`, which it does.
 */
export interface UprightScreen {
    readonly width: number;
    readonly height: number;
}

/** Where the game stands: a dungeon floor, a town map that fills the screen, or anywhere else. */
export type UprightPlace = 'floor' | 'town';

export interface UprightPlan {
    readonly option: UprightOption;
    readonly place: UprightPlace;
    /** The L / ! / START / R row stands just over the stick, the log above it. */
    readonly rowLow: boolean;
    /** The picture is taller than today's strip, so the game is sized to its box. */
    readonly grows: boolean;
    /** The band under the picture holds the map, the team or the bag. */
    readonly panel: boolean;
    /** The resting log is as tall as its band, and does not fold. */
    readonly logFills: boolean;
}

export function uprightPlan(
    option: UprightOption | null,
    place: UprightPlace | null,
    screen: UprightScreen | null,
    logHidden: boolean,
): UprightPlan | null {
    if (!option || !place || !screen || !(screen.width > 0) || screen.width > UPRIGHT.maxWidthPx) return null;
    const rowLow = screen.height >= UPRIGHT.tallFromPx;
    if (place === 'town') return { option, place, rowLow, grows: false, panel: false, logFills: false };
    // A short phone has room to give only while the log is hidden.
    const grows = option !== 'b' && (rowLow || logHidden);
    const panel = logHidden && (option === 'b' || (option === 'c' && rowLow));
    return { option, place, rowLow, grows, panel, logFills: rowLow && !logHidden };
}

/** A tile in game px at the dungeon's base zoom of 5, and the rows a 1080 px tall game shows of them. */
const BASE_TILE_PX = 120;
const SIDEWAYS_ROWS = 9;

/** What this phone shows of a floor turned on its side, in tiles: the most it may show upright. */
export interface SidewaysView {
    readonly across: number;
    readonly tiles: number;
}

export function sidewaysView(screen: UprightScreen): SidewaysView {
    const across = gameWidthForViewport(screen.width, screen.height, true) / BASE_TILE_PX;
    return { across, tiles: across * SIDEWAYS_ROWS };
}

/** Zoom steps of a picture that is not wide: finer than an eye tells, so hardly a tile is lost to rounding. */
const ZOOM_STEP = 0.05;

/**
 * The dungeon's resting zoom for a picture of this shape: `base` for every
 * picture 16:9 or wider, so nothing changes there. A taller one is zoomed so
 * that it shows no more tiles than the same phone on its side, and reaches no
 * further from the leader in any direction. Turning the phone gains nothing.
 */
export function uprightRestZoom(
    view: { readonly width: number; readonly height: number },
    sidewaysOf: () => SidewaysView | null,
    base: number,
    tilePx: number,
): number {
    if (!(view.width > 0) || !(view.height > 0) || view.width / view.height > MIN_GAME_ASPECT - 0.01) return base;
    const sideways = sidewaysOf();
    if (!sideways) return base;
    const total = Math.sqrt((view.width * view.height) / (tilePx * tilePx * sideways.tiles));
    const reach = Math.max(view.width, view.height) / (tilePx * sideways.across);
    return Math.ceil(Math.max(total, reach) / ZOOM_STEP - 1e-9) * ZOOM_STEP;
}
