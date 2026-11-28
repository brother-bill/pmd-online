import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { EMPTY } from 'rxjs';
import { LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { StoryTextDialogComponent } from './story-text-dialog.component';
import type { StoryPartyChoice } from './story-text-dialog.component';

function render(party?: StoryPartyChoice, managed = false, text = '') {
    const close = vi.fn();
    TestBed.configureTestingModule({
        imports: [StoryTextDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: { managed, lines: [{ text, choice: {
                id: 'boss', options: [{ key: 'fight', label: 'Fight' }, { key: 'pass', label: 'Pass' }], party,
            } }] } },
            { provide: DialogRef, useValue: { close, keydownEvents: EMPTY } },
            { provide: PortraitLoaderService, useValue: {} },
            { provide: LibSoundFxService, useValue: { play: vi.fn() } },
            { provide: TranslationService, useValue: {
                instant: (key: string, params?: Record<string, string | number>) => `${key} ${JSON.stringify(params ?? {})}`,
            } },
        ],
    });
    const fixture = TestBed.createComponent(StoryTextDialogComponent);
    fixture.detectChanges();
    return { fixture, host: fixture.nativeElement as HTMLElement, close };
}

/** The box's own compiled CSS, comments stripped. */
function ownCss(): string {
    return ((StoryTextDialogComponent as unknown as { ɵcmp: { styles: string[] } }).ɵcmp.styles)
        .join('\n')
        .replace(/\/\*[\s\S]*?\*\//g, '');
}

/** The declarations of every rule whose selector list includes `selector`, joined. */
function declarationsFor(css: string, selector: string): string {
    return [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)]
        .filter(([, list]) => list.split(',').some(sel => sel.trim().replace(/\s+/g, ' ') === selector))
        .map(([, , body]) => body)
        .join(';');
}

/** The vote readout under the choices: its lines, by class, in order. */
function partyLines(host: HTMLElement): string[] {
    const status = host.querySelector('.choice-list + .party-status');
    return status ? [...status.children].map(line => `${line.tagName.toLowerCase()}.${line.className}`) : [];
}

