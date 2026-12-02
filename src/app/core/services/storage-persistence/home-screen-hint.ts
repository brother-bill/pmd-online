import { DOCUMENT } from '@angular/common';
import { InjectionToken, inject } from '@angular/core';
import { Platform } from '@angular/cdk/platform';

import { detectGraphicsBrowser, type PlatformFlags } from '../../../shared/lib/rendering/graphics-advice';

/** The part of `window` the hint reads. */
export interface HomeScreenWindow {
    readonly navigator: {
        /** iOS Safari's own flag: true in a Home Screen app (iOS 16.0-16.3 have no display-mode query). */
        readonly standalone?: boolean;
        readonly userAgent: string;
        readonly maxTouchPoints: number;
    };
    matchMedia?(query: string): { readonly matches: boolean };
}

/** Running as an installed app: the manifest's `display: standalone`, or iOS's own flag. */
export function isStandaloneApp(win: HomeScreenWindow): boolean {
    if (win.navigator.standalone === true) return true;
    try {
        return win.matchMedia?.('(display-mode: standalone)').matches === true;
    } catch {
        return false;
    }
}

/**
 * Does a guest here need telling how to keep the save (iPhone audit A2,
 * `docs/ios-compat-audit.md`)? True on iOS and iPadOS (an iPad asking for
 * the desktop site included, as `detectGraphicsBrowser` reads it) in a
 * browser tab: there Safari deletes a site's storage after 7 days of use
 * without a visit. False in a Home Screen app, which is exempt, and on
 * every other platform.
 */
export function needsHomeScreenSaveHint(platform: PlatformFlags, win: HomeScreenWindow | null): boolean {
    if (!win) return false;
    return detectGraphicsBrowser(platform, win.navigator) === 'ios' && !isStandaloneApp(win);
}

/**
 * The hint's answer for this page, read once: neither the platform nor the
 * display mode changes while the page lives. Settings → Account shows its
 * guest line on it.
 */
export const HOME_SCREEN_SAVE_HINT = new InjectionToken<boolean>('HOME_SCREEN_SAVE_HINT', {
    providedIn: 'root',
    factory: () => needsHomeScreenSaveHint(inject(Platform), inject(DOCUMENT).defaultView as unknown as HomeScreenWindow | null),
});
