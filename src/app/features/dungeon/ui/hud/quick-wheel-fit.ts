/**
 * Keeps an open quick wheel between the HUD's panels (owner 2026-12-24): it
 * measures the cards and the HUD pieces on the page, asks
 * `quick-wheel-layout.ts` where the cards go, and writes the answer on the
 * wheel. Both quick wheels call `keepQuickWheelInHud`; the layout both start
 * from, and fall back to, is `quick-wheel.scss`.
 *
 * What it stays off: every marked HUD piece (`HUD_OBSTACLE_ATTR`), everything
 * a screen notice stays off (`SCREEN_NOTICE_AVOID_ATTR`: the log, the
 * banners), and the pieces only a wheel has to know (`WHEEL_AVOID_ATTR`).
 *
 * With no room it stands a little over the panels, drawn above them, and its
 * cards then drop `HUD_OBSTACLE_ATTR`: a floating chat would otherwise move
 * off them, the wheel would take that room, and the two would chase each other.
 *
 * It writes styles straight to the elements, in the render that opened the
 * wheel, so the wheel is never painted in one place and then another. In the
 * `write` phase, so the floating chat, which stays off the cards in turn,
 * reads them where they ended up.
 */

import { DOCUMENT, DestroyRef, afterRenderEffect, inject, signal, untracked, type ElementRef, type Signal } from '@angular/core';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { tileToWorld } from '../../../../shared/config/dungeon-grid/dungeon.config';
import { DungeonConfig } from '../../../../shared/lib/floor-generator/tile-config';
import { isPhoneLayout } from '../../../../shared/config/ui-scale.config';
import { HUD_OBSTACLE_ATTR, WHEEL_AVOID_ATTR, readHudObstacles } from '../../../../shared/lib/hud-obstacle/hud-obstacle';
import {
    SCREEN_NOTICE_AVOID_ATTR,
    noticeRectsIntersect,
    type NoticeRect,
} from '../../../../shared/lib/screen-notice/screen-notice-placement';
import { DungeonTurnStore } from '../../lib/turn-system';
import { quickWheelFloor, solveQuickWheel, wheelFontSteps, type QuickWheelLayout, type WheelMeasure, type WheelShape } from './quick-wheel-layout';

/** What an open wheel keeps off. */
const AVOIDED = [HUD_OBSTACLE_ATTR, SCREEN_NOTICE_AVOID_ATTR, WHEEL_AVOID_ATTR] as const;

/** On the wheel while the solver places it; without it the stylesheet's compass on the screen's edges stands. */
const FITTED_CLASS = 'fitted';
/** Beside it, while the cards wear their short form (`WheelShape.compact`). */
const COMPACT_CLASS = 'compact';
const CARD_WIDTH_VAR = '--wheel-card-w';
const HINT_WIDTH_VAR = '--wheel-hint-w';

/** The wheel's shapes, from what its cards (in the order it draws them) and its hint measure, em. */
export type WheelShapes = (measure: WheelMeasure<readonly number[]>) => WheelShape[];

const height = (rect: NoticeRect): number => rect.bottom - rect.top;

/** Back to the stylesheet's own layout and size. */
function clearFit(wheel: HTMLElement, parts: readonly HTMLElement[]): void {
    wheel.classList.remove(FITTED_CLASS, COMPACT_CLASS);
    wheel.style.removeProperty('font-size');
    wheel.style.removeProperty(CARD_WIDTH_VAR);
    wheel.style.removeProperty(HINT_WIDTH_VAR);
    for (const part of parts) {
        part.style.removeProperty('left');
        part.style.removeProperty('top');
    }
}

/** Measures the cards and the hint at a width, on the page, each width once. */
function measureOn(wheel: HTMLElement, cards: readonly HTMLElement[], hint: HTMLElement, fontPx: number): WheelMeasure<readonly number[]> {
    const once = <T>(read: (widthEm: number, compact: boolean) => T) => {
        const known = new Map<string, T>();
        return (widthEm: number, compact = false): T => {
            const key = `${widthEm} ${compact}`;
            let value = known.get(key);
            if (value === undefined) known.set(key, (value = read(widthEm, compact)));
            return value;
        };
    };
    wheel.classList.add(FITTED_CLASS);
    return {
        cards: once((widthEm, compact) => {
            wheel.classList.toggle(COMPACT_CLASS, compact);
            wheel.style.setProperty(CARD_WIDTH_VAR, `${widthEm * fontPx}px`);
            return cards.map(card => card.getBoundingClientRect().height / fontPx);
        }),
        hint: once(widthEm => {
            wheel.style.setProperty(HINT_WIDTH_VAR, `${widthEm * fontPx}px`);
            return hint.getBoundingClientRect().height / fontPx;
        }),
    };
}

