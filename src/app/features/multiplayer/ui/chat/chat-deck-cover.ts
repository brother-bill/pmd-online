import type { TouchDeckYieldService } from '../../../../core/services/touch-device/touch-deck-yield.service';

/** The chat's name among the surfaces drawn over the touch deck. */
export const CHAT_COVER = 'chat';

/**
 * Tells the touch deck which box the open composer takes
 * (`TouchDeckYieldService.cover`), for as long as it is tracked: as it opens,
 * and again whenever it grows (a line arriving, Quick Chat, the on-screen
 * keyboard) or the phone turns.
 */
export class ChatDeckCover {
    private panel: HTMLElement | null = null;
    private observer: ResizeObserver | null = null;

    constructor(private readonly deck: Pick<TouchDeckYieldService, 'cover'>) {}

    /** Follow `panel`, or (null) cover nothing. */
    track(panel: HTMLElement | null): void {
        if (panel === this.panel) return;
        this.observer?.disconnect();
        this.observer = null;
        window.removeEventListener('resize', this.measure);
        this.panel = panel;
        this.measure();
        if (!panel) return;
        window.addEventListener('resize', this.measure);
        if (typeof ResizeObserver === 'undefined') return;
        this.observer = new ResizeObserver(this.measure);
        this.observer.observe(panel, { box: 'border-box' });
    }

    private readonly measure = (): void => {
        const box = this.panel?.getBoundingClientRect();
        this.deck.cover(
            CHAT_COVER,
            box && box.width > 0 && box.height > 0 ? { left: box.left, top: box.top, right: box.right, bottom: box.bottom } : null,
        );
    };
}
