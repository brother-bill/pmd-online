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
 * A speaker's voice (`StoryLine.voice`, doc 71 §5, §15 item 6): a Loyal
 * Three speaks `bound` while its chain holds, its face drawn cold and
 * dimmed, and `free` between the snap and the re-forming, its face its own
 * warm colors again and the line typed slower. The face is the same
 * portrait either way: the voice is a filter on it, never another face.
 */
const MANIFESTS: Readonly<Record<string, PortraitManifest>> = {
    '1014': { id: '1014', default_variant: '0000', variants: { '0000': { id: '0000', path: '0000', traits: ['Normal', 'Sad'] } } },
    '0025': { id: '0025', default_variant: '0000', variants: { '0000': { id: '0000', path: '0000', traits: ['Normal'] } } },
};

const OKIDOGI: StorySpeaker = { dexNo: 1014, name: 'Okidogi', emotion: 'Normal', species: 'Okidogi', who: 'keeper' };
const HERO: StorySpeaker = { dexNo: 25, name: 'Hero', emotion: 'Normal', species: 'Pikachu', who: 'hero' };
const TEXT = 'I remember a kitchen.';
const BOUND: StoryLine = { text: TEXT, speaker: OKIDOGI, voice: 'bound' };
const FREE: StoryLine = { text: TEXT, speaker: { ...OKIDOGI, emotion: 'Sad' }, voice: 'free' };
const PLAIN: StoryLine = { text: TEXT, speaker: OKIDOGI };

function render(lines: (string | StoryLine)[]) {
    const getFace = vi.fn(async (id: string, coat: PortraitCoat | undefined, emotion?: string) => {
        const manifest = MANIFESTS[id];
        return manifest ? pickPortraitFace(manifest, coat, emotion) : undefined;
    });
    TestBed.configureTestingModule({
        imports: [StoryTextDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: { lines } satisfies StoryTextData },
            { provide: DialogRef, useValue: { close: vi.fn(), keydownEvents: EMPTY } },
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
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
        ],
    });
    const fixture = TestBed.createComponent(StoryTextDialogComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const portrait = () => host.querySelector('.portrait-frame .portrait');
    return {
        /** Let the face loads resolve and render. */
        settle: async (): Promise<void> => {
            await vi.advanceTimersByTimeAsync(0);
            fixture.detectChanges();
        },
        crawl: (ms: number): void => {
            vi.advanceTimersByTime(ms);
            fixture.detectChanges();
        },
        press: (): void => {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
            fixture.detectChanges();
        },
        typed: () => host.querySelector('.story-line:not(.story-line-sizer)')?.textContent ?? '',
        bound: () => portrait()?.classList.contains('voice-bound') ?? false,
        free: () => portrait()?.classList.contains('voice-free') ?? false,
        image: () => host.querySelector('.portrait-frame .portrait-image')?.getAttribute('src') ?? null,
        getFace,
    };
}

/** How many characters the crawl shows after `ms` (the line's first frame at 0). */
async function typedAfter(line: StoryLine, ms: number): Promise<number> {
    const box = render([line]);
    await box.settle();
    box.crawl(ms);
    const count = box.typed().length;
    TestBed.resetTestingModule();
    return count;
}

describe('the story box speaks a bound voice cold and a free one warm and slower (StoryLine.voice)', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
        vi.useRealTimers();
        TestBed.resetTestingModule();
    });

    it('draws a bound line with the speaker\'s own face, cold', async () => {
        const box = render([BOUND]);
        await box.settle();
        expect(box.image()).toBe('blob:1014/0000/Normal');
        expect(box.bound()).toBe(true);
        expect(box.free()).toBe(false);
    });

    it('draws a free line in its own colors: no cold filter, the same portrait', async () => {
        const box = render([FREE]);
        await box.settle();
        expect(box.image()).toBe('blob:1014/0000/Sad');
        expect(box.bound()).toBe(false);
        expect(box.free()).toBe(true);
    });

    it('a line with no voice is neither', async () => {
        const box = render([PLAIN]);
        await box.settle();
        expect(box.bound()).toBe(false);
        expect(box.free()).toBe(false);
    });

    it('a free line types at FREE_CHAR_MS, slower than the crawl; bound and plain lines at CHAR_MS', async () => {
        expect(StoryTextDialogComponent.FREE_CHAR_MS).toBeGreaterThan(StoryTextDialogComponent.CHAR_MS);
        const ms = StoryTextDialogComponent.CHAR_MS * 10;
        expect(await typedAfter(PLAIN, ms)).toBe(10);
        expect(await typedAfter(BOUND, ms)).toBe(10);
        expect(await typedAfter(FREE, ms)).toBe(Math.floor(ms / StoryTextDialogComponent.FREE_CHAR_MS));
        // It still reaches the end of the line.
        expect(await typedAfter(FREE, StoryTextDialogComponent.FREE_CHAR_MS * TEXT.length)).toBe(TEXT.length);
    });

    it('a press still finishes a free line at once', async () => {
        const box = render([FREE, PLAIN]);
        await box.settle();
        box.crawl(StoryTextDialogComponent.FREE_CHAR_MS * 2);
        box.press();
        expect(box.typed()).toBe(TEXT);
    });

    it('bound, free, bound: the voice follows the line, on the one face that stays up', async () => {
        const box = render([BOUND, FREE, { ...BOUND, text: 'Go.' }]);
        await box.settle();
        expect(box.bound()).toBe(true);
        box.crawl(StoryTextDialogComponent.CHAR_MS * (TEXT.length + 1));
        box.press();
        await box.settle();
        expect(box.free()).toBe(true);
        expect(box.bound()).toBe(false);
        // The free line types slower from its own start.
        box.crawl(StoryTextDialogComponent.CHAR_MS * 10);
        expect(box.typed().length).toBe(Math.floor((StoryTextDialogComponent.CHAR_MS * 10) / StoryTextDialogComponent.FREE_CHAR_MS));
        box.crawl(StoryTextDialogComponent.FREE_CHAR_MS * TEXT.length);
        box.press();
        await box.settle();
        expect(box.bound()).toBe(true);
        expect(box.free()).toBe(false);
    });

    it('never puts a voice on a chorus: only the single speaker\'s face takes it', async () => {
        const box = render([{ text: TEXT, chorus: [OKIDOGI, HERO], voice: 'free' }]);
        await box.settle();
        expect(box.bound()).toBe(false);
        expect(box.free()).toBe(false);
    });
});
