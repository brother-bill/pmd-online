import { NO_INSETS, noticeRectsIntersect, placeScreenNotice, type NoticeRect } from '../../../../shared/lib/screen-notice/screen-notice-placement';
import type { FloorWaitFold } from '../../services/floor-wait/floor-wait.service';

/** The smallest text of the waiting screen, CSS px (a phone sheet's floor, doc 85 §5). */
export const FLOOR_WAIT_TEXT_MIN_PX = 14;
/** The gap to the picture's edges and to every other piece of the HUD, CSS px. */
const MARGIN_PX = 6;
/** How much of its size the text gives up at a time. */
const STEP = 0.1;
/** The most it gives up while the party cards, the map and the requests still stand: a player with large text chose it. */
const TEXT_BESIDE_FOLDS = 0.7;

export interface FloorWaitFitInput {
    /** The picture, client px. */
    readonly box: NoticeRect;
    /** The panel's size with its text at `text` times its usual size, client px. */
    readonly sizeAt: (text: number) => { readonly width: number; readonly height: number };
    /** The least `text` may be (`FLOOR_WAIT_TEXT_MIN_PX`). */
    readonly minText: number;
    /** What always stays: the bar with its Menu button, the touch buttons, the banners. */
    readonly stays: readonly NoticeRect[];
    /** What gives way at each `FloorWaitFold`, first to last. */
    readonly folds: readonly [readonly NoticeRect[], readonly NoticeRect[]];
}

export interface FloorWaitFit {
    readonly text: number;
    /** From the picture's top left corner, client px. */
    readonly left: number;
    readonly top: number;
    readonly fold: FloorWaitFold;
}

/**
 * Where the waiting screen's panel stands: the clear spot nearest the middle
 * of the picture, at the largest text that has one. Text at
 * `TEXT_BESIDE_FOLDS` or more is tried beside everything first; then the HUD
 * gives way, a step at a time, and the text may go down to its floor.
 */
export function fitFloorWait({ box, sizeAt, minText, stays, folds }: FloorWaitFitInput): FloorWaitFit {
    const floor = Math.min(1, minText);
    const texts: number[] = [];
    for (let text = 1; text > floor; text -= STEP) texts.push(text);
    texts.push(floor);

    let last: FloorWaitFit = { text: floor, left: 0, top: 0, fold: 2 };
    for (const fold of [0, 1, 2] as const) {
        const obstacles = [...stays, ...folds.slice(fold).flat()]
            .filter(rect => noticeRectsIntersect(rect, box))
            .map(({ left, top, right, bottom }) => ({
                left: left - box.left, top: top - box.top, right: right - box.left, bottom: bottom - box.top,
            }));
        for (const text of fold > 0 ? texts : texts.filter(size => size > TEXT_BESIDE_FOLDS - STEP / 2)) {
            const { left, top, clear } = placeScreenNotice({
                viewport: { width: box.right - box.left, height: box.bottom - box.top },
                insets: NO_INSETS,
                margin: MARGIN_PX,
                size: sizeAt(text),
                obstacles,
                anchor: { x: 0.5, y: 0.5 },
            });
            last = { text, left, top, fold };
            if (clear) return last;
        }
    }
    return last;
}
