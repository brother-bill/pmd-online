/**
 * Where every piece of the dungeon HUD stands once the player has moved or
 * sized one: the rules of doc 116 §4, as one pure function over plain boxes
 * in design px. With nothing chosen it gives today's layout back untouched.
 *
 * It only ever answers for the room it is given and saves nothing, so a small
 * window never changes what the player chose (rule 7).
 */
import { HUD_EM_DESIGN_PX, type HudPieceId, type HudPlace } from '../../../../core/services/ui-settings/hud-piece-prefs';
import { clearBoxes, growRect } from '../../../../shared/lib/hud-obstacle/floating-panel-placement';
import { noticeRectsIntersect, type NoticeInsets, type NoticeRect } from '../../../../shared/lib/screen-notice/screen-notice-placement';
import { clamp } from '../../../../shared/lib/util/clamp';

/** The stored pieces, and the log, which keeps its own layout in the store. */
export type HudLayoutId = HudPieceId | 'log';

interface Size {
    readonly width: number;
    readonly height: number;
}

export interface HudLayoutPiece {
    /** Where the usual layout draws it in this room, at the size it has there. */
    readonly usual: NoticeRect;
    /** Where the player put it. */
    readonly place?: HudPlace | undefined;
    /** The size it is to have, where that is not its usual one. Other pieces keep clear of this much of it. */
    readonly size?: Size | undefined;
    /** The smallest it can be drawn where the room is short. Without it, it does not shrink. */
    readonly least?: Size | undefined;
    /** It shrinks without changing its shape: the map. */
    readonly keepsShape?: boolean;
    /** It stands where it is, before every other piece: the log in its corner or its dock, which the party panel stops over. */
    readonly fixed?: boolean;
    /**
     * The player hid it: it is in no other piece's way. Its box is where it
     * would stand if it were shown now, clear of them all, or its usual one
     * where there is no such room.
     */
    readonly hidden?: boolean;
    /** What it keeps from every other piece, even where it is put: the log's own, which is more than the HUD's. */
    readonly gap?: number;
    /** The height its content asks for. Over its own height it gets what is free, and scrolls the rest (rule 4). */
    readonly fullHeight?: number | undefined;
}

export interface HudLayoutInput {
    /** The HUD's box. */
    readonly box: Size;
    /** What every piece keeps off the box's edges: the gutter, a tablet's notch and home bar. */
    readonly edges: NoticeInsets;
    /** The three by three tiles round the leader. */
    readonly middle: NoticeRect;
    /** The pieces on the screen now. */
    readonly pieces: Readonly<Partial<Record<HudLayoutId, HudLayoutPiece>>>;
    /** The piece in the player's hand, its `place` where it is held: it lands on free room at its full size and pushes nothing (rule 1). */
    readonly held?: HudLayoutId | undefined;
    /** The story box of a scripted scene and its speaker's face, while one is up. */
    readonly story?: readonly NoticeRect[] | undefined;
}

export interface HudLayout {
    /** False for the usual layout: nothing is chosen, or a piece found no room (the held one cannot land there). */
    readonly arranged: boolean;
    readonly boxes: Readonly<Partial<Record<HudLayoutId, NoticeRect>>>;
    /** The pieces that fold away until the scene ends (rule 8). The usual layout folds by its own rules. */
    readonly away: readonly HudLayoutId[];
    /** The place to store for the held piece, where it landed. */
    readonly landed?: HudPlace;
}

/** Who takes its place first when the room is short (rule 6). */
export const HUD_LAYOUT_ORDER: readonly HudLayoutId[] = ['move-bar', 'vitals', 'minimap', 'party', 'log', 'requests', 'floor', 'toolbar'];

/** What a piece that has to give way keeps from its neighbor: the HUD frame's own gap. */
export const HUD_LAYOUT_GAP = 10;

/** Boxes are measured in whole screen px, so this much is neither an overlap nor too small. */
const SLACK = 1;

const width = (box: NoticeRect): number => box.right - box.left;
const height = (box: NoticeRect): number => box.bottom - box.top;
const sizeOf = (box: NoticeRect): Size => ({ width: width(box), height: height(box) });
const at = (left: number, top: number, size: Size): NoticeRect => ({ left, top, right: left + size.width, bottom: top + size.height });
const covers = (a: NoticeRect, b: NoticeRect): boolean => noticeRectsIntersect(growRect(a, -SLACK), b);
const apart = (a: NoticeRect, b: NoticeRect): number =>
    Math.hypot(a.left + a.right - b.left - b.right, a.top + a.bottom - b.top - b.bottom) / 2;

