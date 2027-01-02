/**
 * What the arrange mode does to one piece of the dungeon HUD (doc 116 §7): a
 * move, one of the nine places, a size. Plain boxes in design px over
 * `layoutHud`, so where a piece lands is the layout's own answer.
 */
import type { ChatLayout } from '../../../../core/services/ui-settings/chat-layout-prefs';
import type { MinimapSize } from '../../../../core/services/ui-settings/dungeon-hud-prefs';
import { HUD_EM_DESIGN_PX, type HudPiecePrefs, type HudPiecePrefsMap, type HudPlace } from '../../../../core/services/ui-settings/hud-piece-prefs';
import type { ChatUi } from '../../../../core/services/ui-settings/ui-settings.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { chatFooterWidth } from '../../../../shared/lib/floating-panel/panel-corner';
import { rectToLayout } from '../../../../shared/lib/floating-panel/panel-geometry';
import { growRect } from '../../../../shared/lib/hud-obstacle/floating-panel-placement';
import { noticeRectsIntersect, type NoticeRect } from '../../../../shared/lib/screen-notice/screen-notice-placement';
import { clamp } from '../../../../shared/lib/util/clamp';
import type { HudArrangeLog, HudArrangeView } from './hud-arranger';
import { HUD_LAYOUT_GAP, boundsOf, hudPlaceOf, inside, layoutHud, type HudLayoutId, type HudLayoutPiece } from './hud-layout';

/** All of them: what the rules stand is what the mode moves. */
export type HudArrangePiece = HudLayoutId;

/** The pieces in the order Q and E step through them: round the screen as they usually stand, from the top left. */
export const HUD_ARRANGE_PIECES: readonly HudArrangePiece[] = ['party', 'vitals', 'floor', 'minimap', 'requests', 'toolbar', 'move-bar', 'log'];

/** The nine places, as the panel draws them. */
export const HUD_NINE = [
    'top-left', 'top', 'top-right',
    'left', 'middle', 'right',
    'bottom-left', 'bottom', 'bottom-right',
] as const;
export type HudNine = (typeof HUD_NINE)[number];

/** What a size is changed along. The map keeps its shape, so it has only the one; what is not here is as large as its words. */
export type HudSizeAxis = 'width' | 'height';
const SIZE_AXES: Readonly<Partial<Record<HudArrangePiece, readonly HudSizeAxis[]>>> = {
    minimap: ['width'], requests: ['width', 'height'], party: ['width'], 'move-bar': ['width'], log: ['width', 'height'],
};
export const sizeAxes = (view: HudArrangeView, id: HudArrangePiece): readonly HudSizeAxis[] =>
    (id === 'move-bar' && !view.moves) || (id === 'party' && view.partyFolded) ? [] : id === 'log' && view.log?.opensTo ? ['width'] : (SIZE_AXES[id] ?? []);

/** What is to be stored for a piece, and where it is drawn then. */
export interface HudChange {
    readonly change: { readonly [K in keyof HudPiecePrefs]?: HudPiecePrefs[K] | undefined };
    /** The log's, which the chat keeps. */
    readonly log?: ChatLayout;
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
export const arrangeable = (view: HudArrangeView): HudArrangePiece[] => HUD_ARRANGE_PIECES.filter(id => view.boxes[id] && (id !== 'log' || view.log));

/** What the player chose for the HUD: the pieces' own, the log's, and the two whose hiding is another setting's (`UiSettingsService.hudHidden`). */
export interface HudChosen {
    readonly pieces: HudPiecePrefsMap;
    readonly log: ChatLayout | undefined;
    readonly chatUi: ChatUi;
    readonly minimap: MinimapSize;
}

/** HP and Belly are never hidden: their numbers are nowhere else (doc 116 §10). */
export const canHide = (id: HudArrangePiece): boolean => id !== 'vitals';

/** The player hid it. Of the bar, its moves. */
export const isHidden = ({ pieces, chatUi, minimap }: HudChosen, id: HudArrangePiece): boolean =>
    id === 'log' ? chatUi === 'hide' : id === 'minimap' ? minimap === 'hidden' : pieces[id]?.hidden === true;

/** Anything of it is the player's: its place, its size, or that it is hidden. */
export const isChanged = (chosen: HudChosen, id: HudArrangePiece): boolean =>
    (id === 'log' ? chosen.log : chosen.pieces[id]) !== undefined || isHidden(chosen, id);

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
    if (id === 'log') return landLog(view, at);
    const { input } = view;
    const piece = input.pieces[id];
    if (!piece) return null;
    const place = hudPlaceOf(onScreen(view, at), input);
    const held = (size: HudLayoutPiece['size']) => layoutHud({ ...input, held: id, pieces: { ...input.pieces, [id]: { ...piece, place, size } } });
    // The party panel asks for all of its height once it stands somewhere else.
    const bounds = boundsOf(input);
    const whole = id === 'party' ? { width: width(piece.usual), height: Math.min(piece.fullHeight ?? height(piece.usual), height(bounds)), ...piece.size } : piece.size;
    const tried = held(whole);
    const layout = tried.landed ? tried : held(piece.size);
    const box = layout.boxes[id];
    if (!layout.landed || !box) return null;
    // Face usually rides on the bar, wherever that is.
    const usual = id === 'toolbar' ? layoutHud({ ...input, pieces: { ...input.pieces, toolbar: { ...piece, place: undefined } } }).boxes.toolbar : undefined;
    if (samePlace(layout.landed, hudPlaceOf(usual ?? piece.usual, input))) return { change: { place: undefined }, box };
    return pushes(view, id, { ...piece, place: layout.landed, size: whole }) ? null : { change: { place: layout.landed }, box };
}

