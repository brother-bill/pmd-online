import { TestBed } from '@angular/core/testing';
import { LibGamepadButton, LibGamepadInputDevice, LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DialogService } from './dialog.service';

/**
 * A claim that reads its own input (`DialogInputClaim.selfDriven`, ticket
 * #1583 step 3): the home editor docked in the 3D view moves its cursor on
 * the d-pad, places on A and goes back to 2D on B. With the bridges live
 * too, one press walked focus AND moved the cursor. These pin that the
 * bridges stand down for such a claim, and only for it.
 *
 * The action names are the service's own (`pmdDialog*`); emitting them is
 * what `LibGamepadService`'s poll does for a real pad.
 */
const PAD = { DOWN: 'pmdDialogDown', CONFIRM: 'pmdDialogConfirm', CANCEL: 'pmdDialogCancel' } as const;

/** jsdom has no layout, so `offsetParent` is null and the walk sees nothing; give every element one. */
function makeElementsVisible(): () => void {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent');
    Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
        configurable: true,
        get(this: HTMLElement) {
            return this.parentElement;
        },
    });
    return () => {
        if (descriptor) Object.defineProperty(HTMLElement.prototype, 'offsetParent', descriptor);
        else delete (HTMLElement.prototype as unknown as Record<string, unknown>)['offsetParent'];
    };
}

describe('DialogService — a self-driven claim', () => {
    let buttons: Subject<{ action: string; type: 'down' | 'up' }>;
    let service: DialogService;
    let surface: HTMLElement;
    let first: HTMLButtonElement;
    let second: HTMLButtonElement;
    let restoreVisibility: () => void;

    beforeEach(() => {
        restoreVisibility = makeElementsVisible();
        buttons = new Subject();
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: LibGamepadService,
                    useValue: {
                        registerAction: () => undefined,
                        unregisterAction: () => undefined,
                        buttonEvents: () => buttons.asObservable(),
                    },
                },
                { provide: LibSoundFxService, useValue: { play: () => undefined } },
            ],
        });
        service = TestBed.inject(DialogService);
        surface = document.createElement('div');
        surface.innerHTML = '<button type="button" class="one">one</button><button type="button" class="two">two</button>';
        document.body.appendChild(surface);
        first = surface.querySelector('.one')!;
        second = surface.querySelector('.two')!;
    });

    afterEach(() => {
        surface.remove();
        restoreVisibility();
    });

    function claim(selfDriven: boolean) {
        const cancel = vi.fn();
        const release = service.claimInput({ element: surface, cancel, selfDriven });
        return { cancel, release };
    }

    function arrowDown(): KeyboardEvent {
        const event = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
        document.activeElement!.dispatchEvent(event);
        return event;
    }

    it('walks focus, clicks and cancels for an ordinary claim', () => {
        const { cancel } = claim(false);
        first.focus();
        expect(arrowDown().defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(second);
        const click = vi.fn();
        second.addEventListener('click', click);
        buttons.next({ action: PAD.CONFIRM, type: 'down' });
        expect(click).toHaveBeenCalledOnce();
        buttons.next({ action: PAD.CANCEL, type: 'down' });
        expect(cancel).toHaveBeenCalledOnce();
    });

    it('leaves arrows, the d-pad, A and B to a surface that reads them itself', () => {
        const { cancel } = claim(true);
        first.focus();
        const event = arrowDown();
        expect(event.defaultPrevented).toBe(false);
        expect(document.activeElement).toBe(first);
        buttons.next({ action: PAD.DOWN, type: 'down' });
        expect(document.activeElement).toBe(first);
        const click = vi.fn();
        first.addEventListener('click', click);
        buttons.next({ action: PAD.CONFIRM, type: 'down' });
        expect(click).not.toHaveBeenCalled();
        buttons.next({ action: PAD.CANCEL, type: 'down' });
        expect(cancel).not.toHaveBeenCalled();
    });

    it('still scopes drivesInput to the surface', () => {
        claim(true);
        expect(service.drivesInput(first)).toBe(true);
        expect(service.drivesInput(document.body)).toBe(false);
    });

    it('gives the bridges back once an ordinary claim is on top of it', () => {
        claim(true);
        const panel = document.createElement('div');
        panel.innerHTML = '<button type="button" class="a">a</button><button type="button" class="b">b</button>';
        surface.appendChild(panel);
        const cancel = vi.fn();
        service.claimInput({ element: panel, cancel });
        panel.querySelector<HTMLButtonElement>('.a')!.focus();
        expect(arrowDown().defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(panel.querySelector('.b'));
        buttons.next({ action: PAD.CANCEL, type: 'down' });
        expect(cancel).toHaveBeenCalledOnce();
    });

    const padEvent = (action: string, button: number) =>
        ({ action, type: 'down' as const, button, device: LibGamepadInputDevice.GAMEPAD, timestamp: 0 });

    /**
     * `handledPadPress`: the dialog layer subscribes to the pad first and
     * CDK closes synchronously, so the B that closes a dialog reaches an
     * overlay under it with nothing open any more. The overlay asks this to
     * tell "B closed the dialog" from "B, for me" (the home editor's
     * Controls, owner 2026-10-07).
     */
    it('names the pad press it acted on, by its button: each action on the button gets an event of its own', async () => {
        const { cancel } = claim(false);
        buttons.next(padEvent(PAD.CANCEL, LibGamepadButton.B));
        expect(cancel).toHaveBeenCalledOnce();
        expect(service.handledPadPress(padEvent('overlayBack', LibGamepadButton.B))).toBe(true);
        expect(service.handledPadPress(padEvent('overlayConfirm', LibGamepadButton.A))).toBe(false);
        // The next press of the same button is nobody's yet.
        await Promise.resolve();
        expect(service.handledPadPress(padEvent('overlayBack', LibGamepadButton.B))).toBe(false);
    });

    it('does not claim a press it stood down for (a self-driven surface, or nothing up)', () => {
        const { release } = claim(true);
        const forSurface = padEvent(PAD.CANCEL, LibGamepadButton.B);
        buttons.next(forSurface);
        expect(service.handledPadPress(forSurface)).toBe(false);
        release();
        const forNobody = padEvent(PAD.CANCEL, LibGamepadButton.B);
        buttons.next(forNobody);
        expect(service.handledPadPress(forNobody)).toBe(false);
    });
});