function applyLayout(wheel: HTMLElement, cards: readonly HTMLElement[], hint: HTMLElement, layout: QuickWheelLayout, bounds: NoticeRect): void {
    const { shape, fontPx, center } = layout;
    wheel.classList.toggle(COMPACT_CLASS, shape.compact);
    wheel.style.setProperty('font-size', `${fontPx}px`);
    wheel.style.setProperty(CARD_WIDTH_VAR, `${shape.cardWidth * fontPx}px`);
    wheel.style.setProperty(HINT_WIDTH_VAR, `${shape.hintWidth * fontPx}px`);
    // Each part by its middle (the stylesheet centers it there), so a line
    // box rounded at the new size grows it evenly.
    const stand = (part: HTMLElement, at: NoticeRect) => {
        part.style.left = `${center.x - bounds.left + ((at.left + at.right) / 2) * fontPx}px`;
        part.style.top = `${center.y - bounds.top + ((at.top + at.bottom) / 2) * fontPx}px`;
    };
    cards.forEach((card, i) => stand(card, shape.cards[i]));
    stand(hint, shape.hint);
    for (const card of cards) card.toggleAttribute(HUD_OBSTACLE_ATTR, layout.overlapPx === 0);
}

/**
 * The stylesheet's compass on the edges of the screen, shrunk only while a
 * card meets another card, the hint or the screen's edge: 2x text on a phone,
 * a very small window.
 */
function holdOnScreen(wheel: HTMLElement, parts: readonly HTMLElement[], bounds: NoticeRect, sizes: readonly number[]): void {
    for (const [i, size] of sizes.entries()) {
        if (i > 0) wheel.style.setProperty('font-size', `${size}px`);
        const boxes: NoticeRect[] = parts.map(part => part.getBoundingClientRect());
        const inside = boxes.every(b => b.left >= bounds.left - 1 && b.top >= bounds.top - 1 && b.right <= bounds.right + 1 && b.bottom <= bounds.bottom + 1);
        if (inside && !boxes.some((a, j) => boxes.slice(j + 1).some(b => noticeRectsIntersect(a, b)))) return;
    }
}

/** What of a scene `leaderScreenBox` reads. */
export interface LeaderView {
    readonly cameras: { readonly main?: { readonly zoom: number; readonly width: number; readonly worldView: { readonly x: number; readonly y: number } } };
    readonly game: { readonly canvas?: HTMLCanvasElement | null };
}

/** The leader's figure on screen, client px: a tile wide, standing a tile tall on its own tile. */
export function leaderScreenBox(scene: LeaderView, tile: { readonly x: number; readonly y: number }): NoticeRect | null {
    const camera = scene.cameras.main;
    const canvas = scene.game.canvas?.getBoundingClientRect();
    if (!camera || !canvas || !(camera.width > 0) || canvas.width <= 0) return null;
    // World px to client px: the camera's zoom, then the canvas's own size on the page.
    const scale = (camera.zoom * canvas.width) / camera.width;
    const x = canvas.left + (tileToWorld(tile.x) - camera.worldView.x) * scale;
    const feet = canvas.top + (tileToWorld(tile.y) - camera.worldView.y) * scale;
    const size = DungeonConfig.TILE.TILE_SIZE * scale;
    return { left: x - size / 2, top: feet - size, right: x + size / 2, bottom: feet + size / 8 };
}

/** What of the game an open wheel is placed by, beside the page. */
export interface WheelSurroundings {
    readonly leader?: () => NoticeRect | null;
    /** The player's UI size setting, 1 for normal. */
    readonly uiScale?: number;
}

