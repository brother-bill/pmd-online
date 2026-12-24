/**
 * Where a quick wheel's cards stand on a computer (owner 2026-12-24: the
 * wheel "needs to fit within the HUD and not cover the other UI elements, so
 * ideally it should be squeezed together more"). The math alone, over plain
 * numbers, so unit specs hold it at every screen shape without a browser;
 * `quick-wheel-fit.ts` measures the page and applies the answer.
 *
 * A wheel is a set of cards and one hint line. A `WheelShape` is one way to
 * stand them, in em of the wheel's own font size round the wheel's middle, so
 * one shape is every size of itself. The shapes run from open to tight
 * (`moveWheelShapes`, `itemWheelShapes`): the cards keep their compass, and
 * only the room between them and their width change.
 *
 * `solveQuickWheel` picks the shape, the font size and the spot:
 * - no card and no hint touches a HUD piece grown by the margin, or leaves
 *   the bounds;
 * - the text is as large as it can be, from its natural size down in steps
 *   and never under `comfortFontPx`;
 * - a wheel nearer the middle of the screen is worth a little text size
 *   (`offCenterCost`), and an open shape a very little (`WheelShape.cost`);
 * - it stands round or beside the leader, whose facing is where a move goes,
 *   unless that would cost more text size than `leaderCost`.
 *
 * With no clear spot at that size the wheel stands over the panels round it
 * rather than shrink on (owner 2026-12-24: "it can overlap a little once its
 * that constrained"), by the same depth into each (`overlapALittle`): the
 * largest text from there down to `minFontPx` that keeps the depth under
 * `littleOverlapEm`, else the smallest at the least depth that fits.
 *
 * It answers null when even that would cover too much, and the wheel keeps
 * the stylesheet's compass on the edges of the screen (a very small window).
 */

import type { NoticeRect } from '../../../../shared/lib/screen-notice/screen-notice-placement';
import { growRect } from '../../../../shared/lib/hud-obstacle/floating-panel-placement';

export type WheelDir = 'up' | 'right' | 'down' | 'left';
export const WHEEL_DIRS: readonly WheelDir[] = ['up', 'right', 'down', 'left'];

/** The heights of one compass's four cards, em. */
export type CardHeights = Readonly<Record<WheelDir, number>>;

/** One way to stand a wheel's cards. Every length is em. */
export interface WheelShape {
    /** The width every card is given. */
    readonly cardWidth: number;
    /** The cards wear their short form (an item's icon and count on one line). */
    readonly compact: boolean;
    /** The width the hint is given. */
    readonly hintWidth: number;
    /** The cards' boxes round the wheel's middle, in the order the wheel draws them. */
    readonly cards: readonly NoticeRect[];
    readonly hint: NoticeRect;
    /** What standing tighter costs, as a share of the natural text size. */
    readonly cost: number;
}

/** What a card or the hint measures at a width, em: asked per shape, since text wraps. */
export interface WheelMeasure<Cards> {
    readonly cards: (cardWidth: number, compact: boolean) => Cards;
    readonly hint: (hintWidth: number) => number;
}

/** The room between two cards, and between a card and the hint, em. */
export const WHEEL_GAP_EM = 0.5;
/** The room an open compass keeps between its left and right cards, em: the hint stands there. */
const HOLE_EM = 6.5;
/** The card widths tried, widest first, em. */
const CARD_WIDTHS_EM: readonly number[] = [11, 8.5, 6.5];
/** The widest hint line, em: what the stylesheet gives it. */
const HINT_MAX_EM = 12.8;
/** What each narrower card width costs, as a share of the natural text size. */
const NARROW_COST = 0.01;
/** What the hint on its own line under the cards costs, the same way. */
const HINT_BELOW_COST = 0.01;
/** What cards with no room between them cost, the same way. */
const TIGHT_COST = 0.03;
/** What an item card's short form costs, the same way. */
const COMPACT_COST = 0.1;
/** What the item wheel's diamonds one over the other cost: on a pad they are side by side. */
const STACKED_COST = 0.3;

const box = (cx: number, cy: number, w: number, h: number): NoticeRect => ({
    left: cx - w / 2,
    top: cy - h / 2,
    right: cx + w / 2,
    bottom: cy + h / 2,
});

const shift = (rect: NoticeRect, dx: number, dy: number): NoticeRect => ({
    left: rect.left + dx,
    top: rect.top + dy,
    right: rect.right + dx,
    bottom: rect.bottom + dy,
});

