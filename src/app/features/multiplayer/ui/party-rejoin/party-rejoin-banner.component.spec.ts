import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import {
    LibGamepadInputDevice,
    LibGamepadService,
    type LibGamepadButtonEvent,
} from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { enTranslation } from '../../../../../testing/fakes/translation';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { InputDeviceService, padGlyph, type InputDevice, type PadFamily } from '../../../../core/services/input/input-device.service';
import { PartyRejoinService, type RejoinStatus } from '../../services/party-rejoin.service';
import { PartySessionService } from '../../services/party-session.service';
import type { PresenceLocation } from '../../../../shared/config/scene-registry';
import { PartyRejoinBannerComponent, REJOIN_PAD_BUTTONS } from './party-rejoin-banner.component';

/**
 * The rejoin banner's controls (doc 52 §3.2): Cancel while a window is open,
 * Try again beside Dismiss once one found nobody, and the same two answers
 * on a pad. The rejoin itself is `party-rejoin.service.spec.ts`; this pins
 * what reaches the screen and what a press, a tap or a button does.
 */

class FakeRejoin {
    readonly status = signal<RejoinStatus>('empty');
    readonly code = signal<string | null>('QK7PW3');
    readonly dismissed = signal(false);
    readonly windowMs = 45_000;
    readonly lostLink = signal(false);
    readonly staysInRoom = signal(false);
    readonly notifying = computed(() => this.status() !== 'idle' && !this.dismissed());
    readonly canTryAgain = computed(() => this.status() === 'empty' || this.status() === 'offline');
    readonly unreachable = signal(false);
    readonly rejoinUnreachable = signal(false);
    reopenUnreachable = vi.fn(async () => this.unreachable.set(false));
    dismissUnreachable = vi.fn(() => this.unreachable.set(false));
    tryAgain = vi.fn(() => this.status.set('rejoining'));
    dismiss = vi.fn(() => this.dismissed.set(true));
    cancel = vi.fn(() => this.status.set('idle'));
}

