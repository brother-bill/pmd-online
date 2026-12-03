import type { Page } from '@playwright/test';

/**
 * Settings → Controls → On-screen controls: Always, for this page's every
 * load. On Auto (the default) the touch deck hides while a keyboard is the
 * last input, and a layout probe drives its phone with keys, so each press
 * would take away the deck it is measuring. A spec whose subject is the
 * deck's LAYOUT pins it up; Auto itself is `screen-options.spec.ts`.
 * Merged into whatever the page already stored, before the app reads it.
 */
export async function keepTouchDeckUp(page: Page): Promise<void> {
    await page.addInitScript(() => {
        const KEY = 'pmd:ui-settings';
        let stored: Record<string, unknown> = { v: 1 };
        try {
            const raw = localStorage.getItem(KEY);
            if (raw) stored = JSON.parse(raw) as Record<string, unknown>;
        } catch {
            /* unreadable: start from the defaults */
        }
        localStorage.setItem(KEY, JSON.stringify({ ...stored, onScreenControls: 'always' }));
    });
}
