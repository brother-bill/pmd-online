import { afterEach, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { EMPTY } from 'rxjs';
import { LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { StoryTextDialogComponent } from './story-text-dialog.component';
import type { StoryTextData } from './story-text-dialog.component';
import type { PortraitManifest, PortraitVariant } from '../../../../../shared/lib/dungeon/dungeon-player/portrait-loader.service';
import { PortraitLoaderService } from '../../../../../shared/lib/dungeon/dungeon-player/portrait-loader.service';
import { pickPortraitFace } from '../../../../../shared/lib/dungeon/dungeon-player/portrait-face';
import type { PortraitCoat } from '../../../../../shared/lib/dungeon/dungeon-player/portrait-face';

/**
 * The box shows the speaker's face in the speaker's coat (owner,
 * 2026-10-23: the square's blue Psyduck talked with the yellow face).
 */
const TRAITS = ['Normal', 'Determined', 'Happy'];
const PSYDUCK: PortraitManifest = {
    id: '0054',
    default_variant: '0000',
    variants: {
        '0000': { id: '0000', path: '0000', traits: TRAITS },
        '0000/0001': { id: '0000/0001', path: '0000_0001', traits: ['Normal', 'Happy'] },
    },
};

const loader = {
    peekFace: () => undefined,
    getFace: async (_id: string, coat: PortraitCoat | undefined, emotion?: string) =>
        pickPortraitFace(PSYDUCK, coat, emotion),
    isImageCached: () => false,
    preloadTraits: async () => undefined,
    buildImageUrl: (id: string, variant: PortraitVariant, trait: string) => `blob:${id}/${variant.path}/${trait}`,
};

async function faceOf(lines: StoryTextData['lines']): Promise<string | undefined> {
    TestBed.configureTestingModule({
        imports: [StoryTextDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: { lines } satisfies StoryTextData },
            { provide: DialogRef, useValue: { close: () => undefined, keydownEvents: EMPTY } },
            { provide: PortraitLoaderService, useValue: loader },
            { provide: LibSoundFxService, useValue: { play: () => undefined } },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
        ],
    });
    const fixture = TestBed.createComponent(StoryTextDialogComponent);
    fixture.detectChanges();
    for (let pass = 0; pass < 4; pass++) await Promise.resolve();
    fixture.detectChanges();
    return (fixture.nativeElement as HTMLElement).querySelector<HTMLImageElement>('.portrait-image')?.src;
}

describe('the story box wears the speaker’s coat', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('shows the blue Psyduck’s blue face', async () => {
        const src = await faceOf([
            { text: 'Quack.', speaker: { dexNo: 54, name: 'Psyduck', emotion: 'Normal', variant: { shiny: true, variantId: '0000/0001' } } },
        ]);
        expect(src).toBe('blob:0054/0000_0001/Normal');
    });

    it('keeps the coat when the emotion is missing from it (its own Normal, not the yellow Determined)', async () => {
        const src = await faceOf([
            { text: 'Hm!', speaker: { dexNo: 54, name: 'Psyduck', emotion: 'Determined', variant: { shiny: true } } },
        ]);
        expect(src).toBe('blob:0054/0000_0001/Normal');
    });

    it('leaves a plain speaker on the base face', async () => {
        const src = await faceOf([{ text: 'Quack.', speaker: { dexNo: 54, name: 'Psyduck', emotion: 'Determined' } }]);
        expect(src).toBe('blob:0054/0000/Determined');
    });
});
