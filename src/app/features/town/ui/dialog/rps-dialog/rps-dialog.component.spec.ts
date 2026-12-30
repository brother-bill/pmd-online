import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { RpsDialogComponent, type RpsDialogData } from './rps-dialog.component';
import {
    counterTo,
    dailyTell,
    type RpsMatchResult,
    type RpsThrow,
} from '../../../../../shared/lib/minigames/rock-paper-scissors';
import { DEFAULT_RPS_OPPONENT } from '../../../../../shared/config/town/rps-opponents';
import { hearVisits } from '../../../../../../testing/heard-visits';
import { enText } from '../../../../../../testing/en-pack';

/**
 * The hand game, rendered against the REAL en.json and opened through
 * the REAL `DialogService` — so this spec covers the three things the ticket
 * is actually accountable for and a unit test of the component class alone
 * could not:
 *
 * - **All three input worlds reach all three throws.** Touch/pointer is a
 *   click; the keyboard and the controller both arrive through the dialog
 *   layer's roving navigation, which is why the service is real here and
 *   the pad press is a real `setVirtualButton` rather than a hand-rolled
 *   event.
 * - **The result is a value the caller gets.** `ref.closed` carries the
 *   `RpsMatchResult`, and an abandoned set carries nothing.
 * - **Offline is the same game.** Every HTTP path is wired to explode and
 *   `fetch` is watched; a set still plays, scores and returns.
 */

/**
 * A line of the opponent the dialog actually mints, by suffix.
 *
 * Read off `DEFAULT_RPS_OPPONENT` rather than spelled out, because who sits
 * in this seat is casting and moves: it was Munchlax until 2026-09-20, when
 * he turned out to be fronting the Play Yard and the square's party post as
 * well and the hand game was re-cast onto Loudred. What this spec is
 * accountable for is that the dialog says the row's OWN lines — not which row.
 */
function opponentLine(suffix: string): string {
    return enText(`${DEFAULT_RPS_OPPONENT.keyBase}.${suffix}`);
}

const transStub = {
    instant: (key: string, params?: Record<string, unknown>) =>
        enText(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) =>
            String(params?.[name] ?? `{{${name}}}`),
        ),
};

/** Any HTTP at all is a bug in this feature — make it loud. */
const explodingHttp = {
    get: () => {
        throw new Error('the hand game must not reach the network');
    },
    post: () => {
        throw new Error('the hand game must not reach the network');
    },
};

/**
 * jsdom reports `offsetParent` as null for every element, and the dialog
 * layer's roving navigation filters its focus ring by exactly that (a
 * control with no offset parent is hidden). Left alone, every dialog looks
 * to the real service like it has no controls at all — the keyboard and pad
 * paths below would pass vacuously. Point it at the parent element and the
 * shipped navigation code runs for real.
 */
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

const DAY_KEY = '2026-09-11';
const SEED = 0x5eed;

