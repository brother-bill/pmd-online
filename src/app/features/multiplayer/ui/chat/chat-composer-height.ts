/**
 * How tall the desktop chat's composer may grow (#6128, item 3).
 *
 * Resting, the docked panel keeps its own rules (`--chat-dock-h`). Opened (a
 * click or tap on the footer, focus, T, Enter, pad SELECT) it used to keep
 * the base caps alone: 48dvh, or the on-screen keyboard's whole height.
 * Now it takes the LARGER of that limit and the free height in its own
 * columns, measured against the HUD pieces a floating panel must never
 * cover (`readHudObstacles`, `clearSpan`), with the dock's position as its
 * foot.
 *
 * - The foot stays put and the panel grows upward, by as much as the
 *   column above it is clear, less `BALANCE.chatComposerObstacleGapPx` from
 *   the nearest obstacle (and from the canvas box's edge), less the head
 *   that rides above the panel's box (the log's name tab, the fold arrow).
 * - If that room is smaller than the resting height (something already
 *   stands in the resting panel's column), it grows DOWNWARD from its top
 *   instead, by the free height below its top. Only when that beats the
 *   limit does the foot move (`drop`); otherwise the limit stands, as before.
 * - On a floor the party column counts at its natural foot
 *   (`HUD_PARTY_BLOCK_END_VAR`), not at the height its cap squeezes it to,
 *   so a full party leaves the composer the old limit, which squeezes the
 *   cards the way it always has, and never more than that.
 *
 * - A panel the player moved on a floor (`ownRoom`) is over pieces they moved
 *   too, which keep their places, so there the limit does not stand: with no
 *   room either way it is as tall as the column over its foot is clear, and
 *   never under the height it was placed at (its `min-height`).
 *
 * - Docked on a floor whose pieces the player moved (`ComposerRoom`), it
 *   takes the room there is over the bar (`composerRoom`): narrower, and along
 *   the bar, where a piece stands over the log. No piece moves for it.
 *
 * Desktop only (the dock's `corner` placement). The touch layouts, the side
 * panel and the portrait band keep their own rules.
 */

import {
    HUD_PARTY_BLOCK_END_VAR,
    HUD_PARTY_INLINE_END_VAR,
} from '../../../../shared/components/overlays/hud-dock/hud-dock.service';
import { clearBoxes, clearSpan, growRect, placeFloatingPanel } from '../../../../shared/lib/hud-obstacle/floating-panel-placement';
import { HUD_OBSTACLES_MOVED, HUD_OBSTACLE_ATTR, readHudObstacles } from '../../../../shared/lib/hud-obstacle/hud-obstacle';
import { clamp } from '../../../../shared/lib/util/clamp';
import type { NoticeRect } from '../../../../shared/lib/screen-notice/screen-notice-placement';

export interface ComposerHeightInput {
    /** The panel's columns, client px. */
    readonly left: number;
    readonly right: number;
    /** Where the panel's foot rests: the dock's position, client px. */
    readonly foot: number;
    /** The panel's height at rest, px. */
    readonly restingHeight: number;
    /** How far the panel's head rides above its box (the name tab, the fold arrow), px. */
    readonly headroom: number;
    /** Today's limit: 48dvh, or the on-screen keyboard's whole height, px. */
    readonly limit: number;
    /** What the panel must stay off (`readHudObstacles`, the party column at its natural foot). */
    readonly obstacles: readonly NoticeRect[];
    /** The canvas box within the viewport, client px. */
    readonly bounds: NoticeRect;
    /** The gap kept from every obstacle and from the bounds (`BALANCE.chatComposerObstacleGapPx`). */
    readonly margin: number;
    /** No more than the room there is, whatever the limit. */
    readonly ownRoom?: boolean;
}

export interface ComposerHeight {
    /** The composer's max-height, px. */
    readonly maxHeight: number;
    /** Which way it grows from where it rests. */
    readonly grows: 'up' | 'down';
    /**
     * How far the foot may move down, px: 0 growing up, or growing down
     * while the limit still beats the room below. Moved by this much, a
     * panel `maxHeight` tall keeps its resting top.
     */
    readonly drop: number;
}

