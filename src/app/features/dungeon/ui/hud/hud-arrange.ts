/**
 * What the arrange mode does to one piece of the dungeon HUD (doc 116 §7): a
 * move, one of the nine places, a size. Plain boxes in design px over
 * `layoutHud`, so where a piece lands is the layout's own answer.
 */
import { HUD_EM_DESIGN_PX, type HudPieceId, type HudPiecePrefs, type HudPiecePrefsMap, type HudPlace } from '../../../../core/services/ui-settings/hud-piece-prefs';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { NoticeRect } from '../../../../shared/lib/screen-notice/screen-notice-placement';
import { clamp } from '../../../../shared/lib/util/clamp';
import type { HudArrangeView } from './hud-arranger';
import { boundsOf, hudPlaceOf, inside, layoutHud, type HudLayoutPiece } from './hud-layout';

/** The pieces the mode moves, in the order Q and E step through them. The others join in doc 116's step 4. */
export const HUD_ARRANGE_PIECES = ['minimap', 'requests'] as const satisfies readonly HudPieceId[];
export type HudArrangePiece = (typeof HUD_ARRANGE_PIECES)[number];

/** The nine places, as the panel draws them. */
export const HUD_NINE = [
    'top-left', 'top', 'top-right',
    'left', 'middle', 'right',
    'bottom-left', 'bottom', 'bottom-right',
] as const;
export type HudNine = (typeof HUD_NINE)[number];

/** What a size is changed along. The map keeps its shape, so it has only the one. */
export type HudSizeAxis = 'width' | 'height';
export const HUD_SIZE_AXES: Readonly<Record<HudArrangePiece, readonly HudSizeAxis[]>> = { minimap: ['width'], requests: ['width', 'height'] };

/** What is to be stored for a piece, and where it is drawn then. */
export interface HudChange {
    readonly change: { readonly [K in keyof HudPiecePrefs]?: HudPiecePrefs[K] | undefined };
    readonly box: NoticeRect;
}

/** As good as the same place or size, design px: pieces are measured in whole screen px. */
const SAME = 1.5;

const width = (box: NoticeRect): number => box.right - box.left;
const height = (box: NoticeRect): number => box.bottom - box.top;
const em = (px: number): number => Math.round((px / HUD_EM_DESIGN_PX) * 10_000) / 10_000;

export const shiftRect = (box: NoticeRect, dx: number, dy: number): NoticeRect => ({
    left: box.left + dx, top: box.top + dy, right: box.right + dx, bottom: box.bottom + dy,
});

export const sameBox = (a: NoticeRect, b: NoticeRect): boolean =>
    (['left', 'top', 'right', 'bottom'] as const).every(side => Math.abs(a[side] - b[side]) <= SAME);

/** The pieces of the mode that are on the screen. */
export const arrangeable = (view: HudArrangeView): HudArrangePiece[] => HUD_ARRANGE_PIECES.filter(id => view.boxes[id]);

/** Anything of it is the player's: its place or its size. */
export const isChanged = (pieces: HudPiecePrefsMap, id: HudPieceId): boolean => pieces[id] !== undefined;

/** Wholly on the screen, clear of its edges. */
export const onScreen = (view: HudArrangeView, box: NoticeRect): NoticeRect => inside(boundsOf(view.input), box);

const samePlace = (a: HudPlace, b: HudPlace): boolean =>
    a.x === b.x && a.y === b.y && Math.hypot(a.dxEm - b.dxEm, a.dyEm - b.dyEm) * HUD_EM_DESIGN_PX <= SAME;

/**
 * The piece let go at `at`: there, or on the nearest free place (rule 1).
 * Null where it cannot land at all. Back where it usually is, no place is
 * stored, so it counts as never moved.
 */
export function land(view: HudArrangeView, id: HudArrangePiece, at: NoticeRect): HudChange | null {
    const { input } = view;
    const piece = input.pieces[id];
    if (!piece) return null;
    const layout = layoutHud({ ...input, held: id, pieces: { ...input.pieces, [id]: { ...piece, place: hudPlaceOf(onScreen(view, at), input) } } });
    const box = layout.boxes[id];
    if (!layout.landed || !box) return null;
    const place = samePlace(layout.landed, hudPlaceOf(piece.usual, input)) ? undefined : layout.landed;
    return { change: { place }, box };
}

