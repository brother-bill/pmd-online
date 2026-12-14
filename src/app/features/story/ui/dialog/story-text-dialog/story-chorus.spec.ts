import { afterEach, describe, expect, it, vi } from 'vitest';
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
import { STORY_CHORUS, placeStoryChorus, storyChorusRowWidth } from './story-portrait-placement';

/**
 * A chorus (`StoryLine.chorus`, doc 71 §7: the town's Lamp oath): one box,
 * every speaker's face in a row in their own coat, the line typed once, and
 * "Everyone" on the name tag and in the screen reader's speaker label.
 */
const MANIFESTS: Readonly<Record<string, PortraitManifest>> = {
    '0054': {
        id: '0054',
        default_variant: '0000',
        variants: {
            '0000': { id: '0000', path: '0000', traits: ['Normal', 'Happy'] },
            '0000/0001': { id: '0000/0001', path: '0000_0001', traits: ['Normal', 'Happy'] },
        },
    },
    '0181': { id: '0181', default_variant: '0000', variants: { '0000': { id: '0000', path: '0000', traits: ['Normal', 'Happy'] } } },
};

const PSYDUCK: StorySpeaker = { dexNo: 54, name: 'Psyduck', emotion: 'Happy', species: 'Psyduck' };
const BLUE_PSYDUCK: StorySpeaker = { ...PSYDUCK, variant: { shiny: true, variantId: '0000/0001' }, who: 'blue' };
const AMPHAROS: StorySpeaker = { dexNo: 181, name: 'Ampharos', emotion: 'Happy', species: 'Ampharos' };
const NOBODY: StorySpeaker = { name: 'A voice' };

function render(lines: (string | StoryLine)[]) {
    const getFace = vi.fn(async (id: string, coat: PortraitCoat | undefined, emotion?: string) => {
        const manifest = MANIFESTS[id];
        return manifest ? pickPortraitFace(manifest, coat, emotion) : undefined;
    });
    const play = vi.fn();
    TestBed.configureTestingModule({
        imports: [StoryTextDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: { lines } satisfies StoryTextData },
            { provide: DialogRef, useValue: { close: () => undefined, keydownEvents: EMPTY } },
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
            { provide: LibSoundFxService, useValue: { play } },
            {
                provide: TranslationService,
                useValue: {
                    instant: (key: string, params?: Record<string, string>) =>
                        key === 'story.box.chorus' ? 'Everyone' : key === 'story.box.speaker' ? `${params?.['name']}:` : key,
                },
            },
        ],
    });
    const fixture = TestBed.createComponent(StoryTextDialogComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    return {
        host,
        getFace,
        play,
        settle: async (): Promise<void> => {
            for (let pass = 0; pass < 6; pass++) await Promise.resolve();
            fixture.detectChanges();
        },
        press: (): void => {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
            fixture.detectChanges();
        },
        faces: () => [...host.querySelectorAll('.chorus-row .chorus-face')],
        images: () => [...host.querySelectorAll<HTMLImageElement>('.chorus-row .portrait-image')].map(img => img.getAttribute('src')),
        tag: () => host.querySelector('.speaker-name')?.textContent?.trim() ?? null,
        label: () => host.querySelector('.speaker-sr')?.textContent?.trim() ?? null,
        typed: () => host.querySelector('.story-line:not(.story-line-sizer)')?.textContent ?? '',
    };
}