/** The composer's height: see the module's note for the rule. */
export function composerHeight(input: ComposerHeightInput): ComposerHeight {
    const { left, right, foot, margin, limit } = input;
    const resting = Math.max(0, input.restingHeight);
    const bounds: NoticeRect = {
        left: input.bounds.left,
        top: input.bounds.top + margin,
        right: input.bounds.right,
        bottom: input.bounds.bottom - margin,
    };
    const rect: NoticeRect = { left, right, bottom: foot, top: foot - resting };
    const span = clearSpan(rect, input.obstacles, bounds, margin);
    const up = Math.max(0, span.above - Math.max(0, input.headroom));
    if (up >= resting) return { maxHeight: input.ownRoom ? up : Math.max(limit, up), grows: 'up', drop: 0 };
    const down = span.below;
    if (down > limit) return { maxHeight: down, grows: 'down', drop: Math.max(0, down - resting) };
    if (input.ownRoom) return { maxHeight: up, grows: 'up', drop: 0 };
    return { maxHeight: limit, grows: 'down', drop: 0 };
}

/** The least a docked composer may be, px: a whole footer wide, and that footer with a line over it. */
export interface ComposerLeast {
    readonly width: number;
    readonly height: number;
}

export interface ComposerRoomInput extends Omit<ComposerHeightInput, 'restingHeight' | 'ownRoom'> {
    readonly least: ComposerLeast;
    /** The tiles round the leader, client px: it leaves its own columns for there last. */
    readonly leader?: NoticeRect | null;
}

/**
 * Where a docked composer stands among pieces that keep their places, as tall
 * as it may grow. The first of these with room for `least`:
 *
 * 1. Its own columns, on the foot it rests on.
 * 2. Anywhere along the bar on that foot, off the leader.
 * 3. The nearest clear spot of the screen, off the leader.
 * 4. The same two over the leader.
 *
 * Each is tried with half the gap too before the next. With no room at all it
 * covers as little of the pieces as it can. On its foot it takes the largest
 * part, whose height counts only up to the limit: a tall gap is not taken over
 * a wide one.
 */
export function composerRoom(input: ComposerRoomInput): NoticeRect {
    const { left, right, foot, margin, bounds, least, limit, leader } = input;
    const wide = right - left;
    const minSize = { width: Math.min(least.width, wide), height: least.height };
    // The head rides over the panel's top, so what stands over it ends that much lower.
    const headroom = Math.max(0, input.headroom);
    const ceiling = bounds.top + margin + headroom;
    const lowered = (piece: NoticeRect) => ({ ...piece, bottom: piece.bottom + headroom });
    const pieces = input.obstacles.map(lowered);
    const offLeader = leader ? [...pieces, lowered(leader)] : pieces;
    const counted = (box: NoticeRect) => (box.right - box.left) * Math.min(limit, box.bottom - box.top);

    const onFoot = (from: number, to: number, obstacles: readonly NoticeRect[], gap: number): NoticeRect | null => {
        // What the resting log stands on is under its foot.
        const stops = obstacles.filter(piece => piece.top < foot - 1).map(piece => growRect(piece, gap));
        return clearBoxes({ left: from, right: to, top: ceiling, bottom: foot }, stops)
            .filter(box => box.bottom === foot && box.right - box.left >= minSize.width - 0.5 && box.bottom - box.top >= minSize.height)
            .map(box => {
                const start = clamp(left, box.left, Math.max(box.left, box.right - wide));
                return { ...box, left: start, right: Math.min(box.right, start + wide) };
            })
            .reduce<NoticeRect | null>((best, box) => (best && counted(best) >= counted(box) ? best : box), null);
    };
    const anywhere = (obstacles: readonly NoticeRect[], gap: number) =>
        placeFloatingPanel({
            viewport: { width: bounds.right, height: bounds.bottom },
            insets: { left: bounds.left + margin, top: ceiling, right: margin, bottom: margin },
            margin: gap,
            preferred: { left, right, top: foot - Math.max(limit, minSize.height), bottom: foot },
            minSize,
            obstacles,
        });
    const along = (obstacles: readonly NoticeRect[]) => (gap: number) => onFoot(bounds.left + margin, bounds.right - margin, obstacles, gap);
    const spot = (obstacles: readonly NoticeRect[]) => (gap: number) => {
        const { rect, clear } = anywhere(obstacles, gap);
        return clear ? rect : null;
    };
    for (const place of [(gap: number) => onFoot(left, right, pieces, gap), along(offLeader), spot(offLeader), along(pieces), spot(pieces)]) {
        const box = place(margin) ?? place(margin / 2);
        if (box) return box;
    }
    return anywhere(pieces, margin).rect;
}

