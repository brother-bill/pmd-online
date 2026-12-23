import { TestBed } from '@angular/core/testing';
import type { Subscription } from 'rxjs';
import { LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import { BALANCE } from '../../../shared/config/balance.config';
import { INPUT_ACTIONS } from '../../../shared/config/input-bindings.config';
import { setVirtualButton, setVirtualPadEnabled } from '../../../shared/lib/input/virtual-pad';
import { fakeGamepad } from '../../../../testing/fake-gamepad';
import type { FakeButton } from '../../../../testing/fake-gamepad';
import { DialogPageInputService, buttonTravel } from './dialog-page-input.service';
import type { PageDirection } from './dialog-page-input.service';
import { InputBindingsService } from './input-bindings.service';
import { InputDeviceService } from './input-device.service';

/**
 * Owner playtest 2026-09-27 (controller): "to reach the 'Next' page arrow for
 * long lists like the Team & Guild Register, I can't navigate between pages
 * easily". LT/RT were already bound to paging. This pins what a trigger pull
 * actually produced on the way there, and what produces it now.
 *
 * Every pad here is a synthetic standard-mapping `Gamepad` — jsdom has no
 * Gamepad API — shaped like what Chromium reports for an Xbox or DualSense
 * trigger: `value` is the travel, `pressed` is the browser's own
 * `value > ~0.12` bit.
 */

/** LT at `value` travel, with the browser's bit stated separately. */
function lt(value: number, pressed = value > 0.12): Gamepad {
    return fakeGamepad({ [LibGamepadButton.LT]: { value, pressed } satisfies FakeButton });
}

function rt(value: number, pressed = value > 0.12): Gamepad {
    return fakeGamepad({ [LibGamepadButton.RT]: { value, pressed } satisfies FakeButton });
}

describe('LibGamepadService (the lib as shipped) — why paging stopped going through it', () => {
    // These pin the lib's CURRENT behaviour, which is the reason
    // `DialogPageInputService` exists. When `LibGamepadService.poll` reads a
    // trigger's travel with hysteresis (the change in the PR body), the last
    // two flip — delete them and consider routing pages back through the lib.
    const ACTION = 'specPagePrev';
    let lib: LibGamepadService;
    let current: Gamepad = lt(0);
    let downs = 0;
    const original = Object.getOwnPropertyDescriptor(navigator, 'getGamepads');

    beforeEach(() => {
        Object.defineProperty(navigator, 'getGamepads', {
            configurable: true,
            value: () => [current],
        });
        current = lt(0);
        downs = 0;
        TestBed.configureTestingModule({});
        lib = TestBed.inject(LibGamepadService);
        lib.registerAction(ACTION, { gamepad: { buttons: [LibGamepadButton.LT] } });
        lib.buttonEvents().subscribe(event => {
            if (event.action === ACTION && event.type === 'down') downs++;
        });
    });

    afterEach(() => {
        lib.unregisterAction(ACTION);
        TestBed.resetTestingModule();
        if (original) Object.defineProperty(navigator, 'getGamepads', original);
        else delete (navigator as { getGamepads?: unknown }).getGamepads;
    });

    /** One frame of the lib's own poll, against whatever `current` is. */
    function frame(pad: Gamepad): void {
        current = pad;
        lib['poll']();
    }

    it('fires on a trigger whose travel never reaches 1.0, as long as `pressed` rises', () => {
        frame(lt(0));
        frame(lt(0.4));
        expect(downs).toBe(1);
    });

    it('never fires for a pull the browser reports as travel without `pressed`', () => {
        frame(lt(0));
        frame(lt(0.9, false));
        frame(lt(1, false));
        expect(downs).toBe(0);
    });

    it('fires once per flicker of `pressed` — a trigger resting at its threshold chatters', () => {
        frame(lt(0));
        for (const value of [0.13, 0.11, 0.13, 0.11, 0.13]) frame(lt(value));
        expect(downs).toBe(3);
    });
});

describe('DialogPageInputService', () => {
    let pages: DialogPageInputService;
    let turns: PageDirection[];
    let listening: Subscription;

    function listen(): void {
        listening = pages.turns().subscribe(direction => turns.push(direction));
    }

    beforeEach(() => {
        localStorage.removeItem('pmd:input-bindings');
        TestBed.configureTestingModule({});
        pages = TestBed.inject(DialogPageInputService);
        turns = [];
        listen();
    });

    afterEach(() => {
        // Unsubscribing is what stops the service's frame loop.
        listening.unsubscribe();
        setVirtualPadEnabled(false);
        TestBed.resetTestingModule();
        localStorage.removeItem('pmd:input-bindings');
    });

    it('turns one page per pull, on travel, however far short of 1.0 the pull stops', () => {
        pages.sample(lt(0), 0);
        pages.sample(lt(0.3), 16);
        expect(turns).toEqual([]); // past the browser's bit, not yet a pull
        pages.sample(lt(0.55), 32);
        expect(turns).toEqual([-1]);
        pages.sample(lt(0.55), 48);
        pages.sample(lt(0), 64);
        pages.sample(rt(0.7), 80);
        expect(turns).toEqual([-1, 1]);
    });

    it('turns the page for a pull whose `pressed` bit lags or never rises', () => {
        pages.sample(lt(0.9, false), 0);
        expect(turns).toEqual([-1]);
        // …and the bit arriving late is the same pull, not a second one
        pages.sample(lt(0.9, true), 16);
        expect(turns).toEqual([-1]);
    });

    it('does not chatter: a trigger wavering above the release point is one pull', () => {
        pages.sample(lt(0.6), 0);
        for (const [i, value] of [0.3, 0.45, 0.28, 0.52, 0.3].entries()) {
            pages.sample(lt(value), 16 + i * 16);
        }
        expect(turns).toEqual([-1]);
        pages.sample(lt(BALANCE.dialogPagePullRelease), 200);
        pages.sample(lt(0.6), 216);
        expect(turns).toEqual([-1, -1]);
    });

    it('repeats a held pull after a delay, then at the repeat rate', () => {
        const delay = BALANCE.dialogPageRepeatDelayMs;
        const every = BALANCE.dialogPageRepeatMs;
        pages.sample(rt(1), 0);
        pages.sample(rt(1), delay - 1);
        expect(turns).toEqual([1]);
        pages.sample(rt(1), delay);
        expect(turns).toEqual([1, 1]);
        pages.sample(rt(1), delay + every - 1);
        expect(turns).toEqual([1, 1]);
        pages.sample(rt(1), delay + every);
        expect(turns).toEqual([1, 1, 1]);
    });

    it('reads a digital button as fully travelled — a digital ZL/ZR, or a remap', () => {
        const noTravel = { value: 0, pressed: true };
        pages.sample(fakeGamepad({ [LibGamepadButton.LT]: noTravel }), 0);
        expect(turns).toEqual([-1]);

        TestBed.inject(InputBindingsService).setBinding(INPUT_ACTIONS.DIALOG_PAGE_NEXT, {
            buttons: [LibGamepadButton.X],
        });
        pages.sample(fakeGamepad({ [LibGamepadButton.RT]: 1 }), 16);
        expect(turns).toEqual([-1]); // RT is not bound to it any more
        pages.sample(fakeGamepad({ [LibGamepadButton.X]: 1 }), 32);
        expect(turns).toEqual([-1, 1]);
    });

    it("pages from the touch deck's L/R pills without calling them a pad in hand", () => {
        const device = TestBed.inject(InputDeviceService);
        device.use('touch');
        // Stop polling, hold the pill, start again: the first frame is the
        // one that sees it held.
        listening.unsubscribe();
        setVirtualPadEnabled(true);
        setVirtualButton(LibGamepadButton.RT, true);
        listen();
        // Held when polling began: not a press (the pull that opened a list
        // must not turn its first page)…
        expect(turns).toEqual([]);
        pages.sample(fakeGamepad({}, { index: -1 }), 0);
        pages.sample(fakeGamepad({ [LibGamepadButton.RT]: 1 }, { index: -1 }), 16);
        // …while a fresh press of it is.
        expect(turns).toEqual([1]);
        expect(device.device()).toBe('touch');
    });

    it('parks its frame loop with no pad to read, and a touch on the deck wakes it', () => {
        listening.unsubscribe();
        // jsdom has no Gamepad API, but another spec file in this worker may
        // have left a stub with a pad on it, and a pad is read every frame.
        const left = Object.getOwnPropertyDescriptor(navigator, 'getGamepads');
        Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [] });
        vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
        try {
            listen();
            // No pad: one frame, then parked —
            // a loop that never parks is one runAllTimers cannot finish.
            vi.runAllTimers();
            setVirtualPadEnabled(true);
            vi.runAllTimers(); // the deck at rest is not worth a frame either
            // The pill sets the synthetic pad in its own pointerdown…
            window.dispatchEvent(new Event('pointerdown'));
            setVirtualButton(LibGamepadButton.RT, true);
            vi.advanceTimersToNextFrame();
            expect(turns).toEqual([1]);
            setVirtualButton(LibGamepadButton.RT, false);
            vi.runAllTimers(); // …and lifting the finger parks it again
            expect(turns).toEqual([1]);
        } finally {
            vi.useRealTimers();
            if (left) Object.defineProperty(navigator, 'getGamepads', left);
            else delete (navigator as { getGamepads?: unknown }).getGamepads;
        }
    });

    it('claims the prompts for the pad when a physical trigger turns a page', () => {
        const device = TestBed.inject(InputDeviceService);
        device.use('keyboard');
        pages.sample(lt(0.9, false), 0);
        expect(device.device()).toBe('gamepad');
    });

    it('buttonTravel: travel first, the digital bit only when there is no travel', () => {
        expect(buttonTravel(undefined)).toBe(0);
        expect(buttonTravel({ value: 0.13, pressed: true, touched: true })).toBe(0.13);
        expect(buttonTravel({ value: 0, pressed: true, touched: true })).toBe(1);
        expect(buttonTravel({ value: 0.8, pressed: false, touched: false })).toBe(0.8);
    });
});
