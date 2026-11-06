import { describe, expect, it } from 'vitest';
import {
    detectGraphicsBrowser,
    graphicsAdvice,
    graphicsNoticeKeys,
    type GraphicsBrowser,
    type PlatformFlags,
} from './graphics-advice';
import type { RendererInfo } from './software-renderer';

/**
 * The flags `@angular/cdk/platform` reports in each real browser. They are
 * written out rather than computed: CDK reads its BLINK flag partly from
 * `Intl.v8BreakIterator`, which Node (V8) has, so a spec cannot make CDK
 * see a Safari or a Firefox.
 */
const NONE: PlatformFlags = { IOS: false, ANDROID: false, SAFARI: false, WEBKIT: false, BLINK: false, FIREFOX: false };
const SAFARI_ENGINE: PlatformFlags = { ...NONE, WEBKIT: true, SAFARI: true };

interface Row {
    readonly name: string;
    readonly flags: PlatformFlags;
    readonly userAgent: string;
    readonly maxTouchPoints: number;
    readonly expected: GraphicsBrowser;
}

const BROWSERS: readonly Row[] = [
    {
        name: 'iPhone Safari',
        flags: { ...SAFARI_ENGINE, IOS: true },
        userAgent:
            'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
        maxTouchPoints: 5,
        expected: 'ios',
    },
    {
        name: 'iPhone Chrome (WebKit underneath)',
        flags: { ...SAFARI_ENGINE, IOS: true },
        userAgent:
            'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0.6723.90 Mobile/15E148 Safari/604.1',
        maxTouchPoints: 5,
        expected: 'ios',
    },
    {
        name: 'iPhone Firefox (WebKit underneath)',
        flags: { ...SAFARI_ENGINE, IOS: true },
        userAgent:
            'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/132.0 Mobile/15E148 Safari/605.1.15',
        maxTouchPoints: 5,
        expected: 'ios',
    },
    {
        name: 'iPad Safari asking for the desktop site (a Mac UA)',
        flags: SAFARI_ENGINE,
        userAgent:
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
        maxTouchPoints: 5,
        expected: 'ios',
    },
    {
        name: 'macOS Safari',
        flags: SAFARI_ENGINE,
        userAgent:
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
        maxTouchPoints: 0,
        expected: 'safari',
    },
    {
        name: 'macOS Chrome',
        flags: { ...NONE, BLINK: true },
        userAgent:
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
        maxTouchPoints: 0,
        expected: 'chrome',
    },
    {
        name: 'Windows Chrome',
        flags: { ...NONE, BLINK: true },
        userAgent:
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
        maxTouchPoints: 0,
        expected: 'chrome',
    },
    {
        name: 'Windows Edge (Chromium)',
        flags: { ...NONE, BLINK: true },
        userAgent:
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.2849.68',
        maxTouchPoints: 0,
        expected: 'edge',
    },
    {
        name: 'Windows Firefox',
        flags: { ...NONE, FIREFOX: true },
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0',
        maxTouchPoints: 0,
        expected: 'firefox',
    },
    {
        name: 'Linux Firefox',
        flags: { ...NONE, FIREFOX: true },
        userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0',
        maxTouchPoints: 0,
        expected: 'firefox',
    },
    {
        name: 'Android Chrome',
        flags: { ...NONE, ANDROID: true, BLINK: true },
        userAgent:
            'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36',
        maxTouchPoints: 5,
        expected: 'android',
    },
    {
        name: 'Android Samsung Internet',
        flags: { ...NONE, ANDROID: true, BLINK: true },
        userAgent:
            'Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36',
        maxTouchPoints: 5,
        expected: 'android',
    },
    {
        name: 'Android Edge',
        flags: { ...NONE, ANDROID: true, BLINK: true },
        userAgent:
            'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36 EdgA/130.0.0.0',
        maxTouchPoints: 5,
        expected: 'android',
    },
    {
        name: 'Android Firefox',
        flags: { ...NONE, ANDROID: true, FIREFOX: true },
        userAgent: 'Mozilla/5.0 (Android 14; Mobile; rv:132.0) Gecko/132.0 Firefox/132.0',
        maxTouchPoints: 5,
        expected: 'android',
    },
    {
        name: 'a Chromebook with a touch screen (Chrome, not an iPad)',
        flags: { ...NONE, BLINK: true },
        userAgent:
            'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
        maxTouchPoints: 10,
        expected: 'chrome',
    },
    {
        name: 'legacy EdgeHTML (none of the families)',
        flags: NONE,
        userAgent:
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/70.0.3538.102 Safari/537.36 Edge/18.19582',
        maxTouchPoints: 0,
        expected: 'other',
    },
];

describe('detectGraphicsBrowser — which steps a browser gets', () => {
    it.each(BROWSERS)('$name → $expected', row => {
        expect(detectGraphicsBrowser(row.flags, row)).toBe(row.expected);
    });
});

