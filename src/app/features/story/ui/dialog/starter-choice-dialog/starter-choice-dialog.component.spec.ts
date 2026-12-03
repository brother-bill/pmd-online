import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { QUIZ_STARTERS, QUIZ_STARTER_SPECIES } from '../../../scenes/personality-quiz/quiz-sitting';
import { StarterChoiceDialogComponent } from './starter-choice-dialog.component';
import type { StarterChoiceData, StarterChoiceResult } from './starter-choice-dialog.component';
import { enText } from '../../../../../../testing/en-pack';

/**
 * The quiz's starter choice (owner 2026-12-02): both Pokémon of the nature
 * side by side, then "Start as …?" with Male / Female where the species has
 * both; "Neither, let me choose" opens all thirty starters. Opened through the REAL `DialogService`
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
    const genders = () => [...pane().querySelectorAll<HTMLButtonElement>('button.gender')];
    const gender = (value: 'M' | 'F') => genders().find(button => button.dataset['gender'] === value)!;

    /** Every tile the grid offers, walked with Right alone from its first: rows AND pages. */
    function walkGrid(): Map<string, string> {
        const seen = new Map<string, string>();
        for (let i = 0; i < QUIZ_STARTER_SPECIES.length; i++) {
            seen.set(active()?.dataset['species'] ?? '', active()?.textContent ?? '');
            if (i < QUIZ_STARTER_SPECIES.length - 1) press('ArrowRight');
        }
        return seen;
    }

    /** Walk Right from the grid's first tile to `species`, as a keyboard or d-pad player would. */
    function walkTo(species: string, step: () => void = () => press('ArrowRight')): void {
        for (let i = 0; i < QUIZ_STARTER_SPECIES.length && active()?.dataset['species'] !== species; i++) step();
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

    function open(pair: StarterChoiceData['pair'] = PAIR): void {
        closed = 'pending';
        const ref = service.open<StarterChoiceDialogComponent, StarterChoiceData, StarterChoiceResult>(
            StarterChoiceDialogComponent,
            { data: { natureLabel: 'Naive', pair }, disableClose: true },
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
                // No art: both cards keep their placeholder, the failed-CDN path.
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

    it('shows both Pokémon of the nature, side by side, with their names and types', () => {
        open();
        expect(PAIR).toEqual(['Chimchar', 'Skitty']);
        expect(cards().map(card => card.dataset['species'])).toEqual([...PAIR]);
        expect(cards()[0].textContent).toContain('Chimchar');
        expect(cards()[0].textContent).toContain(lookup('personality_quiz.choice.types', { types: 'Fire' }));
        expect(cards()[1].textContent).toContain('Skitty');
        expect(cards()[1].textContent).toContain(lookup('personality_quiz.choice.types', { types: 'Normal' }));
        expect(pane().textContent).toContain('The Naive nature suits these two. Which one are you?');
        expect(pane().querySelector('.cards')?.getAttribute('aria-label')).toBe(
            lookup('personality_quiz.choice.candidates', { nature: 'Naive' }),
        );
        // Nothing is chosen, and nothing can be confirmed, until a card is pressed.
        expect(cards().map(card => card.getAttribute('aria-pressed'))).toEqual(['false', 'false']);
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
        expect(closed).toEqual({ species: 'Skitty', gender: expect.stringMatching(/^[MF]$/) });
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

    it('has no way out but a choice', () => {
        open();
        press('Escape');
        tap(LibGamepadButton.B);
        expect(closed).toBe('pending');
    });

    describe('Neither, let me choose', () => {
        it('opens all thirty starters, the nature\'s two marked, and Back returns to the two cards', () => {
            open();
            expect(neither()?.textContent?.trim()).toBe(lookup('personality_quiz.choice.neither'));
            neither()!.focus();
            pressEnter();
            expect(cards()).toHaveLength(0);
            expect(grid()?.getAttribute('role')).toBe('grid');
            expect(grid()?.getAttribute('aria-label')).toBe(lookup('personality_quiz.choice.grid_candidates'));
            expect(pane().textContent).toContain('None of these feel like you? Choose for yourself.');
            // The cursor is on the first tile, and Right alone reaches every one.
            expect(QUIZ_STARTER_SPECIES).toHaveLength(30);
            const walked = walkGrid();
            expect([...walked.keys()]).toEqual([...QUIZ_STARTER_SPECIES]);
            // The nature's two say so, in words that are the tile's own text,
            // and no other tile does.
            const suggestion = lookup('personality_quiz.choice.suggested');
            const marked = [...walked].filter(([, text]) => text.includes(suggestion)).map(([species]) => species);
            expect(marked.sort()).toEqual([...PAIR].sort());
            // Each tile names its type too.
            expect(walked.get('Skitty')).toContain('Normal');
            expect(walked.get('Chimchar')).toContain('Fire');
            // A partner no pair suggests is a tile like any other.
            expect(walked.get('Psyduck')).toContain('Water');
            expect(walked.get('Axew')).toContain('Dragon');

            gridBack()!.click();
            tick();
            expect(grid()).toBeNull();
            expect(cards().map(card => card.dataset['species'])).toEqual([...PAIR]);
            expect(active()).toBe(cards()[0]);
            expect(closed).toBe('pending');
        });

        it.each(QUIZ_STARTER_SPECIES.map(species => [species]))('%s can be chosen from the grid by keyboard', species => {
            open();
            neither()!.click();
            tick();
            walkTo(species);
            pressEnter();
            expect(pane().textContent).toContain(`Start as ${species}?`);
            expect(active()).toBe(yes());
            pressEnter();
            expect(closed).toEqual(expect.objectContaining({ species }));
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
            gender('F').click();
            tick();
            yes()!.click();
            tick();
            expect(closed).toEqual({ species: 'Vulpix', gender: 'F' });
        });
    });

    describe('the gender, on the confirm step', () => {
        it('preselects the rolled gender, and honors a change to Female', () => {
            // Chimchar is 87.5% male; a draw under that is a male roll.
            vi.spyOn(Math, 'random').mockReturnValue(0.1);
            open();
            cards()[0].click();
            tick();
            expect(genders().map(button => button.textContent?.trim())).toEqual([
                lookup('personality_quiz.choice.male'),
                lookup('personality_quiz.choice.female'),
            ]);
            expect(pane().querySelector('.genders')?.getAttribute('role')).toBe('group');
            expect(gender('M').getAttribute('aria-pressed')).toBe('true');
            expect(gender('F').getAttribute('aria-pressed')).toBe('false');
            gender('F').click();
            tick();
            expect(gender('F').getAttribute('aria-pressed')).toBe('true');
            yes()!.click();
            tick();
            expect(closed).toEqual({ species: 'Chimchar', gender: 'F' });
        });

        it('preselects a female roll, and honors a change to Male, by keyboard', () => {
            vi.spyOn(Math, 'random').mockReturnValue(0.99);
            open();
            cards()[1].focus();
            pressEnter();
            expect(gender('F').getAttribute('aria-pressed')).toBe('true');
            gender('M').focus();
            pressEnter();
            expect(gender('M').getAttribute('aria-pressed')).toBe('true');
            yes()!.focus();
            pressEnter();
            expect(closed).toEqual({ species: 'Skitty', gender: 'M' });
        });

        it('keeps a species\' roll through Choose again', () => {
            open();
            cards()[0].click();
            tick();
            const first = genders().find(button => button.getAttribute('aria-pressed') === 'true')?.dataset['gender'];
            back()!.click();
            tick();
            cards()[0].click();
            tick();
            expect(genders().find(button => button.getAttribute('aria-pressed') === 'true')?.dataset['gender']).toBe(first);
        });

        it('is hidden for a species with one gender, or none', () => {
            open(['Tauros', 'Magnemite']);
            cards()[0].click();
            tick();
            expect(pane().textContent).toContain('Start as Tauros?');
            expect(genders()).toHaveLength(0);
            expect(pane().querySelector('.genders')).toBeNull();
            back()!.click();
            tick();
            cards()[1].click();
            tick();
            expect(genders()).toHaveLength(0);
            yes()!.click();
            tick();
            expect(closed).toEqual({ species: 'Magnemite' });
        });

        it('every starter can be either gender', async () => {
            open();
            neither()!.click();
            tick();
            for (const species of QUIZ_STARTER_SPECIES) {
                // One macrotask per species: thirty walks in one synchronous
                // run are more change notifications than Angular's debug
                // guard (NG0103) allows without the event loop turning.
                await new Promise(resolve => setTimeout(resolve));
                walkTo(species);
                pressEnter();
                expect(genders().map(button => button.dataset['gender']), species).toEqual(['M', 'F']);
                back()!.click();
                tick();
            }
        });
    });
});
