/**
 * How the dungeon HUD gives way when it is short of room (#7763; the bar's
 * layout, owner 2026-12-27). Lengths are design px unless a name says CSS px: a
 * bigger text size makes the design box smaller, so a 1920x1080 window at the
 * largest size lays out in 960x540. The math alone, so a unit spec holds
 * every window at every size.
 */

/** The HUD's design box. */
export interface HudBox {
    readonly width: number;
    readonly height: number;
}

/**
 * Narrower than any box the normal text size has (1920, less a hair for a
 * window that is not quite 16:9).
 */
const TIGHT_WIDTH = 1900;

export function hudBoxTight(box: HudBox | null): boolean {
    return box !== null && box.width > 0 && box.width < TIGHT_WIDTH;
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

// ─── The bottom bar's shape ───

/**
 * The bottom bar's shapes, by the room there is and never by the device:
 * - `roomy`: the four cards with every fact, the eight quick slots, Bag and
 *   Menu with their words, and the log beside it;
 * - `cards`: low on space (`hudLowOnSpace`): the cards in one row, the eight
 *   slots in two rows of four, Bag and Menu as icons, and the log on one line
 *   over the bar. Where the slots do not fit (`slotsFitBar`) one button opens
 *   them in a panel;
 * - `row`: small room (`hudRoomSmall`): one slim row, the four moves, the quick
 *   items, which scroll sideways, then Bag and Menu (`itemRow`).
 *
 * A touch phone on its side has a layout of its own (doc 69 §7).
 */
export type HudBarShape = 'roomy' | 'cards' | 'row';

/**
 * The picture is narrower than this many CSS px: too narrow for four cards
 * with their facts at every text size, so the bar is one slim row. Every phone
 * held upright is, and so is a computer's window made that small.
 */
export const SMALL_ROOM_PX = 720;
/** Once small, it takes this much more to go back, so that a window dragged along the edge does not flicker. */
const SMALL_ROOM_SLACK_PX = 24;

/** Whether `widthPx` CSS px of picture is small room, `was` being the answer until now. */
export function hudRoomSmall(widthPx: number, was: boolean): boolean {
    return widthPx > 0 && widthPx < SMALL_ROOM_PX + (was ? SMALL_ROOM_SLACK_PX : 0);
}

/**
 * Low on space, one rule for the whole HUD: a phone layout, a window `UI_SHORT_WINDOW_MAX_HEIGHT_PX` or less tall, a box narrower than the
 * normal text size ever has in a window of the usual shape (`hudBoxTight`: a
 * text size over normal, or a window under about 820 CSS px wide), or a touch
 * pad drawn over the picture's corners. Browser zoom makes the window
 * shorter in CSS px, so it counts by itself.
 */
export function hudLowOnSpace(at: { phone: boolean; shortWindow: boolean; pad: boolean; box: HudBox | null }): boolean {
    return at.phone || at.shortWindow || at.pad || hudBoxTight(at.box);
}

/** What the `cards` bar shares its width with: the cards' gaps and pads, then the arrows, Bag and Menu and theirs. */
const CARDS_BAR = { card: 124, gaps: 18, rest: 160 } as const;

/**
 * Whether the eight slots, `slot` design px each, have room in the bar beside
 * four cards still wide enough for a twelve-letter move name. `room` is the
 * bar's row; 0 (not measured yet) has it.
 */
export function slotsFitBar(room: number, slot: number): boolean {
    return !(room > 0) || room >= 4 * CARDS_BAR.card + CARDS_BAR.gaps + 4 * slot + CARDS_BAR.rest;
}

// ─── The slim row ───

/**
 * The slim row's numbers. `height` and `cell` (a button's width: an item, Bag
 * or Menu) are design px, 30 and 26 CSS px on a phone at the normal HUD size,
 * which scales them. The rest are CSS px, since they are what an eye and a
 * finger need: a target's floor, the gap, a move wide enough for "Thunder
 * Wave" at the text floor, and one that still fits "Double-Edge".
 */
const ROW = { height: 76, cell: 66, target: 24, gap: 2, move: 55, leastMove: 47, moves: 4, system: 2 } as const;

/** How the slim row shares its width. */
export interface ItemRow {
    /** A button's width, design px. */
    readonly cell: number;
    /** How many cells the item part is wide. With more items than that it scrolls, and an arrow stands on a cell at a side with more. */
    readonly cells: number;
}

/**
 * The slim row in `width` design px, for `items` quick items, where one CSS
 * px is `realPx` design px (owner 2026-12-27). The moves come first, then Bag
 * and Menu, which are always there, then as many items as fit. Four cells
 * (three items and an arrow) are kept while a move stays readable; at a
 * large HUD size, whose buttons are bigger, three.
 */
export function itemRow(width: number, items: number, realPx: number): ItemRow {
    const floor = ROW.target * realPx;
    const cell = Math.max(ROW.cell, floor);
    const room = (cells: number) => width - (ROW.moves + ROW.system + cells - 1) * ROW.gap * realPx;
    /** The widest a button can be with `cells` of them for items and each move `move` CSS px. */
    const widest = (cells: number, move: number) => (room(cells) - ROW.moves * move * realPx) / (cells + ROW.system);
    if (!(width > 0) || !(realPx > 0)) return { cell, cells: Math.min(items, 4) };
    for (let cells = items; cells > 4; cells--) {
        if (widest(cells, ROW.move) >= cell) return { cell, cells };
    }
    const few = Math.min(items, 4);
    const at = Math.min(cell, Math.max(widest(few, ROW.move), Math.min(floor, widest(few, ROW.leastMove))));
    if (few < 4 || at >= Math.max(floor, 0.8 * cell) - 0.5) return { cell: Math.max(floor, at), cells: few };
    return { cell: Math.max(floor, Math.min(cell, widest(3, ROW.move))), cells: 3 };
}

/**
 * The slim row's height, design px: `ROW.height`, which the HUD size scales, or
 * a little less where a short picture at the largest size would put it on HP
 * and Belly. Never under the target's floor.
 */
export function rowHeight(boxHeight: number, realPx: number): number {
    const own = boxHeight > 0 ? Math.min(ROW.height, 0.32 * boxHeight) : ROW.height;
    return Math.max(own, ROW.target * realPx);
}

/** Where the item part stands: `first` cells scrolled past, `cells` wide, `items` long. */
export interface RowScroll {
    readonly first: number;
    readonly cells: number;
    readonly items: number;
}

/** The items in sight, first and last: an arrow stands on the end cell of a side with more. */
export function inSight({ first, cells, items }: RowScroll): readonly [number, number] {
    const last = Math.min(items, first + cells) - 1;
    return [first > 0 ? first + 1 : 0, last < items - 1 ? last - 1 : last];
}

const held = (first: number, at: RowScroll) => Math.max(0, Math.min(first, at.items - at.cells));

/** Where an arrow's press scrolls to: on by the items in sight, none left out. */
export function rowPage(at: RowScroll, direction: 1 | -1): number {
    const [from, to] = inSight(at);
    // The cell before the first new item is the other arrow's.
    return held(direction > 0 ? to : from + 1 - at.cells, at);
}

/** Where to scroll to for item `item` to be in sight, clear of both arrows: no further than it takes. */
export function rowShow(at: RowScroll, item: number): number {
    const [from, to] = inSight(at);
    if (item < from) return held(item - 1, at);
    if (item > to) return held(item + 2 - at.cells, at);
    return at.first;
}

// ─── The top row ───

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

/** Between the map and the requests under it on a phone on its side: the frame's row gap there. */
const SIDE_GAP = 6;

/**
 * What the right side of a phone on its side needs over the touch button R,
 * design px from the frame's top. All of it is measured with no button in
 * mind, so the answer never turns on itself.
 */
export function sideRoom(at: {
    /** The map's own height less its drawing's: the plate, and any line of words under it. */
    round: number;
    /** Where the map ends. */
    mapFoot: number;
    /** The folded requests' height, 0 with none. */
    requests: number;
    /** Where the grid puts the requests. */
    requestsTop: number;
}): {
    /** What the map's drawing leaves of the room. */
    readonly under: number;
    /** Where the folded requests end. */
    readonly foot: number;
    /** How far up they can go. */
    readonly slack: number;
} {
    if (at.requests <= 0) return { under: at.round, foot: 0, slack: 0 };
    const card = at.requests + 2;
    return {
        under: at.round + SIDE_GAP + card,
        foot: at.requestsTop + card,
        slack: Math.max(0, at.requestsTop - at.mapFoot - SIDE_GAP),
    };
}

/** How much wider than the items button a move's card is, where both are as narrow as they get. */
const SLIM_CARD = 1.14;

/**
 * The most the items button of a sideways phone's row may be wide, and the
 * least a move's card, design px (#8414): `moves` cards and `others` side by
 * side in `room`, 3 CSS px between. Past it the last move was under the touch
 * buttons. The cards take what is left over. Null where there is nothing to fit.
 */
export function slimMost(room: number, moves: number, others: number, realPx: number): number | null {
    if (room <= 0 || moves + others <= 0) return null;
    return Math.max(0, Math.floor((room - 3 * realPx * (moves + others - 1)) / (SLIM_CARD * moves + others)));
}
