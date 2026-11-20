import { firstValueFrom } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { enText } from '../en-pack';
import { fakeDialogService } from './dialog';
import { ManualTimer } from './manual-timer';
import { makeElementsVisible } from './offset-parent';
import { settle } from './settle';
import { enTranslation, keyEchoTranslation } from './translation';

/**
 * The shared fakes hold the contracts their callers assert against, so a
 * change to one breaks here first rather than in a spec that only uses it.
 */
describe('shared spec fakes', () => {
    describe('keyEchoTranslation', () => {
        it('reads a key as itself, with its params as JSON when there are any', () => {
            const t = keyEchoTranslation();
            expect(t.instant('story.x')).toBe('story.x');
            expect(t.instant('story.x', {})).toBe('story.x');
            expect(t.instant('story.x', { count: 2 })).toBe('story.x {"count":2}');
            expect(t.getCurrentLang()).toBe('en');
            expect(t.instant).toHaveBeenCalledTimes(3);
        });

        it('answers get() with the same line', async () => {
            expect(await firstValueFrom(keyEchoTranslation().get('story.y', { n: 1 }))).toBe('story.y {"n":1}');
        });
    });

    describe('enTranslation', () => {
        it('reads the shipped English, params filled and unfilled ones empty', () => {
            const t = enTranslation();
            const key = 'story.wiki.comments.inReplyTo';
            expect(enText(key)).toMatch(/\{\{\s*name\s*\}\}/);
            expect(t.instant(key, { name: 'Munchlax' })).toContain('Munchlax');
            expect(t.instant(key)).not.toContain('{{');
        });

        it('throws on a key with no English string', () => {
            expect(() => enTranslation().instant('story.no.such.key')).toThrow('missing en.json key: story.no.such.key');
        });
    });

    describe('fakeDialogService', () => {
        it('defaults to no dialog open, a declined confirm and an open that closes at once', async () => {
            const dialogs = fakeDialogService();
            expect(dialogs.hasOpenDialogs()).toBe(false);
            expect(dialogs.drivesInput(document.body)).toBe(false);
            expect(dialogs.inputPane()).toBeNull();
            expect(await dialogs.confirm({})).toBe(false);
            const ref = dialogs.open(class {});
            expect(await firstValueFrom(ref.closed)).toBeUndefined();
            expect(dialogs.open).toHaveBeenCalledTimes(1);
        });

        it('takes an override for the one method a case needs', async () => {
            const dialogs = fakeDialogService({ confirm: vi.fn(async () => true) });
            expect(await dialogs.confirm({})).toBe(true);
        });
    });

    describe('makeElementsVisible', () => {
        it('gives an attached element its parent as offsetParent, and the undo puts jsdom back', () => {
            const parent = document.createElement('div');
            const child = parent.appendChild(document.createElement('button'));
            expect(child.offsetParent).toBeNull();
            const restore = makeElementsVisible();
            try {
                expect(child.offsetParent).toBe(parent);
            } finally {
                restore();
            }
            expect(child.offsetParent).toBeNull();
        });
    });

    describe('settle', () => {
        it('lets a resolved chain land, re-rendering after each pass', async () => {
            const fixture = { detectChanges: vi.fn() };
            let landed = false;
            void Promise.resolve()
                .then(() => undefined)
                .then(() => (landed = true));
            await settle(fixture, 2);
            expect(landed).toBe(true);
            expect(fixture.detectChanges).toHaveBeenCalledTimes(2);
        });
    });

    describe('ManualTimer', () => {
        it('fires nothing until advanced, then each callback at its time, earliest first', () => {
            const timer = new ManualTimer();
            const fired: string[] = [];
            timer.set(() => fired.push('late'), 30);
            timer.set(() => fired.push('early'), 10);
            const cleared = timer.set(() => fired.push('cleared'), 5);
            timer.clear(cleared);
            expect(timer.pending).toBe(2);
            timer.advance(9);
            expect(fired).toEqual([]);
            timer.advance(1);
            expect(fired).toEqual(['early']);
            timer.advance(100);
            expect(fired).toEqual(['early', 'late']);
            expect(timer.pending).toBe(0);
        });

        it('counts from its own now, and runs a callback set while firing if it falls due in the same advance', () => {
            const timer = new ManualTimer();
            const fired: number[] = [];
            timer.advance(50);
            timer.set(() => {
                fired.push(1);
                timer.set(() => fired.push(2), 5);
            }, 10);
            timer.advance(14);
            expect(fired).toEqual([1]);
            timer.advance(1);
            expect(fired).toEqual([1, 2]);
        });
    });
});
