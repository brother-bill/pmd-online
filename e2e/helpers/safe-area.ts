import type { Page } from '@playwright/test';

/** A notched phone's safe-area insets, CSS px a side. */
export interface SafeAreaInsets {
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
    readonly left: number;
}

/** No notch: every `env(safe-area-inset-*)` back to 0. */
export const NO_INSETS: SafeAreaInsets = { top: 0, right: 0, bottom: 0, left: 0 };

/**
 * An iPhone 13 Pro's insets (the owner's phone, 2026-12-01), per way up:
 * the notch on one long side and the home bar at the bottom held sideways,
 * the notch at the top and the home bar at the bottom held upright.
 */
export const IPHONE_13_PRO_INSETS = {
    landscape: { top: 0, right: 47, bottom: 21, left: 47 },
    portrait: { top: 47, right: 0, bottom: 34, left: 0 },
} as const satisfies Record<string, SafeAreaInsets>;

/**
 * Report `insets` as the page's safe area, the way a notched phone does
 * (`env(safe-area-inset-*)`, under the index page's `viewport-fit=cover`),
 * through CDP's `Emulation.setSafeAreaInsetsOverride`. `NO_INSETS` clears it.
 */
export async function setSafeAreaInsets(page: Page, insets: SafeAreaInsets): Promise<void> {
    const cdp = await page.context().newCDPSession(page);
    try {
        await cdp.send('Emulation.setSafeAreaInsetsOverride', {
            insets: {
                top: insets.top,
                topMax: insets.top,
                right: insets.right,
                rightMax: insets.right,
                bottom: insets.bottom,
                bottomMax: insets.bottom,
                left: insets.left,
                leftMax: insets.left,
            },
        });
    } finally {
        await cdp.detach();
    }
}
