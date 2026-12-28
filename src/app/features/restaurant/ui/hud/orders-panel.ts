import { computed, signal } from '@angular/core';
import type { LibGameDragDelta, LibGameDragEnd } from '@singularity/ngx-ui';
import type { FloatingPanelId } from '../../../../core/services/ui-settings/panel-prefs';
import type { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { PanelDrag } from '../../../../shared/lib/floating-panel/panel-drag';
import type { PanelDragKind } from '../../../../shared/lib/floating-panel/panel-drag';
import { clampPanelRect, rectToLayout } from '../../../../shared/lib/floating-panel/panel-geometry';
import type { PanelFrame } from '../../../../shared/lib/floating-panel/panel-geometry';
import type { PanelLayout } from '../../../../shared/lib/floating-panel/panel-layout';
import { FloatingPanelPlacement } from '../../../../shared/lib/floating-panel/panel-placement';
import { safeViewport } from '../../../../shared/lib/hud-obstacle/floating-panel-placement';
import type { NoticeRect } from '../../../../shared/lib/screen-notice/screen-notice-placement';

/** How one place's order slips behave (the column on a computer, the open slip on a phone). */
export interface OrdersPanelOptions {
    readonly settings: UiSettingsService;
    readonly document: Document;
    id(): FloatingPanelId;
    panel(): HTMLElement | null;
    /** What the panel is positioned in, which it never leaves: the canvas's box, or the HUD's design box. */
    room(): HTMLElement | null;
    /** What the panel holds, while its height is its content's: the slip is never cut, and folds to its head. Null (or absent) for a box that keeps the size it is given. */
    content?(): HTMLElement | null;
    /** The height it opens to when it is first moved folded, `em`: a box given its size by its stylesheet. */
    fullHeightEm?(): number;
    /** Kept clear at the room's top (the café's bar), in the room's own px. */
    clearTop(): number;
    /** The smallest panel, in its own `em`. */
    readonly min: { readonly widthEm: number; readonly heightEm: number };
    /** The gap kept from every marked HUD piece, client px. */
    readonly margin: number;
    /** Where it stands until the player moves it; absent: where its stylesheet puts it. */
    place?(bounds: NoticeRect, height: number, emPx: number): NoticeRect;
    /** Say a line politely. */
    say(key: string): void;
}

/**
 * The café's order slips as a panel the player can move, resize and fold
 * (owner, 2026-12-25: "movable/resizable like the chat log"), on the chat's
 * own geometry, placement and drag (`shared/lib/floating-panel/`). What the
 * player chose is kept per device and per place (`panel-prefs.ts`).
 */
export class OrdersPanel {
    readonly folded = computed(() => this.options.settings.panel(this.options.id()).folded === true);
    readonly dragging = signal(false);

    private readonly live = signal<NoticeRect | null>(null);
    /** The room's corner and scale, client px: the design box is drawn scaled. */
    private readonly origin = signal({ left: 0, top: 0, scale: 1 }, { equal: (a, b) => a.left === b.left && a.top === b.top && a.scale === b.scale });
    private drag: PanelDrag | null = null;
    /** Its corner as a fold was pressed: it stays there, rather than sliding with its new height. */
    private corner: { readonly left: number; readonly top: number } | null = null;
    private readonly placement: FloatingPanelPlacement;

    constructor(private readonly options: OrdersPanelOptions) {
        this.placement = new FloatingPanelPlacement({
            document: options.document,
            margin: options.margin,
            panel: () => options.panel(),
            layout: () => this.layout(),
            frame: panel => this.frame(panel),
            alsoWatch: () => [options.room(), options.content?.() ?? null],
        });
    }

    /** The panel's inline box in the room's px, or null for its stylesheet's place. */
    readonly style = computed((): Record<string, string> | null => {
        const rect = this.live() ?? this.placement.placed()?.rect;
        if (!rect) return null;
        const { left, top, scale } = this.origin();
        // Whole px: a saved place is a fraction of the screen, and text on a half pixel is soft.
        const px = (value: number) => `${Math.round(value / scale)}px`;
        const height = px(rect.bottom - rect.top);
        return {
            left: px(rect.left - left),
            top: px(rect.top - top),
            width: px(rect.right - rect.left),
            // A slip grows with what it holds; the column is the box it is given.
            ...(this.folded() && this.options.content ? {} : this.options.content?.() ? { 'min-height': height } : { height }),
        };
    });

    /** Find its place again: the slip opened, folded, or the player's choice changed. */
    solve(): void {
        const panel = this.options.panel();
        if (!panel) return;
        const { corner } = this;
        this.corner = null;
        const id = this.options.id();
        const saved = this.options.settings.panel(id).layout;
        if (corner && saved) {
            const frame = this.frame(panel);
            const height = this.height(saved, frame, panel);
            const next = rectToLayout({ ...corner, right: corner.left + saved.widthEm * frame.emPx, bottom: corner.top + height }, frame);
            this.options.settings.setPanelLayout(id, { ...saved, x: next.x, y: next.y });
        }
        this.placement.solve();
    }

    destroy(): void {
        this.placement.destroy();
    }

    toggleFold(): void {
        const at = this.options.panel()?.getBoundingClientRect();
        this.corner = at ? { left: at.left, top: at.top } : null;
        this.options.settings.setPanelFolded(this.options.id(), !this.folded());
    }

    dragStart(kind: PanelDragKind): void {
        const panel = this.options.panel();
        if (!panel || this.drag) return;
        this.drag = new PanelDrag(kind, this.startRect(panel), this.frame(panel));
        this.dragging.set(true);
    }

    /**
     * Where it stands as a drag begins: its solved place, which the box on
     * screen may not show yet when one arrow press follows another at once.
     * Folded, its height is its head's, as drawn.
     */
    private startRect(panel: HTMLElement): NoticeRect {
        const { left, top, right, bottom } = panel.getBoundingClientRect();
        const at = this.placement.placed()?.rect;
        if (!at) return { left, top, right, bottom };
        return this.folded() ? { ...at, bottom: at.top + (bottom - top) } : at;
    }

    dragMove({ dx, dy }: LibGameDragDelta, byPointer: boolean): void {
        if (!this.drag) return;
        // Folded, only its width can change: its height is its head's.
        const up = this.drag.kind === 'resize' && this.folded() ? 0 : dy;
        this.live.set(this.drag.move(dx, up, byPointer).drawn);
    }

    dragEnd({ committed }: LibGameDragEnd): void {
        const drag = this.drag;
        if (!drag) return;
        this.drag = null;
        this.dragging.set(false);
        if (committed && drag.rect) {
            const next = rectToLayout(clampPanelRect(drag.rect, drag.frame), drag.frame);
            const id = this.options.id();
            // A folded slip keeps the height it opens to.
            const height = this.folded() ? (this.options.settings.panel(id).layout?.heightEm ?? this.options.fullHeightEm?.()) : undefined;
            this.options.settings.setPanelLayout(id, { ...next, heightEm: height ?? next.heightEm });
            this.solve();
            this.options.say(drag.kind === 'move' ? 'story.restaurant.hud.slips.moved' : 'story.restaurant.hud.slips.resized');
        } else {
            this.options.say('story.restaurant.hud.slips.restored');
        }
        this.live.set(null);
    }

    /** The height of what it holds and its frame, client px; 0 for a box that keeps its own. */
    private held(panel: HTMLElement | null): number {
        const content = this.options.content?.();
        if (!panel || !content) return 0;
        const { height } = content.getBoundingClientRect();
        return height + (panel.offsetHeight - panel.clientHeight) * this.scale();
    }

    private scale(): number {
        const room = this.options.room();
        return room && room.offsetWidth > 0 ? room.getBoundingClientRect().width / room.offsetWidth : 1;
    }

    private frame(panel: HTMLElement | null): PanelFrame {
        const { document, min } = this.options;
        const view = document.defaultView;
        const viewport = { width: view?.innerWidth ?? 0, height: view?.innerHeight ?? 0 };
        const box = this.options.room()?.getBoundingClientRect();
        const room = box && box.width > 0 ? box : { left: 0, top: 0, right: viewport.width, bottom: viewport.height };
        const scale = this.scale();
        this.origin.set({ left: room.left, top: room.top, scale });
        const fontPx = panel && view ? Number.parseFloat(view.getComputedStyle(panel).fontSize) : 0;
        const emPx = (fontPx || 16) * scale;
        const held = this.held(panel);
        return {
            viewport,
            insets: {
                top: Math.max(0, room.top + this.options.clearTop() * scale),
                left: Math.max(0, room.left),
                right: Math.max(0, viewport.width - room.right),
                bottom: Math.max(0, viewport.height - room.bottom),
            },
            emPx,
            minSize: { width: min.widthEm * emPx, height: this.folded() && held > 0 ? held : Math.max(min.heightEm * emPx, held) },
        };
    }

    /** How tall it is drawn at `saved`, client px. */
    private height(saved: PanelLayout, frame: PanelFrame, panel: HTMLElement): number {
        const held = this.held(panel);
        return this.folded() && held > 0 ? held : Math.max(saved.heightEm * frame.emPx, held);
    }

    /** The player's layout, or the default place as one; null leaves the panel to its stylesheet. */
    private layout(): PanelLayout | null {
        const saved = this.options.settings.panel(this.options.id()).layout;
        const panel = this.options.panel();
        if (!panel || (!saved && !this.options.place)) return null;
        const frame = this.frame(panel);
        if (saved) return { ...saved, heightEm: this.height(saved, frame, panel) / frame.emPx };
        const held = this.held(panel);
        return rectToLayout(this.options.place!(safeViewport(frame.viewport, frame.insets), held, frame.emPx), frame);
    }
}

/**
 * Where a phone's open slip stands until the player moves it: low, over the
 * dining floor, since the crates and the stoves are along the room's top and
 * the close camera keeps the chef in the middle.
 *
 * - Held upright: along the foot of the room, under the chef.
 * - On its side: between the stick and the chef, above START.
 */
export function cafeSlipPlace(bounds: NoticeRect, height: number, emPx: number, upright: boolean): NoticeRect {
    const roomWidth = bounds.right - bounds.left;
    if (upright) {
        const width = Math.min(22 * emPx, roomWidth - 2 * SLIP_EDGE);
        const bottom = bounds.bottom - SLIP_EDGE;
        return { left: bounds.left + SLIP_EDGE, right: bounds.left + SLIP_EDGE + width, top: bottom - height, bottom };
    }
    const left = bounds.left + Math.max(SLIP_EDGE, roomWidth * STICK_SHARE);
    const right = Math.max(left + 14 * emPx, bounds.left + roomWidth / 2 - CHEF_HALF);
    const bottom = bounds.bottom - START_ROW;
    return { left, right, top: bottom - height, bottom };
}
/** From the room's edge, client px. */
const SLIP_EDGE = 6;
/** The stick's share of a sideways phone's width. */
const STICK_SHARE = 0.175;
/** Half the chef and a little air, client px. */
const CHEF_HALF = 28;
/** START, "!" and their gap at a sideways phone's foot, client px. */
const START_ROW = 62;
