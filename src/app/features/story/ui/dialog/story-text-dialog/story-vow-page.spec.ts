import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { EMPTY } from 'rxjs';
import { LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { StoryTextDialogComponent } from './story-text-dialog.component';
import type { StoryChoice, StoryLine, StoryPartyChoice, StoryTextData, StoryVow } from './story-text-dialog.component';
import { VowPen, vowLetters } from './story-vow-page';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { UI_SFX_ASSETS, UI_SFX_VOLUME } from '../../../../../shared/config/ui-sfx.config';
import type { PortraitManifest, PortraitVariant } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { pickPortraitFace } from '../../../../../shared/lib/portraits/portrait-face';
import { setReducedMotionOverride } from '../../../../../shared/lib/motion/reduced-motion';

/**
 * The Vow page (doc 68 §3.4, #6487): a choice asked as a vow dims the screen
 * and sits alone, and on a pick (or the party's verdict) its answer is
 * written letter by letter into a Team Log page, a pen stroke per letter,
 * before the box reads on with the same result any choice gives.
 */

const PIKACHU: PortraitManifest = {
    id: '0025',
    default_variant: '0000',
    variants: { '0000': { id: '0000', path: '0000', traits: ['Normal'] } },
};

const LETTER_MS = BALANCE.vowPage.letterMs;
const SLIDE_MS = BALANCE.vowPage.slideMs;
const ANSWER = 'I will';

function vowChoice(vow: StoryVow | undefined, party?: StoryPartyChoice): StoryChoice {
    return {
        id: 'vow',
        options: [{ key: 'keep', label: ANSWER }, { key: 'refuse', label: 'Not yet' }],
        party,
        vow,
    };
}

function render(lines: (string | StoryLine)[], managed = false) {
    const close = vi.fn();
    const play = vi.fn();
    const loader = {
        peekFace: () => undefined,
        getFace: async () => pickPortraitFace(PIKACHU, undefined, undefined),
        isImageCached: () => false,
        preloadTraits: async () => undefined,
        buildImageUrl: (id: string, variant: PortraitVariant, trait: string) => `blob:${id}/${variant.path}/${trait}`,
    };
    TestBed.configureTestingModule({
        imports: [StoryTextDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: { lines, managed } satisfies StoryTextData },
            { provide: DialogRef, useValue: { close, keydownEvents: EMPTY } },
            { provide: PortraitLoaderService, useValue: loader },
            { provide: LibSoundFxService, useValue: { play } },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
        ],
    });
    const fixture = TestBed.createComponent(StoryTextDialogComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const pens = (): number => play.mock.calls.filter(([key]) => key === 'vowPen').length;
    const settle = async (ms: number): Promise<void> => {
        await vi.advanceTimersByTimeAsync(ms);
        fixture.detectChanges();
    };
    const press = (): void => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        fixture.detectChanges();
    };
    const written = (): string => host.querySelector('.vow-written')?.textContent ?? '';
    return { fixture, host, close, play, pens, settle, press, written };
}

/** A prompt line, spoken by a voice with no face (so the "?" frame is drawn when a face shows). */
function prompt(choice: StoryChoice): StoryLine {
    return { text: 'Will you?', speaker: { name: 'Keeper' }, choice };
}

