/**
 * What a scripted scene's camera has to frame AROUND: the overlays drawn on
 * top of the canvas, as CSS-px page rects (`cutscene-framing.ts` converts
 * them to the camera's view px).
 *
 * Two sources, used in this order:
 *
 * 1. `measureSceneCovers()` — the live DOM: the story box and its floating
 *    face (`app-story-text-dialog`, `.portrait-frame`), and the dungeon HUD's
 *    top edge (doc 69 §3): the status panel on the left (`app-party-sidebar`'s
 *    rail; its team cards ride the bottom bar since 2026-11-03),
 *    the floor pill in the middle (`app-dungeon-floor-pill`, with the HP and
 *    Belly chip `app-dungeon-vitals` beside it) and the
 *    minimap on the right (`app-dungeon-minimap`). The bottom bar folds for
 *    any scene (the story box sits over it), so it is never a cover.
 * 2. `estimateStoryBoxCovers()` — the story box before one has opened, from
 *    the same numbers its stylesheet is authored in: bottom-pinned
 *    (styles.scss), `640px` wide clamped to the screen less 64px, the face
 *    `STORY_PORTRAIT.aboveOffset` above it, all multiplied by the pane's
 *    `zoom: var(--ui-magnification)`. The height is an assumption
 *    (`BALANCE.bossSceneCamera.storyBoxDesignPx`, a two-line box); the
 *    scene replaces it with the measured box as soon as there is one.
 *    On a phone it is the COMPACT box instead (story-text-dialog's class
 *    docblock): one line (`compactStoryBoxDesignPx`), the face docked inside
 *    it, the whole capped at `UI_PHONE_STORY_BOX_FRACTION` of the screen.
 *    While the touch deck is showing, the box keeps to the band the deck
 *    publishes (`touch-deck-band.ts`): under the canvas strip on a phone
 *    held upright, between the corners and above START held sideways.
 *
 * Nothing here changes the HUD or the dialog — it only reads where they are.
 */

import { BALANCE } from '../../../../shared/config/balance.config';
import { STORY_PORTRAIT } from '../../../story/ui/dialog/story-text-dialog/story-portrait-placement';
import { UI_PHONE_STORY_BOX_FRACTION } from '../../../../shared/config/ui-scale.config';
import type { StoryInsets } from '../../ui/touch-controls/touch-deck-band';

/** A page rect, CSS px — `DOMRect`'s shape. */
export interface CssRect {
    left: number;
    top: number;
    width: number;
    height: number;
}

/** `.cdk-global-overlay-wrapper`'s gutter (styles.scss), safe-area insets aside. */
const OVERLAY_GUTTER_PX = 16;
/** `.cdk-overlay-pane:has(app-story-text-dialog)`'s margin-bottom, authored px. */
const STORY_PANE_MARGIN_BOTTOM = 12;
/** `.story-box`'s width, authored px, and the 32px-a-side clamp on it. */
const STORY_BOX_WIDTH = 640;
const STORY_BOX_EDGE_CLEARANCE = 64;
/** `.portrait-frame { right: 8px }`. */
const STORY_PORTRAIT_RIGHT = 8;

/** Which story box, and how tall its design height is assumed to be. */
export interface StoryBoxEstimate {
    /** A phone's compact box (`PhoneLayoutService.phone`). */
    compact?: boolean;
    /** Design px; defaults to the tuned two-line (or, compact, one-line) box. */
    boxDesignHeight?: number;
    /**
     * The band the touch deck leaves the box (`readStoryInsets`), CSS px;
     * none without a deck. On a portrait phone that puts the box under the
     * canvas strip, where it covers nothing a camera frames.
     */
    insets?: StoryInsets | null;
}

/**
 * The story box and its face as they will sit on a `viewportWidth` x
 * `viewportHeight` page at `magnification` (`--ui-magnification`), CSS px.
 * The compact box has no face of its own here: it is docked inside.
 */
export function estimateStoryBoxCovers(
    viewportWidth: number,
    viewportHeight: number,
    magnification: number,
    estimate: StoryBoxEstimate = {},
): CssRect[] {
    const m = magnification;
    const tuning = BALANCE.bossSceneCamera;
    const compact = estimate.compact ?? false;
    const design = estimate.boxDesignHeight ?? (compact ? tuning.compactStoryBoxDesignPx : tuning.storyBoxDesignPx);
    const insets = estimate.insets;
    const sides = Math.max(STORY_BOX_EDGE_CLEARANCE, insets ? insets.left + insets.right : 0);
    const width = Math.min(STORY_BOX_WIDTH * m, viewportWidth - sides);
    const top = Math.max(OVERLAY_GUTTER_PX, insets?.top ?? 0);
    const bottom = viewportHeight - Math.max(OVERLAY_GUTTER_PX, insets?.bottom ?? 0) - STORY_PANE_MARGIN_BOTTOM * m;
    const room = bottom - top;
    const height = Math.min(compact ? Math.min(design * m, viewportHeight * UI_PHONE_STORY_BOX_FRACTION) : design * m, room);
    const box: CssRect = {
        left: (viewportWidth - width) / 2,
        top: bottom - height,
        width,
        height,
    };
    if (compact) return [box];
    const size = STORY_PORTRAIT.size * m;
    const face: CssRect = {
        left: box.left + box.width - STORY_PORTRAIT_RIGHT * m - size,
        top: box.top - STORY_PORTRAIT.aboveOffset * m,
        width: size,
        height: size,
    };
    return [box, face];
}