type Room = Pick<HudLayoutInput, 'box' | 'edges'>;

/** What a piece may stand in: the box less its edges. */
export const boundsOf = ({ box, edges }: Room): NoticeRect => ({
    left: edges.left,
    top: edges.top,
    right: box.width - edges.right,
    bottom: box.height - edges.bottom,
});

/** Moved no further than it takes to be wholly inside `room`. */
export function inside(room: NoticeRect, box: NoticeRect): NoticeRect {
    const size = sizeOf(box);
    return at(clamp(box.left, room.left, room.right - size.width), clamp(box.top, room.top, room.bottom - size.height), size);
}

/** The place to store for a piece that stands at `box`. */
export function hudPlaceOf(box: NoticeRect, room: Room): HudPlace {
    const bounds = boundsOf(room);
    const em = (px: number) => Math.round((Math.max(0, px) / HUD_EM_DESIGN_PX) * 10_000) / 10_000;
    const [left, right] = [box.left - bounds.left, bounds.right - box.right];
    const [top, bottom] = [box.top - bounds.top, bounds.bottom - box.bottom];
    return {
        ...(Math.abs(left - right) <= SLACK
            ? { x: 'middle', dxEm: 0 }
            : left < right ? { x: 'left', dxEm: em(left) } : { x: 'right', dxEm: em(right) }),
        ...(top <= bottom ? { y: 'top', dyEm: em(top) } : { y: 'bottom', dyEm: em(bottom) }),
    };
}

/** A piece of this size at that place, wholly on the screen. */
export function boxAt({ x, dxEm, y, dyEm }: HudPlace, size: Size, bounds: NoticeRect): NoticeRect {
    const [dx, dy] = [dxEm * HUD_EM_DESIGN_PX, dyEm * HUD_EM_DESIGN_PX];
    const left = { left: bounds.left + dx, middle: (bounds.left + bounds.right - size.width) / 2, right: bounds.right - dx - size.width }[x];
    return inside(bounds, at(left, y === 'top' ? bounds.top + dy : bounds.bottom - dy - size.height, size));
}

/** As large as `room` lets it be, or null where that is under its least. */
function fit(room: NoticeRect, size: Size, { least = size, keepsShape }: Pick<HudLayoutPiece, 'least' | 'keepsShape'>): Size | null {
    let [w, h] = [Math.min(size.width, width(room)), Math.min(size.height, height(room))];
    if (keepsShape) {
        const scale = Math.min(w / size.width, h / size.height);
        [w, h] = [size.width * scale, size.height * scale];
    }
    const enough = w >= Math.min(least.width, size.width) - SLACK && h >= Math.min(least.height, size.height) - SLACK;
    return enough ? { width: w, height: h } : null;
}

/** The one piece's turn: where it stands clear of `taken`, or null. */
function stand(id: HudLayoutId, piece: HudLayoutPiece, usual: NoticeRect, taken: readonly NoticeRect[], input: HudLayoutInput): NoticeRect | null {
    const bounds = boundsOf(input);
    const held = id === input.held;
    const { gap = 0 } = piece;
    const free = (box: NoticeRect) => !taken.some(other => covers(box, growRect(other, gap)));
    // Not chosen: where it always was, whatever else moved (rule 5).
    const untouched = !piece.place && !piece.size;
    if (untouched && free(usual)) return usual;

    const size = fit(bounds, piece.size ?? sizeOf(usual), held ? {} : piece);
    if (!size) return null;
    const place = piece.place ?? hudPlaceOf(usual, input);
    const wanted = boxAt(place, size, bounds);
    if (id === 'move-bar') {
        // The bottom edge's left, middle or right, whatever the middle needs.
        const three = (['left', 'middle', 'right'] as const).map(x => boxAt({ x, dxEm: 0, y: 'bottom', dyEm: 0 }, size, bounds));
        return three.filter(free).sort((a, b) => apart(a, wanted) - apart(b, wanted))[0] ?? null;
    }
    if (free(wanted) && !covers(wanted, input.middle)) return wanted;

    const stops = [...taken.map(box => growRect(box, Math.max(HUD_LAYOUT_GAP, gap))), growRect(input.middle, HUD_LAYOUT_GAP)];
    const spots = (region: NoticeRect, gives: Pick<HudLayoutPiece, 'least' | 'keepsShape'>) =>
        clearBoxes(region, stops).flatMap(room => {
            const fitted = fit(room, size, gives);
            return fitted ? [inside(room, boxAt(place, fitted, bounds))] : [];
        });
    const area = (box: NoticeRect) => width(box) * height(box);
    const nearest = (boxes: readonly NoticeRect[]) => [...boxes].sort((a, b) => apart(a, wanted) - apart(b, wanted) || area(b) - area(a))[0];
    const largest = (boxes: readonly NoticeRect[]) => [...boxes].sort((a, b) => area(b) - area(a) || apart(a, wanted) - apart(b, wanted))[0];
    if (held) return nearest(spots(bounds, {})) ?? null;
    return largest(spots(wanted, piece)) ?? nearest(spots(bounds, {})) ?? nearest(spots(bounds, piece)) ?? null;
}