describe('the Vow page in the story box', () => {
    beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(0); });
    afterEach(() => {
        TestBed.resetTestingModule();
        setReducedMotionOverride(undefined);
        vi.useRealTimers();
    });

    it('dims the screen and lets a vow prompt sit alone, and does neither for a plain choice', async () => {
        const vow = render([prompt(vowChoice({}))]);
        await vow.settle(1000);
        expect(vow.host.classList.contains('vow-dim')).toBe(true);
        expect(vow.host.querySelector('.portrait-frame')).toBeNull();
        // The options are asked as today, and the asker still named.
        expect(vow.host.querySelectorAll('.choice-option')).toHaveLength(2);
        expect(vow.host.querySelector('.speaker-sr')?.textContent).toContain('story.box.speaker');
        TestBed.resetTestingModule();

        const plain = render([prompt(vowChoice(undefined))]);
        await plain.settle(1000);
        expect(plain.host.classList.contains('vow-dim')).toBe(false);
        expect(plain.host.querySelector('.portrait-frame')).not.toBeNull();
        plain.host.querySelector<HTMLButtonElement>('.choice-option')!.click();
        plain.fixture.detectChanges();
        expect(plain.host.querySelector('app-story-vow-page')).toBeNull();
        expect(plain.close).toHaveBeenCalledWith({ vow: 'keep' });
        expect(plain.pens()).toBe(0);
    });

    it('writes the answer letter by letter, with one pen sound while it lasts, under the Team Log title', async () => {
        const box = render([prompt(vowChoice({}))]);
        await box.settle(1000);
        box.host.querySelector<HTMLButtonElement>('.choice-option')!.click();
        box.fixture.detectChanges();

        const page = box.host.querySelector('app-story-vow-page');
        expect(page).not.toBeNull();
        expect(page!.querySelector('.vow-title')?.textContent).toBe('story.square.log.title');
        expect(box.host.querySelector('.choice-option')).toBeNull();
        expect(box.written()).toBe('');

        const strokes: string[] = [];
        for (let i = 1; i <= vowLetters(ANSWER).length; i++) {
            await box.settle(LETTER_MS);
            strokes.push(box.written());
        }
        expect(strokes).toEqual(['I', 'I ', 'I w', 'I wi', 'I wil', 'I will']);
        // Six letters take under a second: the one sound covers them, and none piles on it.
        expect(box.pens()).toBe(1);
        for (const call of box.play.mock.calls.filter(([key]) => key === 'vowPen')) {
            expect(call[1]).toEqual({ volume: UI_SFX_VOLUME.vowPen });
        }
        // Written, the box waits for a press; still dimmed.
        expect(box.host.classList.contains('vow-dim')).toBe(true);
        expect(box.close).not.toHaveBeenCalled();
    });

    it('plays the pen again only once the last sound has ended', () => {
        const stroke = vi.fn();
        const pen = new VowPen({ text: 'a'.repeat(40), reduced: false, letterMs: 70, slideMs: 100, strokeMs: 1000, stroke, done: () => undefined });
        pen.start();
        vi.advanceTimersByTime(980);
        expect(stroke).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(140);
        expect(stroke).toHaveBeenCalledTimes(2);
        vi.advanceTimersByTime(3000);
        expect(pen.phase()).toBe('written');
        expect(stroke).toHaveBeenCalledTimes(3);
    });

    it('finishes the writing on the first press and reads on with the next, after the slide', async () => {
        const box = render([prompt(vowChoice({})), 'After the vow.']);
        await box.settle(1000);
        box.host.querySelector<HTMLButtonElement>('.choice-option')!.click();
        box.fixture.detectChanges();
        await box.settle(LETTER_MS);
        expect(box.written()).toBe('I');

        box.press();
        expect(box.written()).toBe(ANSWER);
        const strokesAtFinish = box.pens();
        await box.settle(LETTER_MS * 10);
        // The pen stopped: no strokes after the press finished it.
        expect(box.pens()).toBe(strokesAtFinish);
        expect(box.host.querySelector('.story-line')?.textContent).toContain('Will you?');

        box.press();
        expect(box.host.querySelector('.vow-page.leaving')).not.toBeNull();
        // A press while it slides does nothing.
        box.press();
        await box.settle(SLIDE_MS);
        expect(box.host.querySelector('app-story-vow-page')).toBeNull();
        expect(box.host.classList.contains('vow-dim')).toBe(false);
        await box.settle(1000);
        expect(box.host.querySelector('.story-line')?.textContent).toContain('After the vow.');
        box.press();
        expect(box.close).toHaveBeenCalledExactlyOnceWith({ vow: 'keep' });
    });

    it('writes at once under Reduce motion, with one pen stroke and no slide', async () => {
        const box = render([prompt(vowChoice({}))]);
        // After the render: the settings service it starts lays the player's own choice.
        setReducedMotionOverride(true);
        await box.settle(1000);
        box.host.querySelector<HTMLButtonElement>('.choice-option')!.click();
        box.fixture.detectChanges();
        expect(box.written()).toBe(ANSWER);
        expect(box.pens()).toBe(1);
        expect(box.host.querySelector('.vow-page.still')).not.toBeNull();
        box.press();
        // No slide to wait out: the press reads on.
        expect(box.close).toHaveBeenCalledExactlyOnceWith({ vow: 'keep' });
        expect(box.pens()).toBe(1);
    });

    it('lets a screen reader hear the written words once, not per letter', async () => {
        const box = render([prompt(vowChoice({}))]);
        await box.settle(1000);
        box.host.querySelector<HTMLButtonElement>('.choice-option')!.click();
        box.fixture.detectChanges();
        // The letters as written are hidden; one whole copy is in the live region.
        expect(box.host.querySelector('.vow-words')?.getAttribute('aria-hidden')).toBe('true');
        const said = box.host.querySelector('.vow-said');
        expect(said?.textContent).toBe(ANSWER);
        expect(said?.closest('[aria-live="polite"]')).not.toBeNull();
        // Focus left the vanished options for the read-on control.
        expect(document.activeElement?.classList.contains('advance-hint')).toBe(true);
    });

    it('puts the watcher\'s face beside the page', async () => {
        const box = render([prompt(vowChoice({ watcher: { dexNo: 25, name: 'Partner' } }))]);
        await box.settle(1000);
        box.host.querySelector<HTMLButtonElement>('.choice-option')!.click();
        box.fixture.detectChanges();
        const face = box.host.querySelector<HTMLImageElement>('.vow-watcher-image');
        expect(face?.getAttribute('src')).toBe('blob:0025/0000/Normal');
        expect(face?.closest('[aria-hidden="true"]')).not.toBeNull();
    });

    it('writes the party\'s verdict, not the player\'s own vote', async () => {
        let finish!: (option: string) => void;
        const choose = vi.fn();
        const party: StoryPartyChoice = {
            progress: () => ({ deadlineAt: null, voted: 1, expected: 2 }),
            result: new Promise<string>(resolve => { finish = resolve; }),
            choose,
        };
        const box = render([prompt(vowChoice({}, party))]);
        await box.settle(1000);
        // The vote row shows as for any party choice.
        expect(box.host.querySelector('.party-progress')).not.toBeNull();
        box.host.querySelector<HTMLButtonElement>('.choice-option')!.click();
        box.fixture.detectChanges();
        expect(choose).toHaveBeenCalledExactlyOnceWith('keep');
        expect(box.host.querySelector('app-story-vow-page')).toBeNull();

        finish('refuse');
        await box.settle(0);
        expect(box.host.querySelector('.vow-said')?.textContent).toBe('Not yet');
        // No second announcement of the same words.
        expect(box.host.querySelector('.party-announcement')?.textContent).not.toContain('party-result');
        box.press();
        box.press();
        await box.settle(SLIDE_MS);
        expect(box.close).toHaveBeenCalledExactlyOnceWith({ vow: 'refuse' });
    });

    it('settles a managed batch with the same result and stays idle without the options coming back', async () => {
        const box = render([prompt(vowChoice({}))], true);
        await box.settle(1000);
        box.host.querySelector<HTMLButtonElement>('.choice-option')!.click();
        box.fixture.detectChanges();
        box.press();
        box.press();
        await box.settle(SLIDE_MS);
        expect(await box.fixture.componentInstance.batch()).toEqual({ vow: 'keep' });
        expect(box.close).not.toHaveBeenCalled();
        expect(box.fixture.componentInstance.idle()).toBe(true);
        expect(box.host.querySelector('.choice-option')).toBeNull();
        expect(box.host.querySelector('app-story-vow-page')).toBeNull();
        expect(box.host.classList.contains('vow-dim')).toBe(false);
    });

    it('plays a pen key the preloader queues', () => {
        expect(UI_SFX_ASSETS.vowPen).toMatch(/\.mp3$/);
    });
});

