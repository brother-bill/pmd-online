import { MIN_GAME_ASPECT, gameWidthForViewport } from '../../components/phaser-game/game-aspect';

/**
 * How a dungeon floor uses a phone held upright (owner 2026-12-27; pictures
 * and tile counts in docs/reference/dungeon-upright-phone). It was the
 * sideways picture as a strip across the top, over an empty band.
 *
 * On a TALL phone the order is: the picture, a short log, the row of L / ! /
 * START / R, then the stick and the face buttons. The picture takes all the
 * room the rest leaves, the log's too while the chat is hidden, and the
 * town's maps stand their row in the same place. A shorter phone keeps the
 * strip, the row under it and the log under that.
 *
 * The heights themselves are the stylesheet's (phaser-game.component.scss).
 */
export const UPRIGHT = {
    /**
     * The SMALL viewport height (100svh) a phone is tall from. The row's
     * controls take about 300, the log 160, and under 720 what is left for
     * the picture is hardly more than the strip.
     */
    tallFromPx: 720,
    /** A tablet has the room as it is, and keeps the strip. */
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
    readonly place: UprightPlace;
    /** The L / ! / START / R row stands just over the stick, the log above it. */
    readonly rowLow: boolean;
    /** The picture is taller than the strip, so the game is sized to its box. */
    readonly grows: boolean;
    /** The resting log is as tall as its band, and does not fold. */
    readonly logFills: boolean;
}

export function uprightPlan(
    place: UprightPlace | null,
    screen: UprightScreen | null,
    logHidden: boolean,
): UprightPlan | null {
    if (!place || !screen || !(screen.width > 0) || screen.width > UPRIGHT.maxWidthPx) return null;
    const rowLow = screen.height >= UPRIGHT.tallFromPx;
    if (place === 'town') return { place, rowLow, grows: false, logFills: false };
    // A short phone has room to give only while the log is hidden.
    return { place, rowLow, grows: rowLow || logHidden, logFills: rowLow && !logHidden };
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
