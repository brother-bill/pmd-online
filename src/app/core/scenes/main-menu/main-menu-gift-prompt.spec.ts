import { describe, expect, it, vi } from 'vitest';
import { MainMenuScene } from './main-menu.scene';
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

/**
 * The main menu asks the mailbox on every entry (#3380 follow-up), and
 * `GiftService.promptOnMenu` is what keeps that to one read a session
 * (`gift.service.spec.ts`, "the main menu's prompt").
 */
function scene() {
    const promptOnMenu = vi.fn();
    const menu = Object.assign(Object.create(MainMenuScene.prototype), {
        // The developer gate, shut: a player's floor.
        devTools: { canUseDevTools: () => false, isOn: () => false },
        trans: { instant: (key: string) => key },
        menuController: { openMenu: vi.fn() },
        add: { image: vi.fn(() => ({ width: 1920, height: 1080, setScale: vi.fn() })) },
        cameras: { main: { centerX: 960, centerY: 540, width: 1920, height: 1080 } },
        music: { play: vi.fn() },
        graphicsNotice: { showOnce: vi.fn() },
        game: { renderer: null },
        gifts: { promptOnMenu },
    }) as MainMenuScene;
    return { menu, promptOnMenu };
}

describe('MainMenuScene: the gift prompt', () => {
    it('asks for the prompt each time the menu is built', () => {
        const { menu, promptOnMenu } = scene();
        menu.onCreate();
        expect(promptOnMenu).toHaveBeenCalledOnce();
        menu.onCreate();
        expect(promptOnMenu).toHaveBeenCalledTimes(2);
    });
});
