import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    BOOT_BACKGROUND,
    BOOT_GLOW_RADIUS,
    BOOT_GLOW_STOPS,
    BOOT_WORDMARK_WIDTH,
    BOOT_WORDMARK_Y,
} from '../../shared/config/title-registry';
import {
    BOOT_SPLASH_FADE_MS,
    BOOT_SPLASH_ID,
    BOOT_SPLASH_WORDMARK_ID,
    bootSplashWordmark,
    retireBootSplash,
    STATIC_BLOCK_ID,
    STATIC_BLOCK_TUCKED_CLASS,
} from './boot-splash';

function mountSplash(): HTMLElement {
    document.body.insertAdjacentHTML(
        'beforeend',
        `<div id="${BOOT_SPLASH_ID}"><div class="stage"><img id="${BOOT_SPLASH_WORDMARK_ID}" alt="PMD Online" /></div></div>`,
    );
    return document.getElementById(BOOT_SPLASH_ID)!;
}

function mountStaticBlock(): HTMLElement {
    document.body.insertAdjacentHTML(
        'afterbegin',
        `<main id="${STATIC_BLOCK_ID}"><h1>PMD Online</h1><p><a href="/about/">about PMD Online</a></p></main>`,
    );
    return document.getElementById(STATIC_BLOCK_ID)!;
}

afterEach(() => {
    document.getElementById(BOOT_SPLASH_ID)?.remove();
    document.getElementById(STATIC_BLOCK_ID)?.remove();
    vi.useRealTimers();
});

describe('retireBootSplash', () => {
    it('fades the splash, then removes it on transitionend', () => {
        const splash = mountSplash();
        retireBootSplash(document, { reducedMotion: false });
        expect(splash.classList.contains('retiring')).toBe(true);
        expect(splash.isConnected).toBe(true);
        splash.dispatchEvent(new Event('transitionend'));
        expect(splash.isConnected).toBe(false);
    });

    it('removes it on a timer when no transitionend ever comes (a background tab)', () => {
        vi.useFakeTimers();
        const splash = mountSplash();
        retireBootSplash(document, { reducedMotion: false });
        vi.advanceTimersByTime(BOOT_SPLASH_FADE_MS + 100);
        expect(splash.isConnected).toBe(false);
    });

    it('removes it at once under reduced motion', () => {
        const splash = mountSplash();
        retireBootSplash(document, { reducedMotion: true });
        expect(splash.isConnected).toBe(false);
    });

    it('is a no-op the second time, and without a splash at all', () => {
        const splash = mountSplash();
        retireBootSplash(document, { reducedMotion: false });
        const remove = vi.spyOn(splash, 'remove');
        retireBootSplash(document, { reducedMotion: true });
        expect(remove).not.toHaveBeenCalled();
        splash.remove();
        expect(() => retireBootSplash(document, { reducedMotion: false })).not.toThrow();
    });

    it('tucks the static text away before the fade, and keeps it in the page for crawlers', () => {
        const block = mountStaticBlock();
        const splash = mountSplash();
        retireBootSplash(document, { reducedMotion: false });
        // Tucked while the splash is still fading, so the fade uncovers the game.
        expect(splash.classList.contains('retiring')).toBe(true);
        expect(block.classList.contains(STATIC_BLOCK_TUCKED_CLASS)).toBe(true);
        expect(block.hasAttribute('inert')).toBe(true);
        splash.dispatchEvent(new Event('transitionend'));
        expect(block.isConnected).toBe(true);
        expect(block.textContent).toContain('PMD Online');
    });

    it('tucks the static text even with no splash to retire', () => {
        const block = mountStaticBlock();
        retireBootSplash(document, { reducedMotion: true });
        expect(block.classList.contains(STATIC_BLOCK_TUCKED_CLASS)).toBe(true);
        expect(block.hasAttribute('inert')).toBe(true);
    });
});

describe('bootSplashWordmark', () => {
    it('hands over the image only once it has decoded', () => {
        mountSplash();
        const img = document.getElementById(BOOT_SPLASH_WORDMARK_ID) as HTMLImageElement;
        Object.defineProperty(img, 'complete', { value: true, configurable: true });
        Object.defineProperty(img, 'naturalWidth', { value: 0, configurable: true });
        expect(bootSplashWordmark(document)).toBeNull();
        Object.defineProperty(img, 'naturalWidth', { value: 560, configurable: true });
        expect(bootSplashWordmark(document)).toBe(img);
    });

    it('is null without a splash', () => {
        expect(bootSplashWordmark(document)).toBeNull();
    });
});

