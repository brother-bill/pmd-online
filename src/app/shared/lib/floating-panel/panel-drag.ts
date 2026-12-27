import type { NoticeRect } from '../screen-notice/screen-notice-placement';
import { collapsedDragRects, movedRect, resizedRect } from './panel-geometry';
import type { PanelFrame, ResizeInput } from './panel-geometry';

/** Which handle a drag came from: Move, or the Resize grip on the top-right corner. */
export type PanelDragKind = 'move' | 'resize';

/** What a drag draws now. */
export interface PanelDragStep {
    readonly drawn: NoticeRect;
    /** A resize has made a collapsed panel taller than its collapsed self. */
    readonly unfolded: boolean;
}

/**
 * One drag of a floating panel's handle (`libGameDragHandle`): where the
 * panel stood, and what a drop would save. The chat (#6128) and the café's
 * order slips share it, so both answer a pointer, a key and a pad alike.
 */
export class PanelDrag {
    /** What a drop saves: the expanded box, for a collapsed panel too. Null until it moved. */
    rect: NoticeRect | null = null;
    /** A resize of the collapsed panel that a drop now ends expanded, at `rect` (owner 2026-12-17). */
    expands = false;
    /**
     * Steps (keys, the d-pad, the stick) only: how far up the drag stood
     * after the step that first took it up, px, which was the expand
     * (`ResizeInput`). Null until a step goes up.
     */
    private firstUp: number | null = null;

    constructor(
        readonly kind: PanelDragKind,
        readonly start: NoticeRect,
        readonly frame: PanelFrame,
        /**
         * Set when it began on a collapsed panel: the expanded panel's
         * height, px, which is what a drop saves. The panel is drawn at its
         * own height meanwhile (`collapsedDragRects`, #6941 bug 1).
         */
        readonly expandedHeight: number | null = null,
    ) {}

    /** Movement since the drag began, held to the screen and the minimum size. `byPointer`: not a key's or a pad's step. */
    move(dx: number, dy: number, byPointer: boolean): PanelDragStep {
        if (this.expandedHeight === null) {
            this.rect = this.kind === 'move' ? movedRect(this.start, dx, dy, this.frame) : resizedRect(this.start, dx, dy, this.frame);
            return { drawn: this.rect, unfolded: false };
        }
        // A pointer's growth follows the grip and expands only past the
        // minimum; a key's or a pad's first step up expands it.
        if (!byPointer && this.firstUp === null && dy < 0) this.firstUp = -dy;
        const input: ResizeInput = byPointer ? { by: 'pointer' } : { by: 'step', firstUp: this.firstUp ?? 0 };
        const rects = collapsedDragRects(this.kind, this.start, this.expandedHeight, dx, dy, this.frame, input);
        this.rect = rects.expanded;
        this.expands = rects.expands;
        return { drawn: rects.drawn, unfolded: rects.unfolded };
    }
}
