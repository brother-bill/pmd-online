import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
});
