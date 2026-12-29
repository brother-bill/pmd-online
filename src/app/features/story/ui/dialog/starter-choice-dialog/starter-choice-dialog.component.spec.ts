import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { CHOOSABLE_STARTER_SPECIES, QUIZ_NATURES, QUIZ_NEWCOMERS, QUIZ_STARTERS } from '../../../scenes/personality-quiz/quiz-sitting';
import { tableLeaning } from '../../../scenes/personality-quiz/starter-gender';
import { StarterChoiceDialogComponent } from './starter-choice-dialog.component';
import type { StarterChoiceData, StarterChoiceResult } from './starter-choice-dialog.component';
import { enText } from '../../../../../../testing/en-pack';
import { HELD_CONFIRMS } from '../../../../../../testing/held-confirm';

/**
 * The quiz's starter choice (owner 2026-12-02): both Pokémon of the nature
 * and its newcomer (owner 2026-12-22) side by side, each with the gender the
 * nature gives it as an icon; "None of these, let me choose" opens every
 * starter, every tile with its icon too. "Start as …?" offers Male and Female
 * either way (owner 2026-12-23; the cards since 2026-12-27). Opened through the REAL `DialogService`
 * and a real `LibGamepadService`, as the partner pick's spec does, so the
 * keyboard, the pad and a pointer each reach it through the dialog layer.
 * Rendered against the real en.json.
 */

function lookup(key: string, params?: Record<string, unknown>): string {
    return enText(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(params?.[name] ?? `{{${name}}}`));
}

const explodingHttp = {
    get: () => {
        throw new Error('the starter choice must not reach the network in a spec');
    },
};

/** jsdom's `offsetParent` is null for everything; the dialog walk filters on it. */
function makeElementsVisible(): () => void {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent');
    Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
        configurable: true,
        get(this: HTMLElement) {
            return this.parentElement;
        },
    });
    return () => {
        if (descriptor) Object.defineProperty(HTMLElement.prototype, 'offsetParent', descriptor);
        else delete (HTMLElement.prototype as unknown as Record<string, unknown>)['offsetParent'];
    };
}

/** Naive: Chimchar, and Skitty, the owner's own example of a starter the quiz never gave. */
const PAIR = QUIZ_STARTERS['Naive'];
/** Naive's newcomer is the female Grookey; Jolly's is the male one. */
const NEWCOMER = QUIZ_NEWCOMERS['Naive'];
/** The three cards, in order. */
const SUITED = [...PAIR, NEWCOMER.species];