/**
 * Three rows: up, then left and right with `hole` between them, then down.
 * `middle` is the height of what stands in the hole (0 for nothing).
 */
function threeRows(h: CardHeights, w: number, hole: number, middle: number): NoticeRect[] {
    const half = Math.max(h.left, h.right, middle) / 2 + WHEEL_GAP_EM;
    const side = (w + hole) / 2;
    return [box(0, -half - h.up / 2, w, h.up), box(side, 0, w, h.right), box(0, half + h.down / 2, w, h.down), box(-side, 0, w, h.left)];
}

/** Three columns: left, then up over down with `middle` between them, then right. */
function threeColumns(h: CardHeights, w: number, middle: number): NoticeRect[] {
    const half = middle > 0 ? middle / 2 + WHEEL_GAP_EM : WHEEL_GAP_EM / 2;
    const side = w + WHEEL_GAP_EM;
    return [box(0, -half - h.up / 2, w, h.up), box(side, 0, w, h.right), box(0, half + h.down / 2, w, h.down), box(-side, 0, w, h.left)];
}

/** The cards with the hint on a line of its own under them, all of it round the middle. */
function hintBelow(cards: readonly NoticeRect[], cardWidth: number, measure: (width: number) => number, cost: number): WheelShape {
    const bottom = Math.max(...cards.map(card => card.bottom));
    const top = Math.min(...cards.map(card => card.top));
    const width = Math.min(HINT_MAX_EM, Math.max(...cards.map(card => card.right)) - Math.min(...cards.map(card => card.left)));
    const height = measure(width);
    const dy = -(top + bottom + WHEEL_GAP_EM + height) / 2;
    return {
        cardWidth,
        compact: false,
        hintWidth: width,
        cards: cards.map(card => shift(card, 0, dy)),
        hint: shift(box(0, bottom + WHEEL_GAP_EM + height / 2, width, height), 0, dy),
        cost,
    };
}

/** The move wheel's shapes, open to tight. The cards are up, right, down, left. */
export function moveWheelShapes(measure: WheelMeasure<CardHeights>): WheelShape[] {
    return CARD_WIDTHS_EM.flatMap((w, i): WheelShape[] => {
        const h = measure.cards(w, false);
        const holeHint = HOLE_EM - 2 * WHEEL_GAP_EM;
        const holeHeight = measure.hint(holeHint);
        const columnHeight = measure.hint(w);
        const cost = i * NARROW_COST;
        return [
            { cardWidth: w, compact: false, hintWidth: holeHint, cards: threeRows(h, w, HOLE_EM, holeHeight), hint: box(0, 0, holeHint, holeHeight), cost },
            hintBelow(threeRows(h, w, HOLE_EM, 0), w, measure.hint, cost + HINT_BELOW_COST),
            hintBelow(threeRows(h, w, WHEEL_GAP_EM, 0), w, measure.hint, cost + TIGHT_COST),
            { cardWidth: w, compact: false, hintWidth: w, cards: threeColumns(h, w, columnHeight), hint: box(0, 0, w, columnHeight), cost: cost + TIGHT_COST },
            hintBelow(threeColumns(h, w, 0), w, measure.hint, cost + TIGHT_COST + HINT_BELOW_COST),
        ];
    });
}

/** The two diamonds of the item wheel: the d-pad's stands left of (or under) the face buttons'. */
export interface ItemCardHeights {
    readonly face: CardHeights;
    readonly dpad: CardHeights;
}

/**
 * The item wheel's shapes, open to tight. The cards are the face diamond's
 * four, then the d-pad diamond's four. Side by side the d-pad's stands on
 * the left, as on a pad; the last shape of each width stacks them, the face
 * buttons' above, as the stylesheet does on an upright screen. Each width is
 * tried with whole cards and with short ones, for a low window at 2x text.
 */
