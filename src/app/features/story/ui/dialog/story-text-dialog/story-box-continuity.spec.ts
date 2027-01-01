import { HOLD_READS_ON_ATTR } from '../../../../../shared/lib/input/confirm-hold';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { EMPTY } from 'rxjs';
import { LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { StoryTextDialogComponent } from './story-text-dialog.component';
import type { StoryTextData } from './story-text-dialog.component';
import type { PortraitVariant } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { pickPortraitFace } from '../../../../../shared/lib/portraits/portrait-face';
import { SceneLoadingService } from '../../../../../core/services/scene/scene-loading.service';
import { StorySayService } from '../../../services/story-say.service';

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
            peekFace: (_id: string, _coat: unknown, emotion?: string) =>
                pickPortraitFace({ id: '', default_variant: '0000', variants: { '0000': variant } }, undefined, emotion),
            isImageCached: (id: string, _v: PortraitVariant, trait: string) =>
                cached.has(`${id}:${trait}`),
            buildImageUrl: (id: string, _v: PortraitVariant, trait: string) =>
                `blob:${id}/${trait}`,
            getFace: async (_id: string, _coat: unknown, emotion?: string) =>
                pickPortraitFace({ id: '', default_variant: '0000', variants: { '0000': variant } }, undefined, emotion),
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

/**
 * The same loader AFTER a cutscene's up-front warm (`preloadPortraitsFor`):
 * every emotion is already decoded, so the component's synchronous path is
 * available for all of them. That is the state the scenes actually run in,
 * and the state in which a flicker can only come from the box being rebuilt.
 */
function warmPortraits() {
    const variant: PortraitVariant = {
        id: '0000',
        path: '0000',
        traits: ['Normal', 'Happy', 'Angry'],
    };
    return {
        peekFace: (_id: string, _coat: unknown, emotion?: string) =>
                pickPortraitFace({ id: '', default_variant: '0000', variants: { '0000': variant } }, undefined, emotion),
        isImageCached: () => true,
        buildImageUrl: (id: string, _v: PortraitVariant, trait: string) => `blob:${id}/${trait}`,
        getFace: async (_id: string, _coat: unknown, emotion?: string) =>
                pickPortraitFace({ id: '', default_variant: '0000', variants: { '0000': variant } }, undefined, emotion),
        preloadTraits: async () => undefined,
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
                { provide: DialogRef, useValue: { close: () => undefined, keydownEvents: EMPTY } },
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
            // A held press reads on into the next box (`HOLD_READS_ON_ATTR`).
            expect(only.getAttribute(HOLD_READS_ON_ATTR)).toBe('story');
            // Named, so it is announced and so the pad's single-control
            // branch has something real to click.
            expect(only.getAttribute('aria-label')).toBe('story.box.advance');
            // Not a question: the e2e reader may press it through.
            expect(only.hasAttribute('data-prompt')).toBe(false);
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
    describe('identical consecutive lines are still two lines', () => {
        it('numbers every line it shows on the sizer, batches included', () => {
            // The guardian outro: the same box of dots three times, one
            // speaker, every node reused. The serial is what a reader
            // (the e2e suite's `lineState`) can tell them apart by.
            const dots = '..............................';
            const box = render([
                { text: dots, speaker: BIDOOF },
                { text: dots, speaker: BIDOOF },
            ]);
            const sizer = box.host.querySelector('.story-line-sizer')!;
            const first = Number(sizer.getAttribute('data-line'));
            box.readLine();
            expect(box.host.querySelector('.story-line-sizer')).toBe(sizer);
            expect(sizer.getAttribute('data-text')).toBe(dots);
            expect(Number(sizer.getAttribute('data-line'))).toBe(first + 1);

            void box.fixture.componentInstance.play([{ text: dots, speaker: BIDOOF }]);
            box.fixture.detectChanges();
            expect(Number(box.host.querySelector('.story-line-sizer')!.getAttribute('data-line'))).toBe(first + 2);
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

/**
 * A held NPC passage after the "are you Anthony?" choice: a 400ms beat,
 * then the NPC's reply at `Angry`, the "!" over the hero, another beat,
 * then their last line. Every one of those gaps is a macrotask, so the
 * scheduled close ran in each of them and the next line built a fresh
 * dialog — the reported portrait flicker around AKHTOOP.
 *
 * The gaps are PUNCTUATION, not staging, and only the script knows that, so
 * the script says so with `hold()`. These pin both halves of that: held
 * pauses keep the panel (and the live `<img>`) alive, and releasing the hold
 * puts the ordinary close back so the walk-off after it still gets a clear
 * screen.
 */
describe('a held passage survives the pauses inside it', () => {
    let say: StorySayService;

    const PARTNER = { dexNo: 399, name: 'Bidoof' };
    const line = (text: string, emotion: string) => ({
        text,
        speaker: { ...PARTNER, emotion },
    });

    function tick(): void {
        TestBed.inject(ApplicationRef).tick();
    }

    function container(): Element | null {
        return document.querySelector('cdk-dialog-container');
    }

    function portrait(): HTMLImageElement | null {
        return document.querySelector<HTMLImageElement>('.portrait-image');
    }

    /** One whole task with nothing being said — what used to close the box. */
    function macrotask(): Promise<void> {
        return new Promise(resolve => setTimeout(resolve, 0));
    }

    /**
     * Let the scene get as far as it can. Two tasks, not one: the passage
     * only queues ITS next `setTimeout` once the batch it was reading has
     * resolved, so a single task lands the spec between the two.
     */
    async function settle(): Promise<void> {
        await macrotask();
        await macrotask();
        tick();
    }

    function readBatch(lines: number): void {
        for (let i = 0; i < lines; i++) {
            for (let press = 0; press < 2; press++) {
                document.querySelector<HTMLElement>('.story-box')!.click();
                tick();
            }
        }
    }

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                { provide: PortraitLoaderService, useValue: warmPortraits() },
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

    it('swaps emotion on a live <img> instead of rebuilding the dialog', async () => {
        // Beat 4: the choice, outside the hold — the scene's shape exactly.
        const question = say.say([line('Hey. Is your name Anthony?', 'Normal')]);
        tick();
        const opened = container();
        const face = portrait();
        expect(opened).not.toBeNull();
        expect(face!.src).toContain('Normal');
        readBatch(1);
        await question;

        // Beat 5a, held: wait → "AKHTOOP." at Angry → the '!' → wait → the
        // last line back at Normal. TWO pauses and a beat in between, which
        // is the part a single cancel-on-entry cannot cover: the first line
        // resolving inside the hold is what used to arm the next close.
        const passage = say.hold(async () => {
            await macrotask();
            await say.say([line('AKHTOOP.', 'Angry')]);
            await macrotask();
            await say.say([line('Best of luck.', 'Normal')]);
        });

        // Through the first pause: the panel is still the one we opened.
        await settle();
        expect(container()).toBe(opened);
        // Same dialog, same element, new `src`. Node identity IS the
        // assertion: jsdom cannot see a blank frame, but an element that
        // was never replaced cannot have had one.
        expect(portrait()).toBe(face);
        expect(face!.src).toContain('Angry');
        readBatch(1);

        // …and through the second, with the emotion swapping back.
        await settle();
        expect(container()).toBe(opened);
        expect(portrait()).toBe(face);
        expect(face!.src).toContain('Normal');
        readBatch(1);
        await passage;
    });

    it('puts the close back once the passage ends', async () => {
        const passage = say.hold(async () => {
            const beat = say.say([line('Best of luck.', 'Normal')]);
            tick();
            readBatch(1);
            await beat;
            // Mid-passage: the pause before the next line must not close it.
            await macrotask();
            tick();
            expect(container()).not.toBeNull();
        });
        await passage;

        // Out of the passage, the walk-off is staging again and the beat it
        // was written for is a clear screen.
        await macrotask();
        tick();
        expect(container()).toBeNull();
    });

    it('a held box goes once read when the game loop has stopped: its next line never comes', async () => {
        const loading = TestBed.inject(SceneLoadingService);
        let nextLine!: () => void;
        const passage = say.hold(async () => {
            await say.say([line('Best of luck.', 'Normal')]);
            await new Promise<void>(resolve => (nextLine = resolve));
        });
        tick();
        loading.loopStopped();
        tick();
        // Still being read: it stays.
        expect(container()).not.toBeNull();
        readBatch(1);
        await macrotask();
        tick();
        expect(container()).toBeNull();
        nextLine();
        await passage;
        loading.loopResumed();
    });

    it('releases the hold when the passage throws', async () => {
        const beat = say.say([line('Who are you.', 'Normal')]);
        tick();
        readBatch(1);
        await beat;

        await expect(
            say.hold(async () => {
                throw new Error('a beat blew up');
            }),
        ).rejects.toThrow('a beat blew up');

        // A pinned-open box would outlive the whole rest of the scene.
        await macrotask();
        tick();
        expect(container()).toBeNull();
    });

    it('does not close a box that is still being read', async () => {
        // A held passage released from OUTSIDE the reading (a `bounded()`
        // deadline firing while the player is mid-sentence) re-arms the
        // close. It must not take the line away from them.
        const reading = say.say([line('Hey. Is your name Anthony?', 'Normal')]);
        tick();
        await say.hold(async () => undefined);
        await macrotask();
        tick();
        expect(container()).not.toBeNull();
        readBatch(1);
        await reading;
    });
});
