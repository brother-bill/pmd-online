/**
 * The arithmetic of the layout on trial for a phone on its side
 * (`dungeon-sideways-trial.component.ts`), all in CSS px. Nothing here covers
 * anything else, at any HUD size, with the party panel folded or open.
 */

/** Between two pieces of the HUD. */
const GAP = 6;
/** Between HP and Belly and the floor counter under them. */
const STACK_GAP = 3;
/** The least the map is drawn, however little is left for it. */
export const TRIAL_MAP_MIN = 48;

type Edges = Pick<DOMRectReadOnly, 'left' | 'right' | 'top' | 'bottom'>;

interface Size {
    readonly width: number;
    readonly height: number;
}

export interface TrialTopRoom {
    /** Where the three buttons start: right of the party panel and its tab. */
    readonly start: number;
    /** What a lower row keeps clear of: L, the stick and the queued move's ring on its left, R on its right. */
    readonly left: readonly Edges[];
    readonly right: readonly Edges[];
    /** The top edge of HP and Belly, and of the map. */
    readonly top: number;
    /** The map's right edge, and how wide it would like to be. */
    readonly end: number;
    readonly map: number;
    /** The log's button, ! and START: as wide as all three, and where they end. */
    readonly buttons: { readonly width: number; readonly foot: number };
    readonly vitals: Size;
    /** The floor counter: as wide as it is on one line, and as tall as it is now. */
    readonly pill: Size;
    /** How tall the log's line is; 0 with none. */
    readonly log: number;
}

interface Spot {
    readonly x: number;
    readonly y: number;
}

export interface TrialTop {
    readonly map: number;
    readonly vitals: Spot;
    readonly pill: Spot;
    /** The widest the floor counter may be before it takes a second line. */
    readonly pillMax: number;
    /** The log's line, and where it ends. */
    readonly log: Spot & { readonly end: number };
    /** Under all of it: where the open log starts. */
    readonly under: number;
}

/**
 * The top of the screen, left to right: the party panel, the three buttons, HP
 * and Belly with the floor counter, the map. The three are on one line where
 * there is room; then the counter is under HP and Belly; then HP and Belly are
 * under the buttons, and the map gives up what is still missing.
 */
export function trialTop(at: TrialTopRoom): TrialTop {
    const { start, top, vitals, pill } = at;
    const after = start + at.buttons.width + GAP;
    const edge = at.end - at.map - GAP;
    const under = (...feet: number[]) => Math.max(at.buttons.foot, ...feet) + GAP;
    /** The left and right ends of what stands from `y` down, `height` tall. */
    const level = (y: number, height: number) => (box: Edges) => box.top < y + height && box.bottom > y;
    const rowStart = (y: number, height: number) => Math.max(start, ...at.left.filter(level(y, height)).map(box => box.right + GAP));
    const line = (x: number, y: number, map = at.map) => ({
        x: Math.max(x, rowStart(y, at.log)),
        y,
        end: Math.min(at.end - map - GAP, ...at.right.filter(level(y, at.log)).map(box => box.left - GAP)),
    });

    if (after + vitals.width + GAP + pill.width <= edge) {
        const foot = top + Math.max(vitals.height, pill.height);
        return {
            map: at.map,
            vitals: { x: after, y: top },
            pill: { x: after + vitals.width + GAP, y: top },
            pillMax: pill.width,
            log: line(after, foot + GAP),
            under: under(foot),
        };
    }
    if (after + Math.max(vitals.width, pill.width) <= edge) {
        const y = top + vitals.height + STACK_GAP;
        const below = under(y + pill.height);
        return {
            map: at.map,
            vitals: { x: after, y: top },
            pill: { x: after, y },
            pillMax: pill.width,
            log: line(start, below),
            under: below,
        };
    }
    const y = under(top + pill.height);
    const row = rowStart(y, vitals.height);
    // A long counter ("Hearty meal: 2 floors") takes a second line before it
    // takes the map's room: it may end a little past HP and Belly under it.
    const counter = Math.min(pill.width, Math.max(vitals.width + row - after + 10 * GAP, pill.width / 2));
    const needs = Math.max(after + counter, row + vitals.width) + GAP;
    const map = Math.min(at.map, Math.max(TRIAL_MAP_MIN, at.end - needs));
    const below = y + vitals.height + GAP;
    return {
        map,
        vitals: { x: row, y },
        pill: { x: after, y: top },
        pillMax: Math.max(pill.width / 2, at.end - map - GAP - after),
        log: line(start, below, map),
        under: below,
    };
}

/** A card's words, each as wide as it is in a 1px font. */
export interface TrialCard {
    /** The name's words: a line breaks between two of them. */
    readonly words: readonly number[];
    /** What is left of its PP (or the word for why it cannot be used), and the same with "/max". */
    readonly left: number;
    readonly full: number;
}

export interface TrialCardsRoom {
    /** What Items and Bag leave of the row. */
    readonly room: number;
    /** The HUD size's own text, and the smallest there may be. */
    readonly font: number;
    readonly minFont: number;
    readonly icon: number;
    /** Between two cards, and between two things in one. */
    readonly gap: number;
    /** A card's own two sides together. */
    readonly pads: number;
    /** A finger. */
    readonly least: number;
    /** One space in a 1px font. */
    readonly space: number;
}

export interface TrialCards {
    readonly font: number;
    /** Two lines: the name over its type and PP. */
    readonly tall: boolean;
    /** Whether a count has its "/max". */
    readonly full: boolean;
    readonly widths: readonly number[];
}

const sum = (list: readonly number[]) => list.reduce((total, one) => total + one, 0);

/** The narrowest two lines a name takes. */
function twoLines(words: readonly number[], space: number): number {
    const line = (part: readonly number[]) => sum(part) + space * Math.max(0, part.length - 1);
    let best = line(words);
    for (let cut = 1; cut < words.length; cut++) best = Math.min(best, Math.max(line(words.slice(0, cut)), line(words.slice(cut))));
    return best;
}

/**
 * The moves in one row: each on one line (type, name, PP) where all four names
 * fit, and with its name over its type and PP where one does not. The text is
 * the HUD size's, and smaller, down to `minFont`, only where the two-line
 * cards are still too wide for it.
 */
export function trialCards(moves: readonly TrialCard[], at: TrialCardsRoom): TrialCards {
    const room = at.room - at.gap * Math.max(0, moves.length - 1);
    const fit = (width: number) => Math.ceil(Math.max(at.least, width + at.pads));
    for (const full of [true, false]) {
        const widths = moves.map(({ words, ...pp }) =>
            fit(at.icon + 2 * at.gap + at.font * (sum(words) + at.space * (words.length - 1) + (full ? pp.full : pp.left))));
        if (sum(widths) <= room) return { font: at.font, tall: false, full, widths };
    }
    const share = Math.floor(room / Math.max(1, moves.length));
    for (let font = at.font; ; font = Math.max(at.minFont, font - 0.5)) {
        const needs = moves.map(move => fit(Math.max(font * twoLines(move.words, at.space), at.icon + at.gap + font * move.left)));
        const full = moves.every(move => at.icon + at.gap + font * move.full + at.pads <= share);
        if (needs.every(need => need <= share)) return { font, tall: true, full, widths: moves.map(() => share) };
        const spare = Math.floor((room - sum(needs)) / moves.length);
        if (spare >= 0) return { font, tall: true, full: false, widths: needs.map(need => need + spare) };
        // At the smallest text a word too long for its card breaks in two.
        if (font <= at.minFont) return { font, tall: true, full: false, widths: moves.map(() => share) };
    }
}