/** Places one open wheel. Does nothing where nothing is laid out (a unit spec's jsdom). */
export function fitQuickWheel(wheel: HTMLElement, shapes: WheelShapes, { leader = () => null, uiScale = 1 }: WheelSurroundings = {}): void {
    const view = wheel.ownerDocument.defaultView;
    const cards = Array.from(wheel.querySelectorAll<HTMLElement>('.spoke'));
    const hint = wheel.querySelector<HTMLElement>('.hint');
    if (!view || !hint || cards.length === 0) return;
    const parts = [...cards, hint];
    clearFit(wheel, parts);
    for (const card of cards) card.setAttribute(HUD_OBSTACLE_ATTR, '');
    // The wheel fills the backdrop inside the safe-area gutter, so its own
    // box is the room there is.
    const bounds = wheel.getBoundingClientRect();
    const fontPx = Number.parseFloat(view.getComputedStyle(wheel).fontSize);
    if (bounds.width <= 0 || height(bounds) <= 0 || !(fontPx > 0)) return;

    const tuning = BALANCE.quickWheel;
    if (!isPhoneLayout(view.innerWidth, view.innerHeight)) {
        const floor = (minOfChosen: number) =>
            quickWheelFloor({ naturalFontPx: fontPx, uiScale, minFontPx: tuning.minFontPx, minOfNormal: tuning.minOfNormal, minOfChosen });
        const layout = solveQuickWheel({
            shapes: shapes(measureOn(wheel, cards, hint, fontPx)),
            naturalFontPx: fontPx,
            comfortFontPx: floor(tuning.comfortOfChosen),
            minFontPx: floor(tuning.minOfChosen),
            fontStep: tuning.fontStep,
            bounds,
            center: { x: (bounds.left + bounds.right) / 2, y: (bounds.top + bounds.bottom) / 2 },
            obstacles: readHudObstacles(wheel.ownerDocument, wheel, AVOIDED),
            margin: tuning.marginPx,
            offCenterCost: tuning.offCenterCost,
            leader: leader(),
            leaderCost: tuning.leaderCost,
            littleOverlapEm: tuning.littleOverlapEm,
            maxOverlapEm: tuning.maxOverlapEm,
        });
        if (layout) {
            applyLayout(wheel, cards, hint, layout, bounds);
            return;
        }
        clearFit(wheel, parts);
    }
    holdOnScreen(wheel, parts, bounds, wheelFontSteps(fontPx, tuning.minFontPx, tuning.fontStep));
}

/**
 * Fits `wheel` in the render that opens it, and again when `content` (what
 * the cards say) changes, or the window or a HUD piece changes size while it
 * is up. Call it from the wheel's constructor.
 */
export function keepQuickWheelInHud(wheel: Signal<ElementRef<HTMLElement> | undefined>, content: () => unknown, shapes: WheelShapes): void {
    const document = inject(DOCUMENT);
    const scenes = inject(SceneService);
    const store = inject(DungeonTurnStore);
    const uiSettings = inject(UiSettingsService);
    const leader = () => {
        const scene = scenes.getCurrentScene();
        const at = store.playerEntity()?.position;
        return scene && at ? leaderScreenBox(scene, at) : null;
    };
    const resized = signal(0);
    let frame: number | null = null;
    let observer: ResizeObserver | null = null;
    const stop = () => {
        observer?.disconnect();
        observer = null;
        if (frame !== null) cancelAnimationFrame(frame);
        frame = null;
    };
    const watch = (element: HTMLElement) => {
        if (observer || typeof ResizeObserver === 'undefined') return;
        observer = new ResizeObserver(() => {
            // One fit a frame, after the HUD has settled at its new size.
            frame ??= requestAnimationFrame(() => {
                frame = null;
                resized.update(n => n + 1);
            });
        });
        observer.observe(element);
        for (const piece of Array.from(document.querySelectorAll(AVOIDED.map(attr => `[${attr}]`).join(', ')))) {
            if (!element.contains(piece)) observer.observe(piece);
        }
    };
    afterRenderEffect({
        write: () => {
            const element = wheel()?.nativeElement;
            resized();
            content();
            untracked(() => {
                if (!element) return stop();
                fitQuickWheel(element, shapes, { leader, uiScale: uiSettings.scale() });
                watch(element);
            });
        },
    });
    inject(DestroyRef).onDestroy(stop);
}