/**
 * Whether the piece, once it is kept so, takes the room of one that has its
 * turn after it (rule 6): then it is not free there, whatever it is now. One
 * that was not where it is meant to be may go back there.
 */
function pushes(view: HudArrangeView, id: HudArrangePiece, piece: HudLayoutPiece): boolean {
    const { input } = view;
    const kept = layoutHud({ ...input, pieces: { ...input.pieces, [id]: piece } });
    if (!kept.arranged) return true;
    return HUD_ARRANGE_PIECES.some(other => {
        const [was, is, its] = [view.boxes[other], kept.boxes[other], input.pieces[other]];
        // Face goes along with the bar.
        if (other === id || view.hidden.includes(other) || !was || !is || !its || (id === 'move-bar' && other === 'toolbar' && !its.place)) return false;
        const settled = its.place ? samePlace(hudPlaceOf(was, input), its.place) : sameBox(was, its.usual);
        return settled && (is.left > was.left + SAME || is.top > was.top + SAME || is.right < was.right - SAME || is.bottom < was.bottom - SAME);
    });
}

/**
 * A hidden piece shown again: where it was, or on the nearest free place where
 * another piece was put there since. Null where it has no room at all.
 */
export function reveal(view: HudArrangeView, id: HudArrangePiece): HudChange | null {
    const [piece, at] = [view.input.pieces[id], view.boxes[id]];
    if (!piece || !at) return null;
    const own = { ...piece, hidden: false };
    const pieces = { ...view.input.pieces, [id]: own };
    const shown = { ...view, input: { ...view.input, pieces }, hidden: view.hidden.filter(other => other !== id) };
    // With nothing chosen the usual layout has room for it.
    const chosen = Object.values(pieces).some(each => each.place ?? each.size);
    return !chosen || !pushes(shown, id, own) ? { change: {}, box: layoutHud(shown.input).boxes[id] ?? at } : land(shown, id, at);
}

/** Where the moves would be that are off the bar: beside it, on the side it grows to. */
export function hiddenMovesBox(view: HudArrangeView): NoticeRect | null {
    const bar = view.boxes['move-bar'];
    if (!bar || !view.hiddenMoves) return null;
    const bounds = boundsOf(view.input);
    return view.input.pieces['move-bar']?.place?.x === 'left'
        ? { ...bar, left: bar.right, right: Math.min(bounds.right, bar.right + view.hiddenMoves) }
        : { ...bar, left: Math.max(bounds.left, bar.left - view.hiddenMoves), right: bar.left };
}

/** Of the nine, where the piece can be put: the bar only along the bottom edge, where nothing is in its way. */
export function canStand(view: HudArrangeView, id: HudArrangePiece, nine: HudNine): boolean {
    if (id !== 'move-bar') return true;
    const at = nine.startsWith('bottom') ? nineBox(view, id, nine) : null;
    const landing = at && land(view, id, at);
    return !!landing && sameBox(landing.box, at);
}