/** As tall as its content asks, away from the edge it stands at and up to its neighbor (rule 4). */
function grow(box: NoticeRect, fullHeight: number, others: readonly NoticeRect[], input: HudLayoutInput): NoticeRect {
    if (fullHeight <= height(box)) return box;
    const bounds = boundsOf(input);
    const stops = [...others, input.middle].filter(other => other.left < box.right - SLACK && box.left + SLACK < other.right);
    if (hudPlaceOf(box, input).y === 'top') {
        const floor = Math.min(bounds.bottom, ...stops.filter(s => s.top >= box.bottom - SLACK).map(s => s.top - HUD_LAYOUT_GAP));
        return { ...box, bottom: Math.max(box.bottom, Math.min(box.top + fullHeight, floor)) };
    }
    const ceiling = Math.max(bounds.top, ...stops.filter(s => s.bottom <= box.top + SLACK).map(s => s.bottom + HUD_LAYOUT_GAP));
    return { ...box, top: Math.min(box.top, Math.max(box.bottom - fullHeight, ceiling)) };
}

/** See the module's note. */
export function layoutHud(input: HudLayoutInput): HudLayout {
    const { pieces, held } = input;
    const ids = HUD_LAYOUT_ORDER.filter(id => pieces[id]);
    const usual: Partial<Record<HudLayoutId, NoticeRect>> = {};
    for (const id of ids) usual[id] = pieces[id]!.usual;
    const asToday: HudLayout = { arranged: false, boxes: usual, away: [] };
    if (!ids.some(id => pieces[id]!.place || pieces[id]!.size)) return asToday;

    // Face rides on the bar until it is moved.
    const rides = pieces.toolbar !== undefined && !pieces.toolbar.place;
    const last = ids.filter(id => id === held || (held === 'move-bar' && rides && id === 'toolbar'));
    const shown = ids.filter(id => !pieces[id]!.hidden);
    const boxes: Partial<Record<HudLayoutId, NoticeRect>> = {};
    const take = (id: HudLayoutId): NoticeRect | null => {
        const piece = pieces[id]!;
        let from = piece.usual;
        const bar = boxes['move-bar'];
        if (id === 'toolbar' && rides && bar) {
            const [dx, dy] = [bar.right - usual['move-bar']!.right, bar.top - usual['move-bar']!.top];
            from = { left: from.left + dx, right: from.right + dx, top: from.top + dy, bottom: from.bottom + dy };
        }
        return stand(id, piece, from, Object.values(boxes), input);
    };
    let landed: HudPlace | undefined;
    // What is hidden has its turn when all the others stand.
    for (const turn of [shown, ids.filter(id => !shown.includes(id))]) {
        const first = turn.filter(id => pieces[id]!.fixed);
        for (const id of first) boxes[id] = pieces[id]!.usual;
        for (const id of [...turn.filter(each => !first.includes(each) && !last.includes(each)), ...last.filter(each => turn.includes(each))]) {
            const box = take(id);
            if (box) boxes[id] = box;
            else if (pieces[id]!.hidden && id !== held) boxes[id] = pieces[id]!.usual;
            else return asToday;
        }
        // Before it grows: that is away from the edge it was let go at.
        if (held && turn.includes(held)) landed = hudPlaceOf(boxes[held]!, input);
        for (const id of turn) {
            const others = ids.filter(each => each !== id && boxes[each]).map(each => boxes[each]!);
            boxes[id] = grow(boxes[id]!, pieces[id]!.fullHeight ?? 0, others, input);
        }
    }
    const { story } = input;
    return { arranged: true, boxes, away: story ? ids.filter(id => story.some(box => covers(boxes[id]!, box))) : [], ...(landed ? { landed } : {}) };
}