/** What `measureComposerHeight` needs besides the DOM. */
export interface ComposerMeasure {
    readonly restingHeight: number;
    /** How far the panel is moved down right now (its applied `drop`), px. */
    readonly shift: number;
    readonly limit: number;
    readonly margin: number;
    readonly ownRoom?: boolean;
}

const px = (value: string): number | null => {
    const n = Number.parseFloat(value);
    return Number.isFinite(n) ? n : null;
};

/** What is round `panel` as it stands in the document: its box, its head, the marked HUD pieces, and the canvas box within the viewport. */
function surroundings(panel: HTMLElement, view: Window) {
    const own = panel.getBoundingClientRect();
    let headTop = own.top;
    for (const part of Array.from(panel.querySelectorAll<HTMLElement>('.log-head > *'))) {
        const rect = part.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) headTop = Math.min(headTop, rect.top);
    }
    const viewport: NoticeRect = { left: 0, top: 0, right: view.innerWidth, bottom: view.innerHeight };
    const box = panel.closest<HTMLElement>('#game-container');
    const boxRect = box?.getBoundingClientRect();
    const bounds: NoticeRect = boxRect
        ? {
              left: Math.max(viewport.left, boxRect.left),
              top: Math.max(viewport.top, boxRect.top),
              right: Math.min(viewport.right, boxRect.right),
              bottom: Math.min(viewport.bottom, boxRect.bottom),
          }
        : viewport;
    return { own, headroom: own.top - headTop, box, boxRect, bounds, obstacles: readHudObstacles(panel.ownerDocument, panel) };
}

/**
 * The composer's height for `panel` as it stands in the document: its own
 * columns, its foot (less `shift`, which is ours), its head, the marked HUD
 * pieces, the party column at its natural foot, and the canvas box
 * (`#game-container`) within the viewport.
 */
export function measureComposerHeight(panel: HTMLElement, measure: ComposerMeasure): ComposerHeight | null {
    const view = panel.ownerDocument.defaultView;
    if (!view) return null;
    const { own, headroom, box, boxRect, bounds, obstacles } = surroundings(panel, view);
    if (own.width <= 0) return null;
    // The party column at its natural foot: its own box is capped short of
    // the log, and would leave the composer the room the column gave up.
    const partyEnd = box ? px(box.style.getPropertyValue(HUD_PARTY_BLOCK_END_VAR)) : null;
    if (box && boxRect && partyEnd !== null) {
        const inlineEnd = px(box.style.getPropertyValue(HUD_PARTY_INLINE_END_VAR));
        obstacles.push({
            left: boxRect.left,
            top: boxRect.top,
            right: inlineEnd !== null ? boxRect.left + inlineEnd : own.right,
            bottom: boxRect.top + partyEnd,
        });
    }

    return composerHeight({
        left: own.left,
        right: own.right,
        foot: own.bottom - measure.shift,
        restingHeight: measure.restingHeight,
        headroom,
        limit: measure.limit,
        obstacles,
        bounds,
        margin: measure.margin,
        ownRoom: measure.ownRoom ?? false,
    });
}

/** The stylesheet's own least height of the docked panel, which a short room is under. */
const FLOOR_VAR = '--chat-dock-floor';
const ROOM_STYLES = ['max-width', 'max-height', 'translate', FLOOR_VAR] as const;

/** What the widget's panel is doing, for `ComposerHeightSizer.track`. */
export type ComposerState = 'composing' | 'resting' | 'off';