async function setup(status: RejoinStatus = 'empty') {
    const rejoin = new FakeRejoin();
    rejoin.status.set(status);
    const pad = new Subject<LibGamepadButtonEvent>();
    const dialogsOpen = signal(false);
    const device = signal<InputDevice>('keyboard');
    const family = signal<PadFamily>('xbox');
    let location: PresenceLocation = 'hub';
    const registerAction = vi.fn();
    const unregisterAction = vi.fn();
    await TestBed.configureTestingModule({
        imports: [PartyRejoinBannerComponent],
        providers: [
            { provide: PartyRejoinService, useValue: rejoin },
            {
                provide: PartySessionService,
                useValue: { maxPlayers: 8, shareCode: () => 'QK7PW3', localWhereabouts: () => ({ location, floor: 0 }) },
            },
            { provide: TranslationService, useValue: enTranslation() },
            { provide: DialogService, useValue: { hasOpenDialogs: dialogsOpen } },
            { provide: InputDeviceService, useValue: { device, padGlyph: (button: number) => padGlyph(button, family()) } },
            {
                provide: LibGamepadService,
                useValue: { registerAction, unregisterAction, buttonEvents: () => pad.asObservable() },
            },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(PartyRejoinBannerComponent);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const buttons = () =>
        [...root.querySelectorAll<HTMLButtonElement>('button')].map(b => ({
            el: b,
            label: b.textContent?.replace(/\s+/g, ' ').trim(),
        }));
    const button = (label: string) => buttons().find(b => b.label?.endsWith(label))!.el;
    const press = (buttonIndex: number, device = LibGamepadInputDevice.GAMEPAD) => {
        const action = registerAction.mock.calls.find(
            ([, mapping]) => (mapping as { gamepad: { buttons: number[] } }).gamepad.buttons[0] === buttonIndex,
        )![0] as string;
        pad.next({ type: 'down', action, button: buttonIndex, device, timestamp: 0 });
        fixture.detectChanges();
    };
    return {
        fixture,
        root,
        rejoin,
        buttons,
        button,
        press,
        dialogsOpen,
        device,
        family,
        unregisterAction,
        goTo: (next: PresenceLocation) => (location = next),
    };
}

describe('PartyRejoinBannerComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('offers Cancel, and nothing else, while a window is open', async () => {
        const { buttons, button, rejoin, root } = await setup('rejoining');
        expect(buttons().map(b => b.label)).toEqual(['Cancel']);
        expect(root.textContent).toContain('waiting up to 45 seconds');
        button('Cancel').click();
        expect(rejoin.cancel).toHaveBeenCalledOnce();
    });

    it('offers Try again beside Dismiss when the window found nobody', async () => {
        const { buttons, button, rejoin, root, fixture } = await setup('empty');
        expect(buttons().map(b => b.label)).toEqual(['Try again', 'Dismiss']);
        expect(root.textContent).toContain('No teammate in party QK7PW3 answered within 45 seconds');
        // Real buttons: a tap and Enter/Space arrive as a click.
        button('Try again').click();
        expect(rejoin.tryAgain).toHaveBeenCalledOnce();
        fixture.detectChanges();
        expect(buttons().map(b => b.label)).toEqual(['Cancel']);
    });

    it('tells only a player whose own page slept that the teammate has to press Try again', async () => {
        const { rejoin, root, buttons, fixture } = await setup('empty');
        const ask = 'so you are playing solo. They can still find you: ask them to press Try again.';
        expect(root.textContent).not.toContain('They can still find you');
        rejoin.staysInRoom.set(true);
        fixture.detectChanges();
        expect(root.textContent).toContain(ask);
        expect(buttons().map(b => b.label)).toEqual(['Try again', 'Dismiss']);
    });

    it('offers Try again when the network was down too', async () => {
        const { buttons } = await setup('offline');
        expect(buttons().map(b => b.label)).toEqual(['Try again', 'Dismiss']);
    });

    describe('the party service cannot be reached (doc 49 §6 item 5)', () => {
        async function unreachable(status: RejoinStatus = 'idle') {
            const ui = await setup(status);
            ui.rejoin.unreachable.set(true);
            ui.fixture.detectChanges();
            return ui;
        }

        it('says so with no rejoin at all, in real buttons: Try again and Dismiss', async () => {
            const { root, buttons, button, rejoin, fixture } = await unreachable();
            const banner = root.querySelector('.banner')!;
            expect(banner.getAttribute('role')).toBe('status');
            expect(banner.textContent).toContain("Can't reach the party service right now, so party QK7PW3 can't find other players yet.");
            expect(buttons().map(b => b.label)).toEqual(['Try again', 'Dismiss']);
            button('Try again').click();
            expect(rejoin.reopenUnreachable).toHaveBeenCalledOnce();
            expect(rejoin.tryAgain).not.toHaveBeenCalled();
            fixture.detectChanges();
            expect(root.querySelector('.banner')).toBeNull();
        });

        it('Dismiss puts it away, and answers in place of an older rejoin report', async () => {
            const { root, button, rejoin } = await unreachable('empty');
            expect(root.querySelectorAll('.banner')).toHaveLength(1);
            button('Dismiss').click();
            expect(rejoin.dismissUnreachable).toHaveBeenCalledOnce();
            expect(rejoin.dismiss).not.toHaveBeenCalled();
        });

        it('answers a pad: Y tries again, X dismisses, and only in the square', async () => {
            const y = await unreachable();
            y.goTo('dungeon');
            y.press(REJOIN_PAD_BUTTONS.retry);
            expect(y.rejoin.reopenUnreachable).not.toHaveBeenCalled();
            y.goTo('hub');
            y.press(REJOIN_PAD_BUTTONS.retry);
            expect(y.rejoin.reopenUnreachable).toHaveBeenCalledOnce();
            TestBed.resetTestingModule();
            const x = await unreachable();
            x.press(REJOIN_PAD_BUTTONS.close);
            expect(x.rejoin.dismissUnreachable).toHaveBeenCalledOnce();
        });

        it('waits while a dialog is up: Play Together says it there', async () => {
            const { root, dialogsOpen, fixture } = await unreachable();
            dialogsOpen.set(true);
            fixture.detectChanges();
            expect(root.querySelector('.banner')).toBeNull();
            dialogsOpen.set(false);
            fixture.detectChanges();
            expect(root.querySelector('.banner')).not.toBeNull();
        });

        it('a rejoin still trying says it in its own line, with Cancel', async () => {
            const { root, rejoin, buttons, fixture } = await setup('rejoining');
            rejoin.rejoinUnreachable.set(true);
            fixture.detectChanges();
            expect(root.textContent).toContain("Can't reach the party service right now. Still trying to rejoin party QK7PW3");
            expect(buttons().map(b => b.label)).toEqual(['Cancel']);
        });
    });

    it('offers only Dismiss on a report with nothing to retry', async () => {
        for (const status of ['rejoined', 'full'] as const) {
            const { buttons } = await setup(status);
            expect(buttons().map(b => b.label)).toEqual(['Dismiss']);
            TestBed.resetTestingModule();
        }
    });

    it('Dismiss hands the decision to the service, which forgets', async () => {
        const { button, rejoin, root, fixture } = await setup('empty');
        button('Dismiss').click();
        fixture.detectChanges();
        expect(rejoin.dismiss).toHaveBeenCalledOnce();
        expect(root.querySelector('.banner')).toBeNull();
    });

    it('answers a pad: Y tries again, X dismisses', async () => {
        const { press, rejoin } = await setup('empty');
        press(REJOIN_PAD_BUTTONS.retry);
        expect(rejoin.tryAgain).toHaveBeenCalledOnce();
        // Y means nothing while the new window is open; X is its Cancel.
        press(REJOIN_PAD_BUTTONS.retry);
        expect(rejoin.tryAgain).toHaveBeenCalledOnce();
        press(REJOIN_PAD_BUTTONS.close);
        expect(rejoin.cancel).toHaveBeenCalledOnce();
    });

    it('X is Dismiss on a settled report', async () => {
        const { press, rejoin } = await setup('empty');
        press(REJOIN_PAD_BUTTONS.close);
        expect(rejoin.dismiss).toHaveBeenCalledOnce();
    });

    it('never takes the pad from a dialog, from outside the square, or once dismissed', async () => {
        const { press, rejoin, dialogsOpen, goTo } = await setup('empty');
        dialogsOpen.set(true);
        press(REJOIN_PAD_BUTTONS.retry);
        dialogsOpen.set(false);
        goTo('dungeon');
        press(REJOIN_PAD_BUTTONS.retry);
        press(REJOIN_PAD_BUTTONS.close);
        expect(rejoin.tryAgain).not.toHaveBeenCalled();
        expect(rejoin.dismiss).not.toHaveBeenCalled();

        goTo('hub');
        rejoin.dismissed.set(true);
        press(REJOIN_PAD_BUTTONS.retry);
        expect(rejoin.tryAgain).not.toHaveBeenCalled();
    });

    it('ignores the keyboard echo of a pad action', async () => {
        const { press, rejoin } = await setup('empty');
        press(REJOIN_PAD_BUTTONS.retry, LibGamepadInputDevice.KEYBOARD);
        expect(rejoin.tryAgain).not.toHaveBeenCalled();
    });

    it('shows the pad buttons on the controls only while a pad is in use', async () => {
        const { root, device, fixture } = await setup('empty');
        expect(root.querySelectorAll('.glyph').length).toBe(0);
        device.set('gamepad');
        fixture.detectChanges();
        const glyphs = [...root.querySelectorAll('.glyph')];
        expect(glyphs.map(g => g.textContent)).toEqual(['Ⓨ', 'Ⓧ']);
        // Decoration: the accessible names stay "Try again" and "Dismiss".
        expect(glyphs.every(g => g.getAttribute('aria-hidden') === 'true')).toBe(true);
    });

    it('prints the buttons of the pad in hand, and follows a switch of pads', async () => {
        const { root, device, family, fixture } = await setup('empty');
        device.set('gamepad');
        family.set('playstation');
        fixture.detectChanges();
        const glyphs = () => [...root.querySelectorAll('.glyph')].map(g => g.textContent);
        expect(glyphs()).toEqual(['△', '□']);
        family.set('nintendo');
        fixture.detectChanges();
        expect(glyphs()).toEqual(['Ⓧ', 'Ⓨ']);
    });

    it('lets go of its pad actions when it goes', async () => {
        const { fixture, unregisterAction } = await setup('empty');
        fixture.destroy();
        expect(unregisterAction).toHaveBeenCalledTimes(2);
    });
});
