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
import { CONNECTION_STATUS_PAD_BUTTON } from '../../../../shared/config/connection.config';
import { Scenes } from '../../../../shared/enums/scenes';
import { ConnectionStatusDialogComponent } from '../../../../shared/components/dialog/connection-status-dialog/connection-status-dialog.component';
import { ConnectionBannerComponent } from './connection-banner.component';

/**
 * The game's half of the connection banner (2026-10-28): which pad press
 * opens the explanation, and where. The banner's own states are ngx-ui's
 * `connection-health.service.spec.ts`.
 */

async function setup() {
    const availability = signal<ApiAvailabilityState>('available');
    const health = signal<ConnectionHealthState>('ok');
    const scene = signal<{ scene: { key: string } } | undefined>({ scene: { key: Scenes.MainMenu } });
    const dialogsOpen = signal(false);
    const rejoinNotifying = signal(false);
    const device = signal<InputDevice>('gamepad');
    const family = signal<PadFamily>('xbox');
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
    return { fixture, root, availability, health, scene, dialogsOpen, rejoinNotifying, device, family, pressY, open, registerAction };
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
});
