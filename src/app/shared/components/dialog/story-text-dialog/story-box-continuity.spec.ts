import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { StoryTextDialogComponent } from './story-text-dialog.component';
import type { StoryTextData } from './story-text-dialog.component';
import type { PortraitVariant } from '../../../lib/dungeon/dungeon-player/portrait-loader.service';
import { PortraitLoaderService } from '../../../lib/dungeon/dungeon-player/portrait-loader.service';
import { StorySayService } from '../../../../core/services/dialog/story-say.service';

/**
 * Playtest, the owner's own session, on the Tiny Woods guardian cutscene:
 *
 *   "Some of the dialogs when loading a different sprite image are very
 *    jarring … when switching between different bidoof emotions, the dialog
 *    box / sprite box all disappear for a frame and then reappear once the
 *    image loads in."
 *
 *   "The dialog bubbles are interactive/tabbable … the dialog border itself
 *    also gets selected as a third tabbable element, which is odd."
 *
 * Two different faults with one shape: the box was rebuilt when it should
 * have been updated, and it claimed keyboard semantics it did not implement.
 * jsdom cannot see a frame of white, so each assertion below pins the
 * STRUCTURE that made the flash possible — an element that must never be
 * absent between two states, a tab-stop count, a dialog container identity.
 */

/**
 * A portrait loader with a hand-operated clock: nothing resolves until the
 * spec says so, and it can say so for ONE face at a time. Both halves
 * matter — the component's whole point is what it shows in the window
 * between "this line is on screen" and "its face has decoded".
 */
function fakePortraits() {
    const variant: PortraitVariant = {
        id: '0000',
        path: '0000',
        traits: ['Normal', 'Happy', 'Angry'],
    };
    const cached = new Set<string>();
    let pending: { key: string; resolve: () => void }[] = [];
    return {
        cached,
        /**
         * Finish the named loads (all of them when none is named). Drains
         * repeatedly: the component awaits the manifest lookup BEFORE it
         * asks for an image, so the first pass runs while the queue is
         * still empty.
         */
        async settle(...only: string[]): Promise<void> {
            for (let pass = 0; pass < 4; pass++) {
                const held: typeof pending = [];
                for (const load of pending) {
                    if (only.length === 0 || only.includes(load.key)) load.resolve();
                    else held.push(load);
                }
                pending = held;
                await Promise.resolve();
                await Promise.resolve();
            }
        },
        service: {
            peekTraitsForVariant: () => ({ variantId: '0000', variant }),
            isImageCached: (id: string, _v: PortraitVariant, trait: string) =>
                cached.has(`${id}:${trait}`),
            buildImageUrl: (id: string, _v: PortraitVariant, trait: string) =>
                `blob:${id}/${trait}`,
            getTraitsForVariant: async () => ({ variantId: '0000', variant }),
            preloadTraits: (id: string, _v: PortraitVariant, traits: string[]) =>
                new Promise<void>(resolve => {
                    const key = `${id}:${traits[0]}`;
                    pending.push({
                        key,
                        resolve: () => {
                            cached.add(key);
                            resolve();
                        },
                    });
                }),
        },
    };
}

const BIDOOF = { dexNo: 399, name: 'Bidoof' };
const HERO = { dexNo: 1, name: 'Bulbasaur' };

