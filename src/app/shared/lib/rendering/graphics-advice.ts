/**
 * Which graphics-acceleration advice, if any, this browser gets (owner report
 * 2026-11-06: an iPhone in Safari was told how to fix Chrome and Firefox).
 *
 * Two inputs: the browser, from `@angular/cdk/platform`'s flags plus the two
 * navigator facts they miss, and the renderer (`software-renderer.ts`). The
 * notice is only for a browser whose graphics look wrong:
 *
 * - a CPU-drawn renderer (no WebGL at all, or a software rasteriser behind
 *   it) gets the advice everywhere, worded as such;
 * - a renderer that names its chip ("Apple GPU", "ANGLE (NVIDIA …)") means
 *   acceleration is on, and nothing is shown;
 * - a renderer the page cannot name is a doubt only where the browser has a
 *   switch to turn acceleration off (Chrome, Edge, Firefox). Safari, every
 *   iOS browser (all WebKit) and Android's browsers have no such switch, so
 *   WebGL running there means the graphics chip is drawing.
 *
 * Kept free of Angular and Phaser so the whole matrix is a table spec.
 */
import type { Platform } from '@angular/cdk/platform';
import { isSoftwareRenderer, type RendererInfo } from './software-renderer';

/** The advice families: one set of steps each. */
export type GraphicsBrowser = 'ios' | 'android' | 'safari' | 'edge' | 'chrome' | 'firefox' | 'other';

/** The CDK `Platform` flags the detection reads. */
export type PlatformFlags = Pick<Platform, 'IOS' | 'ANDROID' | 'SAFARI' | 'WEBKIT' | 'BLINK' | 'FIREFOX'>;

/** What the CDK flags do not say: Chromium Edge's UA token and an iPad posing as a Mac. */
export interface NavigatorHints {
    readonly userAgent: string;
    readonly maxTouchPoints: number;
}

export function detectGraphicsBrowser(platform: PlatformFlags, nav: NavigatorHints): GraphicsBrowser {
    if (platform.IOS || isIpadDesktopMode(platform, nav)) return 'ios';
    if (platform.ANDROID) return 'android';
    if (platform.FIREFOX) return 'firefox';
    // CDK's EDGE flag is the retired EdgeHTML; Chromium Edge is BLINK with "Edg/".
    if (platform.BLINK) return /\bEdg\//.test(nav.userAgent) ? 'edge' : 'chrome';
    if (platform.SAFARI) return 'safari';
    return 'other';
}

/**
 * iPadOS Safari asks for desktop sites by default and sends a Mac's user
 * agent, which CDK's IOS test misses. A Mac has no touch screen, so a
 * "Macintosh" WebKit with touch points is an iPad.
 */
function isIpadDesktopMode(platform: PlatformFlags, nav: NavigatorHints): boolean {
    return platform.WEBKIT && !platform.BLINK && /Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1;
}

/** Browsers whose own settings can turn hardware acceleration off. */
const HAS_ACCELERATION_SWITCH: Readonly<Record<GraphicsBrowser, boolean>> = {
    ios: false,
    android: false,
    safari: false,
    edge: true,
    chrome: true,
    firefox: true,
    other: true,
};

/** The masked strings a browser gives when it will not say which chip draws. */
const UNNAMED_RENDERER = /^(webkit webgl|webkit|mozilla|generic renderer)$/i;

export interface GraphicsAdvice {
    readonly browser: GraphicsBrowser;
    /** The renderer looks CPU-drawn: say so plainly. */
    readonly software: boolean;
}

/** The advice to give, or null when the graphics look fine (no notice, no title hint). */
export function graphicsAdvice(browser: GraphicsBrowser, renderer: RendererInfo): GraphicsAdvice | null {
    if (isSoftwareRenderer(renderer)) return { browser, software: true };
    const named = renderer.rendererName !== null && !UNNAMED_RENDERER.test(renderer.rendererName.trim());
    if (named) return null;
    return HAS_ACCELERATION_SWITCH[browser] ? { browser, software: false } : null;
}

/** The i18n keys the notice and the title hint read for one piece of advice. */
export interface GraphicsNoticeKeys {
    readonly title: string;
    readonly body: string;
    readonly howTo: string;
    readonly steps: readonly string[];
    readonly hint: string;
}

const STEPS: Readonly<Record<GraphicsBrowser, readonly string[]>> = {
    ios: [
        'title.graphics.dialog.steps.iosLockdown',
        'title.graphics.dialog.steps.iosLowPower',
        'title.graphics.dialog.steps.iosUpdate',
        'title.graphics.dialog.steps.iosFeatureFlags',
    ],
    safari: [
        'title.graphics.dialog.steps.macLockdown',
        'title.graphics.dialog.steps.macLowPower',
        'title.graphics.dialog.steps.macUpdate',
        'title.graphics.dialog.steps.macFeatureFlags',
    ],
    android: [
        'title.graphics.dialog.steps.androidBatterySaver',
        'title.graphics.dialog.steps.androidUpdate',
        'title.graphics.dialog.steps.androidBrowser',
    ],
    chrome: ['title.graphics.dialog.steps.chrome', 'title.graphics.dialog.steps.desktopDriver'],
    edge: ['title.graphics.dialog.steps.edge', 'title.graphics.dialog.steps.desktopDriver'],
    firefox: ['title.graphics.dialog.steps.firefox', 'title.graphics.dialog.steps.desktopDriver'],
    other: [
        'title.graphics.dialog.steps.chrome',
        'title.graphics.dialog.steps.edge',
        'title.graphics.dialog.steps.firefox',
        'title.graphics.dialog.steps.desktopDriver',
    ],
};

/** The browsers without an acceleration switch, each with its own body. */
const NO_SWITCH_BODY: Readonly<Partial<Record<GraphicsBrowser, string>>> = {
    ios: 'title.graphics.dialog.bodyIos',
    safari: 'title.graphics.dialog.bodySafari',
    android: 'title.graphics.dialog.bodyAndroid',
};

export function graphicsNoticeKeys(advice: GraphicsAdvice): GraphicsNoticeKeys {
    const steps = STEPS[advice.browser];
    const noSwitchBody = NO_SWITCH_BODY[advice.browser];
    if (noSwitchBody) {
        // Nothing to switch on: the chip is being kept from the game.
        return {
            title: 'title.graphics.dialog.titleNoGpu',
            body: noSwitchBody,
            howTo: 'title.graphics.dialog.howToFix',
            steps,
            hint: 'title.graphics.hintNoGpu',
        };
    }
    return {
        title: 'title.graphics.dialog.title',
        body: advice.software ? 'title.graphics.dialog.bodySoftware' : 'title.graphics.dialog.body',
        howTo: 'title.graphics.dialog.howTo',
        steps,
        hint: 'title.graphics.hint',
    };
}