/** The piece as it is drawn, at one of the nine places. */
export function nineBox(view: HudArrangeView, id: HudArrangePiece, nine: HudNine): NoticeRect | null {
    const box = view.boxes[id];
    if (!box) return null;
    const bounds = boundsOf(view.input);
    const along = (start: number, end: number, size: number, share: number) => start + (end - start - size) * share;
    const left = along(bounds.left, bounds.right, width(box), nine.includes('left') ? 0 : nine.includes('right') ? 1 : 0.5);
    const top = along(bounds.top, bounds.bottom, height(box), nine.includes('top') ? 0 : nine.includes('bottom') ? 1 : 0.5);
    return shiftRect(box, left - box.left, top - box.top);
}

/** Which of the nine a box is in, for a screen reader: the third of the screen its middle is in. */
export function nineOf(view: HudArrangeView, box: NoticeRect): HudNine {
    const bounds = boundsOf(view.input);
    const third = (middle: number, start: number, end: number) => clamp(Math.floor((3 * (middle - start)) / (end - start)), 0, 2);
    const column = third((box.left + box.right) / 2, bounds.left, bounds.right);
    return HUD_NINE[3 * third((box.top + box.bottom) / 2, bounds.top, bounds.bottom) + column];
}

/** Which way the piece grows: away from the edges it stands at, and both ways from the center line. */
export function growsTo(view: HudArrangeView, id: HudArrangePiece): { readonly x: 'left' | 'both' | 'right'; readonly y: 'up' | 'down' } {
    const piece = view.input.pieces[id];
    const place = piece?.place ?? (piece ? hudPlaceOf(piece.usual, view.input) : undefined);
    return { x: place?.x === 'right' ? 'left' : place?.x === 'middle' ? 'both' : 'right', y: place?.y === 'bottom' ? 'up' : 'down' };
}

/**
 * The piece at another size, design px, held to what it can be. Null where
 * that draws nothing new: it is at its least or its most, or has no room. An
 * axis not named keeps what was chosen for it.
 */
export function resize(view: HudArrangeView, id: HudArrangePiece, to: { readonly width?: number; readonly height?: number }): HudChange | null {
    const { input, requestsWant } = view;
    const [piece, now] = [input.pieces[id], view.boxes[id]];
    if (!piece || !now) return null;
    const range = BALANCE.hudPieces[id];
    const own = piece.size ?? { width: width(piece.usual), height: height(piece.usual) };
    const wide = to.width === undefined ? own.width : clamp(to.width, range.least, range.most);
    const usualWidth = Math.abs(wide - width(piece.usual)) <= SAME;

    let sized: Pick<HudLayoutPiece, 'size' | 'fullHeight'>;
    let change: HudChange['change'] = to.width === undefined ? {} : { widthEm: usualWidth ? undefined : em(wide) };
    if (id === 'minimap') {
        sized = { size: usualWidth ? undefined : { width: wide, height: height(piece.usual) + (wide - width(piece.usual)) * view.mapRise } };
    } else {
        // All of the list is its own height: it is as tall as it asks again, whatever is added to it later.
        const chosen = to.height ?? (piece.fullHeight === undefined ? piece.size?.height : undefined);
        const high = chosen === undefined || chosen >= requestsWant - SAME ? undefined : Math.max(range.height, chosen);
        if (to.height !== undefined) change = { ...change, heightEm: high === undefined ? undefined : em(high) };
        sized = high !== undefined
            ? { size: { width: wide, height: high }, fullHeight: undefined }
            : { size: usualWidth ? undefined : { width: wide, height: requestsWant }, fullHeight: requestsWant };
    }
    const box = layoutHud({ ...input, pieces: { ...input.pieces, [id]: { ...piece, ...sized } } }).boxes[id];
    return !box || (Math.abs(width(box) - width(now)) <= SAME && Math.abs(height(box) - height(now)) <= SAME) ? null : { change, box };
}

/** One press of − or +. */
export function step(view: HudArrangeView, id: HudArrangePiece, axis: HudSizeAxis, by: 1 | -1): HudChange | null {
    const box = view.boxes[id];
    if (!box) return null;
    const px = by * BALANCE.hudPieces.stepPx;
    const next = resize(view, id, axis === 'width' ? { width: width(box) + px } : { height: height(box) + px });
    // Less never draws more, nor more less.
    const size = axis === 'width' ? width : height;
    return next && (size(next.box) - size(box)) * by > 0 ? next : null;
}

/** How large it is drawn, in hundredths of its usual width, or of the height its list asks for. */
export function percent(view: HudArrangeView, id: HudArrangePiece, axis: HudSizeAxis): number {
    const [box, usual] = [view.boxes[id], view.input.pieces[id]?.usual];
    if (!box || !usual) return 100;
    return Math.round((100 * (axis === 'width' ? width(box) : height(box))) / (axis === 'width' ? width(usual) : Math.max(1, view.requestsWant)));
}
