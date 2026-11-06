import { DOCUMENT } from '@angular/common';
import { inject, Injectable } from '@angular/core';
import { Platform } from '@angular/cdk/platform';
import { DialogService } from '../dialog/dialog.service';
import { shouldShowTitle } from '../../boot/boot-sequence';
import {
    GraphicsNoticeDialogComponent,
    type GraphicsNoticeData,
} from '../../../shared/components/dialog/graphics-notice-dialog/graphics-notice-dialog.component';
import type { RendererInfo } from '../../../shared/lib/rendering/software-renderer';
import {
    detectGraphicsBrowser,
    graphicsAdvice,
    type GraphicsAdvice,
} from '../../../shared/lib/rendering/graphics-advice';

/** localStorage: set once the notice has been shown in this browser. */
export const GRAPHICS_NOTICE_SEEN_KEY = 'pmd:graphics-notice-seen';

/**
 * "Turn on graphics acceleration", once per browser, the first time it
 * reaches the main menu (owner playtest 2026-10-21). The title screen's
 * hint line says the same every load; this is the one interruption.
 *
 * Only where the graphics look wrong, with that browser's own steps
 * (`graphics-advice.ts`; owner 2026-11-06, after an iPhone in Safari was
 * shown Chrome's and Firefox's). A browser that draws on its graphics chip
 * sees neither the dialog nor the hint, and is not marked seen, so the
 * notice can still come the day its acceleration goes off.
 *
 * It belongs to the front door, so it is skipped exactly where the front
 * door is: a load with `?title=0` (`shouldShowTitle`), which every e2e spec,
 * capture and probe script passes and no player does. Without that, every
 * fresh Playwright context would open on a modal over the menu.
 *
 * Remembered in localStorage, not the save: it is about this browser's
 * settings, and a wiped save is still the same browser. It is marked seen as
 * it OPENS, so a reload with it up does not show it twice; storage that
 * refuses the write just means it may come back next visit.
 */
@Injectable({ providedIn: 'root' })
export class GraphicsNoticeService {
    private readonly dialogs = inject(DialogService);
    private readonly platform = inject(Platform);
    private readonly document = inject(DOCUMENT);
    private readonly location = this.document.location;
    private opened = false;

    /** This browser's advice for this renderer, or null when its graphics look fine. */
    advice(renderer: RendererInfo): GraphicsAdvice | null {
        const nav = this.document.defaultView?.navigator;
        const browser = detectGraphicsBrowser(this.platform, {
            userAgent: nav?.userAgent ?? '',
            maxTouchPoints: nav?.maxTouchPoints ?? 0,
        });
        return graphicsAdvice(browser, renderer);
    }

    /** Opens the notice if it is needed and this browser has never seen it; true when it opened. */
    showOnce(renderer: RendererInfo): boolean {
        if (this.opened || !shouldShowTitle(this.location.search) || this.seen()) return false;
        const advice = this.advice(renderer);
        if (!advice) return false;
        this.opened = true;
        try {
            localStorage.setItem(GRAPHICS_NOTICE_SEEN_KEY, '1');
        } catch {
            /* blocked storage: shown once this session instead */
        }
        this.dialogs.open<GraphicsNoticeDialogComponent, GraphicsNoticeData, void>(
            GraphicsNoticeDialogComponent,
            { data: advice },
            // The A / Enter that left the title screen may still be held
            { prompt: true },
        );
        return true;
    }

    private seen(): boolean {
        try {
            return localStorage.getItem(GRAPHICS_NOTICE_SEEN_KEY) !== null;
        } catch {
            return false;
        }
    }
}
