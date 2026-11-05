import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGamepadService, LibInfoTipComponent, LibSoundFxService } from '@singularity/ngx-ui';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DialogService } from './dialog.service';

/**
 * B on an open `lib-info-tip` (the deeds' "i", owner 2026-11-04) closes the
 * BUBBLE and leaves the dialog up, the way Escape does on a keyboard. Before,
 * B went straight to `close()` and a pad player lost the bank to dismiss a
 * tooltip. A second B, with the bubble gone, closes the dialog as always.
 */

const CANCEL = 'pmdDialogCancel';

@Component({
    standalone: true,
    imports: [LibInfoTipComponent],
    template: `<lib-info-tip label="About the Cabin deed"><p>A cabin.</p></lib-info-tip>`,
})
class TipDialogComponent {}

describe('DialogService — B on an open info tip', () => {
    const buttons = new Subject<{ action: string; type: 'down' | 'up' }>();
    let service: DialogService;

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
    });

    afterEach(() => {
        service.closeAll();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        TestBed.resetTestingModule();
    });

    it('closes the bubble first, then the dialog', async () => {
        const ref = service.open(TipDialogComponent);
        const closed = vi.fn();
        ref.closed.subscribe(closed);
        await Promise.resolve();
        TestBed.tick();

        const trigger = document.querySelector<HTMLButtonElement>('.lib-info-tip__trigger');
        expect(trigger).not.toBeNull();
        // The pad's cursor lands on the "i", then A clicks it.
        trigger?.focus();
        trigger?.click();
        TestBed.tick();
        expect(trigger?.getAttribute('aria-expanded')).toBe('true');

        buttons.next({ action: CANCEL, type: 'down' });
        TestBed.tick();
        expect(trigger?.getAttribute('aria-expanded')).toBe('false');
        expect(document.querySelector('.lib-info-tip-overlay')).toBeNull();
        expect(closed).not.toHaveBeenCalled();

        buttons.next({ action: CANCEL, type: 'down' });
        expect(closed).toHaveBeenCalledTimes(1);
    });
});