describe('the story box never rebuilds what it can update', () => {
    let portraits: ReturnType<typeof fakePortraits>;

    function render(lines: StoryTextData['lines']) {
        portraits = fakePortraits();
        TestBed.configureTestingModule({
            imports: [StoryTextDialogComponent],
            providers: [
                { provide: DIALOG_DATA, useValue: { lines } satisfies StoryTextData },
                { provide: DialogRef, useValue: { close: () => undefined } },
                { provide: PortraitLoaderService, useValue: portraits.service },
                { provide: LibSoundFxService, useValue: { play: () => undefined } },
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
            ],
        });
        const fixture = TestBed.createComponent(StoryTextDialogComponent);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        return {
            fixture,
            host,
            /** One player interaction: skip the crawl, then move on. */
            click(): void {
                host.querySelector<HTMLElement>('.story-box')!.click();
                fixture.detectChanges();
            },
            /** Skip the crawl AND advance — what reading a line costs. */
            readLine(): void {
                this.click();
                this.click();
            },
        };
    }

    afterEach(() => TestBed.resetTestingModule());

    describe('the portrait box holds its place', () => {
        it('is painted while the first face is still loading', () => {
            const box = render([{ text: 'Yup yup!', speaker: BIDOOF }]);
            // Nothing has resolved yet — and the framed box is already there.
            expect(box.host.querySelector('.portrait')).not.toBeNull();
            expect(box.host.querySelector('.portrait-image')).toBeNull();
        });

        it('survives an emotion swap on the same speaker, face and all', async () => {
            const box = render([
                { text: 'Yup yup!', speaker: { ...BIDOOF, emotion: 'Happy' } },
                { text: 'Ohhh no.', speaker: { ...BIDOOF, emotion: 'Angry' } },
            ]);
            // Only the face on screen. Angry is still in flight — which is
            // the exact moment this is about.
            await portraits.settle('0399:Happy');
            box.fixture.detectChanges();
            const happy = box.host.querySelector<HTMLImageElement>('.portrait-image')!;
            expect(happy.src).toContain('Happy');

            box.readLine();
            // Angry has NOT resolved yet. The box is still painted and the
            // face it already has is still in it — a hole here is the
            // reported flash, and a blank frame is the same hole.
            expect(box.host.querySelector('.portrait')).not.toBeNull();
            expect(box.host.querySelector<HTMLImageElement>('.portrait-image')!.src).toContain(
                'Happy',
            );

            await portraits.settle();
            box.fixture.detectChanges();
            expect(box.host.querySelector<HTMLImageElement>('.portrait-image')!.src).toContain(
                'Angry',
            );
        });

        it('takes the synchronous path once a face is decoded, with no empty frame', async () => {
            const box = render([
                { text: 'Yup yup!', speaker: { ...BIDOOF, emotion: 'Happy' } },
                { text: 'Still me.', speaker: { ...BIDOOF, emotion: 'Happy' } },
            ]);
            await portraits.settle();
            box.fixture.detectChanges();

            box.readLine();
            // No await: the same trait was already decoded, so the second
            // line is painted with its portrait in the tick it appeared.
            expect(box.host.querySelector<HTMLImageElement>('.portrait-image')!.src).toContain(
                'Happy',
            );
        });

        it('blanks — but does not remove — the box when the SPEAKER changes', async () => {
            const box = render([
                { text: 'Yup yup!', speaker: { ...BIDOOF, emotion: 'Happy' } },
                { text: 'Wait…', speaker: HERO },
            ]);
            await portraits.settle('0399:Happy');
            box.fixture.detectChanges();

            box.readLine();
            // Holding Bidoof's face beside the hero's line would be worse
            // than holding nothing; holding NO BOX is what was wrong before.
            expect(box.host.querySelector('.portrait')).not.toBeNull();
            expect(box.host.querySelector('.portrait-image')).toBeNull();
        });

        it('shows no portrait box at all for an unattributed line', () => {
            const box = render(['The wind moves through Tiny Woods.']);
            expect(box.host.querySelector('.portrait')).toBeNull();
        });
    });

    describe('exactly as many tab stops as there are choices', () => {
        /** Everything Tab (and the dialog's roving walk) can land on. */
        function stops(host: HTMLElement): HTMLElement[] {
            return Array.from(
                host.querySelectorAll<HTMLElement>(
                    'button:not([disabled]), [tabindex]:not([tabindex="-1"])',
                ),
            );
        }

        it('does not make the panel itself a tab stop', () => {
            const box = render(['A line with nobody speaking.']);
            expect(box.host.querySelector('.story-box')!.hasAttribute('tabindex')).toBe(false);
        });

        it('offers ONE named control while a line is being read', () => {
            const box = render(['A line with nobody speaking.']);
            const [only, ...rest] = stops(box.host);
            expect(rest).toEqual([]);
            expect(only.classList.contains('advance-hint')).toBe(true);
            // Named, so it is announced and so the pad's single-control
            // branch has something real to click.
            expect(only.getAttribute('aria-label')).toBe('story.box.advance');
        });

        it('offers exactly the options while a choice is open — no third stop', () => {
            const box = render([
                {
                    text: "Take Bidoof's life savings?",
                    choice: {
                        id: 'bidoof-savings',
                        options: [
                            { key: 'take', label: 'Take them' },
                            { key: 'refuse', label: 'Refuse' },
                        ],
                    },
                },
            ]);
            box.click(); // finish the crawl; options render after it
            const open = stops(box.host);
            expect(open).toHaveLength(2);
            expect(open.every(el => el.classList.contains('choice-option'))).toBe(true);
            // The reported third element: the border, tabbable and nameless.
            expect(box.host.querySelector('.story-box')!.hasAttribute('tabindex')).toBe(false);
            expect(box.host.querySelector('.advance-hint')).toBeNull();
        });

        it('claims no listbox it does not implement', () => {
            const box = render([
                {
                    text: 'Well?',
                    choice: { id: 'q', options: [{ key: 'a', label: 'A' }] },
                },
            ]);
            box.click();
            // role="listbox"/"option" promises a roving tabindex and owned
            // arrow keys. This widget has neither — it is a group of
            // commands, and the dialog's walk moves between them.
            expect(box.host.querySelector('[role="listbox"], [role="option"]')).toBeNull();
            expect(box.host.querySelector('.choice-list')!.getAttribute('role')).toBe('group');
        });

        it('moves its ▶ cursor with real DOM focus, so they cannot drift', () => {
            const box = render([
                {
                    text: 'Well?',
                    choice: {
                        id: 'q',
                        options: [
                            { key: 'a', label: 'A' },
                            { key: 'b', label: 'B' },
                        ],
                    },
                },
            ]);
            box.click();
            const options = box.host.querySelectorAll<HTMLElement>('.choice-option');
            options[1].dispatchEvent(new FocusEvent('focus'));
            box.fixture.detectChanges();
            // The cursor is the answer Enter commits, and the walk is what
            // moves focus — reading the cursor from anywhere else is how the
            // pad picked option A while the player was looking at option B.
            expect(options[1].classList.contains('focused')).toBe(true);
            expect(options[0].classList.contains('focused')).toBe(false);
        });
    });
});

