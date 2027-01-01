import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGamepadButton, LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { makeElementsVisible } from '../../../../testing/fakes/offset-parent';
import { DialogService } from './dialog.service';

/**
 * `DialogService.claimInput()` — the pad's half of a panel opened from
 * INSIDE a dialog (`PmdRowMenuComponent`, the team register's row menu).
 *
 * The keyboard needs no seam: a key event carries a target, so a widget
 * that owns the arrows says so in the DOM (`data-pmd-arrow-owner`) and this
 * service's capture-phase listener stands down. A gamepad button carries
 * nothing — it arrives as a named action on an observable that every
 * subscriber sees — and the panel is not even inside the dialog's pane any
 * more (it is portaled into a CDK overlay of its own, which is what puts it
 * in the browser top layer above a dialog that is itself a popover). So
 * without a claim, B closes the DIALOG out from under an open menu and the
 * d-pad walks off into the dialog's own controls.
 *
 * The action names below are the service's own (`pmdDialog*`, namespaced
 * per doc 10's two input worlds); emitting them is the same thing
 * LibGamepadService's poll loop does when a button goes down.
 */

const PAD = {
    UP: 'pmdDialogUp',
    DOWN: 'pmdDialogDown',
    CONFIRM: 'pmdDialogConfirm',
    CANCEL: 'pmdDialogCancel',
} as const;

@Component({
    standalone: true,
    template: `<button type="button" class="in-dialog">in dialog</button>`,
})
class HostDialogComponent {}