export function itemWheelShapes(measure: WheelMeasure<ItemCardHeights>): WheelShape[] {
    const forms = [false, true].flatMap(compact => CARD_WIDTHS_EM.map((w, i) => ({ compact, w, cost: i * NARROW_COST + (compact ? COMPACT_COST : 0) })));
    return forms.flatMap(({ compact, w, cost }): WheelShape[] => {
        const { face, dpad } = measure.cards(w, compact);
        const holeHint = HOLE_EM - 2 * WHEEL_GAP_EM;
        const holeHeight = measure.hint(holeHint);
        const beside = (hole: number, middle: number): NoticeRect[] => {
            const half = w + hole / 2 + WHEEL_GAP_EM / 2;
            return [
                ...threeRows(face, w, hole, middle).map(card => shift(card, half, 0)),
                ...threeRows(dpad, w, hole, middle).map(card => shift(card, -half, 0)),
            ];
        };
        const above = threeColumns(face, w, 0);
        const under = threeColumns(dpad, w, 0);
        const reach = Math.max(...above.map(card => card.bottom)) - Math.min(...under.map(card => card.top)) + WHEEL_GAP_EM;
        return [
            {
                cardWidth: w,
                compact,
                hintWidth: holeHint,
                cards: beside(HOLE_EM, holeHeight),
                hint: box(w + HOLE_EM / 2 + WHEEL_GAP_EM / 2, 0, holeHint, holeHeight),
                cost,
            },
            { ...hintBelow(beside(WHEEL_GAP_EM, 0), w, measure.hint, cost + TIGHT_COST), compact },
            { ...hintBelow([...above, ...under.map(card => shift(card, 0, reach))], w, measure.hint, cost + STACKED_COST), compact },
        ];
    });
}

export interface QuickWheelInput {
    /** Tried in order; a tie goes to the earlier one. */
    readonly shapes: readonly WheelShape[];
    /** The wheel's font size with nothing in the way, px. */
    readonly naturalFontPx: number;
    /** The smallest font size it shrinks to rather than cover a panel, px (`quickWheelFloor`). */
    readonly comfortFontPx: number;
    /** The smallest font size it may have at all, px (`quickWheelFloor`). */
    readonly minFontPx: number;
    /** Each step is this share of the one before. */
    readonly fontStep: number;
    /** The box nothing may leave, client px. */
    readonly bounds: NoticeRect;
    /** Where the wheel's middle would stand with nothing in the way, client px. */
    readonly center: { readonly x: number; readonly y: number };
    /** The HUD pieces to stay off, client px. */
    readonly obstacles: readonly NoticeRect[];
    /** The gap kept from every one of them, px. */
    readonly margin: number;
    /** What standing one screen height off the middle costs, as a share of the natural text size. */
    readonly offCenterCost: number;
    /** The leader on screen, client px, or null where nothing says. */
    readonly leader: NoticeRect | null;
    /** The most text size, as a share of the natural size, given up to leave the leader in sight. */
    readonly leaderCost: number;
    /** How deep over a panel still counts as a little, em: text shrinks on from `comfortFontPx` to stay under it. */
    readonly littleOverlapEm: number;
    /** The deepest it may stand over a panel at the smallest size, em. */
    readonly maxOverlapEm: number;
}

export interface QuickWheelLayout {
    readonly shape: WheelShape;
    readonly fontPx: number;
    /** Where the wheel's middle stands, client px. */
    readonly center: { readonly x: number; readonly y: number };
    /** How deep it stands over the panels round it, px: 0 where it covers none. */
    readonly overlapPx: number;
}

export interface QuickWheelFloorInput {
    /** The wheel's font size with nothing in the way, px. */
    readonly naturalFontPx: number;
    /** The player's UI size setting, 1 for normal. */
    readonly uiScale: number;
    /** Never under this, px. */
    readonly minFontPx: number;
    /** Never under this share of the size at the normal setting. */
    readonly minOfNormal: number;
    /** Never under this share of the size the player chose. */
    readonly minOfChosen: number;
}

/** A smallest size for the wheel's text on this screen at this setting, whole px; never over the natural size. */
export function quickWheelFloor({ naturalFontPx, uiScale, minFontPx, minOfNormal, minOfChosen }: QuickWheelFloorInput): number {
    const normal = naturalFontPx / Math.max(1, uiScale);
    return Math.min(naturalFontPx, Math.max(minFontPx, Math.round(normal * minOfNormal), Math.round(naturalFontPx * minOfChosen)));
}

/** The font sizes tried, largest first: the natural size, down by `step`, the smallest last. */
export function wheelFontSteps(natural: number, min: number, step: number): number[] {
    const floor = Math.min(natural, min);
    const sizes: number[] = [];
    // Whole px below the natural size, which the pixel font draws cleanest.
    for (let size = natural; size > floor; size = Math.floor(size * step)) sizes.push(size);
    sizes.push(floor);
    return sizes;
}

interface Scored {
    readonly layout: QuickWheelLayout;
    readonly score: number;
}

