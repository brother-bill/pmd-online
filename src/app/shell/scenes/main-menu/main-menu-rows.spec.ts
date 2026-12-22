import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGamepadButton, LibGamepadService, pressActivationKey } from '@singularity/ngx-ui';
import { describe, expect, it, vi } from 'vitest';
import type { MenuOption } from '../../../shared/components/menu/menu-option.model';
import { MenuOverlayComponent } from '../../../shared/components/menu/menu-overlay/menu-overlay.component';
import { MenuControllerService } from '../../../core/services/menu/menu-controller.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { ISSUE_REPORT_DIALOG } from '../../../core/dialogs/issue-report.dialog';
import { SettingsDialogComponent } from '../../../features/settings/ui/dialog/settings-dialog/settings-dialog.component';
import { MainMenuScene } from './main-menu.scene';
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

/**
 * The main menu's rows (owner, 2026-11-28: "just remove the account option.
 * So only 3 options in the main menu remain"). The Account row and the
 * dialog it opened are folded into Settings → Account, which carries the
 * player card, Sign in and Sign out. Desktop, the phone's band sheet and the
 * pad all draw this one list (`MenuControllerService` → `lib-game-menu`), so
 * pinning it here covers every input world.
 *
 * Report a bug (#6342) follows Settings wherever api-time is, for a guest
 * too; the community build (`ONLINE_FEATURES` false) has nowhere to send a
 * report, so it has no row.
 */
interface SceneOptions {
    devTools?: boolean;
    online?: boolean;
    menuController?: Pick<MenuControllerService, 'openMenu'>;
}

function scene({ devTools = false, online = false, menuController }: SceneOptions = {}) {
    const openMenu = vi.fn<(options: MenuOption[]) => void>();
    const open = vi.fn();
    const openDialog = vi.fn(() => ({ closed: { subscribe: vi.fn() } }));
    const menu = Object.assign(Object.create(MainMenuScene.prototype), {
        devTools: { canUseDevTools: () => devTools, isOn: () => false, openHub: vi.fn() },
        online,
        trans: { instant: (key: string) => key },
        menuController: {
            openMenu: (options: MenuOption[]) => {
                openMenu(options);
                menuController?.openMenu(options);
            },
        },
        dialogService: { open, openDialog },
        uiSfx: { play: vi.fn(() => false) },
        crashReports: { reportRejection: () => vi.fn() },
        add: { image: vi.fn(() => ({ width: 1920, height: 1080, setScale: vi.fn() })) },
        cameras: { main: { centerX: 960, centerY: 540, width: 1920, height: 1080 } },
        music: { play: vi.fn() },
        graphicsNotice: { showOnce: vi.fn() },
        game: { renderer: null },
        gifts: { promptOnMenu: vi.fn() },
    }) as MainMenuScene;
    menu.onCreate();
    const rows = openMenu.mock.calls[0]![0];
    return { rows, open, openDialog };
}

describe('MainMenuScene: the rows', () => {
    it('is Play, Player Wiki and Settings, with no Account row', () => {
        const { rows } = scene();
        expect(rows.map(row => row.label)).toEqual(['common_play', 'title.menu.wiki', 'common_settings']);
        expect(rows.some(row => /account|sign in/i.test(row.label))).toBe(false);
    });

    it('says Settings is where the account is now, and names no single sign-in provider', () => {
        const settings = scene().rows[2]!;
        expect(settings.description).toBe('title.menu.settings_hint');
        for (const row of scene().rows) expect(row.description).not.toMatch(/google/i);
    });

    it('Settings opens the Settings dialog, which opens on the account', () => {
        const { rows, open } = scene();
        rows[2]!.action!();
        expect(open).toHaveBeenCalledWith(SettingsDialogComponent);
    });

    it('adds Dev tools as a fourth row only behind the developer gate', () => {
        const { rows } = scene({ devTools: true });
        expect(rows.map(row => row.label)).toEqual(['common_play', 'title.menu.wiki', 'common_settings', 'devTools.open']);
    });
});

describe('MainMenuScene: Report a bug', () => {
    it('follows Settings and comes before Dev tools in a build with a server', () => {
        expect(scene({ online: true }).rows.map(row => row.label)).toEqual(
            ['common_play', 'title.menu.wiki', 'common_settings', 'bugReport.menu.label'],
        );
        const { rows } = scene({ online: true, devTools: true });
        expect(rows.map(row => row.label)).toEqual(
            ['common_play', 'title.menu.wiki', 'common_settings', 'bugReport.menu.label', 'devTools.open'],
        );
        expect(rows[3]!.description).toBe('bugReport.menu.hint');
    });

    it('is not there in the community build, which has no server', () => {
        for (const devTools of [false, true]) {
            const labels = scene({ online: false, devTools }).rows.map(row => row.label);
            expect(labels).not.toContain('bugReport.menu.label');
        }
    });

    it('opens the report dialog by key', () => {
        const { rows, openDialog, open } = scene({ online: true });
        rows[3]!.action!();
        expect(openDialog).toHaveBeenCalledWith(ISSUE_REPORT_DIALOG);
        expect(open).not.toHaveBeenCalled();
    });

    describe('picked in the drawn menu', () => {
        const settle = () => new Promise<void>(resolve => setTimeout(resolve));

        /** The scene's rows in the real overlay, over the real controller. */
        async function drawn() {
            TestBed.configureTestingModule({
                imports: [MenuOverlayComponent],
                providers: [{ provide: DialogService, useValue: { hasOpenDialogs: signal(false) } }],
            });
            const controller = TestBed.inject(MenuControllerService);
            const fixture = TestBed.createComponent(MenuOverlayComponent);
            document.body.appendChild(fixture.nativeElement as HTMLElement);
            const { openDialog } = scene({ online: true, menuController: controller });
            fixture.detectChanges();
            await settle();
            fixture.detectChanges();
            const root = fixture.nativeElement as HTMLElement;
            const row = () => Array.from(root.querySelectorAll<HTMLElement>('.lib-game-menu-item'))
                .find(item => item.textContent?.includes('bugReport.menu.label'))!;
            return { fixture, controller, openDialog, row };
        }

        afterEach(() => TestBed.inject(MenuControllerService).clear());

        for (const [name, key] of [['Enter', 'Enter'], ['Space', ' ']] as const) {
            it(`opens it on ${name}`, async () => {
                const { fixture, openDialog, row } = await drawn();
                try {
                    expect(row()).toBeDefined();
                    row().focus();
                    expect(pressActivationKey(row(), key)).toBe(true);
                    fixture.detectChanges();
                    expect(openDialog).toHaveBeenCalledTimes(1);
                    expect(openDialog).toHaveBeenCalledWith(ISSUE_REPORT_DIALOG);
                } finally {
                    fixture.destroy();
                }
            });
        }

        it("opens it on the pad's confirm, through the menu controller", async () => {
            const { fixture, controller, openDialog } = await drawn();
            const pad = TestBed.inject(LibGamepadService);
            const press = (button: number) => {
                pad.setVirtualButton(button, true);
                pad.setVirtualButton(button, false);
                fixture.detectChanges();
            };
            try {
                for (let step = 0; step < 3; step++) press(LibGamepadButton.DPAD_DOWN);
                expect(controller.selectedIndex()).toBe(3);
                press(LibGamepadButton.A);
                expect(openDialog).toHaveBeenCalledTimes(1);
                expect(openDialog).toHaveBeenCalledWith(ISSUE_REPORT_DIALOG);
            } finally {
                fixture.destroy();
            }
        });
    });
});
