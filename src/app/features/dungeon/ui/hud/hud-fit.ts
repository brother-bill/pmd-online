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
 * - `c`: the moves in one row beside the eight slots in two rows of four;
 * - `d1` and `d2`: `b`'s cards with the eight slots open beside them, and the
 *   log one line over the bar. They differ on an upright phone, where the
 *   moves are always on screen: `d1` is one row whose items scroll sideways,
 *   `d2` a row of moves over a row of items.
 */
export type HudBarOption = 'a' | 'b' | 'c' | 'd1' | 'd2';

/**
 * Low on space, one rule for the whole HUD: a phone layout, a window
 * `UI_SHORT_WINDOW_MAX_HEIGHT_PX` or less tall, or a box narrower than the
 * normal text size ever has in a window of the usual shape (`hudBoxTight`: a
 * text size over normal, or a window under about 820 CSS px wide). Browser
 * zoom makes the window shorter in CSS px, so it counts by itself. So does a
 * touch pad drawn over the picture's corners (`pad`), whatever the screen.
 */
export function hudLowOnSpace(at: { phone: boolean; shortWindow: boolean; box: HudBox | null; pad?: boolean }): boolean {
    return at.phone || at.shortWindow || (at.pad ?? false) || hudBoxTight(at.box);
}

/** How one option lays the bar and the log out. */
export interface HudBarPlan {
    readonly option: HudBarOption;
    /** Small buttons, no page count, Bag and Menu as icons. False: the bar as it is with room to spare. */
    readonly low: boolean;
    /** The move cards in one row: `tall` with every fact, `lean` with the name, type and PP; null the usual cards. */
    readonly cards: 'tall' | 'lean' | null;
    /**
     * The quick slots: one row, two rows of four, or behind one button;
     * `docked` two rows of four that a button folds; `scroll` one row that
     * scrolls sideways with Bag and Menu; null the usual strip.
     */
    readonly slots: 'row' | 'block' | 'button' | 'docked' | 'scroll' | null;
    /** No room beside the bar: the log rests as one line over it. */
    readonly logOver: boolean;
    /** An upright touch phone, whose L, R and START reach everything: no bar at all. */
    readonly away: boolean;
    /** An upright phone's moves, always drawn: in one row with the items, or in a row of their own. */
    readonly uprightMoves: 'beside' | 'over' | null;
    /** The one-line log has a chat button, and folds again once a line is sent. */
    readonly lineLog: boolean;
}

/** Under this box width there is no room for the log beside the bar. */
const LOG_BESIDE_WIDTH: Readonly<Record<HudBarOption, number>> = { a: 1500, b: 940, c: 1200, d1: Infinity, d2: Infinity };
/** From this box width `c` keeps the tall cards. */
const TALL_CARDS_WIDTH = 1700;

export function hudBarPlan(
    option: HudBarOption,
    at: { low: boolean; width: number; upright: boolean; uprightTouch: boolean },
): HudBarPlan {
    const rest = { option, low: at.low, cards: null, slots: null, logOver: false, away: false, uprightMoves: null, lineLog: false } as const;
    if (!at.low) return rest;
    if (at.upright) {
        if (option === 'd1' || option === 'd2') return { ...rest, slots: 'scroll', uprightMoves: option === 'd1' ? 'beside' : 'over' };
        return { ...rest, slots: option === 'b' ? 'button' : 'row', away: option === 'c' && at.uprightTouch };
    }
    const logOver = at.width > 0 && at.width < LOG_BESIDE_WIDTH[option];
    switch (option) {
        case 'a':
            return { ...rest, cards: 'lean', slots: 'row', logOver };
        case 'b':
            return { ...rest, cards: 'tall', slots: 'button', logOver };
        case 'c':
            return { ...rest, cards: at.width >= TALL_CARDS_WIDTH ? 'tall' : 'lean', slots: 'block', logOver };
        case 'd1':
        case 'd2':
            return { ...rest, cards: 'tall', slots: 'docked', logOver, lineLog: true };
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

/** Under this box height two rows of slots over the bar would reach HP, the map or the requests. */
const TWO_ROWS_HEIGHT = 680;
/** And under this one, one row would. */
const ONE_ROW_HEIGHT = 500;

/** Where the block of eight slots goes when the bar has no room for it. */
export type SlotsOverBar = 'block' | 'row' | 'popover' | null;

/**
 * Where the block of eight slots (`docked`) goes: null in the bar, beside four
 * cards still wide enough for a twelve-letter move name (in the smaller of its
 * two sizes); short of that room over the bar's right end, in two rows of
 * four, in a low box in one, and in the lowest only while asked for. `room` is the bar's row, design px.
 */
export function slotsOverBar(room: number, boxHeight: number, slot: number): SlotsOverBar {
    if (!(room > 0) || room >= 4 * 124 + 18 + 4 * slot + 160) return null;
    if (boxHeight > 0 && boxHeight < ONE_ROW_HEIGHT) return 'popover';
    return boxHeight < TWO_ROWS_HEIGHT && room >= 8 * (slot + 6) + 60 ? 'row' : 'block';
}

/** How much of the item at the edge of a row that scrolls may show: enough to see, and clearly cut. */
const CUT = { least: 0.25, most: 0.75 } as const;

/**
 * The gap between the items of a row that scrolls sideways, design px. Where
 * they do not all fit, the one at the edge is cut, which says that there is
 * more: the gap grows a little when the edge would fall between two items.
 * `view` is the row's width, `count` the items of `item` px.
 */
export function scrollGap(view: number, item: number, count: number, gap = 6): number {
    if (!(view > 0) || count * (item + gap) - gap <= view) return gap;
    const whole = Math.floor(view / (item + gap));
    const cut = (view - whole * (item + gap)) / item;
    if (whole < 1 || (cut >= CUT.least && cut <= CUT.most)) return gap;
    const before = cut > CUT.most ? whole : whole - 1;
    return before < 1 ? gap : (view - CUT.most * item) / before - item;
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