describe('VowPen', () => {
    beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(0); });
    afterEach(() => { vi.useRealTimers(); });

    it('strokes once for a late tick that owes several letters', () => {
        const stroke = vi.fn();
        const pen = new VowPen({ text: 'abcdef', reduced: false, letterMs: 10, slideMs: 50, strokeMs: 1000, stroke, done: vi.fn() });
        const now = vi.spyOn(performance, 'now').mockReturnValue(0);
        pen.start();
        // The tick lands late: the clock has moved 30ms by the time it runs.
        now.mockReturnValue(30);
        vi.advanceTimersByTime(10);
        now.mockRestore();
        expect(pen.shown()).toBe(3);
        expect(stroke).toHaveBeenCalledTimes(1);
    });

    it('never writes a character in halves', () => {
        expect(vowLetters('a🌟b')).toEqual(['a', '🌟', 'b']);
    });

    it('calls done once, and never after stop()', () => {
        const done = vi.fn();
        const pen = new VowPen({ text: 'ab', reduced: false, letterMs: 10, slideMs: 50, strokeMs: 1000, stroke: vi.fn(), done });
        pen.start();
        pen.press();
        pen.press();
        pen.stop();
        vi.advanceTimersByTime(100);
        expect(done).not.toHaveBeenCalled();

        const second = new VowPen({ text: 'ab', reduced: false, letterMs: 10, slideMs: 50, strokeMs: 1000, stroke: vi.fn(), done });
        second.start();
        second.press();
        second.press();
        vi.advanceTimersByTime(100);
        second.press();
        expect(done).toHaveBeenCalledTimes(1);
        expect(second.phase()).toBe('done');
    });
});