/**
 * Applies `measureComposerHeight` to the desktop panel while it composes, as
 * an inline `max-height` (and a `translate` when it grows down), and takes
 * both off again the moment it rests or leaves the desktop's corner.
 *
 * It re-measures on a window resize, on a marked HUD piece or the panel
 * changing size, on the canvas box's published reaches changing (the party
 * column's natural foot is one), and whenever the widget calls `track`
 * (opening, the keyboard, the scene changing). Every measure waits for the
 * next animation frame: a size written inside a ResizeObserver callback
 * would be a loop the browser reports as an error.
 */
export class ComposerHeightSizer {
    private panel: HTMLElement | null = null;
    private state: ComposerState = 'off';
    private ownRoom = false;
    private least: ComposerLeast | null = null;
    private leader: NoticeRect | null = null;
    /** `composerRoom`'s styles are on the panel. */
    private placed = false;
    private restingHeight = 0;
    private shift = 0;
    private applied: ComposerHeight | null = null;
    private frame: number | null = null;
    private readonly panelObserver: ResizeObserver | null;
    private obstacleObserver: ResizeObserver | null = null;
    private observedObstacles: Element[] = [];
    private boxObserver: MutationObserver | null = null;
    private watchedBox: HTMLElement | null = null;
    private readonly onResize = () => this.schedule();

