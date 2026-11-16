import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { EMPTY, Subject } from 'rxjs';
import { LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { PortraitLoaderService } from '../../../../../shared/lib/dungeon/dungeon-player/portrait-loader.service';
import { StoryTextDialogComponent } from './story-text-dialog.component';
import type { StoryLine, StoryTextData } from './story-text-dialog.component';

/**
 * A tap anywhere on the page reads the story on (owner, 2026-10-22), through
 * `StoryTapAdvanceService` (whose own spec holds which taps count). This is
 * the box's half: such a tap is the SAME interaction as a tap on the box —
 * the first finishes the crawl, the next reads on, an open choice waits for
 * a pick — and the CDK's backdrop no longer closes the box under it.
 *
 * Lines are long so the 25ms-a-character crawl is still running when a test
 * taps; nothing here waits on the clock.
 */
const LONG = 'The wind off the sea carries the smell of salt and something else, something the Partner cannot name. ';
const FIRST = `${LONG}First.`;
const SECOND = `${LONG}Second.`;

function render(lines: (string | StoryLine)[], ref: Record<string, unknown> = {}) {
    const close = vi.fn();
    TestBed.configureTestingModule({
        imports: [StoryTextDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: { lines } satisfies StoryTextData },
            { provide: DialogRef, useValue: { close, keydownEvents: EMPTY, ...ref } },
            { provide: DialogService, useValue: { drivesInput: () => true } },
            { provide: PortraitLoaderService, useValue: {} },
            { provide: LibSoundFxService, useValue: { play: () => undefined } },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
        ],
    });
    const fixture = TestBed.createComponent(StoryTextDialogComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    // The page around the box: what the CDK lays over the canvas.
    const backdrop = document.createElement('div');
    backdrop.className = 'cdk-overlay-backdrop';
    document.body.append(backdrop);
    const tap = (target: Element): void => {
        target.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        fixture.detectChanges();
    };
    return {
        fixture,
        host,
        close,
        /** The ref the box was handed (the provider's copy of `ref`). */
        ref: TestBed.inject(DialogRef),
        backdrop,
        tap,
        /** The line on screen (its whole text, typed or not). */
        line: () => host.querySelector('.story-line-sizer')?.getAttribute('data-text'),
        /** What the crawl has typed so far. */
        typed: () => host.querySelector('.story-line:not(.story-line-sizer)')?.textContent ?? '',
    };
}

describe('a tap on the page reads the story on, as a tap on the box does', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        document.querySelectorAll('.cdk-overlay-backdrop').forEach(el => el.remove());
    });

    it('finishes the crawl on the first tap and reads on with the next', () => {
        const box = render([FIRST, SECOND]);
        expect(box.typed().length).toBeLessThan(FIRST.length);
        box.tap(box.backdrop);
        expect(box.line()).toBe(FIRST);
        expect(box.typed()).toBe(FIRST);
        box.tap(box.backdrop);
        expect(box.line()).toBe(SECOND);
    });

    it('closes an unmanaged box on its last line, as a tap on the box does', () => {
        const box = render([FIRST]);
        box.tap(box.backdrop);
        box.tap(box.backdrop);
        expect(box.close).toHaveBeenCalledExactlyOnceWith({});
    });

    it('reads a tap on the box once, not once for the box and once for the page', () => {
        const box = render([FIRST, SECOND]);
        box.tap(box.host.querySelector('.story-line')!);
        // One interaction: the crawl finished, the line did not move on.
        expect(box.line()).toBe(FIRST);
        expect(box.typed()).toBe(FIRST);
        box.tap(box.host.querySelector('.story-line')!);
        expect(box.line()).toBe(SECOND);
    });

    it('reads the ▼ once: a control is its own click, never the page\'s', () => {
        const box = render([FIRST, SECOND, 'Third.']);
        box.tap(box.backdrop);
        box.tap(box.host.querySelector('button.advance-hint')!);
        expect(box.line()).toBe(SECOND);
    });

    it('waits for a pick while a choice is open: a page tap neither picks nor skips it', () => {
        const box = render([{ text: 'Go on?', choice: { id: 'go', options: [
            { key: 'yes', label: 'Yes' }, { key: 'no', label: 'No' },
        ] } }]);
        box.tap(box.backdrop);
        const options = box.host.querySelectorAll<HTMLButtonElement>('.choice-option');
        expect(options).toHaveLength(2);
        box.tap(box.backdrop);
        box.tap(box.backdrop);
        expect(box.close).not.toHaveBeenCalled();
        expect(box.host.querySelectorAll('.choice-option')).toHaveLength(2);
        box.tap(options[1]);
        expect(box.close).toHaveBeenCalledExactlyOnceWith({ go: 'no' });
    });

    it('stops listening to the page once it closes', () => {
        const box = render([FIRST, SECOND]);
        box.fixture.destroy();
        box.backdrop.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        box.backdrop.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect(box.close).not.toHaveBeenCalled();
    });

    describe('the backdrop reads on rather than dismissing', () => {
        it('takes the CDK backdrop dismissal off a box opened dismissable, and keeps ESC', () => {
            const keydown = new Subject<KeyboardEvent>();
            const box = render([FIRST, SECOND], { disableClose: false, keydownEvents: keydown });
            expect(box.ref.disableClose).toBe(true);
            keydown.next(new KeyboardEvent('keydown', { key: 'Enter' }));
            keydown.next(new KeyboardEvent('keydown', { key: 'Escape', shiftKey: true }));
            expect(box.close).not.toHaveBeenCalled();
            const escape = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
            keydown.next(escape);
            expect(box.close).toHaveBeenCalledExactlyOnceWith(undefined);
            expect(escape.defaultPrevented).toBe(true);
        });

        it('leaves a box that was never dismissable exactly as it was', () => {
            const keydown = new Subject<KeyboardEvent>();
            const box = render([FIRST], { disableClose: true, keydownEvents: keydown });
            expect(keydown.observed).toBe(false);
            keydown.next(new KeyboardEvent('keydown', { key: 'Escape' }));
            expect(box.close).not.toHaveBeenCalled();
        });
    });
});

describe('StoryLine.onShow — presentation timed to a sentence', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        document.querySelectorAll('.cdk-overlay-backdrop').forEach(el => el.remove());
    });

    it('fires once, as its own line comes up, never before', () => {
        const onShow = vi.fn();
        const box = render([FIRST, { text: SECOND, onShow }]);
        expect(onShow).not.toHaveBeenCalled();
        box.tap(box.backdrop); // finish the crawl of the first line
        expect(onShow).not.toHaveBeenCalled();
        box.tap(box.backdrop); // read on: the second line comes up
        expect(box.line()).toBe(SECOND);
        expect(onShow).toHaveBeenCalledOnce();
        box.tap(box.backdrop); // finishing its crawl does not re-fire it
        expect(onShow).toHaveBeenCalledOnce();
    });

    it('fires for the very first line as the box opens', () => {
        const onShow = vi.fn();
        render([{ text: FIRST, onShow }]);
        expect(onShow).toHaveBeenCalledOnce();
    });
});