describe('DialogService.claimInput — a panel that takes the pad', () => {
    const buttons = new Subject<{ action: string; type: 'down' | 'up' }>();
    let service: DialogService;
    /** Stands in for the portaled menu: outside the pane, focusable inside. */
    let panel: HTMLElement;
    let panelButton: HTMLButtonElement;

    function padDown(action: string): void {
        buttons.next({ action, type: 'down' });
    }

    beforeEach(() => {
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

        panel = document.createElement('div');
        panel.setAttribute('data-pmd-arrow-owner', '');
        panelButton = document.createElement('button');
        panelButton.type = 'button';
        panel.appendChild(panelButton);
        document.body.appendChild(panel);
    });

    afterEach(() => {
        service.closeAll();
        panel.remove();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        TestBed.resetTestingModule();
    });

    it('sends B to the claim instead of closing the dialog', () => {
        const ref = service.open(HostDialogComponent);
        const closed = vi.fn();
        ref.closed.subscribe(closed);
        const cancel = vi.fn();

        const release = service.claimInput({ element: panel, cancel });
        padDown(PAD.CANCEL);
        expect(cancel).toHaveBeenCalledTimes(1);
        expect(closed).not.toHaveBeenCalled();

        // …and the dialog gets B back the moment the panel lets go.
        release();
        padDown(PAD.CANCEL);
        expect(cancel).toHaveBeenCalledTimes(1);
        expect(closed).toHaveBeenCalledTimes(1);
    });

    it('a dialog opened OVER a claim takes B — a prompt raised over a full-view surface', () => {
        // A full-view surface (the pond) claims the pad for as long as it is up.
        // A CDK prompt they raise afterwards is on top of them on screen, and
        // the pad has to follow it there rather than keep walking the surface.
        const surfaceCancel = vi.fn();
        service.claimInput({ element: panel, cancel: surfaceCancel });
        const ref = service.open(HostDialogComponent);
        const closed = vi.fn();
        ref.closed.subscribe(closed);

        padDown(PAD.CANCEL);
        expect(closed).toHaveBeenCalledTimes(1);
        expect(surfaceCancel).not.toHaveBeenCalled();

        // Held on, it repeats, and is still the prompt's; the next B is the surface's.
        padDown(PAD.CANCEL);
        expect(surfaceCancel).not.toHaveBeenCalled();
        buttons.next({ action: PAD.CANCEL, type: 'up' });
        padDown(PAD.CANCEL);
        expect(surfaceCancel).toHaveBeenCalledTimes(1);
    });

    it('scopes A to the claimed panel, not to the pane behind it', () => {
        service.open(HostDialogComponent);
        const clicked = vi.fn();
        panelButton.addEventListener('click', clicked);
        service.claimInput({ element: panel, cancel: () => undefined });

        panelButton.focus();
        padDown(PAD.CONFIRM);
        expect(clicked).toHaveBeenCalledTimes(1);
    });

    it('forwards the d-pad into the claimed panel as a real keydown', () => {
        // One code path for pad and keyboard: the menu only ever implements
        // ArrowUp/ArrowDown, and the pad arrives as exactly those.
        service.open(HostDialogComponent);
        const keys: string[] = [];
        panel.addEventListener('keydown', event => keys.push(event.key));
        service.claimInput({ element: panel, cancel: () => undefined });

        panelButton.focus();
        padDown(PAD.DOWN);
        padDown(PAD.UP);
        expect(keys).toEqual(['ArrowDown', 'ArrowUp']);
    });

    it('an ARIA menu owns its arrows: the d-pad becomes its keydown, and a real arrow key reaches it untouched', () => {
        // ngx-ui's lib-menu (under the account menu) is `role="menu"` and
        // moves its own roving item; the pad's walk must not take it over.
        panel.removeAttribute('data-pmd-arrow-owner');
        panel.setAttribute('role', 'menu');
        panelButton.setAttribute('role', 'menuitem');
        service.open(HostDialogComponent);
        const keys: { key: string; prevented: boolean }[] = [];
        panel.addEventListener('keydown', event => keys.push({ key: event.key, prevented: event.defaultPrevented }));
        service.claimInput({ element: panel, cancel: () => undefined });

        panelButton.focus();
        padDown(PAD.DOWN);
        padDown(PAD.UP);
        panelButton.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
        expect(keys).toEqual([
            { key: 'ArrowDown', prevented: false },
            { key: 'ArrowUp', prevented: false },
            { key: 'ArrowDown', prevented: false },
        ]);
        expect(document.activeElement).toBe(panelButton);
    });

    it('drives a claim with NO dialog under it — the Stadium results panel', () => {
        // The other claimant in the app is opened from inside a dialog, which
        // is why both bridges used to stand down on "no dialog is open" and
        // nobody noticed. `RhythmOverlayComponent`'s results panel is inline
        // on the canvas overlay: there is no pane, so the claim is the only
        // thing saying a menu is up, and without this the d-pad walked
        // nothing and Ⓑ did nothing at all.
        // jsdom pins `offsetParent` to null, and the roving walk filters its
        // ring by it — left alone the panel reads as having no controls and
        // the walk below would pass vacuously. Restored at the end: a
        // prototype patch is worker-wide, and specs share workers.
        const descriptor = Object.getOwnPropertyDescriptor(
            HTMLElement.prototype,
            'offsetParent',
        );
        Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
            configurable: true,
            get(this: HTMLElement) {
                return this.parentElement;
            },
        });
        onTestFinished(() => {
            if (descriptor) {
                Object.defineProperty(HTMLElement.prototype, 'offsetParent', descriptor);
            } else {
                delete (HTMLElement.prototype as unknown as Record<string, unknown>)[
                    'offsetParent'
                ];
            }
        });

        const cancel = vi.fn();
        const clicked = vi.fn();
        panelButton.addEventListener('click', clicked);
        // The row menu's attribute would send the d-pad to the panel's own
        // keydown handler; this panel has none and wants the roving walk.
        panel.removeAttribute('data-pmd-arrow-owner');
        const second = document.createElement('button');
        second.type = 'button';
        panel.appendChild(second);

        const release = service.claimInput({ element: panel, cancel });

        panelButton.focus();
        padDown(PAD.DOWN);
        expect(document.activeElement).toBe(second);
        padDown(PAD.UP);
        expect(document.activeElement).toBe(panelButton);
        padDown(PAD.CONFIRM);
        expect(clicked).toHaveBeenCalledTimes(1);
        padDown(PAD.CANCEL);
        expect(cancel).toHaveBeenCalledTimes(1);

        // …and with the claim gone there is nothing to drive again.
        release();
        padDown(PAD.CANCEL);
        padDown(PAD.CONFIRM);
        expect(cancel).toHaveBeenCalledTimes(1);
        expect(clicked).toHaveBeenCalledTimes(1);
    });

    it('is a stack: the innermost claim answers B, and releasing restores the one under it', () => {
        service.open(HostDialogComponent);
        const outer = vi.fn();
        const inner = vi.fn();
        service.claimInput({ element: panel, cancel: outer });
        const releaseInner = service.claimInput({ element: panel, cancel: inner });

        padDown(PAD.CANCEL);
        expect(inner).toHaveBeenCalledTimes(1);
        expect(outer).not.toHaveBeenCalled();

        releaseInner();
        padDown(PAD.CANCEL);
        expect(outer).toHaveBeenCalledTimes(1);
    });

    it('walks a claim\'s second box after its first, wraps, and lets go of it when it is gone (`also`)', () => {
        // The Colosseum on a phone held upright: the top bar over the canvas,
        // the picker in a sheet the overlay's box does not contain.
        onTestFinished(makeElementsVisible());
        panel.removeAttribute('data-pmd-arrow-owner');
        const sheet = document.createElement('div');
        const inSheet = document.createElement('button');
        inSheet.type = 'button';
        sheet.appendChild(inSheet);
        document.body.appendChild(sheet);
        onTestFinished(() => sheet.remove());
        const clicked = vi.fn();
        inSheet.addEventListener('click', clicked);
        let also: HTMLElement | null = sheet;
        service.claimInput({ element: panel, also: () => also, cancel: () => undefined });

        panelButton.focus();
        padDown(PAD.DOWN);
        expect(document.activeElement).toBe(inSheet);
        expect(service.drivesInput(inSheet)).toBe(true);
        padDown(PAD.CONFIRM);
        expect(clicked).toHaveBeenCalledTimes(1);
        // The arrow keys are the same walk, and it wraps round both boxes.
        inSheet.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
        expect(document.activeElement).toBe(panelButton);
        padDown(PAD.UP);
        expect(document.activeElement).toBe(inSheet);

        also = null;
        expect(service.drivesInput(inSheet)).toBe(false);
        padDown(PAD.CONFIRM);
        expect(clicked).toHaveBeenCalledTimes(1);
    });
});

