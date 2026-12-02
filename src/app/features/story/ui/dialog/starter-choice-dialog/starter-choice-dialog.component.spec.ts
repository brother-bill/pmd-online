import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { QUIZ_STARTERS } from '../../../scenes/personality-quiz/quiz-sitting';
import { StarterChoiceDialogComponent } from './starter-choice-dialog.component';
import type { StarterChoiceData, StarterChoiceResult } from './starter-choice-dialog.component';
import { enText } from '../../../../../../testing/en-pack';

/**
 * The quiz's starter choice (owner 2026-12-02): both Pokémon of the nature
 * side by side, then "Start as …?". Opened through the REAL `DialogService`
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

    function open(): void {
        closed = 'pending';
        const ref = service.open<StarterChoiceDialogComponent, StarterChoiceData, StarterChoiceResult>(
            StarterChoiceDialogComponent,
            { data: { natureLabel: 'Naive', pair: PAIR }, disableClose: true },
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
        expect(closed).toBe('Skitty');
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
        expect(closed).toBe('Chimchar');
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
        expect(closed).toBe('Chimchar');
    });

    it('has no way out but a choice', () => {
        open();
        press('Escape');
        tap(LibGamepadButton.B);
        expect(closed).toBe('pending');
    });
});
