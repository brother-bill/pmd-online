import { describe, expect, it } from 'vitest';
import {
    MENU_BACKGROUND_COUNT,
    TITLE_INTRO_VIDEO,
    TITLE_INTRO_VIDEO_VERSION,
    menuBackgroundPath,
    pickMenuBackground,
    pickTitleBackground,
    titleIntroVideoPath,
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

describe('titleIntroVideoPath', () => {
    it('carries the version as a query so a replaced film is a new cache key', () => {
        expect(titleIntroVideoPath()).toBe(`${TITLE_INTRO_VIDEO}?v=${TITLE_INTRO_VIDEO_VERSION}`);
        expect(titleIntroVideoPath()).toMatch(/^video\/title-intro\.mp4\?v=\d{4}-\d{2}-\d{2}(\.\d+)?$/);
    });
});
