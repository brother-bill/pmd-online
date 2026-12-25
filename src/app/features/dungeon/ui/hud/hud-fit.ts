/**
 * How the dungeon HUD gives way when the player's text size leaves it short
 * of room (#7763, owner 2026-12-24: the panels themselves must fit at the
 * largest text size). Every length is design px: a bigger text size makes the
 * design box smaller, so a 1920x1080 window at the largest size lays out in
 * 960x540. The math alone, so a unit spec holds every window at every size.
 *
 * Nothing here applies at the normal text size on a computer, whose box is
 * never under 1920x1080, nor on a phone, which has layouts of its own
 * (`PhoneLayoutService`).
 */

/**
 * The bottom bar's shapes, roomiest first:
 * - `wide`: four cards in a row, all eight quick slots, Bag and Menu;
 * - `paired`: the cards two by two (name over key, type and PP), the rest as it was;
 * - `half`: and four quick slots to a page, two by two;
 * - `least`: and Bag and Menu as icons.
 */
export type HudBarStep = 'wide' | 'paired' | 'half' | 'least';

/**
 * The least room each shape needs with its cards still wide enough for a
 * twelve-letter move name. `wide` stands under the 1240 a 960x540 window
 * leaves at the normal text size, so no window changes there.
 */
const BAR_ROOM: readonly (readonly [HudBarStep, number])[] = [
    ['wide', 1200],
    ['paired', 800],
    ['half', 670],
];

/** The bar's shape for the width it has between the log and the screen's right edge. 0 (not measured yet) is `wide`. */
export function hudBarStep(room: number): HudBarStep {
    if (!(room > 0)) return 'wide';
    return BAR_ROOM.find(([, least]) => room >= least)?.[0] ?? 'least';
}

/** The HUD's design box. */
export interface HudBox {
    readonly width: number;
    readonly height: number;
}

/**
 * Narrower than any box the normal text size has (1920, less a hair for a
 * window that is not quite 16:9): only here does the frame lay out by the
 * rules of this file, so the normal size looks as it always has.
 */
const TIGHT_WIDTH = 1900;

export function hudBoxTight(box: HudBox | null): boolean {
    return box !== null && box.width > 0 && box.width < TIGHT_WIDTH;
}

/** Under this width HP and Belly stand one over the other: side by side they need the map's room. */
const NARROW_TOP_WIDTH = 1340;

export function hudTopNarrow(box: HudBox | null): boolean {
    return box !== null && box.width > 0 && box.width < NARROW_TOP_WIDTH;
}

/**
 * Under either of these the party panel, the log and the requests start
 * folded (`SNUG_HUD_FOLDS`), so the floor keeps the middle of the screen: the
 * largest text size on every window, and the one before it on a 16:9 one up
 * to 1920x1080.
 */
const SNUG_WIDTH = 1200;
const SNUG_HEIGHT = 650;

export function hudBoxSnug(box: HudBox | null): boolean {
    return box !== null && box.width > 0 && box.height > 0 && (box.width < SNUG_WIDTH || box.height < SNUG_HEIGHT);
}
