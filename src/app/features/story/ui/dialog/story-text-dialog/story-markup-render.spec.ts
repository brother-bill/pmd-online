import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { EMPTY } from 'rxjs';
import { LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { StoryTextDialogComponent } from './story-text-dialog.component';
import type { StoryTextData } from './story-text-dialog.component';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { plainStoryText } from './story-markup';

/**
 * The box's inline markup as a player and a screen reader meet it (#5072
 * R32): the tags never reach the page, a key term is a `<mark>` in its own
 * class, a newline survives to the typed line and the sizer, and the
 * typewriter types the words, not the tags (one character every CHAR_MS).
 */
const CHAR_MS = 25;
const LINE = 'Every Keeper holds a [key]Refrain[/key]. [key]A song a place uses[/key]\nto remember what it is.';
const PLAIN = plainStoryText(LINE);

function render(lines: StoryTextData['lines']) {
    TestBed.configureTestingModule({
        imports: [StoryTextDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: { lines } satisfies StoryTextData },
            { provide: DialogRef, useValue: { close: () => undefined, keydownEvents: EMPTY } },
            { provide: PortraitLoaderService, useValue: {} },
            { provide: LibSoundFxService, useValue: { play: () => undefined } },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
        ],
    });
    const fixture = TestBed.createComponent(StoryTextDialogComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    return {
        host,
        type(ms: number) {
            vi.advanceTimersByTime(ms);
            fixture.detectChanges();
        },
        typed: () => host.querySelector('.story-line:not(.story-line-sizer)')?.textContent ?? '',
        sizer: () => host.querySelector('.story-line-sizer')?.getAttribute('data-text') ?? null,
        marks: () => [...host.querySelectorAll('.story-line:not(.story-line-sizer) mark.key-term')].map(el => el.textContent),
        buyer: () => [...host.querySelectorAll('.story-line:not(.story-line-sizer) mark.buyer-term')].map(el => el.textContent),
        ready: () => host.querySelector('.advance-hint')?.classList.contains('ready') ?? false,
    };
}

describe('the story box draws its inline markup', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
        vi.useRealTimers();
        TestBed.resetTestingModule();
    });

    it('sizes the slot to the whole line without its tags, newline kept, from the first frame', () => {
        const box = render([LINE]);
        expect(box.sizer()).toBe(PLAIN);
        expect(PLAIN).toBe('Every Keeper holds a Refrain. A song a place uses\nto remember what it is.');
    });

    it('types the words, never a tag: every frame shows a prefix of the plain line', () => {
        const box = render([LINE]);
        for (let at = 0; at < PLAIN.length; at += 7) {
            box.type(CHAR_MS * 7);
            const shown = box.typed();
            expect(PLAIN.startsWith(shown), shown).toBe(true);
            expect(shown).not.toMatch(/\[\/?key\]/);
        }
    });

    it('finishes after one tick per visible character, not per character of markup', () => {
        const box = render([LINE]);
        box.type(CHAR_MS * (PLAIN.length - 1));
        expect(box.ready()).toBe(false);
        box.type(CHAR_MS * 2);
        expect(box.ready()).toBe(true);
        expect(box.typed()).toBe(PLAIN);
    });

    it('draws each key term as a mark, and the rest as plain text', () => {
        const box = render([LINE]);
        box.type(CHAR_MS * (PLAIN.length + 1));
        expect(box.marks()).toEqual(['Refrain', 'A song a place uses']);
        expect(box.host.querySelector('.item-text')).toBeNull();
    });

    it('still draws an item in the item gold', () => {
        const box = render(['Your charter: [item]a Badge[/item].']);
        box.type(CHAR_MS * 40);
        expect(box.host.querySelector('.item-text')?.textContent).toBe('a Badge');
        expect(box.marks()).toEqual([]);
        expect(box.typed()).toBe('Your charter: a Badge.');
    });

    it('draws the buyer as a mark of its own class, never as a key term (owner 2026-11-29)', () => {
        const line = "It's [buyer]the buyer[/buyer]. It took [key]a name[/key].";
        const box = render([line]);
        box.type(CHAR_MS * (plainStoryText(line).length + 1));
        expect(box.buyer()).toEqual(['the buyer']);
        expect(box.marks()).toEqual(['a name']);
        expect(box.typed()).toBe("It's the buyer. It took a name.");
        expect(box.sizer()).toBe("It's the buyer. It took a name.");
    });
});
