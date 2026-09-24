import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AssetService } from '../../../../core/services/asset.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import {
    FishingService,
    type FishingCatchView,
    type FishingUiPhase,
} from '../../../../core/services/fishing/fishing.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { BALANCE } from '../../../config/balance.config';
import { PortraitLoaderService } from '../../../lib/dungeon/dungeon-player/portrait-loader.service';
import { FishingOverlayComponent } from './fishing-overlay.component';

/**
 * Fishing's result panel, from a controller (owner 2026-09-23: after a catch
 * or a miss, "Cast again" could not be reached by pad).
 *
 * The same bug and the same fix as the Stadium's results panel
 * (`rhythm-results-input.spec.ts`), and for the same reason this drives the
 * REAL `DialogService` over a fake pad rather than asserting that
 * `claimInput` was called: "Ⓐ casts again" is the ticket, "a claim exists"
 * is only how.
 *
 * The one thing the Stadium does not have is the held Ⓐ. Reeling IS holding
 * Ⓐ, so the fish lands under the thumb, and `LibGamepadService` keeps
 * re-emitting "down" for as long as the button is held. Both of the dialog
 * bridge's actions AND fishing's own are emitted here the way the real pad
 * would emit them for one physical button, because the overlay has to agree
 * with the bridge about who owns Ⓐ.
 */

const PAD = {
    LEFT: 'pmdDialogLeft',
    RIGHT: 'pmdDialogRight',
    CONFIRM: 'pmdDialogConfirm',
    CANCEL: 'pmdDialogCancel',
    STRIKE: 'fishing.strike',
    LEAVE: 'fishing.leave',
} as const;

/** One physical button, as `LibGamepadService` reports it to every action on it. */
const BUTTON = {
    A: [PAD.CONFIRM, PAD.STRIKE],
    B: [PAD.CANCEL, PAD.LEAVE],
} as const;

/** Enough of `FishingService` for the overlay: its signals and its commands. */
function fakeFishing() {
    const phase = signal<FishingUiPhase>('idle');
    const lastCatch = signal<FishingCatchView | null>(null);
    const end = vi.fn(() => {
        phase.set('idle');
        lastCatch.set(null);
    });
    return {
        phase,
        lastCatch,
        end,
        active: () => phase() !== 'idle',
        pondActive: () => phase() !== 'idle',
        snapshot: () => ({ progress: 0, tension: 0, pulling: false }),
        rod: () => 'old',
        simpleReel: () => false,
        messages: () => [],
        press: vi.fn(),
        release: vi.fn(),
        // The real one flips to 'starting' before its first await.
        start: vi.fn(async () => phase.set('starting')),
        // The real one ends the session before its first await, then offers
        // room for a held catch — so every leave path is still one end().
        leave: vi.fn(async () => end()),
    };
}

/** See `rhythm-results-input.spec.ts`: jsdom has no layout, the walk needs one. */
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

