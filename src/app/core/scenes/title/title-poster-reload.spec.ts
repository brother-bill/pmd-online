import { describe, expect, it, vi } from 'vitest';
import { TitleScene } from './title.scene';
import { TITLE_SCREEN_POSTER_KEY, titleScreenPosterPath } from '../../../shared/config/title-registry';
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

/**
 * The poster is released once the game is entered (`front-door-textures.ts`).
 * Back on the title screen it is fetched again in preload, so the first
 * frame is the poster, not the menu painting's fallback.
 */
function scene(resident: boolean) {
    const image = vi.fn();
    const title = Object.assign(Object.create(TitleScene.prototype), {
        textures: { exists: (key: string) => resident && key === TITLE_SCREEN_POSTER_KEY },
        load: { image },
        assets: { getAssetUrl: (path: string) => `cdn/${path}` },
    }) as TitleScene;
    return { title, image };
}

describe('TitleScene: the poster after a release', () => {
    it('loads nothing on a page load, when the preloader has it', () => {
        const { title, image } = scene(true);
        title.onPreload();
        expect(image).not.toHaveBeenCalled();
    });

    it('fetches it again before the first frame when it was released', () => {
        const { title, image } = scene(false);
        title.onPreload();
        expect(image).toHaveBeenCalledExactlyOnceWith(TITLE_SCREEN_POSTER_KEY, `cdn/${titleScreenPosterPath()}`);
    });
});
