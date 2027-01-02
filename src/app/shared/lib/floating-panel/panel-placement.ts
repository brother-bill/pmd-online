import { signal } from '@angular/core';
import { HUD_OBSTACLES_MOVED, HUD_OBSTACLE_ATTR, readHudObstacles } from '../hud-obstacle/hud-obstacle';
import type { NoticeRect } from '../screen-notice/screen-notice-placement';
import { solveFloatingRect } from './panel-geometry';
import type { PanelFrame } from './panel-geometry';
import type { PanelLayout } from './panel-layout';

/** A floating panel's box and the viewport height it was solved in (its foot may be drawn as a `bottom`). */
export interface PlacedRect {
    readonly rect: NoticeRect;
    readonly viewportHeight: number;
}

/** What a floating panel says about itself, read afresh at every solve. */
export interface PanelPlacementSource {
    readonly document: Document;
    /** The gap kept from every marked HUD piece, client px. */
    readonly margin: number;
    /** The panel, once drawn: never its own obstacle. */
    panel(): HTMLElement | null;
    /** Where it wants to stand, or null while it does not float. */
    layout(): PanelLayout | null;
    frame(panel: HTMLElement | null): PanelFrame;
    /** Its place, when that is not where the layout's fractions put it (`panel-corner.ts`), and the pieces that give way to it there. */
    home?(layout: PanelLayout, frame: PanelFrame): { readonly rect: NoticeRect; yields(piece: Element): boolean } | null;
    /** `FloatingSolveInput.tightHeight`. */
    tightHeight?(frame: PanelFrame): number | undefined;
    /** More elements whose size moves it (the room it stands in, its own content). */
    alsoWatch?(): readonly (Element | null)[];
}

/**
 * Where a floating panel is DRAWN, kept right while it floats: its layout
 * solved against the screen and every marked HUD piece
 * (`solveFloatingRect`), again on every change of the window, of a piece's
 * size, or of where the HUD stands its pieces. The chat (#6128) and the café's order slips share it. It
 * never writes a layout: a menu that pushes the panel aside lets it return
 * when it closes.
 */
export class FloatingPanelPlacement {
    private readonly at = signal<PlacedRect | null>(null);
    readonly placed = this.at.asReadonly();

    private frame: number | null = null;
    private observer: ResizeObserver | null = null;
    private listening = false;
    private observed: Element[] = [];
    private destroyed = false;
    private readonly onResize = () => this.schedule();

    constructor(private readonly source: PanelPlacementSource) {}

    /** Solve now, and watch what moves it while it floats. */
    solve(): void {
        const layout = this.source.layout();
        if (!layout) {
            this.unwatch();
            if (this.at()) this.at.set(null);
            return;
        }
        const panel = this.source.panel();
        const frame = this.source.frame(panel);
        const home = this.source.home?.(layout, frame);
        const rect = solveFloatingRect(layout, {
            ...frame,
            margin: this.source.margin,
            home: home?.rect,
            tightHeight: this.source.tightHeight?.(frame),
            obstacles: readHudObstacles(this.source.document, panel, undefined, home?.yields),
        });
        const had = this.at();
        const viewportHeight = frame.viewport.height;
        if (
            !had ||
            had.viewportHeight !== viewportHeight ||
            had.rect.left !== rect.left ||
            had.rect.top !== rect.top ||
            had.rect.right !== rect.right ||
            had.rect.bottom !== rect.bottom
        ) {
            this.at.set({ rect, viewportHeight });
        }
        this.watch();
    }

    /** Solve on the next frame, once however often it is asked. */
    schedule(): void {
        if (this.frame !== null || typeof requestAnimationFrame === 'undefined') return;
        this.frame = requestAnimationFrame(() => {
            this.frame = null;
            if (!this.destroyed) this.solve();
        });
    }

    destroy(): void {
        this.destroyed = true;
        this.unwatch();
        if (this.frame !== null) cancelAnimationFrame(this.frame);
        this.frame = null;
    }

    private watch(): void {
        if (!this.listening) {
            for (const moved of ['resize', HUD_OBSTACLES_MOVED]) this.source.document.defaultView?.addEventListener(moved, this.onResize);
            this.listening = true;
        }
        if (typeof ResizeObserver === 'undefined') return;
        this.observer ??= new ResizeObserver(() => this.schedule());
        // A piece whose box is its children's (display: contents) reports
        // nothing itself, so its children are observed beside it.
        const marked = Array.from(this.source.document.querySelectorAll(`[${HUD_OBSTACLE_ATTR}]`));
        const pieces = marked.flatMap(element => [element, ...Array.from(element.children)]);
        for (const element of this.source.alsoWatch?.() ?? []) if (element) pieces.push(element);
        if (pieces.length === this.observed.length && pieces.every((piece, i) => piece === this.observed[i])) return;
        for (const piece of this.observed) this.observer.unobserve(piece);
        for (const piece of pieces) this.observer.observe(piece);
        this.observed = pieces;
    }

    private unwatch(): void {
        if (this.listening) for (const moved of ['resize', HUD_OBSTACLES_MOVED]) this.source.document.defaultView?.removeEventListener(moved, this.onResize);
        this.listening = false;
        this.observer?.disconnect();
        this.observer = null;
        this.observed = [];
    }
}
