import { describe, expect, it, vi } from 'vitest';
import { MainMenuScene } from './main-menu.scene';
import { MENU_BACKGROUND_KEY } from '../../../shared/config/title-registry';
import { rememberFrontDoorSource } from '../../../core/boot/front-door-textures';
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

/**
 * The menu painting is released once the game is entered
 * (`front-door-textures.ts`); a return to the menu fetches it again before
 * the first frame, and it is the painting this session already showed.
 */
function scene(resident: boolean) {
    const textures = { exists: vi.fn((key: string) => resident && key === MENU_BACKGROUND_KEY) };
    const image = vi.fn();
    const menu = Object.assign(Object.create(MainMenuScene.prototype), {
        textures,
        load: { image },
        assetService: { getAssetUrl: (path: string) => `cdn/${path}` },
    }) as MainMenuScene;
    return { menu, textures, image };
}

describe('MainMenuScene: the painting after a release', () => {
    it('loads nothing while the preloader\'s painting is resident', () => {
        const { menu, image } = scene(true);
        menu.onPreload();
        expect(image).not.toHaveBeenCalled();
    });

    it('reloads the same painting the session picked', () => {
        const { menu, textures, image } = scene(false);
        rememberFrontDoorSource(textures, MENU_BACKGROUND_KEY, 'feature/main-menu/5.png');
        menu.onPreload();
        expect(image).toHaveBeenCalledExactlyOnceWith(MENU_BACKGROUND_KEY, 'cdn/feature/main-menu/5.png');
    });

    it('picks one when nothing was remembered', () => {
        const { menu, image } = scene(false);
        menu.onPreload();
        expect(image).toHaveBeenCalledOnce();
        expect(image.mock.calls[0]![1]).toMatch(/^cdn\/feature\/main-menu\/[1-6]\.png$/);
    });
});