/** The bar's next place to the left (-1) or the right, past one that is taken. */
export function besideBar(view: HudArrangeView, by: -1 | 1): NoticeRect | null {
    const now = view.boxes['move-bar'];
    if (!now) return null;
    const free = (['bottom-left', 'bottom', 'bottom-right'] as const).filter(nine => canStand(view, 'move-bar', nine)).map(nine => nineBox(view, 'move-bar', nine)!);
    return free.filter(box => (box.left - now.left) * by > SAME).sort((a, b) => (a.left - b.left) * by)[0] ?? null;
}

// ─── the log: its place is the chat's, its room the HUD's ───

/** What a log alone on the floor keeps from the pieces (`FloatingPanelPlacement`), so that it is drawn where it lands. */
const logGap = (view: HudArrangeView): number => BALANCE.chatFloat.marginPx * view.realPx;

const logLeast = (view: HudArrangeView, log: HudArrangeLog): { width: number; height: number } => ({
    width: log.frame.minSize.width * view.realPx, height: log.frame.minSize.height * view.realPx + log.head,
});

const inCorner = (view: HudArrangeView, box: NoticeRect): boolean => {
    const bounds = boundsOf(view.input);
    return Math.abs(box.left - bounds.left) <= SAME && Math.abs(box.bottom - bounds.bottom) <= SAME;
};

/** The log at `box`'s size and as near to it as the other pieces leave room, which stay where they are. */
function standLog(view: HudArrangeView, log: HudArrangeLog, box: NoticeRect, held: boolean): NoticeRect | null {
    const { input } = view;
    const corner = inCorner(view, box);
    const pieces: Partial<Record<HudArrangePiece, HudLayoutPiece>> = {};
    for (const id of HUD_ARRANGE_PIECES) {
        const at = view.boxes[id];
        // The party panel in its usual place stops over a log in the corner.
        if (at && id !== 'log' && !view.hidden.includes(id) && !(corner && id === 'party' && !input.pieces.party?.place)) pieces[id] = { usual: at, fixed: true };
    }
    // With the log out of its way the panel is as tall as it asks, down to the bar.
    const party = input.pieces.party;
    if (pieces.party && party?.fullHeight && !party.place) {
        const { usual } = pieces.party;
        const bar = view.boxes['move-bar'];
        const foot = bar && bar.left < usual.right ? bar.top - HUD_LAYOUT_GAP : boundsOf(input).bottom;
        pieces.party = { usual: { ...usual, bottom: Math.max(usual.bottom, Math.min(usual.top + party.fullHeight, foot)) }, fixed: true };
    }
    const least = logLeast(view, log);
    // In the corner it is cut to what the bar leaves. Elsewhere a short room makes it no narrower than its footer with the field in it.
    const narrowest = corner ? least.width : Math.max(least.width, Math.min(width(box), chatFooterWidth(log.frame.emPx, false) * view.realPx));
    const size = { width: width(box), height: corner ? Math.min(height(box), input.box.height * BALANCE.chatFloat.cornerMaxShare) : height(box) };
    const layout = layoutHud({
        ...input, held: held ? 'log' : undefined,
        pieces: { ...pieces, log: { usual: box, place: hudPlaceOf(box, input), size, least: { width: narrowest, height: Math.min(least.height, size.height) }, gap: logGap(view) } },
    });
    return (layout.arranged && layout.boxes.log) || null;
}

function logChange(view: HudArrangeView, log: HudArrangeLog, box: NoticeRect, onBar = false): HudChange {
    const { left, top, scale, head, frame, opensTo } = log;
    const bottom = top + box.bottom * scale;
    // Folded it keeps the height it opens to, as far as there is room over its foot.
    const high = opensTo === null
        ? (box.bottom - box.top - head) * scale
        : clamp(opensTo, frame.minSize.height, Math.max(frame.minSize.height, (box.bottom - boundsOf(view.input).top - head) * scale));
    const rect = { left: left + box.left * scale, top: bottom - high, right: left + box.right * scale, bottom };
    const corner = onBar ? { corner: true as const, overBar: true as const } : inCorner(view, box) ? { corner: true as const } : {};
    return { change: {}, log: { ...rectToLayout(rect, frame), ...corner }, box };
}

