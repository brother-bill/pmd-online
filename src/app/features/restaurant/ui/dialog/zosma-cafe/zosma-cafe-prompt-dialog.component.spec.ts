import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Subject } from 'rxjs';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { enText } from '../../../../../../testing/en-pack';
import { ZosmaCafePromptDialogComponent, type ZosmaCafePromptData } from './zosma-cafe-prompt-dialog.component';

/**
 * The café's two timed questions (doc 75 §2.2): the seconds left in words,
 * a live region that speaks at the start and at 10 and 5 seconds (the offer
 * assertively, the idle question politely), and native buttons whose press
 * is the answer. Opening and closing them is `zosma-cafe-prompts.service.spec.ts`.
 */

const trans = {
    instant: (key: string, params?: Record<string, unknown>) =>
        enText(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(params?.[name] ?? `{{${name}}}`)),
};

let clock = 0;

async function setup(data: Omit<ZosmaCafePromptData, 'now'>) {
    const close = vi.fn();
    await TestBed.configureTestingModule({
        imports: [ZosmaCafePromptDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: { ...data, now: () => clock } },
            { provide: DialogRef, useValue: { close } },
            { provide: TranslationService, useValue: trans },
            { provide: DialogService, useValue: { walkFocus: vi.fn(), drivesInput: () => false } },
            { provide: LibSoundFxService, useValue: { play: vi.fn() } },
            {
                provide: LibGamepadService,
                useValue: { registerAction: vi.fn(), unregisterAction: vi.fn(), buttonEvents: () => new Subject() },
            },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(ZosmaCafePromptDialogComponent);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const live = () => root.querySelector<HTMLElement>('[aria-live]')!;
    const tick = async (ms: number) => {
        clock += ms;
        await vi.advanceTimersByTimeAsync(ms);
        fixture.detectChanges();
    };
    return { root, close, live, tick };
}

describe('ZosmaCafePromptDialogComponent', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        clock = 1_000_000;
    });
    afterEach(() => {
        vi.useRealTimers();
        TestBed.resetTestingModule();
    });

    it('offers the café with its countdown in words, spoken assertively at the start, 10 and 5 seconds', async () => {
        const { root, live, tick } = await setup({ kind: 'offer', until: clock + 15_000 });
        expect(root.querySelector('h2')?.textContent).toContain('Run the café?');
        expect(root.querySelector('.time')?.textContent).toContain('15 seconds to accept.');
        expect(live().getAttribute('aria-live')).toBe('assertive');
        // Not in the render that made the region: a beat later.
        expect(live().textContent?.trim()).toBe('');
        await tick(250);
        expect(live().textContent?.trim()).toBe('15 seconds to accept.');
        const heard: string[] = [];
        for (let i = 0; i < 60; i++) {
            await tick(250);
            const text = live().textContent?.trim() ?? '';
            if (heard.at(-1) !== text) heard.push(text);
        }
        expect(heard).toEqual(['15 seconds to accept.', '10 seconds to accept.', '5 seconds to accept.']);
        expect(root.querySelector('.time')?.textContent).toContain('0 seconds to accept.');
    });

    it('answers with the button pressed, focus starting on Accept', async () => {
        const { root, close } = await setup({ kind: 'offer', until: clock + 15_000 });
        const accept = root.querySelector<HTMLButtonElement>('button.accept')!;
        expect(accept.hasAttribute('cdkFocusInitial')).toBe(true);
        expect(accept.textContent?.trim()).toBe('Accept');
        accept.click();
        expect(close).toHaveBeenLastCalledWith('accept');
        root.querySelector<HTMLButtonElement>('button.decline')!.click();
        expect(close).toHaveBeenLastCalledWith('decline');
        for (const button of root.querySelectorAll('button')) expect(button.getAttribute('type')).toBe('button');
    });

    it('asks an idle head chef politely, with one answer', async () => {
        const { root, close, live } = await setup({ kind: 'idle', until: clock + 30_000 });
        expect(root.querySelector('h2')?.textContent).toContain('Still cooking?');
        expect(root.querySelector('.time')?.textContent).toContain('30 seconds to answer.');
        expect(live().getAttribute('aria-live')).toBe('polite');
        expect(root.querySelector('button.decline')).toBeNull();
        root.querySelector<HTMLButtonElement>('button.accept')!.click();
        expect(close).toHaveBeenCalledWith('accept');
    });

    it('ids its body and countdown for the alertdialog to be described by', async () => {
        const { root } = await setup({ kind: 'offer', until: clock + 15_000 });
        expect(root.querySelector('#zosma-cafe-offer-body')?.textContent).toContain('head chef');
        expect(root.querySelector('#zosma-cafe-offer-time')).not.toBeNull();
    });
});
