import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { EMPTY } from 'rxjs';
import { LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { StoryTextDialogComponent } from './story-text-dialog.component';
import type { StoryLine, StorySpeaker, StoryTextData } from './story-text-dialog.component';
import type { PortraitManifest, PortraitVariant } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { pickPortraitFace } from '../../../../../shared/lib/portraits/portrait-face';
import type { PortraitCoat } from '../../../../../shared/lib/portraits/portrait-face';

/**
 * A line cut off mid-sentence (`StoryLine.cutOff`, doc 70 §14 item 14:
 * Alakazam Silenced on "about"): it types to its end and stops there for
 * good, the box stays open, and the speaker swaps in place to ▯▯▯ with the
 * face grayed. The ▼ never reads "finished", and a screen reader hears the
 * new name as it hears any change of speaker.
 */
const MANIFESTS: Readonly<Record<string, PortraitManifest>> = {
    '0065': { id: '0065', default_variant: '0000', variants: { '0000': { id: '0000', path: '0000', traits: ['Normal'] } } },
    '0248': { id: '0248', default_variant: '0000', variants: { '0000': { id: '0000', path: '0000', traits: ['Normal'] } } },
};

const ALAKAZAM: StorySpeaker = { dexNo: 65, name: 'Alakazam', emotion: 'Normal', species: 'Alakazam', who: 'alakazam' };
const SILENCED: StorySpeaker = { dexNo: 65, name: '▯▯▯', emotion: 'Normal', species: 'Alakazam', who: 'silenced' };
const TYRANITAR: StorySpeaker = { dexNo: 248, name: 'Tyranitar', emotion: 'Normal', species: 'Tyranitar' };
const CUT: StoryLine = { text: 'You know how I feel about', speaker: ALAKAZAM, cutOff: SILENCED };

function render(lines: (string | StoryLine)[], managed = false) {
    const getFace = vi.fn(async (id: string, coat: PortraitCoat | undefined, emotion?: string) => {
        const manifest = MANIFESTS[id];
        return manifest ? pickPortraitFace(manifest, coat, emotion) : undefined;
    });
    const close = vi.fn();
    TestBed.configureTestingModule({
        imports: [StoryTextDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: { lines, managed } satisfies StoryTextData },
            { provide: DialogRef, useValue: { close, keydownEvents: EMPTY } },
            {
                provide: PortraitLoaderService,
                useValue: {
                    peekFace: () => undefined,
                    getFace,
                    isImageCached: () => false,
                    preloadTraits: async () => undefined,
                    buildImageUrl: (id: string, variant: PortraitVariant, trait: string) => `blob:${id}/${variant.path}/${trait}`,
                },
            },
            { provide: LibSoundFxService, useValue: { play: vi.fn() } },
            {
                provide: TranslationService,
                useValue: { instant: (key: string, params?: Record<string, string>) => (key === 'story.box.speaker' ? `${params?.['name']}:` : key) },
            },
        ],
    });
    const fixture = TestBed.createComponent(StoryTextDialogComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    return {
        host,
        close,
        getFace,
        component: fixture.componentInstance,
        /** Let the face loads resolve and render. */
        settle: async (): Promise<void> => {
            await vi.advanceTimersByTimeAsync(0);
            fixture.detectChanges();
        },
        /** Run the crawl for `ms` (25ms a character). */
        crawl: (ms: number): void => {
            vi.advanceTimersByTime(ms);
            fixture.detectChanges();
        },
        press: (): void => {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
            fixture.detectChanges();
        },
        tag: () => host.querySelector('.speaker-name')?.textContent?.trim() ?? null,
        label: () => host.querySelector('.speaker-sr')?.textContent?.trim() ?? null,
        typed: () => host.querySelector('.story-line:not(.story-line-sizer)')?.textContent ?? '',
        grayed: () => host.querySelector('.portrait')?.classList.contains('portrait-cut') ?? false,
        image: () => host.querySelector('.portrait .portrait-image')?.getAttribute('src') ?? null,
        hint: () => host.querySelector<HTMLButtonElement>('button.advance-hint'),
    };
}

describe('the story box cuts a speaker off mid-line', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
        vi.useRealTimers();
        TestBed.resetTestingModule();
    });

    it('types the line under its own speaker, in color, until the cut', async () => {
        const box = render([CUT]);
        await box.settle();
        box.crawl(250);
        expect(box.typed().length).toBeGreaterThan(0);
        expect(box.typed().length).toBeLessThan(CUT.text.length);
        expect(box.tag()).toBe('Alakazam');
        expect(box.label()).toBe('Alakazam:');
        expect(box.grayed()).toBe(false);
    });

    it('at the end of the line keeps the box and the words, and swaps the speaker to ▯▯▯ with the face grayed', async () => {
        const box = render([CUT]);
        await box.settle();
        const face = box.image();
        expect(face).toBe('blob:0065/0000/Normal');
        box.crawl(2000);
        await box.settle();
        expect(box.typed()).toBe(CUT.text);
        expect(box.tag()).toBe('▯▯▯');
        expect(box.grayed()).toBe(true);
        // The same face, grayed: Alakazam is who the gray took.
        expect(box.image()).toBe(face);
        expect(box.component.speaker()).toBe(SILENCED);
        expect(box.close).not.toHaveBeenCalled();
    });

    it('tells a screen reader the new name, in the live region, as any change of speaker', async () => {
        const box = render([CUT]);
        await box.settle();
        box.crawl(2000);
        expect(box.label()).toBe('▯▯▯:');
        expect(box.host.querySelector('.speaker-sr')?.closest('[aria-live="polite"]')).not.toBeNull();
    });

    it('never shows the ▼ as finished on a cut line, where a whole line would', async () => {
        const box = render([CUT, { text: 'Boss.', speaker: TYRANITAR }]);
        await box.settle();
        box.crawl(2000);
        expect(box.hint()?.classList.contains('ready')).toBe(false);
        box.press();
        box.crawl(2000);
        expect(box.tag()).toBe('Tyranitar');
        expect(box.hint()?.classList.contains('ready')).toBe(true);
    });

    it('reads on with the first press after the cut', async () => {
        const box = render([CUT, { text: 'Boss.', speaker: TYRANITAR }]);
        await box.settle();
        box.crawl(2000);
        box.press();
        expect(box.tag()).toBe('Tyranitar');
        expect(box.grayed()).toBe(false);
    });

    it('brings the cut at once on a press during the crawl, and reads on with the next', async () => {
        const box = render([CUT]);
        await box.settle();
        box.crawl(100);
        box.press();
        expect(box.typed()).toBe(CUT.text);
        expect(box.tag()).toBe('▯▯▯');
        expect(box.grayed()).toBe(true);
        expect(box.close).not.toHaveBeenCalled();
        box.press();
        expect(box.close).toHaveBeenCalledOnce();
    });

    it('starts a second cut line uncut, after a first one', async () => {
        const box = render([CUT, { ...CUT, text: 'And' }]);
        await box.settle();
        box.crawl(2000);
        expect(box.tag()).toBe('▯▯▯');
        box.press();
        expect(box.tag()).toBe('Alakazam');
        expect(box.grayed()).toBe(false);
        box.crawl(2000);
        expect(box.tag()).toBe('▯▯▯');
    });

    it('fetches the face it is cut off to while the line is still typing', async () => {
        const other: StoryLine = { text: 'Hm', speaker: ALAKAZAM, cutOff: TYRANITAR };
        const box = render([{ text: 'First.', speaker: ALAKAZAM }, other]);
        await box.settle();
        expect(box.getFace).toHaveBeenCalledWith('0248', undefined, 'Normal');
        box.press();
        box.press();
        box.crawl(2000);
        await box.settle();
        expect(box.tag()).toBe('Tyranitar');
        expect(box.image()).toBe('blob:0248/0000/Normal');
    });
});
