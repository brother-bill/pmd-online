import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import {
    ApiAvailabilityService,
    ConnectionHealthService,
    LibGamepadInputDevice,
    LibGamepadService,
    type ApiAvailabilityState,
    type ConnectionHealthState,
    type LibGamepadButtonEvent,
} from '@singularity/ngx-ui';
import { TranslateModule } from '@ngx-translate/core';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { InputDeviceService, padGlyph, type InputDevice, type PadFamily } from '../../../../core/services/input/input-device.service';
import { PartyRejoinService } from '../../services/party-rejoin.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { CONNECTION_STATUS_PAD_BUTTON } from '../../../../shared/config/connection.config';
import { SCREEN_NOTICE_AVOID_ATTR } from '../../../../shared/lib/screen-notice/screen-notice-placement';
import { Scenes } from '../../../../shared/enums/scenes';
import { ConnectionStatusDialogComponent } from '../../../../shared/components/dialog/connection-status-dialog/connection-status-dialog.component';
import { ServerNoticeService } from '../../services/server-notice.service';
import { ConnectionBannerComponent } from './connection-banner.component';

/**
 * The game's half of the connection banner (2026-10-28): which pad press
 * opens the explanation, and where; and (2026-11-23) its look, its dismiss
 * and its placement. The banner's own states are ngx-ui's
 * `connection-health.service.spec.ts` and `connection-health-banner.component.spec.ts`.
 */

/** This component's own compiled CSS, comments stripped. */
function ownCss(): string {
    return ((ConnectionBannerComponent as unknown as { ɵcmp: { styles: string[] } }).ɵcmp.styles)
        .join('\n')
        .replace(/\/\*[\s\S]*?\*\//g, '');
}

/** The declarations of the rule whose selector is exactly `selector`. */
function rule(css: string, selector: string): string {
    const found = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].find(([, sel]) => sel.trim() === selector);
    return found?.[2] ?? '';
}

