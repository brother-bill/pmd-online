/**
 * The chat put in the screen's bottom-left corner by the player (owner,
 * 2026-12-31: "flush left with the little space they have left from their
 * abilities"). There it stands on the HUD's own left line and foot, at the
 * size they made it (`PanelLayout.corner`), beside the dungeon's bar where
 * the bar leaves it room. Pure functions over client px, like
 * `panel-geometry.ts`.
 */
import { BALANCE } from '../../config/balance.config';
import type { NoticeRect } from '../screen-notice/screen-notice-placement';
import type { PanelFrame } from './panel-geometry';
import type { PanelLayout } from './panel-layout';

/** The corner itself, and how much a panel may take there. */
export interface PanelCorner {
    readonly left: number;
    readonly bottom: number;
    readonly maxWidth: number;
    readonly maxHeight: number;
}

/** The narrowest the chat gets, client px: the one floor there is. */
export function chatMinWidth(emPx: number): number {
    return Math.max(BALANCE.chatFloat.minWidthPx, BALANCE.chatFloat.minWidthEm * emPx);
}

/**
 * The narrowest panel whose footer still has its field: the field's 120px,
 * the buttons beside it and the gaps, 44px ones on a touch screen. Under it
 * a resting footer has the button that opens the composer instead, and the
 * open composer is this wide.
 */
export function chatFooterWidth(emPx: number, touch: boolean): number {
    return touch ? 340 : 140 + 4.5 * emPx;
}

/** Whether a panel that wide fits in `room`, with a pixel for rounding. */
export function fitsCorner(widthEm: number, emPx: number, room: number): boolean {
    return Math.max(widthEm * emPx, chatMinWidth(emPx)) <= room + 1;
}

/** The saved size standing in the corner: on its left line and foot, no larger than it allows. */
export function cornerRect(layout: PanelLayout, corner: PanelCorner, frame: PanelFrame): NoticeRect {
    const least = frame.minSize;
    const width = Math.max(least.width, Math.min(layout.widthEm * frame.emPx, corner.maxWidth));
    const height = Math.max(least.height, Math.min(layout.heightEm * frame.emPx, corner.maxHeight));
    return { left: corner.left, top: corner.bottom - height, right: corner.left + width, bottom: corner.bottom };
}

/** How far a panel's own corner is from the screen's. */
const away = (rect: NoticeRect, corner: PanelCorner) => Math.max(Math.abs(rect.left - corner.left), Math.abs(rect.bottom - corner.bottom));

/**
 * Whether a move that began at `start` ended in the corner: near it, and
 * nearer than it began, so that a step out of the corner is never pulled back.
 */
export function entersCorner(start: NoticeRect, rect: NoticeRect, corner: PanelCorner): boolean {
    const now = away(rect, corner);
    return now <= BALANCE.chatFloat.cornerSnapPx && (now < 1 || now < away(start, corner));
}
