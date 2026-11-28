import { afterEach, describe, expect, it, vi } from 'vitest';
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
import type { PortraitCoat } from '../../../../../shared/lib/portraits/portrait-face';

/**
 * Every spoken line shows who says it (owner, R6): a speaker with a face
 * shows it, and a speaker with none (a crowd, an unseen voice, a species
 * whose face does not exist or failed) shows the "?" face in the same frame,
 * with the name tag kept. Narration has no frame at all. The face is
 * decoration; the name reaches a screen reader through a visually hidden
 * label beside the line.
 */
const AMPHAROS: PortraitManifest = {
    id: '0181',
    default_variant: '0000',
    variants: { '0000': { id: '0000', path: '0000', traits: ['Normal'] } },
};

interface LoaderPlan {
    /** What `getFace` does for the speaker: answer, answer with nothing, throw, or never answer. */
    face: 'ok' | 'none' | 'throws' | 'pending';
}

function render(lines: (string | StoryLine)[], plan: LoaderPlan = { face: 'ok' }) {
    const getFace = vi.fn(async (_id: string, coat: PortraitCoat | undefined, emotion?: string) => {
        if (plan.face === 'none') return undefined;
        if (plan.face === 'throws') throw new Error('offline');
        if (plan.face === 'pending') return new Promise<never>(() => undefined);
        return pickPortraitFace(AMPHAROS, coat, emotion);
    });
    const loader = {
        peekFace: () => undefined,
        getFace,
        isImageCached: () => false,
        preloadTraits: async () => undefined,
        buildImageUrl: (id: string, variant: PortraitVariant, trait: string) => `blob:${id}/${variant.path}/${trait}`,
    };
    TestBed.configureTestingModule({
        imports: [StoryTextDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: { lines } satisfies StoryTextData },
            { provide: DialogRef, useValue: { close: () => undefined, keydownEvents: EMPTY } },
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
    const settle = async (): Promise<void> => {
        for (let pass = 0; pass < 4; pass++) await Promise.resolve();
        fixture.detectChanges();
    };
    const press = (key: 'Enter' | ' '): void => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key, code: key === ' ' ? 'Space' : 'Enter', bubbles: true }));
        fixture.detectChanges();
    };
    return {
        fixture,
        host,
        getFace,
        settle,
        press,
        frame: () => host.querySelector('.portrait-frame'),
        unknown: () => host.querySelector('.portrait .portrait-unknown-glyph')?.textContent?.trim() ?? null,
        image: () => host.querySelector<HTMLImageElement>('.portrait-image')?.src ?? null,
        tag: () => host.querySelector('.speaker-name')?.textContent?.trim() ?? null,
        announced: () => host.querySelector('.speaker-sr')?.textContent?.trim() ?? null,
        line: () => host.querySelector('.story-line-sizer')?.getAttribute('data-text'),
    };
}

describe('every spoken line shows who says it', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('a voice with no face gets the "?" face and its name, and asks the loader for nothing', async () => {
        const box = render([{ text: 'Nib.', speaker: { name: 'Everyone' } }]);
        await box.settle();
        expect(box.frame()).not.toBeNull();
        expect(box.unknown()).toBe('?');
        expect(box.image()).toBeNull();
        expect(box.tag()).toBe('Everyone');
        expect(box.getFace).not.toHaveBeenCalled();
    });

    it('a species with no face, or one that failed, gets the "?" face too', async () => {
        for (const face of ['none', 'throws'] as const) {
            const box = render([{ text: 'Hm.', speaker: { dexNo: 181, name: 'Ampharos' } }], { face });
            await box.settle();
            expect(box.unknown(), face).toBe('?');
            expect(box.tag(), face).toBe('Ampharos');
            TestBed.resetTestingModule();
        }
    });

    it('never flashes "?" while a face is on its way: the box stays blank', async () => {
        const box = render([{ text: 'Hm.', speaker: { dexNo: 181, name: 'Ampharos' } }], { face: 'pending' });
        await box.settle();
        expect(box.frame()).not.toBeNull();
        expect(box.unknown()).toBeNull();
        expect(box.image()).toBeNull();
    });

    it('a face that loads replaces the "?" of the voice before it', async () => {
        const box = render([
            { text: 'Nib.', speaker: { name: 'Everyone' } },
            { text: '…Oh.', speaker: { dexNo: 181, name: 'Ampharos' } },
        ]);
        await box.settle();
        expect(box.unknown()).toBe('?');
        box.press('Enter'); // finish the crawl
        box.press('Enter'); // read on
        await box.settle();
        expect(box.line()).toBe('…Oh.');
        expect(box.unknown()).toBeNull();
        expect(box.image()).toBe('blob:0181/0000/Normal');
    });

    it('never asks for portrait 0000, the placeholder Bulbasaur', async () => {
        const box = render([{ text: '…', speaker: { dexNo: 0, name: 'Someone' } }]);
        await box.settle();
        expect(box.getFace).not.toHaveBeenCalled();
        expect(box.unknown()).toBe('?');
    });

    it('narration has no frame and no name', async () => {
        const box = render(['The guild hall.']);
        await box.settle();
        expect(box.frame()).toBeNull();
        expect(box.announced()).toBeNull();
    });

    it('announces the speaker by name to a screen reader, outside the typed line', async () => {
        const box = render([{ text: 'Nib.', speaker: { name: 'Everyone' } }]);
        await box.settle();
        const label = box.host.querySelector('.speaker-sr')!;
        expect(label.textContent?.trim()).toBe('Everyone:');
        expect(label.classList).toContain('sr-only');
        expect(label.closest('[aria-hidden="true"]')).toBeNull();
        // Inside the box's live region, so it is read with the line.
        expect(label.closest('[aria-live="polite"]')).not.toBeNull();
        // The face and its tag stay decoration.
        expect(box.frame()!.getAttribute('aria-hidden')).toBe('true');
        expect(box.host.querySelector('.story-line:not(.story-line-sizer)')!.textContent).not.toContain('Everyone');
    });

    it('adds no tab stop: the one control is still the ▼', async () => {
        const box = render([{ text: 'Nib.', speaker: { name: 'Everyone' } }]);
        await box.settle();
        const focusable = box.host.querySelectorAll('button, [tabindex]:not([tabindex="-1"]), a[href], input, select, textarea');
        expect([...focusable].map(el => el.className)).toEqual([expect.stringContaining('advance-hint')]);
    });
});