/** The largest clear layout nearest the middle, else the least overlap, else null: see the module's note. */
export function solveQuickWheel(input: QuickWheelInput): QuickWheelLayout | null {
    const over = bestLayout(input, input.obstacles);
    if (!over) return overlapALittle(input);
    if (!input.leader) return over.layout;
    // Half the panels' gap is plenty round a figure.
    const round = bestLayout(input, [...input.obstacles, growRect(input.leader, -input.margin / 2)]);
    return round && round.score >= over.score - input.leaderCost ? round.layout : over.layout;
}

function bestLayout(input: QuickWheelInput, avoid: readonly NoticeRect[]): Scored | null {
    const { bounds, center, naturalFontPx } = input;
    const obstacles = avoid
        .map(rect => growRect(rect, input.margin))
        .filter(o => o.left < bounds.right && bounds.left < o.right && o.top < bounds.bottom && bounds.top < o.bottom);
    const height = Math.max(1, bounds.bottom - bounds.top);
    const cheapest = Math.min(...input.shapes.map(shape => shape.cost));
    let best: Scored | null = null;
    let bestScore = -Infinity;
    for (const fontPx of wheelFontSteps(naturalFontPx, input.comfortFontPx, input.fontStep)) {
        const size = fontPx / naturalFontPx;
        // No smaller size can beat what is already in hand.
        if (size - cheapest <= bestScore) break;
        for (const shape of input.shapes) {
            const worth = size - shape.cost;
            if (worth <= bestScore) continue;
            const parts = partsPx(shape, fontPx);
            const spot = nearestClearSpot(parts, bounds, obstacles, center);
            if (!spot) continue;
            const score = worth - (input.offCenterCost * Math.hypot(spot.x - center.x, spot.y - center.y)) / height;
            if (score <= bestScore) continue;
            best = { layout: { shape, fontPx, center: spot, overlapPx: 0 }, score };
            bestScore = score;
        }
    }
    return best;
}

const partsPx = (shape: WheelShape, fontPx: number): NoticeRect[] =>
    [...shape.cards, shape.hint].map(part => ({
        left: part.left * fontPx,
        top: part.top * fontPx,
        right: part.right * fontPx,
        bottom: part.bottom * fontPx,
    }));

/** How much deeper over the panels a shape may stand to save its whole cost, em. */
const OVERLAP_PER_COST_EM = 5;
/** The share of a panel's width and height, on each side, that a wheel may stand over at most. */
const PANEL_GIVE = 0.35;

/** The largest text whose least overlap is a little, else the smallest text: see the module's note. */
function overlapALittle(input: QuickWheelInput): QuickWheelLayout | null {
    let last: QuickWheelLayout | null = null;
    for (const fontPx of wheelFontSteps(input.comfortFontPx, input.minFontPx, input.fontStep)) {
        last = leastOverlap(input, fontPx);
        if (last && last.overlapPx <= input.littleOverlapEm * fontPx) return last;
    }
    return last;
}

/**
 * At one text size, the shape and spot that stand the least over the
 * panels. Every panel gives way by the same depth on every side: first the
 * margin round it, then its own edge, never more than `PANEL_GIVE` of it, so
 * a thin one (HP and Belly) is not buried. The least such depth that lets a
 * shape in is the most even overlap there is.
 */
function leastOverlap(input: QuickWheelInput, fontPx: number): QuickWheelLayout | null {
    const { bounds, center, margin } = input;
    const panels = joinRiders(input.obstacles).filter(
        o => o.left < bounds.right && bounds.left < o.right && o.top < bounds.bottom && bounds.top < o.bottom,
    );
    const giving = (depth: number) =>
        panels.map(o => {
            if (depth <= 0) return growRect(o, -depth);
            const x = Math.min(depth, (o.right - o.left) * PANEL_GIVE);
            const y = Math.min(depth, (o.bottom - o.top) * PANEL_GIVE);
            return { left: o.left + x, top: o.top + y, right: o.right - x, bottom: o.bottom - y };
        });
    let best: QuickWheelLayout | null = null;
    let bestScore = Infinity;
    for (const shape of input.shapes) {
        const parts = partsPx(shape, fontPx);
        let deep = input.maxOverlapEm * fontPx;
        let spot = nearestClearSpot(parts, bounds, giving(deep), center);
        if (!spot) continue;
        // The least depth that still fits, to half a px.
        for (let shallow = -margin; deep - shallow > 0.5; ) {
            const depth = (deep + shallow) / 2;
            const at = nearestClearSpot(parts, bounds, giving(depth), center);
            if (at) [deep, spot] = [depth, at];
            else shallow = depth;
        }
        const score = deep / fontPx + shape.cost * OVERLAP_PER_COST_EM;
        if (score >= bestScore) continue;
        bestScore = score;
        best = { shape, fontPx, center: spot, overlapPx: Math.max(0, deep) };
    }
    return best;
}

