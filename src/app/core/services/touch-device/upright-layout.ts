import { GAME_HEIGHT, MIN_GAME_ASPECT, gameWidthForViewport } from '../../components/phaser-game/game-aspect';

/**
 * How a dungeon floor uses a phone held upright (owner 2026-12-27; pictures
 * and tile counts in docs/reference/dungeon-upright-phone). It was the
 * sideways picture as a strip across the top, over an empty band.
 *
 * On a floor the order is: the picture, the row of L / ! / log / START / R,
 * then the stick and the face buttons. The log has no band of its own on any
 * of these phones: it rests on the picture's foot and opens over it, so the
 * picture takes all the room the buttons leave. The town's maps stand their
 * row in the same place on a tall phone, and under the picture on a shorter one.
 *
 * The heights themselves are the stylesheet's (phaser-game.component.scss).
 */
export const UPRIGHT = {
    /**
     * In town: the SMALL viewport height (100svh) a phone is tall from, where
     * the row stands low. A floor asks whether the row fits (`rowFits`).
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
    /** The L / ! / START / R row stands just over the stick, right under the picture. */
    readonly rowLow: boolean;
    /** The picture is taller than the strip, so the game is sized to its box. */
    readonly grows: boolean;
}

const within = (low: number, value: number, high: number): number => Math.min(Math.max(low, value), high);

/**
 * One face button on an upright screen, px, at the player's size (1 is the
 * usual one; Settings, Touch button size): never under 44, and grown only as
 * far as the stick and a short screen leave room. The stylesheet's
 * `--pmd-touch-face` is the same sum (upright-layout.spec.ts holds the two).
 */
export function uprightFacePx({ width, height }: UprightScreen, size = 1): number {
    const usual = within(48, width * 0.15, 72);
    const beside = (width - 28 - within(110, width * 0.34, 170)) / 3;
    const under = (height - 122 - width * 0.57) / 3;
    return Math.max(44, Math.min(usual * size, Math.max(usual, Math.min(beside, under))));
}

/**
 * What the touch buttons take of an upright screen, px: the deck's padding,
 * the row, and three face buttons with their gaps, as `--pmd-upright-deck`.
 */
export function uprightDeckPx(screen: UprightScreen, size = 1): number {
    return 122 + 3 * uprightFacePx(screen, size);
}

/** The row fits over the stick: what the buttons leave the picture is at least the strip it was. */
function rowFits(screen: UprightScreen, size: number): boolean {
    const { width, height } = screen;
    return height - uprightDeckPx(screen, size) >= (width * GAME_HEIGHT) / gameWidthForViewport(width, height, true);
}

export function uprightPlan(place: UprightPlace | null, screen: UprightScreen | null, size = 1): UprightPlan | null {
    if (!place || !screen || !(screen.width > 0) || screen.width > UPRIGHT.maxWidthPx) return null;
    if (place === 'town') return { place, rowLow: screen.height >= UPRIGHT.tallFromPx, grows: false };
    const rowLow = rowFits(screen, size);
    return { place, rowLow, grows: rowLow };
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
