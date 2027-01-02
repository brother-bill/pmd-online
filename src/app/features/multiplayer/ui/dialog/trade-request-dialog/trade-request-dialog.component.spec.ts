import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Subject } from 'rxjs';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { TradeRequestDialogComponent } from './trade-request-dialog.component';

/**
 * The trade request prompt (doc 54 §6.2): the asker by name, Look and No
 * thanks as two native buttons whose press is the typed answer, focus
 * starting on No thanks, and a decline of its own after `askTimeoutMs`.
 * Opening it as an `alertdialog` prompt, and what each answer does, is
 * `trade-prompt.service.spec.ts`.
 */

async function setup() {
    const close = vi.fn();
    await TestBed.configureTestingModule({
        imports: [TradeRequestDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: { name: 'Teddi' } },
            { provide: DialogRef, useValue: { close } },
            {
                provide: TranslationService,
                useValue: {
                    instant: (key: string, params?: Record<string, unknown>) =>
                        params ? `${key} ${JSON.stringify(params)}` : key,
                },
            },
            { provide: DialogService, useValue: { walkFocus: vi.fn(), drivesInput: () => false } },
            { provide: LibSoundFxService, useValue: { play: vi.fn() } },
            {
                provide: LibGamepadService,
                useValue: { registerAction: vi.fn(), unregisterAction: vi.fn(), buttonEvents: () => new Subject() },
            },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(TradeRequestDialogComponent);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    return { fixture, root, close };
}

describe('TradeRequestDialogComponent', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    it('names the asker and answers with the button pressed', async () => {
        const { root, close } = await setup();
        expect(root.querySelector('h2')?.textContent).toContain('story.trade.request.title');
        expect(root.textContent).toContain('story.trade.request.body {"name":"Teddi"}');
        root.querySelector<HTMLButtonElement>('button.look')!.click();
        expect(close).toHaveBeenLastCalledWith('look');
        root.querySelector<HTMLButtonElement>('button.decline')!.click();
        expect(close).toHaveBeenLastCalledWith('decline');
    });

    it('starts focus on No thanks, so an unread press opens nothing', async () => {
        const { root } = await setup();
        const decline = root.querySelector('button.decline')!;
        expect(decline.hasAttribute('cdkFocusInitial')).toBe(true);
        expect(decline.textContent?.trim()).toBe('story.trade.request.decline');
        expect(root.querySelector('button.look')?.hasAttribute('cdkFocusInitial')).toBe(false);
        for (const button of root.querySelectorAll('button')) expect(button.getAttribute('type')).toBe('button');
    });

    it('restates who is asking and what Look leads to before the buttons', async () => {
        const { root } = await setup();
        const lines = [...root.querySelectorAll('p.body, p.hint')].map(p => p.textContent?.trim());
        expect(lines).toEqual([
            'story.trade.request.body {"name":"Teddi"}',
            'story.trade.request.next {"name":"Teddi"}',
            `story.trade.request.timeout {"seconds":${BALANCE.trade.askTimeoutMs / 1000}}`,
        ]);
        // Read before the answers: the body comes first in the DOM.
        const next = root.querySelector('p.next')!;
        const look = root.querySelector('button.look')!;
        expect(next.compareDocumentPosition(look) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(look.hasAttribute('libgamebtn')).toBe(true);
    });

    it('says up front that it closes by itself, and when', async () => {
        const { root } = await setup();
        expect(root.textContent).toContain(
            `story.trade.request.timeout {"seconds":${BALANCE.trade.askTimeoutMs / 1000}}`,
        );
    });

    it('declines by itself after askTimeoutMs, and not a moment before', async () => {
        vi.useFakeTimers();
        const { close } = await setup();
        vi.advanceTimersByTime(BALANCE.trade.askTimeoutMs - 1);
        expect(close).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(close).toHaveBeenCalledExactlyOnceWith('decline');
    });

    it('stops its clock once closed', async () => {
        vi.useFakeTimers();
        const { fixture, close } = await setup();
        fixture.destroy();
        vi.advanceTimersByTime(BALANCE.trade.askTimeoutMs * 2);
        expect(close).not.toHaveBeenCalled();
    });
});