describe('StarterChoiceDialogComponent', () => {
    let service: DialogService;
    let closed: StarterChoiceResult | undefined | 'pending';
    let restoreVisibility: () => void;

    const tick = () => TestBed.inject(ApplicationRef).tick();
    const pane = () => document.querySelector<HTMLElement>('cdk-dialog-container')!;
    const cards = () => [...pane().querySelectorAll<HTMLButtonElement>('.card')];
    const yes = () => pane().querySelector<HTMLButtonElement>('button.yes');
    const back = () => pane().querySelector<HTMLButtonElement>('button.back');
    const active = () => document.activeElement as HTMLElement | null;
    const neither = () => pane().querySelector<HTMLButtonElement>('button.neither');
    const gridBack = () => pane().querySelector<HTMLButtonElement>('button.grid-back');
    const grid = () => pane().querySelector<HTMLElement>('.grid');
    /** What a card or tile shows: its glyph, and the word a screen reader hears. */
    const mark = (el: Element | null | undefined) => ({
        icon: el?.querySelector('.gender-icon')?.textContent?.trim() ?? null,
        label: el?.querySelector('.sr-only')?.textContent?.trim() ?? null,
        hidden: el?.querySelector('.gender-icon')?.getAttribute('aria-hidden') ?? null,
    });
    const MALE = { icon: '♂', label: 'Male', hidden: 'true' };
    const FEMALE = { icon: '♀', label: 'Female', hidden: 'true' };
    /** The grid's tile for `species`, wherever its page is: the one the cursor is on. */
    const focusedGender = () => active()?.dataset['gender'];

    const genderButtons = () => [...pane().querySelectorAll<HTMLButtonElement>('.genders button')];
    /** The gender the confirm step has pressed. */
    const pressedGender = () => genderButtons().filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.dataset['gender']);
    const pressGender = (gender: 'M' | 'F') => {
        genderButtons().find(b => b.dataset['gender'] === gender)!.click();
        tick();
    };
    /** Open the full list and choose `species` in it, onto the confirm step. */
    function chooseFromList(species: string): void {
        neither()!.click();
        tick();
        walkTo(species);
        active()!.click();
        tick();
    }

    /** Every tile the grid offers, walked with Right alone from its first: rows AND pages. */
    function walkGrid(): Map<string, string> {
        const seen = new Map<string, string>();
        for (let i = 0; i < CHOOSABLE_STARTER_SPECIES.length; i++) {
            seen.set(active()?.dataset['species'] ?? '', active()?.textContent ?? '');
            if (i < CHOOSABLE_STARTER_SPECIES.length - 1) press('ArrowRight');
        }
        return seen;
    }

    /** Walk Right from the grid's first tile to `species`, as a keyboard or d-pad player would. */
    function walkTo(species: string, step: () => void = () => press('ArrowRight')): void {
        for (let i = 0; i < CHOOSABLE_STARTER_SPECIES.length && active()?.dataset['species'] !== species; i++) step();
        expect(active()?.dataset['species']).toBe(species);
    }

    function press(key: string): KeyboardEvent {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        (active() ?? document.body).dispatchEvent(event);
        tick();
        return event;
    }

    /** Enter on a focused button is the browser's click, which jsdom does not make. */
    function pressEnter(): void {
        const target = active();
        if (!press('Enter').defaultPrevented) target?.click();
        tick();
    }

    function tap(button: Parameters<LibGamepadService['setVirtualButton']>[0]): void {
        const pad = TestBed.inject(LibGamepadService);
        pad.setVirtualButton(button, true);
        pad.setVirtualButton(button, false);
        tick();
    }

    function open(pair: StarterChoiceData['pair'] = PAIR, newcomer: StarterChoiceData['newcomer'] = NEWCOMER): void {
        closed = 'pending';
        const ref = service.open<StarterChoiceDialogComponent, StarterChoiceData, StarterChoiceResult>(
            StarterChoiceDialogComponent,
            { data: { natureLabel: 'Naive', pair, newcomer }, disableClose: true },
        );
        ref.closed.subscribe(value => {
            closed = value;
        });
        tick();
    }

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                { provide: TranslationService, useValue: { instant: lookup } },
                { provide: HttpClient, useValue: explodingHttp },
                // No art: every card keeps their placeholder, the failed-CDN path.
                { provide: PortraitLoaderService, useValue: { getManifest: async () => null } },
            ],
        });
        service = TestBed.inject(DialogService);
        restoreVisibility = makeElementsVisible();
    });

    afterEach(() => {
        vi.restoreAllMocks();
        service.closeAll();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        restoreVisibility();
    });

    it('shows the nature\'s pair, then its newcomer, with their names and types', () => {
        open();
        expect(PAIR).toEqual(['Chimchar', 'Skitty']);
        expect(cards().map(card => card.dataset['species'])).toEqual(['Chimchar', 'Skitty', 'Grookey']);
        expect(cards()[0].textContent).toContain('Chimchar');
        expect(cards()[0].textContent).toContain(lookup('personality_quiz.choice.types', { types: 'Fire' }));
        expect(cards()[1].textContent).toContain('Skitty');
        expect(cards()[1].textContent).toContain(lookup('personality_quiz.choice.types', { types: 'Normal' }));
        expect(cards()[2].textContent).toContain('Grookey');
        expect(cards()[2].textContent).toContain(lookup('personality_quiz.choice.types', { types: 'Grass' }));
        expect(pane().textContent).toContain('The Naive nature suits these three. Which one are you?');
        expect(pane().querySelector('.cards')?.getAttribute('aria-label')).toBe(
            lookup('personality_quiz.choice.candidates', { nature: 'Naive' }),
        );
        // Nothing is chosen, and nothing can be confirmed, until a card is pressed.
        expect(cards().map(card => card.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'false']);
        expect(yes()).toBeNull();
        expect(pane().textContent).toContain(lookup('personality_quiz.choice.hint'));
    });

    it('chooses with the keyboard, asks "Start as …?", and Choose again takes it back', () => {
        open();
        cards()[0].focus();
        press('ArrowRight');
        expect(active()).toBe(cards()[1]);

        pressEnter();
        expect(closed).toBe('pending');
        expect(cards()[1].getAttribute('aria-pressed')).toBe('true');
        expect(pane().textContent).toContain('Start as Skitty?');
        expect(active()).toBe(yes());

        // A mis-press is not final: back on the card, nothing chosen.
        back()!.click();
        tick();
        expect(yes()).toBeNull();
        expect(cards()[1].getAttribute('aria-pressed')).toBe('false');
        expect(active()).toBe(cards()[1]);

        pressEnter();
        pressEnter();
        expect(closed).toEqual({ species: 'Skitty', gender: 'F', genderChosen: true });
    });

    it('chooses with the d-pad and A', () => {
        open();
        tap(LibGamepadButton.DPAD_DOWN);
        const first = active();
        expect(cards()).toContain(first);
        if (first !== cards()[0]) tap(LibGamepadButton.DPAD_LEFT);
        expect(active()).toBe(cards()[0]);
        tap(LibGamepadButton.A);
        expect(closed).toBe('pending');
        expect(active()).toBe(yes());
        tap(LibGamepadButton.A);
        expect(closed).toEqual(expect.objectContaining({ species: 'Chimchar' }));
    });

    it('chooses with a pointer, two presses like the partner pick', () => {
        open();
        cards()[1].click();
        tick();
        expect(closed).toBe('pending');
        cards()[0].click();
        tick();
        expect(pane().textContent).toContain('Start as Chimchar?');
        yes()!.click();
        tick();
        expect(closed).toEqual(expect.objectContaining({ species: 'Chimchar' }));
    });

    it('reaches the newcomer\'s card by keyboard, and Choose again returns to it', () => {
        open();
        cards()[0].focus();
        press('ArrowRight');
        press('ArrowRight');
        expect(active()).toBe(cards()[2]);
        pressEnter();
        expect(pane().textContent).toContain('Start as Grookey?');
        expect(active()).toBe(yes());
        back()!.click();
        tick();
        expect(active()).toBe(cards()[2]);
        pressEnter();
        pressEnter();
        expect(closed).toEqual({ species: 'Grookey', gender: 'F', genderChosen: true });
    });

    it('reaches the newcomer\'s card with the d-pad and A', () => {
        open();
        cards()[0].focus();
        tap(LibGamepadButton.DPAD_RIGHT);
        tap(LibGamepadButton.DPAD_RIGHT);
        expect(active()).toBe(cards()[2]);
        tap(LibGamepadButton.A);
        expect(active()).toBe(yes());
        tap(LibGamepadButton.A);
        expect(closed).toEqual({ species: 'Grookey', gender: 'F', genderChosen: true });
    });

    it('chooses the newcomer with a pointer', () => {
        open();
        cards()[2].click();
        tick();
        yes()!.click();
        tick();
        expect(closed).toEqual({ species: 'Grookey', gender: 'F', genderChosen: true });
    });

    it.each(QUIZ_NATURES.map(nature => [nature]))('%s: the third card is its newcomer, with the table\'s gender', nature => {
        // Either roll: the row decides, so neither shows.
        vi.spyOn(Math, 'random').mockReturnValue(QUIZ_NEWCOMERS[nature].gender === 'M' ? 0.99 : 0.01);
        open(QUIZ_STARTERS[nature], QUIZ_NEWCOMERS[nature]);
        expect(cards()).toHaveLength(3);
        expect(cards()[2].dataset['species']).toBe(QUIZ_NEWCOMERS[nature].species);
        expect(mark(cards()[2])).toEqual(QUIZ_NEWCOMERS[nature].gender === 'M' ? MALE : FEMALE);
        cards()[2].click();
        tick();
        yes()!.click();
        tick();
        expect(closed).toEqual({ ...QUIZ_NEWCOMERS[nature], genderChosen: true });
    });

    it('has no way out but a choice', () => {
        open();
        press('Escape');
        tap(LibGamepadButton.B);
        expect(closed).toBe('pending');
    });

    /** The pick is the player's body for the whole story: one long press must not be both steps. */
    describe('a held press', () => {
        beforeEach(() => {
            vi.useFakeTimers();
        });

        afterEach(() => {
            vi.useRealTimers();
        });

        const tiles = () => [...pane().querySelectorAll<HTMLButtonElement>('.tile')];

        for (const press of HELD_CONFIRMS) {
            it(`${press.name} on a card stops at Yes, and a press of its own confirms`, async () => {
                open();
                cards()[1].focus();

                await press.hold();
                expect(active()).toBe(yes());
                expect(closed).toBe('pending');
                await press.letGo();

                await press.hold();
                expect(closed).toMatchObject({ species: 'Skitty' });
                await press.letGo();
            });

            it(`${press.name} on Choose again stops at the card`, async () => {
                open();
                cards()[1].click();
                tick();
                back()!.focus();

                await press.hold();
                expect(active()).toBe(cards()[1]);
                expect(yes()).toBeNull();
                await press.letGo();
            });

            it(`${press.name} in the full list: opening it, a tile, Choose again and Back each take a press`, async () => {
                open();
                neither()!.focus();
                await press.hold();
                expect(active()).toBe(tiles()[0]);
                expect(yes()).toBeNull();
                await press.letGo();

                await press.hold();
                expect(active()).toBe(yes());
                expect(closed).toBe('pending');
                await press.letGo();

                back()!.focus();
                await press.hold();
                expect(active()).toBe(tiles()[0]);
                expect(yes()).toBeNull();
                await press.letGo();

                gridBack()!.focus();
                await press.hold();
                expect(active()).toBe(cards()[0]);
                expect(yes()).toBeNull();
                await press.letGo();
            });
        }
    });

    describe('None of these, let me choose', () => {
        it('opens all thirty-five starters, the nature\'s three marked, and Back returns to the three cards', () => {
            open();
            expect(neither()?.textContent?.trim()).toBe(lookup('personality_quiz.choice.neither'));
            neither()!.focus();
            pressEnter();
            expect(cards()).toHaveLength(0);
            expect(grid()?.getAttribute('role')).toBe('grid');
            expect(grid()?.getAttribute('aria-label')).toBe(lookup('personality_quiz.choice.grid_candidates'));
            expect(pane().textContent).toContain('None of these feel like you? Choose for yourself.');
            // The cursor is on the first tile, and Right alone reaches every one.
            // The table's nineteen, the fifteen newcomers (owner 2026-12-22) and
            // Klefki, the one extra (owner 2026-12-06).
            expect(CHOOSABLE_STARTER_SPECIES).toHaveLength(35);
            expect(CHOOSABLE_STARTER_SPECIES).toContain('Klefki');
            const walked = walkGrid();
            expect([...walked.keys()]).toEqual([...CHOOSABLE_STARTER_SPECIES]);
            // The nature's three say so, in words that are the tile's own text,
            // and no other tile does.
            const suggestion = lookup('personality_quiz.choice.suggested');
            const marked = [...walked].filter(([, text]) => text.includes(suggestion)).map(([species]) => species);
            expect(marked.sort()).toEqual([...SUITED].sort());
            // Each tile names its type too.
            expect(walked.get('Skitty')).toContain('Normal');
            expect(walked.get('Chimchar')).toContain('Fire');

            gridBack()!.click();
            tick();
            expect(grid()).toBeNull();
            expect(cards().map(card => card.dataset['species'])).toEqual(SUITED);
            expect(active()).toBe(cards()[0]);
            expect(closed).toBe('pending');
        });

        it.each(CHOOSABLE_STARTER_SPECIES.map(species => [species]))('%s can be chosen from the grid by keyboard', species => {
            open();
            neither()!.click();
            tick();
            walkTo(species);
            const shown = focusedGender();
            expect(shown, 'every tile shows a gender').toMatch(/^[MF]$/);
            pressEnter();
            expect(pane().textContent).toContain(`Start as ${species}?`);
            expect(active()).toBe(yes());
            pressEnter();
            // What the tile showed is what the dialog hands to the save.
            // and it says the player was asked, as every one of them can be either.
            expect(closed).toEqual({ species, gender: shown, genderChosen: true });
        });

        it('chooses from the grid with the d-pad and A, and Choose again keeps the cursor', () => {
            open();
            neither()!.click();
            tick();
            expect(grid()!.contains(active())).toBe(true);
            walkTo('Eevee', () => tap(LibGamepadButton.DPAD_RIGHT));
            tap(LibGamepadButton.A);
            expect(active()).toBe(yes());
            back()!.click();
            tick();
            expect(active()?.dataset['species']).toBe('Eevee');
            tap(LibGamepadButton.A);
            tap(LibGamepadButton.A);
            expect(closed).toEqual(expect.objectContaining({ species: 'Eevee' }));
        });

        it('chooses from the grid with a pointer', () => {
            open();
            neither()!.click();
            tick();
            walkTo('Vulpix');
            active()!.click();
            tick();
            yes()!.click();
            tick();
            expect(closed).toEqual({ species: 'Vulpix', gender: 'F', genderChosen: true });
        });
    });

    describe('the gender comes from the nature, shown as an icon (owner 2026-12-02)', () => {
        it('marks the pair\'s first male and its second female, and their confirm step has that one pressed', () => {
            open();
            expect(cards().map(card => card.dataset['gender'])).toEqual(['M', 'F', NEWCOMER.gender]);
            expect(mark(cards()[0])).toEqual(MALE);
            expect(mark(cards()[1])).toEqual(FEMALE);
            // The word is the button's own text, so its accessible name says it.
            expect(cards()[0].textContent).toContain('Male');
            expect(cards()[1].textContent).toContain('Female');

            cards()[1].click();
            tick();
            expect(pressedGender()).toEqual(['F']);
            // The question says it again, inside the live region.
            expect(mark(pane().querySelector('.question'))).toEqual(FEMALE);
            expect(pane().querySelector('.question')?.closest('[aria-live]')).not.toBeNull();
            yes()!.click();
            tick();
            expect(closed).toEqual({ species: 'Skitty', gender: 'F', genderChosen: true });
        });

        it('shows the owner\'s example: Bold is a male Turtwig and a female Squirtle', () => {
            open(QUIZ_STARTERS['Bold'], QUIZ_NEWCOMERS['Bold']);
            expect(cards().map(card => [card.dataset['species'], card.dataset['gender']])).toEqual([
                ['Turtwig', 'M'],
                ['Squirtle', 'F'],
                ['Chespin', 'M'],
            ]);
            cards()[0].click();
            tick();
            yes()!.click();
            tick();
            expect(closed).toEqual({ species: 'Turtwig', gender: 'M', genderChosen: true });
        });

        it('marks every tile in the grid: the nature\'s three keep their genders, the rest their leaning or one roll', () => {
            // A roll under 0.875 is male for the 87.5% starters, so ties show male here.
            vi.spyOn(Math, 'random').mockReturnValue(0.1);
            open();
            neither()!.click();
            tick();
            const shown = new Map<string, { gender?: string; mark: ReturnType<typeof mark> }>();
            for (let i = 0; i < CHOOSABLE_STARTER_SPECIES.length; i++) {
                shown.set(active()!.dataset['species']!, { gender: focusedGender(), mark: mark(active()) });
                if (i < CHOOSABLE_STARTER_SPECIES.length - 1) press('ArrowRight');
            }
            expect(shown.size).toBe(CHOOSABLE_STARTER_SPECIES.length);
            for (const [species, { gender, mark: m }] of shown) {
                expect(m, species).toEqual(gender === 'M' ? MALE : FEMALE);
                const expected = species === PAIR[0] ? 'M' : species === PAIR[1] ? 'F'
                    : species === NEWCOMER.species ? NEWCOMER.gender : (tableLeaning(species) ?? 'M');
                expect(gender, species).toBe(expected);
            }
            // Skitty leans female and is the pair's female anyway; Chimchar is the pair's male.
            expect(shown.get('Chimchar')?.gender).toBe('M');
            expect(shown.get('Skitty')?.gender).toBe('F');
            expect(shown.get('Eevee')?.gender).toBe('F');
            expect(shown.get('Riolu')?.gender).toBe('M');
            // Grookey's rows tie, and a roll would say male: Naive's own says female.
            expect(shown.get('Grookey')?.gender).toBe('F');
            // Another nature's newcomer takes what its row gives it.
            expect(shown.get('Quaxly')?.gender).toBe('F');
        });

        it('decides a tie once: Choose again and Back show the same gender, and Yes saves it', () => {
            const random = vi.spyOn(Math, 'random').mockReturnValue(0.99);
            open();
            neither()!.click();
            tick();
            walkTo('Torchic');
            expect(focusedGender()).toBe('F');
            // Later rolls would say male; the tile never changes.
            random.mockReturnValue(0.1);
            pressEnter();
            expect(mark(pane().querySelector('.question'))).toEqual(FEMALE);
            back()!.click();
            tick();
            expect(focusedGender()).toBe('F');
            gridBack()!.click();
            tick();
            neither()!.click();
            tick();
            walkTo('Torchic');
            expect(focusedGender()).toBe('F');
            pressEnter();
            pressEnter();
            expect(closed).toEqual({ species: 'Torchic', gender: 'F', genderChosen: true });
        });

        it('shows a single-gender species\' only gender in either column, and none for a genderless one', () => {
            open(['Chansey', 'Magnemite']);
            expect(cards().map(card => card.dataset['gender'] ?? null)).toEqual(['F', null, NEWCOMER.gender]);
            expect(mark(cards()[0])).toEqual(FEMALE);
            expect(mark(cards()[1])).toEqual({ icon: null, label: null, hidden: null });
            cards()[1].click();
            tick();
            expect(pane().textContent).toContain('Start as Magnemite?');
            expect(pane().querySelector('.genders')).toBeNull();
            yes()!.click();
            tick();
            expect(closed).toEqual({ species: 'Magnemite' });
        });
    });

    describe('Male or Female on the confirm step (the list, owner 2026-12-23; the cards, 2026-12-27)', () => {
        const HASTY = [QUIZ_STARTERS['Hasty'], QUIZ_NEWCOMERS['Hasty']] as const;

        it('preselects the tile\'s gender, in symbols and words, and Yes alone keeps it', () => {
            open();
            chooseFromList('Shinx');
            expect(active()).toBe(yes());
            expect(pane().querySelector('.genders')?.getAttribute('role')).toBe('group');
            expect(pane().querySelector('.genders')?.getAttribute('aria-label')).toBe('Male or female?');
            expect(genderButtons().map(b => b.textContent?.replace(/\s+/g, ' ').trim())).toEqual(['♂ Male', '♀ Female']);
            expect(genderButtons().map(b => b.querySelector('.gender-symbol')?.getAttribute('aria-hidden'))).toEqual(['true', 'true']);
            expect(pressedGender()).toEqual(['M']);
            pressEnter();
            expect(closed).toEqual({ species: 'Shinx', gender: 'M', genderChosen: true });
        });

        it.each([
            ['Shinx', 'F'], ['Riolu', 'F'], ['Phanpy', 'F'], ['Eevee', 'M'], ['Vulpix', 'M'], ['Klefki', 'F'], ['Fuecoco', 'M'],
            // The nature's own three, picked from the list.
            ['Skitty', 'M'], ['Chimchar', 'F'], ['Grookey', 'M'],
        ] as const)('%s can be %s', (species, gender) => {
            vi.spyOn(Math, 'random').mockReturnValue(0.1);
            open();
            chooseFromList(species);
            expect(pressedGender()).toEqual([gender === 'M' ? 'F' : 'M']);
            pressGender(gender);
            expect(pressedGender()).toEqual([gender]);
            expect(mark(pane().querySelector('.question'))).toEqual(gender === 'M' ? MALE : FEMALE);
            yes()!.click();
            tick();
            expect(closed).toEqual({ species, gender, genderChosen: true });
        });

        it('is reached and changed with the keyboard, and Yes is one step on', () => {
            open();
            chooseFromList('Shinx');
            press('ArrowLeft');
            expect(active()?.dataset['gender']).toBe('F');
            pressEnter();
            // The focus stays on the button that was pressed.
            expect(active()?.dataset['gender']).toBe('F');
            expect(pressedGender()).toEqual(['F']);
            press('ArrowLeft');
            expect(active()?.dataset['gender']).toBe('M');
            press('ArrowRight');
            press('ArrowRight');
            expect(active()).toBe(yes());
            pressEnter();
            expect(closed).toEqual({ species: 'Shinx', gender: 'F', genderChosen: true });
        });

        it('is reached and changed with the d-pad and A', () => {
            open();
            chooseFromList('Eevee');
            tap(LibGamepadButton.DPAD_UP);
            tap(LibGamepadButton.DPAD_UP);
            expect(active()?.dataset['gender']).toBe('M');
            tap(LibGamepadButton.A);
            expect(pressedGender()).toEqual(['M']);
            tap(LibGamepadButton.DPAD_DOWN);
            tap(LibGamepadButton.DPAD_DOWN);
            expect(active()).toBe(yes());
            tap(LibGamepadButton.A);
            expect(closed).toEqual({ species: 'Eevee', gender: 'M', genderChosen: true });
        });

        it('Choose again shows the chosen gender on the tile, and on the next confirm', () => {
            open();
            chooseFromList('Shinx');
            pressGender('F');
            back()!.click();
            tick();
            expect(active()?.dataset['species']).toBe('Shinx');
            expect(focusedGender()).toBe('F');
            expect(mark(active())).toEqual(FEMALE);
            // Another species keeps its own.
            walkTo('Skitty');
            active()!.click();
            tick();
            expect(pressedGender()).toEqual(['F']);
            back()!.click();
            tick();
            walkTo('Shinx', () => press('ArrowLeft'));
            active()!.click();
            tick();
            expect(pressedGender()).toEqual(['F']);
        });

        it.each(QUIZ_NATURES.map(nature => [nature]))('%s: each suggested card can be the other gender', nature => {
            const trio = [...QUIZ_STARTERS[nature], QUIZ_NEWCOMERS[nature].species];
            for (const [index, species] of trio.entries()) {
                open(QUIZ_STARTERS[nature], QUIZ_NEWCOMERS[nature]);
                const shown = cards()[index].dataset['gender'];
                cards()[index].click();
                tick();
                expect(active(), species).toBe(yes());
                expect(pressedGender(), species).toEqual([shown]);
                const other = shown === 'M' ? 'F' : 'M';
                pressGender(other);
                expect(mark(pane().querySelector('.question')), species).toEqual(other === 'M' ? MALE : FEMALE);
                yes()!.click();
                tick();
                expect(closed).toEqual({ species, gender: other, genderChosen: true });
            }
        });

        it('a suggested card\'s gender is changed with the keyboard, and the card shows it after Choose again', () => {
            open(...HASTY);
            cards()[0].click();
            tick();
            press('ArrowLeft');
            expect(active()?.dataset['gender']).toBe('F');
            pressEnter();
            expect(pressedGender()).toEqual(['F']);
            back()!.click();
            tick();
            expect(active()).toBe(cards()[0]);
            expect(mark(cards()[0])).toEqual(FEMALE);
        });

        it('one answer for a species: a female Shinx in the list is female on Hasty\'s card too', () => {
            open(...HASTY);
            expect(cards()[0].dataset).toEqual(expect.objectContaining({ species: 'Shinx', gender: 'M' }));
            chooseFromList('Shinx');
            pressGender('F');
            back()!.click();
            tick();
            gridBack()!.click();
            tick();
            expect(cards()[0].dataset['gender']).toBe('F');
            expect(mark(cards()[0])).toEqual(FEMALE);
            cards()[0].click();
            tick();
            expect(pressedGender()).toEqual(['F']);
            expect(mark(pane().querySelector('.question'))).toEqual(FEMALE);
            yes()!.click();
            tick();
            expect(closed).toEqual({ species: 'Shinx', gender: 'F', genderChosen: true });
        });

        it.each([
            ['one gender', 'Tauros', { species: 'Tauros', gender: 'M' }],
            ['no gender', 'Magnemite', { species: 'Magnemite' }],
        ] as const)('shows no choice for a species with %s (%s)', (_label, species, result) => {
            // No starter is one today, so the list gets one for this test.
            const list = CHOOSABLE_STARTER_SPECIES as string[];
            list.push(species);
            try {
                open();
                chooseFromList(species);
                expect(pane().textContent).toContain(`Start as ${species}?`);
                expect(pane().querySelector('.genders')).toBeNull();
                expect(mark(pane().querySelector('.question')).icon).toBe('gender' in result ? '♂' : null);
                yes()!.click();
                tick();
                expect(closed).toEqual(result);
            } finally {
                list.pop();
            }
        });
    });
});
