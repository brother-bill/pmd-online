import { describe, expect, it } from 'vitest';
import {
    BOOT_WORDMARK,
    BOOT_WORDMARK_2X,
    BOOT_WORDMARK_VERSION,
    bootWordmarkPath,
    TITLE_INTRO_VIDEO,
    TITLE_INTRO_VIDEO_VERSION,
    capturePaintingPath,
    menuBackgroundPath,
    titleIntroVideoPath,
    TITLE_SCREEN_VIDEO_VERSION,
    shouldSkipIntroForNetwork,
    titleScreenPosterPath,
    titleScreenVideoPath,
} from './title-registry';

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
        expect(titleIntroVideoPath()).toMatch(/^video\/title-intro-\d{4}-\d{2}-\d{2}(\.\d+)?\.mp4\?v=\d{4}-\d{2}-\d{2}(\.\d+)?$/);
    });

    it('names the key after the version, so a new cut uploads beside the live one', () => {
        expect(TITLE_INTRO_VIDEO).toBe(`video/title-intro-${TITLE_INTRO_VIDEO_VERSION}.mp4`);
    });
});

describe('the title screen loop and the slow-network rule', () => {
    it('versions the loop and its poster together', () => {
        expect(titleScreenVideoPath()).toBe(`video/title-screen-${TITLE_SCREEN_VIDEO_VERSION}.mp4?v=${TITLE_SCREEN_VIDEO_VERSION}`);
        expect(titleScreenPosterPath()).toBe(`video/title-screen-${TITLE_SCREEN_VIDEO_VERSION}.jpg?v=${TITLE_SCREEN_VIDEO_VERSION}`);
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

describe('bootWordmarkPath', () => {
    it('asks a 1080p-class screen for the 1x file and a denser one for the 2x', () => {
        expect(bootWordmarkPath(1)).toBe(`${BOOT_WORDMARK}?v=${BOOT_WORDMARK_VERSION}`);
        expect(bootWordmarkPath(1.04)).toBe(`${BOOT_WORDMARK}?v=${BOOT_WORDMARK_VERSION}`);
        expect(bootWordmarkPath(1.33)).toBe(`${BOOT_WORDMARK_2X}?v=${BOOT_WORDMARK_VERSION}`);
        expect(bootWordmarkPath(2)).toBe(`${BOOT_WORDMARK_2X}?v=${BOOT_WORDMARK_VERSION}`);
    });

    it('lives under the hand-managed feature/ui/ prefix', () => {
        expect(BOOT_WORDMARK).toBe('feature/ui/wordmark.png');
        expect(BOOT_WORDMARK_2X).toBe('feature/ui/wordmark@2x.png');
    });
});