async function setup() {
    const availability = signal<ApiAvailabilityState>('available');
    const health = signal<ConnectionHealthState>('ok');
    const scene = signal<{ scene: { key: string } } | undefined>({ scene: { key: Scenes.MainMenu } });
    const dialogsOpen = signal(false);
    const rejoinNotifying = signal(false);
    const device = signal<InputDevice>('gamepad');
    const family = signal<PadFamily>('xbox');
    const touch = signal(false);
    const portrait = signal(false);
    const restartBegun = signal(false);
    const serverNoticeVisible = signal(false);
    const serverNoticeHeight = signal(0);
    const pad = new Subject<LibGamepadButtonEvent>();
    const registerAction = vi.fn();
    const open = vi.fn();
    await TestBed.configureTestingModule({
        imports: [ConnectionBannerComponent, TranslateModule.forRoot()],
        providers: [
            { provide: ApiAvailabilityService, useValue: { state: availability } },
            { provide: ConnectionHealthService, useValue: { state: health, statusUrl: '/status.html' } },
            { provide: SceneService, useValue: { currentScene: scene } },
            { provide: DialogService, useValue: { hasOpenDialogs: dialogsOpen, open } },
            { provide: PartyRejoinService, useValue: { notifying: rejoinNotifying } },
            { provide: TouchDeviceService, useValue: { isTouchDevice: touch, isPortraitTouch: portrait } },
            {
                provide: ServerNoticeService,
                useValue: { started: restartBegun, visible: serverNoticeVisible, bannerHeightPx: serverNoticeHeight },
            },
            { provide: InputDeviceService, useValue: { device, padGlyph: (button: number) => padGlyph(button, family()) } },
            {
                provide: LibGamepadService,
                useValue: { registerAction, unregisterAction: vi.fn(), buttonEvents: () => pad.asObservable() },
            },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(ConnectionBannerComponent);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const pressY = (type: 'down' | 'up' = 'up', from = LibGamepadInputDevice.GAMEPAD) => {
        const action = registerAction.mock.calls[0][0] as string;
        pad.next({ type, action, button: CONNECTION_STATUS_PAD_BUTTON, device: from, timestamp: 0 });
        fixture.detectChanges();
    };
    return {
        fixture,
        root,
        availability,
        health,
        scene,
        dialogsOpen,
        rejoinNotifying,
        device,
        family,
        pressY,
        open,
        registerAction,
        touch,
        portrait,
        restartBegun,
        serverNoticeVisible,
        serverNoticeHeight,
    };
}

describe('ConnectionBannerComponent', () => {
    it('maps the status explanation to Y', async () => {
        const { registerAction } = await setup();
        expect(registerAction).toHaveBeenCalledWith(expect.any(String), {
            gamepad: { buttons: [CONNECTION_STATUS_PAD_BUTTON] },
        });
    });

    it('opens the explanation in a game dialog on Y, never a tab (a pad press is no gesture to the popup blocker)', async () => {
        const { health, pressY, open, fixture } = await setup();
        const windowOpen = vi.spyOn(window, 'open');
        health.set('unreachable');
        fixture.detectChanges();
        pressY('down');
        expect(open).not.toHaveBeenCalled();
        pressY('up');
        expect(open).toHaveBeenCalledWith(ConnectionStatusDialogComponent);
        expect(windowOpen).not.toHaveBeenCalled();
        windowOpen.mockRestore();
    });

    it('shows the button on the link while a pad is in use, and only then', async () => {
        const { health, device, fixture, root } = await setup();
        health.set('slow');
        fixture.detectChanges();
        expect(root.querySelector('.lib-connection-health-hint')?.textContent).toBe('Ⓨ');
        device.set('keyboard');
        fixture.detectChanges();
        expect(root.querySelector('.lib-connection-health-hint')).toBeNull();
    });

    it('prints that button as the pad in hand does: △ on a PlayStation pad, Ⓧ on a Nintendo one', async () => {
        const { health, family, fixture, root } = await setup();
        health.set('slow');
        family.set('playstation');
        fixture.detectChanges();
        expect(root.querySelector('.lib-connection-health-hint')?.textContent).toBe('△');
        family.set('nintendo');
        fixture.detectChanges();
        expect(root.querySelector('.lib-connection-health-hint')?.textContent).toBe('Ⓧ');
    });

    it('leaves Y to the game in a dungeon, under a dialog, and to the rejoin banner in the square', async () => {
        const { health, scene, dialogsOpen, rejoinNotifying, pressY, open, fixture } = await setup();
        health.set('slow');
        fixture.detectChanges();

        scene.set({ scene: { key: Scenes.Dungeon } });
        pressY();
        expect(open).not.toHaveBeenCalled();

        scene.set({ scene: { key: Scenes.MainMenu } });
        dialogsOpen.set(true);
        pressY();
        expect(open).not.toHaveBeenCalled();
        dialogsOpen.set(false);

        scene.set({ scene: { key: Scenes.HubWorld } });
        rejoinNotifying.set(true);
        pressY();
        expect(open).not.toHaveBeenCalled();
        rejoinNotifying.set(false);
        pressY();
        expect(open).toHaveBeenCalledTimes(1);
    });

    it('does nothing on Y while there is nothing to explain, or from the keyboard', async () => {
        const { health, pressY, open, fixture } = await setup();
        pressY();
        expect(open).not.toHaveBeenCalled();
        health.set('slow');
        fixture.detectChanges();
        pressY('up', LibGamepadInputDevice.KEYBOARD);
        expect(open).not.toHaveBeenCalled();
    });

    describe('the styled notice (2026-11-23)', () => {
        it('draws the game notice, never the alert banner this page does not theme', async () => {
            const { health, fixture, root } = await setup();
            health.set('slow');
            fixture.detectChanges();
            // The alert banner reads the --ui-* palette that ngx-ui declares only
            // under html.look-retro, which this page never gets: it drew with no
            // background, black serif text and a 1px box.
            expect(root.querySelector('lib-alert-banner')).toBeNull();
            const notice = root.querySelector('lib-game-notice');
            expect(notice?.getAttribute('data-tone')).toBe('warn');
            expect(notice?.textContent).toContain('connection_health.slow_title');
            expect(notice?.querySelector('a.lib-connection-health-status')).not.toBeNull();
        });

        it('can be dismissed, by a named game button, until the state changes', async () => {
            const { health, fixture, root } = await setup();
            health.set('slow');
            fixture.detectChanges();
            const dismiss = root.querySelector<HTMLButtonElement>('.lib-game-notice__dismiss');
            expect(dismiss?.classList).toContain('lib-game-btn');
            expect(dismiss?.getAttribute('aria-label')).toBe('connection_health.dismiss');
            dismiss!.click();
            fixture.detectChanges();
            expect(root.querySelector('lib-game-notice')).toBeNull();
            health.set('unreachable');
            fixture.detectChanges();
            expect(root.querySelector('lib-game-notice')?.getAttribute('data-tone')).toBe('error');
        });

        it('leaves Y to the game once the notice is dismissed', async () => {
            const { health, fixture, root, pressY, open, device } = await setup();
            health.set('slow');
            fixture.detectChanges();
            root.querySelector<HTMLButtonElement>('.lib-game-notice__dismiss')!.click();
            fixture.detectChanges();
            pressY();
            expect(open).not.toHaveBeenCalled();
            expect(fixture.componentInstance.padReaches()).toBe(false);
            device.set('gamepad');
            fixture.detectChanges();
            expect(root.querySelector('.lib-connection-health-hint')).toBeNull();
        });

        it('wears the HUD panel family, in the game font, with the status accents', () => {
            // Whitespace-free: the AOT build splits a long value over lines and
            // double-quotes a font name; JIT keeps the source text.
            const host = rule(ownCss(), '[_nghost-%COMP%]').replace(/\s+/g, '').replace(/"/g, "'");
            expect(host).toContain('--lib-game-notice-bg:linear-gradient(175deg,var(--dhud-panel-top');
            expect(host).toContain('--lib-game-notice-border:1pxsolidvar(--dhud-frame-soft');
            expect(host).toContain('--lib-game-notice-color:var(--pmd-button-text');
            expect(host).toContain("--lib-game-notice-font-family:var(--font-family-base,'Pokemon-MD'");
            expect(host).toContain('--lib-game-notice-accent-warn:var(--pmd-warn)');
            expect(host).toContain('--lib-game-notice-accent-info:var(--pmd-info)');
        });

        it('magnifies one font size off --ui-magnification, with the phone text floor', () => {
            const host = rule(ownCss(), '[_nghost-%COMP%]');
            expect(host).toMatch(
                // The compiler drops a calc() nested in max(), which is still valid.
                /font-size:\s*max\(var\(--pmd-hud-text-floor, 12px\),\s*(?:calc\()?12px \* var\(--ui-magnification, 3\)\)?\);/,
            );
        });

        it('sits under the top HUD row on a pointer screen, at most 30em wide', () => {
            // Measured 2026-11-23 on the e2e build at 1920x1080 and 1280x720:
            // the 3D camera bar ends 2.95em down (it is em off the same
            // magnified size), the dungeon's floor pill 2.2em. 30em keeps the
            // notice between the dungeon's status panel and its map.
            const host = rule(ownCss(), '[_nghost-%COMP%]');
            expect(host).toMatch(
                /--lib-connection-health-banner-top:\s*calc\(max\(env\(safe-area-inset-top, 0px\), 3\.3em\) \+ var\(--pmd-server-notice-offset, 0px\)\);/,
            );
            expect(host).toMatch(/--lib-connection-health-banner-max-width:\s*30em;/);
        });

        it('takes the touch deck\'s free band on a touch screen: its top sideways, its bottom upright', async () => {
            const css = ownCss();
            const touchRule = rule(css, '.touch[_nghost-%COMP%]');
            for (const edge of ['top', 'left', 'right']) {
                expect(touchRule, edge).toContain(`var(--pmd-story-inset-${edge}`);
            }
            const portraitRule = rule(css, '.touch.portrait[_nghost-%COMP%]');
            expect(portraitRule).toMatch(/--lib-connection-health-banner-top:\s*auto;/);
            expect(portraitRule).toContain('var(--pmd-story-inset-bottom');

            const { fixture, touch, portrait } = await setup();
            const host = fixture.nativeElement as HTMLElement;
            expect(host.classList.contains('touch')).toBe(false);
            touch.set(true);
            fixture.detectChanges();
            expect(host.classList.contains('touch')).toBe(true);
            expect(host.classList.contains('portrait')).toBe(false);
            portrait.set(true);
            fixture.detectChanges();
            expect(host.classList.contains('portrait')).toBe(true);
        });
    });

    describe('beside the planned restart notice (2026-12-03)', () => {
        it('keeps every screen notice off it, by the box the lib positions', async () => {
            const { root } = await setup();
            expect(root.querySelector('lib-connection-health-banner')!.hasAttribute(SCREEN_NOTICE_AVOID_ATTR)).toBe(true);
        });

        it('yields the red can\'t-reach notice once the restart has begun, and only that one', async () => {
            const { health, availability, restartBegun, fixture, root, pressY, open } = await setup();
            health.set('unreachable');
            fixture.detectChanges();
            expect(root.querySelector('lib-game-notice')?.getAttribute('data-tone')).toBe('error');

            restartBegun.set(true);
            fixture.detectChanges();
            expect(root.querySelector('lib-game-notice')).toBeNull();
            // Nothing on screen, so Y has nothing to explain.
            pressY();
            expect(open).not.toHaveBeenCalled();

            // Slow and offline are not the restart's to explain.
            health.set('slow');
            fixture.detectChanges();
            expect(root.querySelector('lib-game-notice')?.getAttribute('data-tone')).toBe('warn');
            availability.set('offline');
            fixture.detectChanges();
            expect(root.querySelector('lib-game-notice')?.textContent).toContain('service_availability.offline_title');

            // Before the restart begins, the red one still shows.
            availability.set('available');
            health.set('unreachable');
            restartBegun.set(false);
            fixture.detectChanges();
            expect(root.querySelector('lib-game-notice')?.getAttribute('data-tone')).toBe('error');
        });

        it('stands clear of the restart notice by its height while it is on screen', async () => {
            const { fixture, serverNoticeVisible, serverNoticeHeight } = await setup();
            const host = fixture.nativeElement as HTMLElement;
            const offset = () => host.style.getPropertyValue('--pmd-server-notice-offset');
            expect(offset()).toBe('0px');
            serverNoticeHeight.set(48);
            fixture.detectChanges();
            expect(offset(), 'dismissed: no room kept').toBe('0px');
            serverNoticeVisible.set(true);
            fixture.detectChanges();
            expect(offset()).toBe('calc(48px + 0.4em)');

            const css = ownCss();
            expect(rule(css, '.touch[_nghost-%COMP%]')).toContain('var(--pmd-server-notice-offset, 0px)');
            expect(rule(css, '.touch.portrait[_nghost-%COMP%]')).toContain('var(--pmd-server-notice-offset, 0px)');
        });
    });
});