/**
 * One box across consecutive beats. The cutscene scripts are written as
 * several `say()` calls with staging between them, and each one used to be
 * its own CDK dialog — the panel and the portrait were genuinely absent for
 * the frames in between.
 */
describe('consecutive story beats share one open box', () => {
    let say: StorySayService;

    function container(): Element | null {
        return document.querySelector('cdk-dialog-container');
    }

    function readBatch(lines: number): void {
        const app = TestBed.inject(ApplicationRef);
        for (let i = 0; i < lines; i++) {
            for (let press = 0; press < 2; press++) {
                document.querySelector<HTMLElement>('.story-box')!.click();
                app.tick();
            }
        }
    }

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                { provide: PortraitLoaderService, useValue: fakePortraits().service },
                { provide: LibSoundFxService, useValue: { play: () => undefined } },
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
            ],
        });
        say = TestBed.inject(StorySayService);
    });

    afterEach(() => {
        say.close();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        TestBed.resetTestingModule();
    });

    it('keeps the SAME container when the next beat follows immediately', async () => {
        const first = say.say(['Who are you.']);
        TestBed.inject(ApplicationRef).tick();
        const opened = container();
        expect(opened).not.toBeNull();

        readBatch(1);
        await first;
        // Same microtask chain as a cutscene's `await say(a); await say(b)`:
        // the close has been scheduled but cannot have run.
        void say.say(['Why are you here!']);
        TestBed.inject(ApplicationRef).tick();
        expect(container()).toBe(opened);
        expect(document.querySelectorAll('cdk-dialog-container')).toHaveLength(1);
    });

    it('swaps the line in place rather than reopening around it', async () => {
        const first = say.say(['Who are you.']);
        TestBed.inject(ApplicationRef).tick();
        readBatch(1);
        await first;
        void say.say(['Why are you here!']);
        TestBed.inject(ApplicationRef).tick();
        // One press finishes the crawl of the line that is already in the
        // box — the same box, with the next sentence in it.
        document.querySelector<HTMLElement>('.story-box')!.click();
        TestBed.inject(ApplicationRef).tick();
        expect(document.querySelector('.story-line')!.textContent).toContain('Why are you here');
    });

    it('DOES close when the beat is followed by staging instead of a line', async () => {
        const first = say.say(['Who are you.']);
        TestBed.inject(ApplicationRef).tick();
        readBatch(1);
        await first;
        // A flash, a walk, a camera pan: anything that yields to a task.
        // Those beats are written for a clear screen and must still get one.
        await new Promise(resolve => setTimeout(resolve, 0));
        TestBed.inject(ApplicationRef).tick();
        expect(container()).toBeNull();
    });

    it('stacks a second box rather than overwriting a beat still being read', async () => {
        // `void say(a)` from an input handler while `await say(b)` runs is
        // two callers talking at once. Swapping the lines would delete a
        // sentence the player has not read yet, so the newcomer gets its own
        // self-closing box on top — the behaviour before the box was shared.
        void say.say(['Who are you.']);
        TestBed.inject(ApplicationRef).tick();
        void say.say(['Why are you here!']);
        TestBed.inject(ApplicationRef).tick();
        expect(document.querySelectorAll('cdk-dialog-container')).toHaveLength(2);
    });

    it('resolves the awaiting caller when the box is closed out from under it', async () => {
        const pending = say.say(['Who are you.']);
        TestBed.inject(ApplicationRef).tick();
        // A scene handoff closes every dialog. A cutscene awaiting this must
        // not hang forever behind a box that no longer exists.
        say.close();
        TestBed.inject(ApplicationRef).tick();
        await expect(pending).resolves.toEqual({});
    });
});