/** The log let go: in the corner when it was brought to it, beside the bar there, or as any other piece. */
function landLog(view: HudArrangeView, at: NoticeRect): HudChange | null {
    const { log, input } = view;
    const now = view.boxes.log;
    if (!log || !now) return null;
    const bounds = boundsOf(input);
    const held = log.line ? { ...at, top: at.bottom - BALANCE.hudPieces.log.folded - log.head } : at;
    // Folded, its foot is no higher than where it can open.
    const foot = log.opensTo === null ? 0 : bounds.top + logLeast(view, log).height - held.bottom;
    const away = (box: NoticeRect) => Math.max(Math.abs(box.left - bounds.left), Math.abs(box.bottom - bounds.bottom));
    const to = onScreen(view, foot > 0 ? shiftRect(held, 0, foot) : held);
    // A step out of the corner is never pulled back.
    if (away(to) <= BALANCE.chatFloat.cornerSnapPx * view.realPx && (away(to) <= SAME || away(to) < away(now))) {
        const box = standLog(view, log, shiftRect(to, bounds.left - to.left, bounds.bottom - to.bottom), false);
        if (box && inCorner(view, box)) return logChange(view, log, box);
    }
    const box = standLog(view, log, to, true) ?? standLog(view, log, to, false);
    return box && logChange(view, log, box);
}

/** The log at another size, on the edges it stands at, cut to what is free there. */
function resizeLog(view: HudArrangeView, to: { readonly width?: number; readonly height?: number }): HudChange | null {
    const { log, input } = view;
    const now = view.boxes.log;
    if (!log || !now) return null;
    if (log.onBar) return resizeLogOnBar(view, log, log.onBar, now, to);
    const bounds = boundsOf(input);
    const least = logLeast(view, log);
    const wide = clamp(to.width ?? width(now), least.width, width(bounds));
    const high = log.line ? BALANCE.hudPieces.log.folded + log.head
        : log.opensTo === null ? clamp(to.height ?? height(now), least.height, height(bounds)) : height(now);
    const { x, y } = growsTo(view, 'log');
    const left = { left: now.right - wide, both: (now.left + now.right - wide) / 2, right: now.left }[x];
    const top = y === 'up' ? now.bottom - high : now.top;
    const box = standLog(view, log, onScreen(view, { left, top, right: left + wide, bottom: top + high }), false);
    return !box || sameSize(box, now) ? null : logChange(view, log, box);
}

/**
 * The log where it rests on the bar: to the right and up, and it stays there.
 * The party panel in its usual place stops over it, as it does over the log's
 * usual size; every other piece keeps its place, and the leader's tiles are no
 * more covered than they were, or usually are.
 */