describe('party choices in story dialogue', () => {
    beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(0); });
    afterEach(() => { TestBed.resetTestingModule(); vi.useRealTimers(); });

    it('locks my pick, updates votes and announces the deadline thresholds', async () => {
        let finish!: (option: string) => void;
        let voted = 0;
        const choose = vi.fn();
        const box = render({ progress: () => ({ deadlineAt: 15000, voted, expected: 2 }),
            result: new Promise<string>(resolve => { finish = resolve; }), choose }, true);
        expect(box.host.querySelector('[aria-live="polite"]')?.textContent).toContain('party-start');
        expect(box.host.querySelector('.party-time')?.textContent).toContain('15');
        box.host.querySelector<HTMLButtonElement>('.choice-option')!.click();
        box.fixture.detectChanges();
        expect(choose).toHaveBeenCalledExactlyOnceWith('fight');
        expect([...box.host.querySelectorAll<HTMLButtonElement>('.choice-option')].every(button => button.disabled)).toBe(true);
        voted = 1;
        await vi.advanceTimersByTimeAsync(5000);
        box.fixture.detectChanges();
        expect(box.host.querySelector('.party-progress')?.textContent).toContain('"voted":1');
        expect(box.host.querySelector('[aria-live="polite"]')?.textContent).toContain('"seconds":10');
        await vi.advanceTimersByTimeAsync(5000);
        box.fixture.detectChanges();
        expect(box.host.querySelector('[aria-live="polite"]')?.textContent).toContain('"seconds":5');
        finish('pass');
        await Promise.resolve();
        box.fixture.detectChanges();
        expect(await box.fixture.componentInstance.batch()).toEqual({ boss: 'pass' });
        expect(box.host.querySelector('.party-result')?.textContent).toContain('Pass');
    });

    it('sits the vote readout tight under the choices, so both fit in the box (R72)', async () => {
        // Left unstyled, each <p> kept the browser's 1em above and below,
        // and the column flex parent collapses none of them: two or three
        // lines put 64-96px under the choices and the box scrolled its
        // options out of view at its height cap.
        let finish!: (option: string) => void;
        const box = render({ progress: () => ({ deadlineAt: 15000, voted: 0, expected: 2 }),
            result: new Promise<string>(resolve => { finish = resolve; }), choose: vi.fn() }, true);
        expect(partyLines(box.host)).toEqual(['p.party-progress', 'p.party-time']);
        box.host.querySelector<HTMLButtonElement>('.choice-option')!.click();
        box.fixture.detectChanges();
        expect(partyLines(box.host)).toEqual(['p.party-progress', 'p.party-time', 'p.party-waiting']);
        finish('pass');
        await Promise.resolve();
        box.fixture.detectChanges();
        expect(partyLines(box.host)).toEqual(['p.party-progress', 'p.party-time', 'p.party-result']);

        const css = ownCss();
        const status = declarationsFor(css, '.party-status[_ngcontent-%COMP%]').replace(/\s+/g, ' ');
        // One wrapping row: the count and the seconds share a line where
        // the box is wide enough, instead of a stack of three.
        expect(status).toMatch(/display: flex;/);
        expect(status).toMatch(/flex-wrap: wrap;/);
        expect(status).toMatch(/row-gap: 2px;/);
        expect(status).toMatch(/margin-top: 4px;/);
        const line = declarationsFor(css, '.party-status[_ngcontent-%COMP%] > p[_ngcontent-%COMP%]').replace(/\s+/g, ' ');
        expect(line).toMatch(/margin: 0(px)?;/);
        // Unitless, explicit: screen-space text in a zoomed pane.
        expect(line).toMatch(/line-height: 1\.25;/);
    });

    it('lets a compact box take the deck\'s room while its options are up, and only then (R72)', async () => {
        // Held sideways, 35% of the screen cannot hold the name row, the
        // prompt and two options; ui-scale.config.spec pins that cap for
        // every other line.
        const box = render(undefined, false, 'Will you come?');
        const frame = box.host.querySelector('.story-box')!;
        expect(frame.classList.contains('choosing')).toBe(false);
        await vi.advanceTimersByTimeAsync(1000);
        box.fixture.detectChanges();
        expect(box.host.querySelectorAll('.choice-option')).toHaveLength(2);
        expect(frame.classList.contains('choosing')).toBe(true);
        const rule = declarationsFor(ownCss(), '.story-box.compact.choosing[_ngcontent-%COMP%]').replace(/\s+/g, ' ');
        expect(rule).toMatch(/max-height: calc\(var\(--pmd-story-room-h, 100dvh\) \* var\(--ui-dialog-zoom-inv, [\d.]+\)\)/);
    });

    it('closes an AFK reader with the party result, even while the prompt types', async () => {
        let finish!: (option: string) => void;
        const box = render({ progress: () => ({ deadlineAt: 15000, voted: 0, expected: 2 }),
            result: new Promise<string>(resolve => { finish = resolve; }), choose: vi.fn() }, false, 'A prompt the AFK player has not read yet.');
        expect(box.host.querySelector('.choice-option')).toBeNull();
        finish('pass');
        await Promise.resolve();
        expect(box.close).toHaveBeenCalledWith({ boss: 'pass' });
    });

    it('does not start a countdown for an untimed solo party choice', async () => {
        let finish!: (option: string) => void;
        const box = render({
            progress: () => ({ deadlineAt: null, voted: 0, expected: 1 }),
            result: new Promise<string>(resolve => { finish = resolve; }),
            choose: option => finish(option),
        });
        expect(box.host.querySelector('.party-time')).toBeNull();
        box.host.querySelector<HTMLButtonElement>('.choice-option')!.click();
        await Promise.resolve();
        expect(box.close).toHaveBeenCalledWith({ boss: 'fight' });
    });

    it('settles a cancelled choice without inventing a pick', async () => {
        let cancel!: () => void;
        const result = new Promise<string>((_resolve, reject) => { cancel = () => reject(new Error('cancelled')); });
        const box = render({ progress: () => ({ deadlineAt: 15000, voted: 0, expected: 2 }), result, choose: vi.fn() });
        cancel();
        await Promise.resolve();
        expect(box.close).toHaveBeenCalledWith({});
    });

    it('keeps solo choices immediate with no timer or party readout', () => {
        const box = render();
        expect(box.host.querySelector('.party-time')).toBeNull();
        expect(box.host.querySelector('.party-progress')).toBeNull();
        box.host.querySelector<HTMLButtonElement>('.choice-option')!.click();
        expect(box.close).toHaveBeenCalledWith({ boss: 'fight' });
    });

    it('marks the Continue of a typing question as a prompt, until its replies replace it', async () => {
        // The e2e reader (e2e/helpers/story-line-state.ts) never presses a
        // marked line: a press that lands just after its crawl ends picks
        // the first reply.
        const box = render(undefined, false, 'Will you come?');
        const hint = box.host.querySelector('button.advance-hint');
        expect(hint?.hasAttribute('data-prompt')).toBe(true);
        expect(box.host.querySelector('.choice-option')).toBeNull();
        await vi.advanceTimersByTimeAsync(1000);
        box.fixture.detectChanges();
        expect(box.host.querySelector('button.advance-hint')).toBeNull();
        expect(box.host.querySelectorAll('.choice-option')).toHaveLength(2);
    });
});