function visibleRect(el: Element): CssRect | null {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 ? { left: r.left, top: r.top, width: r.width, height: r.height } : null;
}

function measureAll(doc: Document, selector: string): CssRect[] {
    const out: CssRect[] = [];
    doc.querySelectorAll(selector).forEach(el => {
        const r = visibleRect(el);
        if (r) out.push(r);
    });
    return out;
}

/** The open story box(es) and their faces, or [] when none is open. */
export function measureStoryBoxCovers(doc: Document = document): CssRect[] {
    return measureAll(doc, 'app-story-text-dialog, app-story-text-dialog .portrait-frame');
}

/** A story box whose frame is still holding or easing its height (`PmdDialogFrameComponent`'s `data-settling`). */
const STORY_BOX_SETTLING = 'app-story-text-dialog app-pmd-dialog-frame[data-settling]';

/** Whether an open story box is still holding or easing its height. */
export function storyBoxSettling(doc: Document = document): boolean {
    return doc.querySelector(STORY_BOX_SETTLING) !== null;
}

/**
 * Resolves once no open story box is still changing height, or after `maxMs`.
 * It waits on the PAGE's clock, the one the box eases on, a frame at a
 * time.
 *
 * Why: a box grows when a question's replies appear, but only after
 * `DIALOG_RESIZE`'s hold and ease. A reply picked during that wait (a pad
 * press the moment the replies show, a co-op vote the others already
 * settled) used to be said while the box was still growing, and the
 * framing around the taller box then moved the camera on the reply.
 */
export async function storyBoxAtRest(maxMs: number, doc: Document = document): Promise<void> {
    const view = doc.defaultView;
    if (!view) return;
    const deadline = view.performance.now() + maxMs;
    while (storyBoxSettling(doc) && view.performance.now() < deadline) {
        await new Promise<void>(resolve => {
            // A frame, or a short timer where frames stop (a hidden tab).
            const timer = view.setTimeout(resolve, 50);
            view.requestAnimationFrame(() => {
                view.clearTimeout(timer);
                resolve();
            });
        });
    }
}

/**
 * Worn by every piece of the dungeon HUD while the player's own layout is up
 * (`hud-arranger.ts`): the edge it is nearest to, `top` or `bottom`. Without
 * it a piece is where it always was, at the top.
 */
export const HUD_EDGE_ATTR = 'data-hud-edge';
/** Worn by one that is out of a scripted scene's way: it stood where the story box is. */
export const HUD_AWAY_ATTR = 'data-hud-away';

/** The pieces at `edge`; the requests only where the player moved a piece, since they are in nobody's way under the map. */
function measurePieces(doc: Document, selector: string, edge: 'top' | 'bottom'): CssRect[] {
    return Array.from(doc.querySelectorAll(selector))
        .filter(el => (el.closest(`[${HUD_EDGE_ATTR}]`)?.getAttribute(HUD_EDGE_ATTR) ?? 'top') === edge && !el.closest(`[${HUD_AWAY_ATTR}]`))
        .flatMap(el => visibleRect(el) ?? []);
}

/**
 * The dungeon HUD's top edge, element by element (the rest is clear). The
 * pieces, not the overlay's regions around them (`.party-region`,
 * `.map-slot`): a region spans its whole grid area, and framing around that
 * would give away floor the HUD does not cover. `bottom` is for the pieces
 * the player stood in the lower half, which a cast stands above.
 */
export function measureHudCovers(doc: Document = document, edge: 'top' | 'bottom' = 'top'): CssRect[] {
    // The party panel is one box since 2026-11-04 (status, leader, team).
    return measurePieces(doc, `.side-panel, app-dungeon-vitals, app-dungeon-floor-pill, app-dungeon-minimap, [${HUD_EDGE_ATTR}] .tracker`, edge);
}

/**
 * The floor pill's row as a band across the whole canvas: a boss scene
 * frames its cast BELOW the top HUD row, never up beside the pill (owner
 * playtest 2026-11-04: Calyrex and his steeds stood on the screen's top
 * edge, level with the pill, because no HUD piece sat right above them).
 * The side panel and the minimap stay pieces; they reach far lower than the
 * pill, and a band at their bottoms would give away half the screen. A pill
 * the player stood at the bottom has no such row: a band down there left the
 * cast no room at all.
 */
export function measureHudTopBand(canvas: Pick<CssRect, 'left' | 'width'>, doc: Document = document): CssRect[] {
    return measurePieces(doc, 'app-dungeon-floor-pill', 'top')
        .slice(0, 1)
        .map(r => ({ left: canvas.left, top: r.top, width: canvas.width, height: r.height }));
}

/** The live `--ui-magnification` (published on `:root`), or null before it is. */
export function liveUiMagnification(doc: Document = document): number | null {
    const raw = doc.documentElement.style.getPropertyValue('--ui-magnification');
    const value = Number.parseFloat(raw);
    return Number.isFinite(value) && value > 0 ? value : null;
}

/** The lowest top edge among `rects` — "how far up the box reaches". */
export function topmost(rects: readonly CssRect[]): number {
    return rects.reduce((min, r) => Math.min(min, r.top), Infinity);
}