describe('DialogService.ignoreHeldCancel — one B, one step back', () => {
    afterEach(() => {
        vi.useRealTimers();
        TestBed.resetTestingModule();
    });

    it('a B held past the step it took goes no further until it is let go', async () => {
        vi.useFakeTimers();
        // The real pad service: its repeat of a held button is the subject.
        TestBed.configureTestingModule({
            providers: [{ provide: LibSoundFxService, useValue: { play: () => undefined } }],
        });
        const service = TestBed.inject(DialogService);
        const pad = TestBed.inject(LibGamepadService);
        const element = document.createElement('div');
        const leaveView = vi.fn();
        service.claimInput({ element, cancel: leaveView });
        const release = service.claimInput({
            element,
            cancel: () => {
                release();
                service.ignoreHeldCancel();
            },
        });

        pad.setVirtualButton(LibGamepadButton.B, true);
        await vi.advanceTimersByTimeAsync(5_000);
        expect(leaveView).not.toHaveBeenCalled();
        pad.setVirtualButton(LibGamepadButton.B, false);
        pad.setVirtualButton(LibGamepadButton.B, true);
        expect(leaveView).toHaveBeenCalledOnce();
        pad.setVirtualButton(LibGamepadButton.B, false);
    });
});

describe('DialogService.ignoreHeldConfirm — one press, one step in', () => {
    let service: DialogService;
    let pad: LibGamepadService;

    beforeEach(() => {
        vi.useFakeTimers();
        // The real pad service: its repeat of a held button is the subject.
        TestBed.configureTestingModule({
            providers: [{ provide: LibSoundFxService, useValue: { play: () => undefined } }],
        });
        service = TestBed.inject(DialogService);
        pad = TestBed.inject(LibGamepadService);
    });

    afterEach(() => {
        vi.useRealTimers();
        service.closeAll();
        TestBed.resetTestingModule();
    });

    /** A claimed panel of two buttons; a press on the first puts focus on the second. */
    function panel() {
        const element = document.createElement('div');
        const item = element.appendChild(document.createElement('button'));
        const move = element.appendChild(document.createElement('button'));
        document.body.append(element);
        onTestFinished(() => element.remove());
        const moved = vi.fn();
        item.addEventListener('click', () => {
            move.focus();
            service.ignoreHeldConfirm();
        });
        move.addEventListener('click', moved);
        onTestFinished(service.claimInput({ element, cancel: () => undefined }));
        item.focus();
        return { item, move, moved };
    }

    it('an A held past the press that moved focus presses nothing until it is let go', async () => {
        const { moved } = panel();
        pad.setVirtualButton(LibGamepadButton.A, true);
        await vi.advanceTimersByTimeAsync(5_000);
        expect(moved).not.toHaveBeenCalled();

        pad.setVirtualButton(LibGamepadButton.A, false);
        pad.setVirtualButton(LibGamepadButton.A, true);
        expect(moved).toHaveBeenCalledTimes(1);
        // A fresh press repeats as it always did.
        await vi.advanceTimersByTimeAsync(600);
        expect(moved).toHaveBeenCalledTimes(3);
        pad.setVirtualButton(LibGamepadButton.A, false);
    });

    for (const key of ['Enter', ' ']) {
        it(`the repeats of a held ${key === ' ' ? 'Space' : key} are dropped until it is pressed again`, () => {
            const { item, move } = panel();
            const reached = vi.fn();
            move.addEventListener('keydown', reached);
            const down = (target: HTMLElement, repeat: boolean) => {
                const event = new KeyboardEvent('keydown', { key, repeat, bubbles: true, cancelable: true });
                target.dispatchEvent(event);
                return event;
            };
            down(item, false);
            item.click();
            expect(down(move, true).defaultPrevented).toBe(true);
            expect(reached).not.toHaveBeenCalled();
            expect(down(move, false).defaultPrevented).toBe(false);
            expect(down(move, true).defaultPrevented).toBe(false);
            expect(reached).toHaveBeenCalledTimes(2);
        });
    }

    it('a question asked afterwards takes the player’s first A', async () => {
        const { moved } = panel();
        pad.setVirtualButton(LibGamepadButton.A, true);
        await vi.advanceTimersByTimeAsync(300);
        pad.setVirtualButton(LibGamepadButton.A, false);

        const answer = service.confirm({ title: 'Sure?', body: '', confirmLabel: 'Yes', cancelLabel: 'No' });
        TestBed.tick();
        await vi.advanceTimersByTimeAsync(1_000);
        const yes = [...document.querySelectorAll<HTMLButtonElement>('cdk-dialog-container button')].find(
            button => button.textContent!.trim() === 'Yes',
        )!;
        yes.focus();
        pad.setVirtualButton(LibGamepadButton.A, true);
        pad.setVirtualButton(LibGamepadButton.A, false);
        await expect(answer).resolves.toBe(true);
        expect(moved).not.toHaveBeenCalled();
    });
});