function resizeLogOnBar(
    view: HudArrangeView, log: HudArrangeLog, { least, past }: NonNullable<HudArrangeLog['onBar']>, now: NoticeRect,
    to: { readonly width?: number; readonly height?: number },
): HudChange | null {
    const { input } = view;
    const { left, bottom } = now;
    const boxOf = (wide: number, high: number): NoticeRect => ({ left, top: bottom - high, right: left + wide, bottom });
    const stops = HUD_ARRANGE_PIECES.flatMap(id => {
        const box = id === 'log' || id === 'move-bar' || view.hidden.includes(id) || (id === 'party' && !input.pieces.party?.place) ? undefined : view.boxes[id];
        // What it touches now it may go on touching.
        return box ? [{ box: { ...growRect(box, HUD_LAYOUT_GAP), left: box.left - HUD_LAYOUT_GAP - past }, kept: [now] }] : [];
    });
    stops.push({ box: growRect(input.middle, HUD_LAYOUT_GAP), kept: [now, boxOf(log.usual.width, log.usual.height)] });

    let [wide, high] = [width(now), height(now)];
    if (to.width !== undefined) {
        wide = clamp(to.width, least, Math.max(least, input.box.width * BALANCE.chatFloat.overBarMaxShare));
        for (const { box, kept } of stops) {
            if (!noticeRectsIntersect(boxOf(wide, high), box)) continue;
            wide = Math.min(wide, Math.max(box.left - left, ...kept.filter(each => high <= height(each) + SAME).map(width)));
        }
    }
    if (to.height !== undefined && log.opensTo === null) {
        const lowest = logLeast(view, log).height;
        high = clamp(to.height, lowest, Math.max(lowest, bottom + log.head - BALANCE.chatFloat.overBarTopEm * HUD_EM_DESIGN_PX));
        for (const { box, kept } of stops) {
            if (!noticeRectsIntersect(boxOf(wide, high), box)) continue;
            high = Math.min(high, Math.max(bottom - box.bottom, ...kept.filter(each => wide <= width(each) + SAME).map(height)));
        }
    }
    const box = boxOf(wide, high);
    return wide < least - SAME || high <= log.head || sameSize(box, now) ? null : logChange(view, log, box, true);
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

/** Which of the nine a box is in, for a screen reader: the third of the screen its middle is in. The bar has three places, and is too wide for thirds. */
export function nineOf(view: HudArrangeView, id: HudArrangePiece, box: NoticeRect): HudNine {
    if (id === 'move-bar') return ({ left: 'bottom-left', middle: 'bottom', right: 'bottom-right' } as const)[hudPlaceOf(box, view.input).x];
    const bounds = boundsOf(view.input);
    const third = (middle: number, start: number, end: number) => clamp(Math.floor((3 * (middle - start)) / (end - start)), 0, 2);
    const column = third((box.left + box.right) / 2, bounds.left, bounds.right);
    return HUD_NINE[3 * third((box.top + box.bottom) / 2, bounds.top, bounds.bottom) + column];
}

/** Which way the piece grows: away from the edges it stands at, and both ways from the center line. */
export function growsTo(view: HudArrangeView, id: HudArrangePiece): { readonly x: 'left' | 'both' | 'right'; readonly y: 'up' | 'down' } {
    if (id === 'log' && view.log?.onBar) return { x: 'right', y: 'up' };
    const piece = view.input.pieces[id];
    const at = id === 'log' ? view.boxes.log : piece?.usual;
    const place = piece?.place ?? (at ? hudPlaceOf(at, view.input) : undefined);
    return { x: place?.x === 'right' ? 'left' : place?.x === 'middle' ? 'both' : 'right', y: place?.y === 'bottom' ? 'up' : 'down' };
}

/**
 * The piece at another size, design px, held to what it can be. Null where
 * that draws nothing new: it is at its least or its most, or has no room. An
 * axis not named keeps what was chosen for it.
 */
export function resize(view: HudArrangeView, id: HudArrangePiece, to: { readonly width?: number; readonly height?: number }): HudChange | null {
    if (id === 'log') return resizeLog(view, to);
    if (id === 'move-bar') return resizeBar(view, to.width);
    if (id !== 'minimap' && id !== 'requests' && id !== 'party') return null;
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
    } else if (id === 'party') {
        const size = { width: wide, height: piece.fullHeight ?? own.height };
        sized = { size: usualWidth && !piece.place ? undefined : size };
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
    return !box || sameSize(box, now) ? null : { change, box };
}

const sameSize = (a: NoticeRect, b: NoticeRect): boolean => Math.abs(width(a) - width(b)) <= SAME && Math.abs(height(a) - height(b)) <= SAME;

/** The bar's moves take all of a change, and its right edge is its own (`BarSizer`), until a place is chosen for it. */
function resizeBar(view: HudArrangeView, to: number | undefined): HudChange | null {
    const { input, moves } = view;
    const [piece, now] = [input.pieces['move-bar'], view.boxes['move-bar']];
    if (!piece || !now || !moves || to === undefined) return null;
    const wide = clamp(moves.width + to - width(now), moves.least, moves.most);
    const usual = { ...piece.usual, left: piece.usual.left - (wide - moves.width) };
    const box = layoutHud({ ...input, pieces: { ...input.pieces, 'move-bar': { ...piece, usual } } }).boxes['move-bar'];
    return !box || sameSize(box, now) ? null : { change: { widthEm: wide >= moves.most - 0.5 ? undefined : em(wide) }, box };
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

/** How large it is drawn, in hundredths of its usual size, or of the height its list asks for. */
export function percent(view: HudArrangeView, id: HudArrangePiece, axis: HudSizeAxis): number {
    const [box, usual] = [view.boxes[id], view.input.pieces[id]?.usual];
    if (!box || !usual) return 100;
    if (id === 'log' && view.log) return Math.round((100 * (axis === 'width' ? width(box) : height(box))) / view.log.usual[axis]);
    if (id === 'move-bar' && view.moves) return Math.round((100 * width(box)) / (width(box) + view.moves.most - view.moves.width));
    return Math.round((100 * (axis === 'width' ? width(box) : height(box))) / (axis === 'width' ? width(usual) : Math.max(1, view.requestsWant)));
}