/**
 * The splash in index.html is the loading screen's first frame, drawn in
 * CSS. Nothing but this spec stops its numbers drifting from the ones the
 * preloader draws with — and a drift is exactly the jump at hand-over the
 * splash exists to avoid.
 */
describe('index.html pre-boot splash', () => {
    const cwd = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';
    const html = readFileSync(join(cwd, 'src/index.html'), 'utf8');
    const css = /<style>([\s\S]*?)<\/style>/.exec(html)?.[1] ?? '';
    /** The body of one CSS rule, by selector. */
    const rule = (selector: string) =>
        new RegExp(`${selector.replace(/[.#]/g, m => `\\${m}`)}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';

    it('declares the dark color scheme, so a forced-dark browser leaves the page alone', () => {
        expect(
            html,
            '#7000: index.html declares <meta name="color-scheme" content="dark">, or Chromium/Opera force dark inverts portraits',
        ).toMatch(/<meta name="color-scheme" content="dark" \/>/);
    });

    it('sits beside app-root, not in it, so bootstrap does not wipe it', () => {
        // The static text for crawlers (#pmd-about) sits before app-root for
        // the same reason (scripts/seo-head.mjs); the splash comes after it.
        expect(html).toMatch(/<\/app-root>\s*(?:<!--[\s\S]*?-->\s*)?<div id="pmd-boot-splash"/);
        const root = /<app-root>([\s\S]*?)<\/app-root>/.exec(html)?.[1] ?? '';
        expect(root).not.toContain('pmd-boot-splash');
    });

    it('clips the static text with the class retiring adds', () => {
        // Its own style block, after the splash's.
        const tucked = new RegExp(`#${STATIC_BLOCK_ID}\\.${STATIC_BLOCK_TUCKED_CLASS}\\s*\\{([^}]*)\\}`).exec(html)?.[1] ?? '';
        expect(tucked).toContain('clip-path: inset(50%);');
        expect(tucked).toContain('width: 1px;');
    });

    it('carries its wordmark inline, as WebP, in under 20 KB', () => {
        const src = new RegExp(`<img id="${BOOT_SPLASH_WORDMARK_ID}"[^>]*src="([^"]*)"`).exec(html)?.[1] ?? '';
        expect(src.startsWith('data:image/webp;base64,')).toBe(true);
        expect(src.length).toBeLessThanOrEqual(20 * 1024);
        expect(html).toMatch(/alt="PMD Online"/);
    });

    it('places the wordmark at the preloader’s design coordinates', () => {
        const mark = rule(`#${BOOT_SPLASH_WORDMARK_ID}`);
        expect(mark).toContain(`top: calc(${BOOT_WORDMARK_Y}% / 10.8);`);
        expect(mark).toContain(`width: calc(${BOOT_WORDMARK_WIDTH}% / 19.2);`);
    });

    it('paints the same stage and glow the preloader does', () => {
        const stage = rule('#pmd-boot-splash .stage');
        expect(stage).toContain(BOOT_BACKGROUND);
        expect(stage).toContain(
            `calc(${BOOT_GLOW_RADIUS}% / 19.2) calc(${BOOT_GLOW_RADIUS}% / 10.8) at 50% calc(${BOOT_WORDMARK_Y}% / 10.8)`,
        );
        for (const [at, colour] of BOOT_GLOW_STOPS) {
            expect(stage).toContain(`${colour} ${Math.round(at * 100)}%`);
        }
    });

    it('stays under the CDK overlay, fades in the time the code waits, and not at all under reduced motion', () => {
        const splash = rule(`#${BOOT_SPLASH_ID}`);
        expect(splash).toContain('z-index: 999;');
        expect(splash).toContain(`transition: opacity ${BOOT_SPLASH_FADE_MS}ms`);
        expect(css).toMatch(/prefers-reduced-motion: reduce\)\s*\{\s*#pmd-boot-splash\s*\{\s*transition: none;/);
    });
});
