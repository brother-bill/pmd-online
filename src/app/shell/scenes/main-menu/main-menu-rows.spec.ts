import { describe, expect, it, vi } from 'vitest';
import type { MenuOption } from '../../../shared/components/menu/menu-option.model';
import { AudioSettingsDialogComponent } from '../../../features/settings/ui/dialog/audio-settings-dialog/audio-settings-dialog.component';
import { MainMenuScene } from './main-menu.scene';
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

/**
 * The main menu's rows (owner, 2026-11-28: "just remove the account option.
 * So only 3 options in the main menu remain"). The Account row and the
 * dialog it opened are folded into Settings → Account, which carries the
 * player card, Sign in and Sign out. Desktop, the phone's band sheet and the
 * pad all draw this one list (`MenuControllerService` → `lib-game-menu`), so
 * pinning it here covers every input world.
 */
function scene(devTools = false) {
    const openMenu = vi.fn<(options: MenuOption[]) => void>();
    const open = vi.fn();
    const menu = Object.assign(Object.create(MainMenuScene.prototype), {
        devTools: { canUseDevTools: () => devTools, isOn: () => false, openHub: vi.fn() },
        trans: { instant: (key: string) => key },
        menuController: { openMenu },
        dialogService: { open },
        cache: { audio: { exists: () => false } },
        add: { image: vi.fn(() => ({ width: 1920, height: 1080, setScale: vi.fn() })) },
        cameras: { main: { centerX: 960, centerY: 540, width: 1920, height: 1080 } },
        music: { play: vi.fn() },
        graphicsNotice: { showOnce: vi.fn() },
        game: { renderer: null },
        gifts: { promptOnMenu: vi.fn() },
    }) as MainMenuScene;
    menu.onCreate();
    const rows = openMenu.mock.calls[0]![0];
    return { rows, open };
}

describe('MainMenuScene: the rows', () => {
    it('is Play, Player Wiki and Settings, with no Account row', () => {
        const { rows } = scene();
        expect(rows.map(row => row.label)).toEqual(['common_play', 'Player Wiki', 'common_settings']);
        expect(rows.some(row => /account|sign in/i.test(row.label))).toBe(false);
    });

    it('says Settings is where the account is now, and names no single sign-in provider', () => {
        const settings = scene().rows[2]!;
        expect(settings.description).toMatch(/^Your account and sign-in/);
        for (const row of scene().rows) expect(row.description).not.toMatch(/google/i);
    });

    it('Settings opens the Settings dialog, which opens on the account', () => {
        const { rows, open } = scene();
        rows[2]!.action!();
        expect(open).toHaveBeenCalledWith(AudioSettingsDialogComponent);
    });

    it('adds Dev tools as a fourth row only behind the developer gate', () => {
        const { rows } = scene(true);
        expect(rows.map(row => row.label)).toEqual(['common_play', 'Player Wiki', 'common_settings', 'devTools.open']);
    });
});