const area = (rect: NoticeRect): number => (rect.right - rect.left) * (rect.bottom - rect.top);

/**
 * The panels, with what stands on one made part of it: the move cards inside
 * the bar, and the small controls that ride the log's top edge. On their own
 * they would each give way by the depth again, or not at all.
 */
export function joinRiders(rects: readonly NoticeRect[]): NoticeRect[] {
    const shared = (a: NoticeRect, b: NoticeRect) =>
        Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    const panels: NoticeRect[] = [];
    for (const rect of [...rects].sort((a, b) => area(b) - area(a))) {
        const hosts = panels.map((panel, i) => ({ i, on: shared(rect, panel) })).sort((a, b) => b.on - a.on);
        const host = hosts[0];
        const rides = host && host.on > 0 && (host.on >= area(rect) || area(rect) < area(panels[host.i]) / 4);
        if (!rides) {
            panels.push(rect);
            continue;
        }
        const panel = panels[host.i];
        panels[host.i] = {
            left: Math.min(panel.left, rect.left),
            top: Math.min(panel.top, rect.top),
            right: Math.max(panel.right, rect.right),
            bottom: Math.max(panel.bottom, rect.bottom),
        };
    }
    return panels;
}

/**
 * The spot nearest `want` where `parts`, moved there together, stay in
 * `bounds` and off every obstacle. Each part and obstacle forbid one box of
 * spots, and the nearest free spot stands on `want`'s own column or on a
 * side of such a box, so those columns are all it has to look at.
 */
export function nearestClearSpot(
    parts: readonly NoticeRect[],
    bounds: NoticeRect,
    obstacles: readonly NoticeRect[],
    want: { readonly x: number; readonly y: number },
): { x: number; y: number } | null {
    const minX = bounds.left - Math.min(...parts.map(p => p.left));
    const maxX = bounds.right - Math.max(...parts.map(p => p.right));
    const minY = bounds.top - Math.min(...parts.map(p => p.top));
    const maxY = bounds.bottom - Math.max(...parts.map(p => p.bottom));
    if (minX > maxX || minY > maxY) return null;
    const forbidden = parts
        .flatMap(p => obstacles.map(o => ({ left: o.left - p.right, right: o.right - p.left, top: o.top - p.bottom, bottom: o.bottom - p.top })))
        .filter(f => f.left < maxX && f.right > minX && f.top < maxY && f.bottom > minY)
        .sort((a, b) => a.top - b.top);
    const wantX = Math.min(Math.max(want.x, minX), maxX);
    const wantY = Math.min(Math.max(want.y, minY), maxY);
    const columns = [...new Set([wantX, minX, maxX, ...forbidden.flatMap(f => [f.left, f.right])])]
        .filter(x => x >= minX && x <= maxX)
        .sort((a, b) => Math.abs(a - want.x) - Math.abs(b - want.x));
    let best: { x: number; y: number } | null = null;
    let bestDistance = Infinity;
    for (const x of columns) {
        if (Math.abs(x - want.x) >= bestDistance) break;
        const y = nearestFree(
            forbidden.filter(f => f.left < x && x < f.right),
            minY,
            maxY,
            wantY,
        );
        if (y === null) continue;
        const distance = Math.hypot(x - want.x, y - want.y);
        if (distance < bestDistance) {
            best = { x, y };
            bestDistance = distance;
        }
    }
    return best;
}

/** The free height nearest `want` in a column, past the spans (sorted by top) that block it. */
function nearestFree(blocked: readonly { readonly top: number; readonly bottom: number }[], min: number, max: number, want: number): number | null {
    let above: number | null = want;
    let i = 0;
    while (i < blocked.length) {
        const top = blocked[i].top;
        let bottom = blocked[i].bottom;
        for (i++; i < blocked.length && blocked[i].top < bottom; i++) bottom = Math.max(bottom, blocked[i].bottom);
        if (top >= want || bottom <= want) continue;
        // The one run of spans `want` is in: out over its top, or under its foot.
        above = top >= min ? top : null;
        const below = bottom <= max ? bottom : null;
        if (above === null) return below;
        return below === null || want - above <= below - want ? above : below;
    }
    return above;
}
