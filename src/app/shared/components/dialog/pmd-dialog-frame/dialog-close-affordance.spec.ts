import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { InteractivityChecker } from '@angular/cdk/a11y';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { enInstant, enText } from '../../../../../testing/en-pack';
import { PmdDialogFrameComponent } from './pmd-dialog-frame.component';

/**
 * The header X (#3392 step 1): one Close per dialog, drawn by the frame.
 *
 * What it promises, and what each test below holds it to:
 * - it exists only where there is a dialog to close, and only while that
 *   dialog may be closed (`disableClose`, `closable`);
 * - it is named by `dialog_frame.close`, not by a glyph;
 * - it is the LAST thing in the frame, so the CDK's first-tabbable
 *   autofocus never lands on it;
 * - a press closes, unless the dialog has switched `disableClose` on since;
 * - Escape still closes, and the d-pad walk never stands on it.
 */

@Component({
    standalone: true,
    imports: [PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame title="Party" [closable]="closable()">
            <button type="button" class="body-btn">Create a party</button>
            <button type="button" class="foot-btn" pmdDialogFooter>Join</button>
        </app-pmd-dialog-frame>
    `,
})
class FramedDialogComponent {
    readonly closable = input(true);
}

// Specs are bundled for the browser but execute in Node, so reach process
// via globalThis — a bare `process` fails the bundle step.
const FRAME_SOURCE = readFileSync(
    join(
        (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '',
        'src/app/shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component.ts',
    ),
    'utf8',
);

const translation = { provide: TranslationService, useValue: { instant: enInstant } };

function closeButton(root: ParentNode = document): HTMLButtonElement | null {
    return root.querySelector<HTMLButtonElement>('[data-pmd-frame-close]');
}

describe('dialog frame: the header X', () => {
    afterEach(() => {
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        TestBed.resetTestingModule();
    });

    describe('rendered directly', () => {
        function render(options: { ref?: unknown; closable?: boolean }) {
            TestBed.configureTestingModule({
                imports: [FramedDialogComponent],
                providers: [
                    translation,
                    ...(options.ref ? [{ provide: DialogRef, useValue: options.ref }] : []),
                ],
            });
            const fixture = TestBed.createComponent(FramedDialogComponent);
            if (options.closable !== undefined) {
                fixture.componentRef.setInput('closable', options.closable);
            }
            fixture.detectChanges();
            const root: HTMLElement = fixture.nativeElement;
            return { fixture, root, frame: root.querySelector<HTMLElement>('app-pmd-dialog-frame')! };
        }

        it('is not drawn outside a dialog (the home editor palette is a bare frame)', () => {
            const { root, frame } = render({});
            expect(closeButton(root)).toBeNull();
            expect(frame.classList.contains('closable')).toBe(false);
        });

        it('is drawn under a DialogRef, even one mocked with no config', () => {
            const { root, frame } = render({ ref: { close: vi.fn() } });
            const x = closeButton(root);
            expect(x).not.toBeNull();
            expect(x!.type).toBe('button');
            expect(x!.classList.contains('lib-game-btn')).toBe(true);
            expect(x!.getAttribute('data-variant')).toBe('ghost');
            // The head makes room for it only while it is there.
            expect(frame.classList.contains('closable')).toBe(true);
        });

        it('is named by dialog_frame.close, and its glyph is decoration', () => {
            const { root } = render({ ref: { close: vi.fn() } });
            const x = closeButton(root)!;
            expect(enText('dialog_frame.close')).toBe('Close');
            expect(x.getAttribute('aria-label')).toBe('Close');
            expect(x.textContent!.trim()).toBe('');
            expect(x.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
        });

        it('is hidden in a dialog opened with disableClose', () => {
            const { root, frame } = render({ ref: { close: vi.fn(), config: { disableClose: true } } });
            expect(closeButton(root)).toBeNull();
            expect(frame.classList.contains('closable')).toBe(false);
        });

        it('is hidden while the consumer says closable=false, and back when it says true', () => {
            const { root, fixture } = render({ ref: { close: vi.fn() }, closable: false });
            expect(closeButton(root)).toBeNull();
            fixture.componentRef.setInput('closable', true);
            fixture.detectChanges();
            expect(closeButton(root)).not.toBeNull();
        });

        it('stands last in the frame, after every control the consumer projects', () => {
            const { root, frame } = render({ ref: { close: vi.fn() } });
            const x = closeButton(root)!;
            expect(frame.lastElementChild).toBe(x);
            const controls = Array.from(frame.querySelectorAll('button'));
            expect(controls.at(-1)).toBe(x);
        });

        it('keeps a title clear of it, and the body’s own bar too when the head is empty', () => {
            // Source-level: jsdom lays nothing out. The head pads its end by
            // the X's column; an EMPTY head (a dialog titled in its body)
            // takes the X's drop only while the body's scrollbar shows,
            // which is where the X covered the bar (Controls, 2026-11-03).
            expect(FRAME_SOURCE).toMatch(
                /:host\(\.closable\) \.frame-head \{\s*padding-inline-end: var\(--pmd-frame-close-size\);/,
            );
            expect(FRAME_SOURCE).toMatch(
                /:host\(\.closable\.body-bar\) \.frame-head:empty \{\s*min-height: calc\(var\(--pmd-frame-close-size\) - 6px\);/,
            );
            // A body with nothing to scroll leaves the head collapsed.
            const { frame } = render({ ref: { close: vi.fn() } });
            expect(frame.classList.contains('body-bar')).toBe(false);
        });

        it('closes on a press', () => {
            const close = vi.fn();
            const { root } = render({ ref: { close } });
            closeButton(root)!.click();
            expect(close).toHaveBeenCalledTimes(1);
        });

        it('does not close once the dialog has switched disableClose on at runtime', () => {
            // DialogRef.close() itself ignores disableClose, so the X asks.
            const ref = { close: vi.fn(), disableClose: false };
            const { root } = render({ ref });
            ref.disableClose = true;
            closeButton(root)!.click();
            expect(ref.close).not.toHaveBeenCalled();
        });
    });

    describe('in a real dialog', () => {
        let service: DialogService;

        beforeEach(() => {
            TestBed.configureTestingModule({
                providers: [
                    translation,
                    // jsdom lays nothing out, so the CDK's checker would call
                    // every control invisible and autofocus would find none.
                    {
                        provide: InteractivityChecker,
                        useValue: {
                            isDisabled: (el: HTMLElement) => (el as HTMLButtonElement).disabled === true,
                            isVisible: () => true,
                            isTabbable: (el: HTMLElement) => el.tagName === 'BUTTON',
                            isFocusable: (el: HTMLElement) => el.tagName === 'BUTTON',
                        },
                    },
                ],
            });
            service = TestBed.inject(DialogService);
        });

        afterEach(() => service.closeAll());

        async function open() {
            const ref = service.open(FramedDialogComponent);
            TestBed.tick();
            await new Promise(resolve => setTimeout(resolve));
            TestBed.tick();
            return ref;
        }

        function press(target: Element, key: string): KeyboardEvent {
            const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
            target.dispatchEvent(event);
            return event;
        }

        it('is not where the CDK puts focus on open', async () => {
            await open();
            expect(closeButton()).not.toBeNull();
            expect(document.activeElement).toBe(document.querySelector('.body-btn'));
        });

        it('closes the dialog on a press', async () => {
            const ref = await open();
            const closed = vi.fn();
            ref.closed.subscribe(closed);
            closeButton()!.click();
            expect(closed).toHaveBeenCalledWith(undefined);
        });

        it('leaves Escape closing the dialog as before', async () => {
            const ref = await open();
            const closed = vi.fn();
            ref.closed.subscribe(closed);
            // keyCode too: the CDK's dialog reads keyCode, not key.
            const escape = new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true });
            document.querySelector('.body-btn')!.dispatchEvent(escape);
            expect(closed).toHaveBeenCalledTimes(1);
        });

        it('is never a stop in the d-pad and arrow walk', async () => {
            // jsdom pins offsetParent to null, which the walk reads as hidden.
            const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent');
            Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
                configurable: true,
                get(this: HTMLElement) {
                    return this.parentElement;
                },
            });
            try {
                await open();
                const body = document.querySelector<HTMLElement>('.body-btn')!;
                const foot = document.querySelector<HTMLElement>('.foot-btn')!;
                foot.focus();
                press(foot, 'ArrowDown');
                expect(document.activeElement).not.toBe(closeButton());
                expect(document.activeElement).toBe(body);
                press(body, 'ArrowUp');
                expect(document.activeElement).not.toBe(closeButton());
            } finally {
                if (original) Object.defineProperty(HTMLElement.prototype, 'offsetParent', original);
                else delete (HTMLElement.prototype as { offsetParent?: unknown }).offsetParent;
            }
        });
    });
});