    constructor(private readonly margin: number) {
        this.panelObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => this.schedule());
    }

    /** The panel now and what it is doing; measures on the next frame. Docked among pieces that keep their places, `least` is what it may come down to. */
    track(panel: HTMLElement | null, state: ComposerState, ownRoom = false, least: ComposerLeast | null = null, leader: NoticeRect | null = null): void {
        this.ownRoom = ownRoom;
        this.least = least;
        this.leader = leader;
        if (panel !== this.panel) {
            if (this.panel) {
                this.panelObserver?.unobserve(this.panel);
                this.clear(this.panel);
            }
            this.panel = panel;
            this.restingHeight = 0;
            if (panel) this.panelObserver?.observe(panel);
        }
        this.state = state;
        if (state !== 'composing') this.unwatch();
        this.schedule();
    }

    destroy(): void {
        if (this.frame !== null) cancelAnimationFrame(this.frame);
        this.frame = null;
        this.panelObserver?.disconnect();
        this.unwatch();
        if (this.panel) this.clear(this.panel);
        this.panel = null;
    }

    private schedule(): void {
        if (this.frame !== null || typeof requestAnimationFrame === 'undefined') return;
        this.frame = requestAnimationFrame(() => {
            this.frame = null;
            this.run();
        });
    }

    private run(): void {
        const panel = this.panel;
        if (!panel) return;
        if (this.state !== 'composing') {
            this.clear(panel);
            if (this.state === 'resting') {
                const height = panel.getBoundingClientRect().height;
                if (height > 0) this.restingHeight = height;
            }
            return;
        }
        this.watch(panel);
        if (this.least) {
            this.stand(panel, this.least);
            return;
        }
        if (this.placed) this.clear(panel);
        const limit = this.readLimit(panel);
        const resting = this.restingHeight > 0 ? this.restingHeight : (px(getComputedStyle(panel).minHeight) ?? 0);
        const next = measureComposerHeight(panel, { restingHeight: resting, shift: this.shift, limit, margin: this.margin, ownRoom: this.ownRoom });
        if (!next) {
            this.clear(panel);
            return;
        }
        // Down, the foot moves only as far as the panel's own height needs
        // to keep its resting top: a short draft does not hang lower.
        const height = panel.getBoundingClientRect().height;
        const shift = Math.round(Math.min(next.drop, Math.max(0, height - resting)));
        const maxHeight = Math.floor(next.maxHeight);
        if (this.applied?.maxHeight !== maxHeight) panel.style.maxHeight = `${maxHeight}px`;
        if (shift !== this.shift) panel.style.translate = shift > 0 ? `0 ${shift}px` : '';
        this.shift = shift;
        this.applied = { ...next, maxHeight };
    }

    /** In the room the pieces leave it: measured where the dock has it, with our styles off. */
    private stand(panel: HTMLElement, least: ComposerLeast): void {
        const view = panel.ownerDocument.defaultView;
        if (!view) return;
        const { style } = panel;
        const had = ROOM_STYLES.map(name => style.getPropertyValue(name));
        for (const name of ROOM_STYLES) style.removeProperty(name);
        const { maxHeight, minHeight } = getComputedStyle(panel);
        const [limit, floor] = [px(maxHeight) ?? 0, px(minHeight) ?? 0];
        const { own, headroom, bounds, obstacles } = surroundings(panel, view);
        ROOM_STYLES.forEach((name, i) => had[i] && style.setProperty(name, had[i]));
        if (own.width <= 0) return;
        const { left, right, bottom } = own;
        const room = composerRoom({ left, right, foot: bottom, headroom, limit, obstacles, bounds, margin: this.margin, least, leader: this.leader });
        const height = Math.floor(room.bottom - room.top);
        const [dx, dy] = [Math.round(room.left - left), Math.round(room.bottom - bottom)];
        const next = [`${Math.floor(room.right - room.left)}px`, `${height}px`, dx || dy ? `${dx}px ${dy}px` : '', height < floor ? `${height}px` : ''];
        ROOM_STYLES.forEach((name, i) => next[i] !== had[i] && (next[i] ? style.setProperty(name, next[i]) : style.removeProperty(name)));
        this.placed = true;
        this.applied = null;
        this.shift = 0;
    }

    /** Today's limit, the stylesheet's own max-height, read with ours off. */
    private readLimit(panel: HTMLElement): number {
        const ours = panel.style.maxHeight;
        panel.style.maxHeight = '';
        const limit = px(getComputedStyle(panel).maxHeight) ?? 0;
        panel.style.maxHeight = ours;
        return limit;
    }

    private clear(panel: HTMLElement): void {
        if (this.placed) for (const name of ROOM_STYLES) panel.style.removeProperty(name);
        this.placed = false;
        if (!this.applied && this.shift === 0) return;
        panel.style.maxHeight = '';
        panel.style.translate = '';
        this.applied = null;
        this.shift = 0;
    }

    /** Observes the window, the marked HUD pieces and the canvas box while composing. */
    private watch(panel: HTMLElement): void {
        if (!this.obstacleObserver) {
            window.addEventListener('resize', this.onResize);
            window.addEventListener(HUD_OBSTACLES_MOVED, this.onResize);
            if (typeof ResizeObserver !== 'undefined') this.obstacleObserver = new ResizeObserver(() => this.schedule());
        }
        // A piece whose box is its children's (display: contents) reports
        // nothing itself, so its children are observed beside it.
        const marked = Array.from(panel.ownerDocument.querySelectorAll(`[${HUD_OBSTACLE_ATTR}]`));
        const pieces = marked.flatMap(element => [element, ...Array.from(element.children)]);
        if (pieces.length !== this.observedObstacles.length || pieces.some((piece, i) => piece !== this.observedObstacles[i])) {
            for (const piece of this.observedObstacles) this.obstacleObserver?.unobserve(piece);
            for (const piece of pieces) this.obstacleObserver?.observe(piece);
            this.observedObstacles = pieces;
        }
        const box = panel.closest<HTMLElement>('#game-container');
        if (box !== this.watchedBox) {
            this.boxObserver?.disconnect();
            this.boxObserver = null;
            this.watchedBox = box;
            if (box && typeof MutationObserver !== 'undefined') {
                this.boxObserver = new MutationObserver(() => this.schedule());
                this.boxObserver.observe(box, { attributes: true, attributeFilter: ['style'] });
            }
        }
    }

    private unwatch(): void {
        if (this.obstacleObserver) {
            window.removeEventListener('resize', this.onResize);
            window.removeEventListener(HUD_OBSTACLES_MOVED, this.onResize);
        }
        this.obstacleObserver?.disconnect();
        this.obstacleObserver = null;
        this.observedObstacles = [];
        this.boxObserver?.disconnect();
        this.boxObserver = null;
        this.watchedBox = null;
    }
}