describe('the fishing result is reachable with a controller', () => {
    const fishing = fakeFishing();
    /** One pad per test — `DialogService` never unsubscribes (see the rhythm spec). */
    let buttons = new Subject<{ action: string; type: 'down' | 'up' }>();
    let now = 1_000_000;

    function pad(button: keyof typeof BUTTON, type: 'down' | 'up'): void {
        for (const action of BUTTON[button]) buttons.next({ action, type });
    }

    function tap(button: keyof typeof BUTTON): void {
        pad(button, 'down');
        pad(button, 'up');
    }

    /** Past the confirm grace, so a fresh press is an answer. */
    function settle(): void {
        now += BALANCE.confirmGraceMs + 1;
    }

    function mount() {
        buttons = new Subject();
        TestBed.configureTestingModule({
            providers: [
                { provide: FishingService, useValue: fishing as unknown as FishingService },
                { provide: TranslationService, useValue: {
                    instant: (key: string, params?: Record<string, unknown>) =>
                        params ? `${key} ${JSON.stringify(params)}` : key,
                } },
                {
                    provide: LibGamepadService,
                    useValue: {
                        registerAction: () => undefined,
                        unregisterAction: () => undefined,
                        buttonEvents: () => buttons.asObservable(),
                    },
                },
                { provide: LibSoundFxService, useValue: { play: () => undefined } },
                { provide: AssetService, useValue: { getAssetUrl: (path: string) => `/cdn/${path}` } },
                { provide: PortraitLoaderService, useValue: {
                    getTraitsForVariant: () => Promise.resolve({ variant: null }),
                    buildImageUrl: () => '',
                } },
            ],
        });
        // Live before the panel renders, as it is app-wide in the game.
        TestBed.inject(DialogService);
        const fixture = TestBed.createComponent(FishingOverlayComponent);
        fixture.detectChanges();
        return fixture;
    }

    /** Move the phase and let the claim effect run. */
    function enter(fixture: ReturnType<typeof mount>, phase: FishingUiPhase): void {
        fishing.phase.set(phase);
        fixture.detectChanges();
        fixture.detectChanges();
    }

    const controls = (): HTMLButtonElement[] =>
        Array.from(document.querySelectorAll<HTMLButtonElement>('.fishing .controls button'));
    const hint = (): string => document.querySelector('.fishing .hint')?.textContent ?? '';

    let restoreVisibility: () => void = () => undefined;

    beforeEach(() => {
        restoreVisibility = makeElementsVisible();
        vi.stubGlobal('ResizeObserver', class {
            observe() {}
            disconnect() {}
        });
        vi.spyOn(Date, 'now').mockImplementation(() => now);
    });

    afterEach(() => {
        restoreVisibility();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
        fishing.phase.set('idle');
        fishing.lastCatch.set(null);
        fishing.end.mockClear();
        fishing.start.mockClear();
        fishing.press.mockClear();
        fishing.release.mockClear();
        TestBed.resetTestingModule();
    });

    for (const result of ['landed', 'missed', 'escaped'] as const) {
        it(`focuses Cast again when the line comes in ${result}`, () => {
            const fixture = mount();
            enter(fixture, 'reel');
            enter(fixture, result);

            const [again] = controls();
            expect(again.textContent).toContain('story.fishing.ui.castAgain');
            expect(document.activeElement).toBe(again);
            fixture.destroy();
        });
    }

    it('casts again on a fresh Ⓐ, and only once', () => {
        const fixture = mount();
        enter(fixture, 'landed');
        settle();

        tap('A');
        expect(fishing.end).toHaveBeenCalledTimes(1);
        expect(fishing.start).toHaveBeenCalledTimes(1);
        // The press was the panel's: it did not also reach the new line.
        expect(fishing.press).not.toHaveBeenCalled();
        expect(fishing.phase()).toBe('starting');
        fixture.destroy();
    });

    it('does not cast again under the Ⓐ that was reeling the fish in', () => {
        const fixture = mount();
        enter(fixture, 'reel');
        // Holding to reel: the pad re-emits "down" while the button is held.
        pad('A', 'down');
        pad('A', 'down');
        expect(fishing.press).toHaveBeenCalledTimes(2);

        enter(fixture, 'landed');
        settle();
        pad('A', 'down');
        pad('A', 'down');
        expect(fishing.start).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(controls()[0]);

        // Let go, press again: that one is a choice.
        pad('A', 'up');
        tap('A');
        expect(fishing.start).toHaveBeenCalledTimes(1);
        fixture.destroy();
    });

    it('ignores a mash that lands inside the grace window', () => {
        const fixture = mount();
        enter(fixture, 'missed');
        tap('A');
        expect(fishing.start).not.toHaveBeenCalled();

        settle();
        tap('A');
        expect(fishing.start).toHaveBeenCalledTimes(1);
        fixture.destroy();
    });

    it('leaves on Ⓑ', () => {
        const fixture = mount();
        enter(fixture, 'escaped');

        tap('B');
        expect(fishing.end).toHaveBeenCalledTimes(1);
        expect(fishing.start).not.toHaveBeenCalled();
        fixture.detectChanges();
        expect(controls()).toHaveLength(0);
        fixture.destroy();
    });

    it('walks between Cast again and Leave on the d-pad, and Ⓐ takes Leave', () => {
        const fixture = mount();
        enter(fixture, 'landed');
        const [again, leave] = controls();

        buttons.next({ action: PAD.RIGHT, type: 'down' });
        expect(document.activeElement).toBe(leave);
        buttons.next({ action: PAD.LEFT, type: 'down' });
        expect(document.activeElement).toBe(again);
        buttons.next({ action: PAD.RIGHT, type: 'down' });

        settle();
        tap('A');
        expect(fishing.end).toHaveBeenCalledTimes(1);
        expect(fishing.start).not.toHaveBeenCalled();
        fixture.destroy();
    });

    it('walks on the arrow keys, and Enter too soon is refused', () => {
        const fixture = mount();
        enter(fixture, 'landed');
        const [again, leave] = controls();

        again.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        expect(document.activeElement).toBe(leave);
        leave.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
        expect(document.activeElement).toBe(again);

        const early = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
        again.dispatchEvent(early);
        expect(early.defaultPrevented).toBe(true);
        settle();
        const fresh = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
        again.dispatchEvent(fresh);
        expect(fresh.defaultPrevented).toBe(false);
        fixture.destroy();
    });

    it('leaves the pad alone while the line is out: Ⓐ strikes, the d-pad moves nothing', () => {
        const fixture = mount();
        enter(fixture, 'bite');
        const hold = controls()[0];
        hold.blur();

        buttons.next({ action: PAD.RIGHT, type: 'down' });
        expect(document.activeElement).not.toBe(controls()[1]);
        settle();
        pad('A', 'down');
        expect(fishing.press).toHaveBeenCalledTimes(1);
        pad('A', 'up');
        expect(fishing.release).toHaveBeenCalledTimes(1);
        expect(fishing.start).not.toHaveBeenCalled();
        expect(fishing.end).not.toHaveBeenCalled();
        fixture.destroy();
    });

    it('releases the claim when the panel goes, and on teardown', () => {
        const fixture = mount();
        enter(fixture, 'landed');
        settle();
        tap('A');
        fixture.detectChanges();
        expect(fishing.phase()).toBe('starting');

        // Back to casting: the bridge's Ⓑ no longer means anything here.
        fishing.end.mockClear();
        buttons.next({ action: PAD.CANCEL, type: 'down' });
        expect(fishing.end).not.toHaveBeenCalled();

        enter(fixture, 'missed');
        fixture.destroy();
        buttons.next({ action: PAD.CANCEL, type: 'down' });
        expect(fishing.end).not.toHaveBeenCalled();
    });

    it('prints the bindings the player actually has', () => {
        const fixture = mount();
        const device = TestBed.inject(InputDeviceService);
        const bindings = TestBed.inject(InputBindingsService);
        enter(fixture, 'wait');
        expect(hint()).toContain('"strike":"Space"');
        expect(hint()).toContain('"leave":"Esc"');

        device.use('gamepad');
        fixture.detectChanges();
        expect(hint()).toContain('"strike":"Ⓐ"');
        expect(hint()).toContain('"leave":"Ⓑ"');

        bindings.setBinding('fishing.strike', { buttons: [2] });
        fixture.detectChanges();
        expect(hint()).toContain('"strike":"Ⓧ"');

        enter(fixture, 'landed');
        expect(hint()).toContain('story.fishing.ui.resultHint');
        expect(hint()).toContain('"again":"Ⓐ"');
        fixture.destroy();
    });
});
