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

// ─── The layouts on trial for a HUD low on space (behind a developer switch) ───

/**
 * Which layout the bar tries where the HUD is low on space:
 * - `a`: one flat row, the four moves and the quick slots side by side;
 * - `b`: the moves at their full height, and one button that opens the eight slots;
 * - `c`: the moves in one row beside the eight slots in two rows of four.
 */
export type HudBarOption = 'a' | 'b' | 'c';

/**
 * Low on space, one rule for the whole HUD: a phone layout, a window
 * `UI_SHORT_WINDOW_MAX_HEIGHT_PX` or less tall, or a box narrower than the
 * normal text size ever has in a window of the usual shape (`hudBoxTight`: a
 * text size over normal, or a window under about 820 CSS px wide). Browser
 * zoom makes the window shorter in CSS px, so it counts by itself.
 */
export function hudLowOnSpace(at: { phone: boolean; shortWindow: boolean; box: HudBox | null }): boolean {
    return at.phone || at.shortWindow || hudBoxTight(at.box);
}

/** How one option lays the bar and the log out. */
export interface HudBarPlan {
    readonly option: HudBarOption;
    /** Small buttons, no page count, Bag and Menu as icons. False: the bar as it is with room to spare. */
    readonly low: boolean;
    /** The move cards in one row: `tall` with every fact, `lean` with the name, type and PP; null the usual cards. */
    readonly cards: 'tall' | 'lean' | null;
    /** The quick slots: one row, two rows of four, or behind one button; null the usual strip. */
    readonly slots: 'row' | 'block' | 'button' | null;
    /** No room beside the bar: the log rests as one line over it. */
    readonly logOver: boolean;
    /** An upright touch phone, whose L, R and START reach everything: no bar at all. */
    readonly away: boolean;
}

/** Under this box width there is no room for the log beside the bar. */
const LOG_BESIDE_WIDTH: Readonly<Record<HudBarOption, number>> = { a: 1500, b: 940, c: 1200 };
/** From this box width `c` keeps the tall cards. */
const TALL_CARDS_WIDTH = 1700;

export function hudBarPlan(
    option: HudBarOption,
    at: { low: boolean; width: number; upright: boolean; uprightTouch: boolean },
): HudBarPlan {
    if (!at.low) return { option, low: false, cards: null, slots: null, logOver: false, away: false };
    if (at.upright) {
        return {
            option,
            low: true,
            cards: null,
            slots: option === 'b' ? 'button' : 'row',
            logOver: false,
            away: option === 'c' && at.uprightTouch,
        };
    }
    const logOver = at.width > 0 && at.width < LOG_BESIDE_WIDTH[option];
    switch (option) {
        case 'a':
            return { option, low: true, cards: 'lean', slots: 'row', logOver, away: false };
        case 'b':
            return { option, low: true, cards: 'tall', slots: 'button', logOver, away: false };
        case 'c':
            return { option, low: true, cards: at.width >= TALL_CARDS_WIDTH ? 'tall' : 'lean', slots: 'block', logOver, away: false };
    }
}

/** A quick slot's side and how many stand in one row. */
export interface SlotRow {
    readonly size: number;
    readonly perPage: number;
}

/** What a row of slots shares its room with, design px: a card at its narrowest, and the gaps. */
const ROW = { cards: 4 * 100 + 18 + 18, arrow: 20, gap: 3, pads: 36, maxSlots: 8, least: 36, most: 48 } as const;

/**
 * The row of quick slots `room` design px has: as many of the eight as fit
 * beside the four moves, the two arrows, Bag and Menu, never a set number.
 * `least` is the smallest a slot may be and `arrow` a page arrow, which the
 * HUD size and the 24 CSS px floor decide.
 * On an upright phone there are no moves and no arrows in the row.
 */
export function slotRow(room: number, boxWidth: number, floor: { least: number; arrow: number }, upright: boolean): SlotRow {
    const size = Math.ceil(Math.max(floor.least, upright ? 0 : Math.min(ROW.most, Math.max(ROW.least, boxWidth * 0.031))));
    if (!(room > 0)) return { size, perPage: ROW.maxSlots };
    const gap = upright ? 6 : ROW.gap;
    const taken = upright ? 2 * (size + gap) + 14 : ROW.cards + 2 * (Math.max(floor.arrow, ROW.arrow) + gap) + 2 * (size + gap) + ROW.pads;
    const fit = Math.floor((room - taken + gap) / (size + gap));
    return { size, perPage: Math.min(ROW.maxSlots, Math.max(1, fit)) };
}

/** Where HP and Belly stand once the floor counter has the middle of the screen. */
export interface TopRow {
    /** `row` and `stack` stand left of the counter, the `under` ones below it. */
    readonly vitals: 'row' | 'stack' | 'under-row' | 'under-stack';
    /** How far from the middle an `under` one is moved to keep off the party panel and the map. */
    readonly shift: number;
    /** The widest the counter may be before it takes a second line. */
    readonly pillMax: number;
}

const TOP_GAP = 10;

/**
 * The top row with the floor counter on the screen's own center line. HP and
 * Belly give way to it: beside it on one line, then one over the other, then
 * under it. The counter itself only wraps, and only where the party panel or
 * the map would touch it. All lengths are design px from the frame's left.
 */
export function hudTopRow(at: {
    width: number;
    partyRight: number;
    mapLeft: number;
    pill: number;
    row: number;
    stack: number;
}): TopRow {
    const middle = at.width / 2;
    const half = Math.max(0, Math.min(middle - at.partyRight, at.mapLeft - middle) - TOP_GAP);
    const pillMax = Math.max(120, 2 * half);
    const left = middle - Math.min(at.pill, pillMax) / 2 - TOP_GAP - at.partyRight - TOP_GAP;
    if (left >= at.row) return { vitals: 'row', shift: 0, pillMax };
    if (left >= at.stack) return { vitals: 'stack', shift: 0, pillMax };
    const lane = at.mapLeft - at.partyRight - 2 * TOP_GAP;
    const vitals = lane >= at.row ? 'under-row' : 'under-stack';
    const own = vitals === 'under-row' ? at.row : at.stack;
    const most = at.mapLeft - TOP_GAP - own / 2;
    const least = at.partyRight + TOP_GAP + own / 2;
    const center = most < least ? most : Math.min(most, Math.max(least, middle));
    return { vitals, shift: Math.round(center - middle), pillMax };
}