describe('the story box says a chorus in unison', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('draws every face in one row, in order, each in its own coat, and a faceless voice as "?"', async () => {
        const box = render([{ text: 'While one lamp is lit, nothing lit is lost.', chorus: [PSYDUCK, BLUE_PSYDUCK, AMPHAROS, NOBODY] }]);
        await box.settle();
        expect(box.faces()).toHaveLength(4);
        expect(box.images()).toEqual(['blob:0054/0000/Happy', 'blob:0054/0000_0001/Happy', 'blob:0181/0000/Happy']);
        expect(box.faces()[3].querySelector('.portrait-unknown-glyph')?.textContent?.trim()).toBe('?');
        // The row is the faces: no lone speaker's frame beside it, and it is decoration.
        expect(box.host.querySelector('.portrait-frame')).toBeNull();
        expect(box.host.querySelector('.chorus-frame')?.getAttribute('aria-hidden')).toBe('true');
    });

    it('names the speaker "Everyone" on the tag and to a screen reader', async () => {
        const box = render([{ text: 'Together.', chorus: [PSYDUCK, AMPHAROS] }]);
        await box.settle();
        expect(box.tag()).toBe('Everyone');
        expect(box.label()).toBe('Everyone:');
    });

    it('types the line once, for all of them', async () => {
        const box = render([{ text: 'As one.', chorus: [PSYDUCK, BLUE_PSYDUCK, AMPHAROS] }]);
        box.press();
        await box.settle();
        expect(box.typed()).toBe('As one.');
        expect(box.host.querySelector('.story-line-sizer')?.getAttribute('data-text')).toBe('As one.');
    });

    it('draws the chorus when a line names a lone speaker too', async () => {
        const box = render([{ text: 'Both.', speaker: AMPHAROS, chorus: [PSYDUCK, AMPHAROS] }]);
        await box.settle();
        expect(box.faces()).toHaveLength(2);
        expect(box.host.querySelector('.portrait-frame')).toBeNull();
        expect(box.tag()).toBe('Everyone');
    });

    it('fetches the next chorus’s faces while the line before it is read, and hands back to a lone speaker after', async () => {
        const box = render([
            { text: 'First.', speaker: AMPHAROS },
            { text: 'All of us.', chorus: [PSYDUCK, BLUE_PSYDUCK] },
            { text: 'Then me.', speaker: AMPHAROS },
        ]);
        await box.settle();
        expect(box.getFace).toHaveBeenCalledWith('0054', undefined, 'Happy');
        expect(box.getFace).toHaveBeenCalledWith('0054', BLUE_PSYDUCK.variant, 'Happy');
        box.press();
        box.press();
        await box.settle();
        expect(box.faces()).toHaveLength(2);
        box.press();
        box.press();
        await box.settle();
        expect(box.faces()).toHaveLength(0);
        expect(box.host.querySelector('.portrait-frame')).not.toBeNull();
        expect(box.tag()).toBe('Ampharos');
    });
});

describe('placeStoryChorus — how big the faces are', () => {
    it('keeps the largest face when the whole chorus fits its rows', () => {
        expect(placeStoryChorus(4, 600, false)).toEqual({ size: STORY_CHORUS.sizes[0], perRow: 4 });
    });

    it('shrinks the faces before it wraps onto a second row', () => {
        // Eleven in a 600px box: a row of 56 holds 10, of 48 holds 11.
        expect(placeStoryChorus(11, 600, false)).toEqual({ size: 48, perRow: 11 });
        // The festival's fourteen do not fit one row even at 40: they wrap there, spread 7 and 7 (13 fit).
        expect(placeStoryChorus(14, 600, false)).toEqual({ size: 40, perRow: 7 });
        expect(storyChorusRowWidth({ size: 40, perRow: 7 })).toBe(7 * 44 - 4);
    });

    it('wraps at the smallest face when even that does not fit (a phone held upright, a big UI size)', () => {
        const narrow = placeStoryChorus(14, 226, true);
        expect(narrow.size).toBe(STORY_CHORUS.compactSizes.at(-1));
        // Six fit across; three rows of five, not 6, 6 and 2.
        expect(narrow.perRow).toBe(5);
        expect(Math.ceil(14 / narrow.perRow)).toBeGreaterThan(STORY_CHORUS.maxRows);
    });

    it('keeps a phone held sideways to one row by shrinking the faces', () => {
        // 844px wide at the minimum magnification leaves ~576 design px: 14 at 40 do not fit one row, at 32 they do.
        expect(placeStoryChorus(14, 576, true)).toEqual({ size: 32, perRow: 14 });
    });

    it('never puts fewer than one face on a row', () => {
        expect(placeStoryChorus(3, 10, true).perRow).toBe(1);
    });
});
