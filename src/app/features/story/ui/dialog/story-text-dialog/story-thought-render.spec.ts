import { afterEach, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { EMPTY } from 'rxjs';
import { LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { StoryTextDialogComponent } from './story-text-dialog.component';
import type { StoryLine, StoryTextData } from './story-text-dialog.component';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { pickPortraitFace } from '../../../../../shared/lib/portraits/portrait-face';
import type { PortraitManifest } from '../../../../../shared/lib/portraits/portrait-manifest';
import en from '../../../../../../../public/i18n/en.json';
import es from '../../../../../../../public/i18n/es.json';
import ja from '../../../../../../../public/i18n/ja.json';

/**
 * A thought line (`StoryLine.thought`, doc 14 §4a; Act 2 review
 * 2026-11-29): the hero's own mind before they answer, drawn apart from
 * speech by more than color. The slot carries the `thought` class (the slant
 * and the dotted rule, on the typed line and its sizer alike), and the name
 * tag and the screen reader's speaker label both say "thinking". The speakers
 * here have no face, so no portrait is looked up.
 */
function render(lines: StoryTextData['lines']) {
    TestBed.configureTestingModule({
        imports: [StoryTextDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: { lines } satisfies StoryTextData },
            { provide: DialogRef, useValue: { close: () => undefined, keydownEvents: EMPTY } },
            { provide: PortraitLoaderService, useValue: {} },
            { provide: LibSoundFxService, useValue: { play: () => undefined } },
            {
                provide: TranslationService,
                useValue: {
                    instant: (key: string, params?: { name?: string }) =>
                        key === 'story.box.thinking' ? `${params?.name}, thinking` : key === 'story.box.speaker' ? `${params?.name}:` : key,
                },
            },
        ],
    });
    const fixture = TestBed.createComponent(StoryTextDialogComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    return {
        host,
        slot: () => host.querySelector('.line-slot')!,
        tag: () => host.querySelector('.speaker-name')?.textContent?.trim() ?? null,
        reader: () => host.querySelector('.speaker-sr')?.textContent?.trim() ?? null,
    };
}

const THOUGHT: StoryLine = { text: '(She is asking us, not him.)', speaker: { name: 'Hero' }, thought: true };
const SAID: StoryLine = { text: 'Come with us.', speaker: { name: 'Hero' } };

describe('the story box draws a thought apart from speech', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('marks the slot as a thought, and says "thinking" on the name tag and to a screen reader', () => {
        const box = render([THOUGHT]);
        expect(box.slot().classList.contains('thought')).toBe(true);
        expect(box.tag()).toBe('Hero, thinking');
        expect(box.reader()).toBe('Hero, thinking:');
        expect(box.host.querySelector('.story-line-sizer')?.getAttribute('data-text')).toBe(THOUGHT.text);
    });

    it('draws a spoken line as speech: no thought class, the plain name', () => {
        const box = render([SAID]);
        expect(box.slot().classList.contains('thought')).toBe(false);
        expect(box.tag()).toBe('Hero');
        expect(box.reader()).toBe('Hero:');
    });

    it('has the "thinking" label in every pack, with the name in it', () => {
        for (const pack of [en, es, ja]) expect(pack.story.box.thinking).toContain('{{name}}');
    });

    it('styles the thought on the slot, by slant and a dotted rule (never color alone), upright in Japanese', () => {
        render([THOUGHT]);
        const styles = (StoryTextDialogComponent as unknown as { ɵcmp: { styles: string[] } }).ɵcmp.styles.join('\n');
        expect(styles).toMatch(/\.line-slot\.thought[^{]*\{[^}]*border-left:[^;]*dotted/);
        expect(styles).toMatch(/\.line-slot\.thought[^{]*>[^{]*\.story-line[^{]*\{[^}]*font-style:\s*italic/);
        expect(styles).toMatch(/\.line-slot\.thought[^{]*:lang\(ja\)[^{]*\{[^}]*font-style:\s*normal/);
    });
});

describe("a thought's face", () => {
    /** A starter's traits as the CDN lists them (Pikachu, 0025, 2026-11-29). */
    const STARTER: PortraitManifest = {
        variants: {
            '0000': {
                path: '0000',
                traits: ['Angry', 'Crying', 'Determined', 'Happy', 'Normal', 'Sad', 'Sigh', 'Stunned', 'Surprised', 'Teary-Eyed', 'Worried'],
            },
        },
    } as unknown as PortraitManifest;
    const FEW: PortraitManifest = { variants: { '0000': { path: '0000', traits: ['Normal', 'Happy'] } } } as unknown as PortraitManifest;

    it('looks inward (Sigh) when thinking, worried when doubtful, stunned when shocked', () => {
        expect(pickPortraitFace(STARTER, undefined, 'Thinking')?.trait).toBe('Sigh');
        expect(pickPortraitFace(STARTER, undefined, 'Doubtful')?.trait).toBe('Worried');
        expect(pickPortraitFace(STARTER, undefined, 'Shocked')?.trait).toBe('Stunned');
    });

    it('falls back to Normal on a species with none of them', () => {
        for (const emotion of ['Thinking', 'Doubtful', 'Shocked']) expect(pickPortraitFace(FEW, undefined, emotion)?.trait).toBe('Normal');
    });
});
