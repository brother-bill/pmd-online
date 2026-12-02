import type { PlatformFlags } from '../../../shared/lib/rendering/graphics-advice';
import { isStandaloneApp, needsHomeScreenSaveHint, type HomeScreenWindow } from './home-screen-hint';

const NONE: PlatformFlags = { IOS: false, ANDROID: false, SAFARI: false, WEBKIT: false, BLINK: false, FIREFOX: false };
const IPHONE_SAFARI: PlatformFlags = { ...NONE, IOS: true, SAFARI: true, WEBKIT: true };
const MAC_SAFARI: PlatformFlags = { ...NONE, SAFARI: true, WEBKIT: true };
const ANDROID_CHROME: PlatformFlags = { ...NONE, ANDROID: true, BLINK: true };

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const MAC_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15';

function win(options: { ua?: string; touch?: number; standalone?: boolean; displayMode?: 'standalone' | 'browser' }): HomeScreenWindow {
    return {
        navigator: { userAgent: options.ua ?? IPHONE_UA, maxTouchPoints: options.touch ?? 5, standalone: options.standalone },
        matchMedia: query => ({ matches: query === '(display-mode: standalone)' && options.displayMode === 'standalone' }),
    };
}

describe('the Home Screen save hint (iPhone audit A2)', () => {
    it('shows on an iPhone in a Safari tab', () => {
        expect(needsHomeScreenSaveHint(IPHONE_SAFARI, win({ standalone: false, displayMode: 'browser' }))).toBe(true);
    });

    it('shows on an iPad asking for the desktop site (a Mac user agent with touch)', () => {
        expect(needsHomeScreenSaveHint(MAC_SAFARI, win({ ua: MAC_UA, touch: 5 }))).toBe(true);
    });

    it('does not show in the Home Screen app, by either signal', () => {
        // iOS 16.4 and later: the manifest's display mode.
        expect(needsHomeScreenSaveHint(IPHONE_SAFARI, win({ displayMode: 'standalone' }))).toBe(false);
        // iOS 16.0-16.3: apple-mobile-web-app-capable, read back as navigator.standalone.
        expect(needsHomeScreenSaveHint(IPHONE_SAFARI, win({ standalone: true }))).toBe(false);
    });

    it('does not show on a Mac, Android or with no window', () => {
        expect(needsHomeScreenSaveHint(MAC_SAFARI, win({ ua: MAC_UA, touch: 0 }))).toBe(false);
        expect(needsHomeScreenSaveHint(ANDROID_CHROME, win({ ua: 'Mozilla/5.0 (Linux; Android 14) Chrome/131' }))).toBe(false);
        expect(needsHomeScreenSaveHint(IPHONE_SAFARI, null)).toBe(false);
    });

    it('reads a missing or throwing matchMedia as a browser tab', () => {
        expect(isStandaloneApp({ navigator: { userAgent: IPHONE_UA, maxTouchPoints: 5 } })).toBe(false);
        const throwing: HomeScreenWindow = {
            navigator: { userAgent: IPHONE_UA, maxTouchPoints: 5 },
            matchMedia: () => {
                throw new Error('no media queries');
            },
        };
        expect(isStandaloneApp(throwing)).toBe(false);
    });
});
