import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { EMPTY } from 'rxjs';
import { LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { StoryTextDialogComponent } from './story-text-dialog.component';
import type { StoryLine, StoryTextData } from './story-text-dialog.component';
import type { PortraitManifest, PortraitVariant } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { pickPortraitFace } from '../../../../../shared/lib/portraits/portrait-face';

/**
 * A line cut off mid-sentence (`StoryLine.cutOff`, doc 70 §14 item 14:
 * Alakazam Silenced). The words type to where they stop, and at that point
 * the speaker swaps in the SAME box: the nameplate turns to ▯▯▯, the face
 * grays, and a screen reader hears the new name as it hears any speaker
 * change. The ▼ never looks finished, and a press after the cut reads on
 * (there is nothing left to finish); a press during the crawl jumps to the
 * cut, so the swap is never skipped unseen.
 */
const ALAKAZAM: PortraitManifest = {
    id: '0065',
    default_variant: '0000',
    variants: { '0000': { id: '0000', path: '0000', traits: ['Normal'] } },
};

const CUT: StoryLine = {
    text: '…how I feel about',
    speaker: { dexNo: 65, name: 'Alakazam', species: 'Alakazam' },
    cutOff: { dexNo: 65, name: '▯▯▯', species: 'Alakazam' },
};
const NEXT: StoryLine = { text: 'The gray takes the rest of him.' };

/** Past the end of the crawl: 25ms a character, and a frame to spare. */
const CRAWL_MS = CUT.text.length * 25 + 50;

function render(lines: (string | StoryLine)[]) {
    const close = vi.fn();
    const loader = {
        peekFace: () => pickPortraitFace(ALAKAZAM, undefined, undefined),
        getFace: async () => pickPortraitFace(ALAKAZAM, undefined, undefined),
        isImageCached: () => true,
        preloadTraits: async () => undefined,
        buildImageUrl: (id: string, variant: PortraitVariant, trait: string) => `blob:${id}/${variant.path}/${trait}`,
    };
    TestBed.configureTestingModule({
        imports: [StoryTextDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: { lines } satisfies StoryTextData },
            { provide: DialogRef, useValue: { close, keydownEvents: EMPTY } },
            { provide: PortraitLoaderService, useValue: loader },
            { provide: LibSoundFxService, useValue: { play: () => undefined } },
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
        close,
        host,
        tick: (ms: number) => {
            vi.advanceTimersByTime(ms);
            fixture.detectChanges();
        },
        press: () => {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
            fixture.detectChanges();
        },
        typed: () => host.querySelector('.story-line:not(.story-line-sizer)')?.textContent?.trim() ?? '',
        line: () => host.querySelector('.story-line-sizer')?.getAttribute('data-text'),
        tag: () => host.querySelector('.speaker-name')?.textContent?.trim() ?? null,
        announced: () => host.querySelector('.speaker-sr')?.textContent?.trim() ?? null,
        grayed: () => host.querySelector('.portrait')?.classList.contains('portrait-cut') ?? false,
        image: () => host.querySelector<HTMLImageElement>('.portrait-image')?.getAttribute('src') ?? null,
        hint: () => host.querySelector('button.advance-hint')!,
    };
}

describe('a line cut off mid-sentence', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    it('types under its speaker, then swaps the nameplate and face in the same box where the words stop', () => {
        const box = render([CUT, NEXT]);
        box.tick(100);
        expect(box.tag()).toBe('Alakazam');
        expect(box.announced()).toBe('Alakazam:');
        expect(box.grayed()).toBe(false);
        const face = box.image();
        expect(face).toContain('0065');

        box.tick(CRAWL_MS);
        expect(box.typed()).toBe(CUT.text);
        // The same box and line: the words stay where they stopped.
        expect(box.line()).toBe(CUT.text);
        expect(box.tag()).toBe('▯▯▯');
        // The live region hears the new name, as it hears any speaker change.
        expect(box.announced()).toBe('▯▯▯:');
        expect(box.host.querySelector('[aria-live="polite"] .speaker-sr')).not.toBeNull();
        // His face stays up, drained of color.
        expect(box.grayed()).toBe(true);
        expect(box.image()).toBe(face);
    });

    it('never shows the ▼ as finished, and the first press after the cut reads on', () => {
        const box = render([CUT, NEXT]);
        box.tick(CRAWL_MS);
        expect(box.hint().classList.contains('cut-off')).toBe(true);
        box.press();
        expect(box.line()).toBe(NEXT.text);
        expect(box.tag()).toBeNull();
        expect(box.hint().classList.contains('cut-off')).toBe(false);
    });

    it('a press during the crawl jumps to the cut, and the next reads on', () => {
        const box = render([CUT, NEXT]);
        box.tick(75);
        expect(box.tag()).toBe('Alakazam');
        box.press();
        expect(box.typed()).toBe(CUT.text);
        expect(box.tag()).toBe('▯▯▯');
        expect(box.grayed()).toBe(true);
        box.press();
        expect(box.line()).toBe(NEXT.text);
    });

    it('closes an unmanaged box when the cut line is the last', () => {
        const box = render([CUT]);
        box.tick(CRAWL_MS);
        box.press();
        expect(box.close).toHaveBeenCalledOnce();
    });

    it('a line with no cut keeps its speaker and finishes as ever', () => {
        const box = render([{ ...CUT, cutOff: undefined }, NEXT]);
        box.tick(CRAWL_MS);
        expect(box.tag()).toBe('Alakazam');
        expect(box.grayed()).toBe(false);
        expect(box.hint().classList.contains('ready')).toBe(true);
        expect(box.hint().classList.contains('cut-off')).toBe(false);
    });

    it('styles the cut: a grayed face, and a ▼ that keeps its unfinished look', () => {
        render([CUT]);
        const styles = (StoryTextDialogComponent as unknown as { ɵcmp: { styles: string[] } }).ɵcmp.styles.join('\n');
        expect(styles).toMatch(/\.portrait-cut[^{]*\.portrait-image[^{]*\{[^}]*grayscale\(1\)/);
        expect(styles).toMatch(/\.advance-hint\.ready\.cut-off[^{]*\{[^}]*animation:\s*none/);
    });
});
