import { DOCUMENT } from '@angular/common';
import { inject, Injectable } from '@angular/core';
import { DialogService } from '../dialog/dialog.service';
import { shouldShowTitle } from '../../boot/boot-sequence';
import {
    GraphicsNoticeDialogComponent,
    type GraphicsNoticeData,
} from '../../../shared/components/dialog/graphics-notice-dialog/graphics-notice-dialog.component';
import { isSoftwareRenderer, type RendererInfo } from '../../../shared/lib/rendering/software-renderer';

/** localStorage: set once the notice has been shown in this browser. */
export const GRAPHICS_NOTICE_SEEN_KEY = 'pmd:graphics-notice-seen';

/**
 * "Turn on graphics acceleration", once per browser, the first time it
 * reaches the main menu (owner playtest 2026-10-21). The title screen's
 * hint line says the same every load; this is the one interruption.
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
    private readonly location = inject(DOCUMENT).location;
    private opened = false;

    /** Opens the notice if this browser has never seen it; true when it opened. */
    showOnce(renderer: RendererInfo): boolean {
        if (this.opened || !shouldShowTitle(this.location.search) || this.seen()) return false;
        this.opened = true;
        try {
            localStorage.setItem(GRAPHICS_NOTICE_SEEN_KEY, '1');
        } catch {
            /* blocked storage: shown once this session instead */
        }
        this.dialogs.open<GraphicsNoticeDialogComponent, GraphicsNoticeData, void>(
            GraphicsNoticeDialogComponent,
            { data: { software: isSoftwareRenderer(renderer) } },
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
