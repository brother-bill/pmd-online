import { describe, expect, it } from 'vitest';
import {
    MENU_BACKGROUND_COUNT,
    TITLE_INTRO_VIDEO,
    TITLE_INTRO_VIDEO_VERSION,
    capturePaintingPath,
    menuBackgroundPath,
    pickMenuBackground,
    pickTitleBackground,
    titleIntroVideoPath,
    TITLE_SCREEN_VIDEO_VERSION,
    shouldSkipIntroForNetwork,
    titleScreenPosterPath,
    titleScreenVideoPath,
} from './title-registry';

/**
 * The title screen stands on a different painting from the menu that
 * follows it (owner review, 2026-09-22: "I don't like how the title start
 * screen picture is the same picture used for the main menu"). The pick has
 * to be one of the other five, every one of them reachable, and the pair
 * must never collide however the RNG falls.
 */
describe('pickTitleBackground', () => {
    it('never picks the painting the menu already took', () => {
        for (let menu = 1; menu <= MENU_BACKGROUND_COUNT; menu += 1) {
            const menuPath = menuBackgroundPath(menu);
            for (let r = 0; r < 1; r += 0.01) {
                expect(pickTitleBackground(menuPath, () => r)).not.toBe(menuPath);
            }
        }
    });

    it('can reach every other painting', () => {
        const menuPath = menuBackgroundPath(3);
        const seen = new Set<string>();
        for (let r = 0; r < 1; r += 0.01) seen.add(pickTitleBackground(menuPath, () => r));
        expect(seen.size).toBe(MENU_BACKGROUND_COUNT - 1);
        expect(seen.has(menuPath)).toBe(false);
    });

    it('still stays inside the six when the menu path is not one of them', () => {
        for (let r = 0; r < 1; r += 0.05) {
            const pick = pickTitleBackground('feature/main-menu/unknown.png', () => r);
            const n = Number(/\/(\d+)\.png$/.exec(pick)?.[1]);
            expect(n).toBeGreaterThanOrEqual(1);
            expect(n).toBeLessThanOrEqual(MENU_BACKGROUND_COUNT);
        }
    });

    it('is the same shape of path as the menu pick', () => {
        expect(pickTitleBackground(pickMenuBackground(() => 0), () => 0)).toMatch(/^feature\/main-menu\/\d\.png$/);
    });
});

describe('capturePaintingPath', () => {
    it('reads an explicit menu/title pair without consuming randomness', () => {
        const original = window.__parityConfig;
        const config = { paintings: { menu: 2, title: 3 } };
        try {
            window.__parityConfig = undefined;
            expect(capturePaintingPath('menu')).toBeUndefined();

            window.__parityConfig = config;
            expect(capturePaintingPath('menu')).toBe(menuBackgroundPath(2));
            expect(capturePaintingPath('title')).toBe(menuBackgroundPath(3));
        } finally {
            window.__parityConfig = original;
        }
    });

    it('ignores an invalid capture pick and leaves production fallback available', () => {
        const original = window.__parityConfig;
        window.__parityConfig = { paintings: { menu: 0, title: 7 } };
        try {
            expect(capturePaintingPath('menu')).toBeUndefined();
            expect(capturePaintingPath('title')).toBeUndefined();
        } finally {
            window.__parityConfig = original;
        }
    });
});

describe('titleIntroVideoPath', () => {
    it('carries the version as a query so a replaced film is a new cache key', () => {
        expect(titleIntroVideoPath()).toBe(`${TITLE_INTRO_VIDEO}?v=${TITLE_INTRO_VIDEO_VERSION}`);
        expect(titleIntroVideoPath()).toMatch(/^video\/title-intro\.mp4\?v=\d{4}-\d{2}-\d{2}(\.\d+)?$/);
    });
});

describe('the title screen loop and the slow-network rule', () => {
    it('versions the loop and its poster together', () => {
        expect(titleScreenVideoPath()).toBe(`video/title-screen.mp4?v=${TITLE_SCREEN_VIDEO_VERSION}`);
        expect(titleScreenPosterPath()).toBe(`video/title-screen.jpg?v=${TITLE_SCREEN_VIDEO_VERSION}`);
    });

    it('skips the film for data saver and 2G-class links only', () => {
        expect(shouldSkipIntroForNetwork({ saveData: true, effectiveType: '4g' })).toBe(true);
        expect(shouldSkipIntroForNetwork({ effectiveType: '2g' })).toBe(true);
        expect(shouldSkipIntroForNetwork({ effectiveType: 'slow-2g' })).toBe(true);
        expect(shouldSkipIntroForNetwork({ effectiveType: '3g' })).toBe(false);
        expect(shouldSkipIntroForNetwork({ effectiveType: '4g' })).toBe(false);
    });

    it('keeps the film where the browser reports nothing (Safari, Firefox)', () => {
        expect(shouldSkipIntroForNetwork(undefined)).toBe(false);
        expect(shouldSkipIntroForNetwork({})).toBe(false);
    });
});