const RENDERERS = {
    gpu: { canvasFallback: false, rendererName: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3070 Direct3D11 vs_5_0 ps_5_0, D3D11)' },
    appleGpu: { canvasFallback: false, rendererName: 'Apple GPU' },
    adreno: { canvasFallback: false, rendererName: 'Adreno (TM) 740' },
    swiftShader: { canvasFallback: false, rendererName: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)' },
    noWebgl: { canvasFallback: true, rendererName: null },
    unreadable: { canvasFallback: false, rendererName: null },
    masked: { canvasFallback: false, rendererName: 'WebKit WebGL' },
} satisfies Record<string, RendererInfo>;

type RendererCase = keyof typeof RENDERERS;

/** What each family shows for each renderer: null = no notice, else `software`. */
const MATRIX: Readonly<Record<GraphicsBrowser, Readonly<Record<RendererCase, boolean | null>>>> = {
    // Acceleration is always on: only a CPU-drawn renderer is worth a word.
    ios: { gpu: null, appleGpu: null, adreno: null, swiftShader: true, noWebgl: true, unreadable: null, masked: null },
    safari: { gpu: null, appleGpu: null, adreno: null, swiftShader: true, noWebgl: true, unreadable: null, masked: null },
    android: { gpu: null, appleGpu: null, adreno: null, swiftShader: true, noWebgl: true, unreadable: null, masked: null },
    // A switch can turn it off, so a renderer that will not say is a doubt.
    chrome: { gpu: null, appleGpu: null, adreno: null, swiftShader: true, noWebgl: true, unreadable: false, masked: false },
    edge: { gpu: null, appleGpu: null, adreno: null, swiftShader: true, noWebgl: true, unreadable: false, masked: false },
    firefox: { gpu: null, appleGpu: null, adreno: null, swiftShader: true, noWebgl: true, unreadable: false, masked: false },
    other: { gpu: null, appleGpu: null, adreno: null, swiftShader: true, noWebgl: true, unreadable: false, masked: false },
};

describe('graphicsAdvice — the notice only where the graphics look wrong', () => {
    const cases = Object.entries(MATRIX).flatMap(([browser, row]) =>
        Object.entries(row).map(([renderer, software]) => ({
            browser: browser as GraphicsBrowser,
            renderer: renderer as RendererCase,
            software,
        })),
    );

    it.each(cases)('$browser with a $renderer renderer → $software', ({ browser, renderer, software }) => {
        expect(graphicsAdvice(browser, RENDERERS[renderer])).toEqual(software === null ? null : { browser, software });
    });

    it('never shows on an iPhone whose WebGL works, whatever the renderer string says', () => {
        for (const name of ['Apple GPU', 'WebKit WebGL', 'Apple A15 GPU']) {
            expect(graphicsAdvice('ios', { canvasFallback: false, rendererName: name })).toBeNull();
        }
    });
});

describe('graphicsNoticeKeys — each family its own steps', () => {
    const keysFor = (browser: GraphicsBrowser, software = true) => graphicsNoticeKeys({ browser, software });

    it('gives iOS iOS steps and never a browser switch to turn on', () => {
        const keys = keysFor('ios');
        expect(keys.title).toBe('title.graphics.dialog.titleNoGpu');
        expect(keys.body).toBe('title.graphics.dialog.bodyIos');
        expect(keys.hint).toBe('title.graphics.hintNoGpu');
        expect(keys.steps.every(step => /\.ios[A-Z]/.test(step))).toBe(true);
        expect(keys.steps).toContain('title.graphics.dialog.steps.iosLockdown');
        expect(keys.steps).toContain('title.graphics.dialog.steps.iosLowPower');
        expect(keys.steps).toContain('title.graphics.dialog.steps.iosUpdate');
    });

    it('gives macOS Safari and Android their own steps and bodies', () => {
        expect(keysFor('safari').body).toBe('title.graphics.dialog.bodySafari');
        expect(keysFor('safari').steps.every(step => /\.mac[A-Z]/.test(step))).toBe(true);
        expect(keysFor('android').body).toBe('title.graphics.dialog.bodyAndroid');
        expect(keysFor('android').steps.every(step => /\.android[A-Z]/.test(step))).toBe(true);
    });

    it('gives Chrome, Edge and Firefox only their own switch (and the driver fallback)', () => {
        const own = {
            chrome: 'title.graphics.dialog.steps.chrome',
            edge: 'title.graphics.dialog.steps.edge',
            firefox: 'title.graphics.dialog.steps.firefox',
        } as const;
        for (const [browser, step] of Object.entries(own)) {
            const keys = keysFor(browser as GraphicsBrowser, false);
            expect(keys.title).toBe('title.graphics.dialog.title');
            expect(keys.body).toBe('title.graphics.dialog.body');
            expect(keys.hint).toBe('title.graphics.hint');
            expect(keys.steps).toEqual([step, 'title.graphics.dialog.steps.desktopDriver']);
        }
        expect(keysFor('chrome', true).body).toBe('title.graphics.dialog.bodySoftware');
    });

    it('lists every desktop switch when it cannot tell which browser it is', () => {
        expect(keysFor('other').steps).toEqual([
            'title.graphics.dialog.steps.chrome',
            'title.graphics.dialog.steps.edge',
            'title.graphics.dialog.steps.firefox',
            'title.graphics.dialog.steps.desktopDriver',
        ]);
    });
});