describe('rock-paper-scissors dialog', () => {
    let service: DialogService;
    let hears: ReturnType<typeof hearVisits>;
    let closed: RpsMatchResult | undefined | 'pending';
    let fetchSpy: ReturnType<typeof vi.fn>;
    let restoreVisibility: () => void;

    function tick(): void {
        TestBed.inject(ApplicationRef).tick();
    }

    function pane(): HTMLElement {
        const element = document.querySelector<HTMLElement>('cdk-dialog-container');
        expect(element).not.toBeNull();
        return element!;
    }

    function throwButtons(): HTMLButtonElement[] {
        return [...pane().querySelectorAll<HTMLButtonElement>('button.throw')];
    }

    function buttonNamed(name: string): HTMLButtonElement {
        const match = [...pane().querySelectorAll<HTMLButtonElement>('button')].find(
            button => button.textContent?.trim().includes(name),
        );
        expect(match, `no button reading "${name}"`).toBeTruthy();
        return match!;
    }

    function text(selector: string): string {
        return pane().querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    }

    function open(data: RpsDialogData = { seed: SEED, dayKey: DAY_KEY }): void {
        closed = 'pending';
        const ref = service.open<RpsDialogComponent, RpsDialogData, RpsMatchResult>(
            RpsDialogComponent,
            { data },
        );
        ref.closed.subscribe(value => {
            closed = value;
        });
        tick();
    }

    /** Throw `shape` by clicking it, the way a touch player does. */
    function play(shape: RpsThrow): void {
        buttonNamed(enText(`story.rps.throw.${shape}`)).click();
        tick();
    }

    /** Play until the set settles, countering the tell so the player wins. */
    function winTheSet(): void {
        const counter = counterTo(dailyTell(DAY_KEY));
        for (let i = 0; i < 20 && throwButtons().length > 0; i++) play(counter);
    }

    beforeEach(() => {
        hears = hearVisits();
        TestBed.configureTestingModule({
            providers: [
                { provide: TranslationService, useValue: transStub },
                { provide: HttpClient, useValue: explodingHttp },
                hears.provider,
            ],
        });
        service = TestBed.inject(DialogService);
        fetchSpy = vi.fn(() => {
            throw new Error('the hand game must not fetch');
        });
        vi.stubGlobal('fetch', fetchSpy);
        restoreVisibility = makeElementsVisible();
    });

    afterEach(() => {
        service.closeAll();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        vi.unstubAllGlobals();
        restoreVisibility();
    });

    describe('the visit, for the player numbers', () => {
        it('counts whole sets, however the panel is shut', () => {
            open();
            winTheSet();
            buttonNamed(enText('story.rps.ui.again')).click();
            tick();
            winTheSet();
            service.closeAll();
            tick();
            expect(hears.heard).toEqual([{ game: 'rock-paper-scissors', end: 'won', rounds: 2, players: 1 }]);
        });

        it('is left when the player walks out mid-set, and none when they never threw', () => {
            open();
            play('rock');
            buttonNamed(enText('story.rps.ui.leave')).click();
            tick();
            open();
            buttonNamed(enText('story.rps.ui.leave')).click();
            tick();
            expect(hears.heard).toEqual([{ game: 'rock-paper-scissors', end: 'left', rounds: 0, players: 1 }]);
        });
    });

    describe('the set', () => {
        it('opens on the opponent’s greeting, their tell, and three throws', () => {
            open();
            expect(text('.speaker')).toContain(opponentLine('greet'));
            expect(throwButtons()).toHaveLength(3);
            expect(text('.empty')).toBe(enText('story.rps.ui.choose'));
        });

        it('announces the tell honestly — the throw the opponent is leaning on', () => {
            open();
            expect(text('.tell')).toContain(enText(`story.rps.throw.${dailyTell(DAY_KEY)}`));
        });

        it('plays a full set and hands the caller a result', () => {
            open();
            winTheSet();
            expect(throwButtons()).toHaveLength(0);

            buttonNamed(enText('story.rps.ui.done')).click();
            tick();

            expect(closed).not.toBe('pending');
            const result = closed as RpsMatchResult;
            expect(result.won).toBe(true);
            expect(result.playerScore).toBeGreaterThan(result.opponentScore);
            expect(result.opponentId).toBe(DEFAULT_RPS_OPPONENT.id);
            expect(result.seed).toBe(SEED);
            expect(result.rounds.length).toBeGreaterThanOrEqual(2);
        });

        it('delivers a settled set even when the panel is dismissed, not closed', () => {
            // Escape (and the pad's B, and a scene handoff's closeAll) close
            // through CDK with `undefined` — the callback is what makes a
            // finished set survive that, so a caller can record it.
            const delivered: RpsMatchResult[] = [];
            closed = 'pending';
            const ref = service.open<RpsDialogComponent, RpsDialogData, RpsMatchResult>(
                RpsDialogComponent,
                {
                    data: { seed: SEED, dayKey: DAY_KEY, onResult: r => delivered.push(r) },
                },
            );
            ref.closed.subscribe(value => {
                closed = value;
            });
            tick();

            winTheSet();
            expect(delivered).toHaveLength(1);
            expect(delivered[0].won).toBe(true);

            ref.close(undefined);
            tick();
            expect(closed).toBeUndefined();
            // …and the caller still has the set, from the callback.
            expect(delivered[0].playerScore).toBeGreaterThan(delivered[0].opponentScore);
        });

        it('never reports a set the player did not finish', () => {
            const delivered: RpsMatchResult[] = [];
            service.open<RpsDialogComponent, RpsDialogData, RpsMatchResult>(RpsDialogComponent, {
                data: { seed: SEED, dayKey: DAY_KEY, onResult: r => delivered.push(r) },
            });
            tick();
            play('rock');
            expect(delivered).toHaveLength(0);
        });

        it('returns nothing when the player walks out mid-set', () => {
            open();
            play('rock');
            buttonNamed(enText('story.rps.ui.leave')).click();
            tick();
            expect(closed).toBeUndefined();
        });

        it('offers another set, and the rematch starts level', () => {
            open();
            winTheSet();
            buttonNamed(enText('story.rps.ui.again')).click();
            tick();
            expect(throwButtons()).toHaveLength(3);
            expect(text('.score')).toContain(
                transStub.instant('story.rps.ui.score', {
                    you: 0,
                    them: 0,
                    opponent: opponentLine('name'),
                }),
            );
        });
    });

    describe('input worlds', () => {
        it('reaches every throw with a pointer', () => {
            open();
            for (const shape of ['rock', 'paper', 'scissors'] as const) {
                expect(
                    throwButtons().some(button =>
                        button.textContent?.includes(enText(`story.rps.throw.${shape}`)),
                    ),
                ).toBe(true);
            }
        });

        it('walks the throws with the keyboard and plays the focused one', () => {
            open();
            // Arrow keys are handled by the dialog layer, on the document.
            const press = (key: string) =>
                document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));

            press('ArrowDown');
            tick();
            const first = document.activeElement as HTMLElement;
            expect(pane().contains(first)).toBe(true);
            expect(first.tagName).toBe('BUTTON');

            // …and they walk: two more presses land on a different control.
            press('ArrowDown');
            press('ArrowDown');
            tick();
            const third = document.activeElement as HTMLElement;
            expect(third).not.toBe(first);

            // Enter on a focused button is the browser's click; jsdom does
            // not synthesise it, so the spec activates what the arrows
            // landed on — a real <button>, which is the reachability claim.
            const target = third.classList.contains('throw') ? third : first;
            target.click();
            tick();
            expect(pane().querySelectorAll('.hand')).toHaveLength(2);
        });

        it('completes a round from a controller (d-pad + A)', () => {
            open();
            const pad = TestBed.inject(LibGamepadService);
            pad.setVirtualButton(LibGamepadButton.DPAD_RIGHT, true);
            pad.setVirtualButton(LibGamepadButton.DPAD_RIGHT, false);
            tick();
            expect(pane().contains(document.activeElement)).toBe(true);

            pad.setVirtualButton(LibGamepadButton.A, true);
            pad.setVirtualButton(LibGamepadButton.A, false);
            tick();
            expect(pane().querySelectorAll('.hand')).toHaveLength(2);
            expect(text('.announce')).not.toBe('');
        });
    });

    describe('accessibility', () => {
        it('names every throw, and the hand glyphs are decoration', () => {
            open();
            for (const button of throwButtons()) {
                expect(button.getAttribute('aria-label')).toBeTruthy();
                expect(button.querySelector('.throw-glyph')?.getAttribute('aria-hidden')).toBe(
                    'true',
                );
            }
            const names = throwButtons().map(button => button.getAttribute('aria-label'));
            expect(names).toEqual([
                enText('story.rps.throw.rock'),
                enText('story.rps.throw.paper'),
                enText('story.rps.throw.scissors'),
            ]);
        });

        it('announces the round in a live region — both hands, result, score', () => {
            open();
            const live = pane().querySelector('.announce');
            expect(live?.getAttribute('role')).toBe('status');

            play('rock');
            const announced = text('.announce');
            expect(announced).toContain(enText('story.rps.ui.you'));
            expect(announced).toContain(opponentLine('name'));
            // The outcome is a sentence, never a colour or an animation.
            const outcomes = ['result-win', 'result-loss', 'result-draw'].map(key =>
                enText(`story.rps.ui.${key}`).replace(/\{\{\w+\}\}/g, '').trim(),
            );
            expect(outcomes.some(outcome => announced.includes(outcome))).toBe(true);
        });

        it('announces the set result when it settles', () => {
            open();
            winTheSet();
            expect(text('.announce')).toContain(
                enText('story.rps.ui.set-win').split('{{')[0].trim(),
            );
        });

        it('reads the result without the reveal animation (reduced motion)', () => {
            open();
            play('rock');
            // The words are in the DOM, not produced by the animation — the
            // animation only moves an element that already reads correctly.
            expect(pane().querySelectorAll('.hand-text')).toHaveLength(2);
            expect(text('.hand-text')).toContain(enText('story.rps.ui.you'));
        });
    });

    describe('offline', () => {
        it('plays, scores and returns a result with no network at all', () => {
            open();
            winTheSet();
            buttonNamed(enText('story.rps.ui.done')).click();
            tick();
            expect((closed as RpsMatchResult).won).toBe(true);
            expect(fetchSpy).not.toHaveBeenCalled();
        });

        it('still has today’s tell with nothing to ask — it is computed, not fetched', () => {
            // No dayKey passed: the dialog resolves it from the device clock
            // through the same pure function api-time would run.
            open({ seed: SEED });
            expect(text('.tell')).not.toBe('');
            expect(text('.tell')).toContain(enText('story.rps.ui.tell-label'));
            expect(fetchSpy).not.toHaveBeenCalled();
        });
    });
});
