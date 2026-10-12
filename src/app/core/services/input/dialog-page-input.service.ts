import { Injectable, inject } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { Observable, Subject } from 'rxjs';
import { BALANCE } from '../../../shared/config/balance.config';
import { INPUT_ACTIONS } from '../../../shared/config/input-bindings.config';
import { activeGamepad } from '../../../shared/lib/input/gamepad-poll';
import { InputBindingsService } from './input-bindings.service';
import { InputDeviceService } from './input-device.service';

/** -1 is the previous page, +1 the next. */
export type PageDirection = 1 | -1;

/**
 * How far a button is held, 0..1: its analog travel, or its digital bit when
 * it reports no travel at all (a digital ZL/ZR, the touch deck's pills).
 *
 * Travel first, never `max(value, pressed)`: `pressed` flips at the
 * browser's own threshold (about 0.12 of a trigger in Chromium), and letting
 * it promote a value of 0.13 to 1 is exactly the chatter the hysteresis in
 * `DialogPageInputService` exists to remove.
 */
export function buttonTravel(button: GamepadButton | undefined): number {
    if (!button) return 0;
    return button.value > 0 ? button.value : button.pressed ? 1 : 0;
}

/**
 * Marks a page owner (`PageOwnerService`): a cursor list, an icon grid or an
 * external pager (the Market's keyset pager, a dungeon log's pages). While a
 * pane holds one, `DialogService` does not also scroll that pane a page on
 * the same press — one pull, one meaning.
 */
export const PMD_PAGE_OWNER_ATTR = 'data-pmd-page-owner';

/** The touch deck's synthetic pad (`virtual-pad.ts`) is the only one at -1. */
const VIRTUAL_PAD_INDEX = -1;

const DIRECTIONS: readonly PageDirection[] = [-1, 1];

/**
 * The ONE source of pad page turns (`DIALOG_PAGE_PREV`/`NEXT`, LT/RT by
 * default) for every paged list, grid and scroll region in a dialog.
 *
 * ## Why it does not go through `LibGamepadService`
 *
 * The lib turns a button into an action on the browser's `pressed` bit, which
 * is right for every digital button and wrong for a trigger, the only analog
 * pair it is asked to treat as one. Owner playtest 2026-09-27: "to reach the
 * 'Next' page arrow for long lists like the Team & Guild Register, I can't
 * navigate between pages easily". Two ways that bit fails a trigger, both
 * pinned in `dialog-page-input.service.spec.ts`:
 * - **It has no hysteresis.** `pressed` is `value > threshold` every frame,
 *   so a trigger resting across the threshold is a stream of press/release
 *   edges — each one a page turn, plus the lib's auto-repeat restarted.
 * - **It is only as good as the browser's report.** A pad that reports the
 *   trigger's travel but never raises `pressed` (seen on non-XInput pads and
 *   some browser/driver pairs) never pages, however hard it is pulled.
 *
 * So this reads the same pad the lib and gameplay read (`activeGamepad()`,
 * which is also where the touch deck's L/R pills land) once a frame, takes
 * each bound button's TRAVEL, and turns it into edges with a press and a
 * release threshold (`BALANCE.dialogPagePull*`). A digital button reports 0
 * or 1 and passes through unchanged, so a remap onto a face button still
 * works. The fix this works around belongs in `LibGamepadService.poll`; the
 * PR body carries the exact change.
 *
 * ## Who answers
 *
 * `PageOwnerService`, for every list, grid and pager: the active page owner
 * of the pane input is driving (its docblock has the rule). Kangaskhan's
 * quantity picker is a page owner too, which is how a trigger on it steps
 * the amount and does not also turn the grid behind it. `DialogService`
 * scroll-pages a pane that holds no owner, and the dungeon ground menu still
 * reads the stream itself. Anything else that reads it has to keep LT/RT's
 * OTHER meanings intact the same way: the lake's camera reads the triggers
 * only while no dialog is stacked over it.
 *
 * It polls only while somebody is listening (`DialogService` does, for the
 * life of the app) AND there is a pad to read — a physical one once a frame,
 * like the lib; the touch deck only while a finger is on it (`worthPolling`).
 * A button already held when polling starts is not a press, and a held
 * button stays held across a dialog opening: a pull that began before a list
 * existed does not turn that list's first page.
 */
@Injectable({ providedIn: 'root' })
export class DialogPageInputService {
    private readonly document = inject(DOCUMENT);
    private readonly bindings = inject(InputBindingsService);
    private readonly inputDevice = inject(InputDeviceService);

    private readonly turns$$ = new Subject<PageDirection>();
    /** Held directions → when the next auto-repeat is due (Infinity: never). */
    private readonly held = new Map<PageDirection, number>();
    private listeners = 0;
    private frame = 0;
    /** A frame is scheduled. */
    private running = false;

    /** Page turns from the pad, auto-repeating while the button is held. */
    turns(): Observable<PageDirection> {
        return new Observable<PageDirection>(subscriber => {
            const subscription = this.turns$$.subscribe(subscriber);
            if (this.listeners++ === 0) this.start();
            return () => {
                subscription.unsubscribe();
                if (--this.listeners === 0) this.stop();
            };
        });
    }

    /**
     * One frame of the pad. Public so a spec can hand it a synthetic
     * `Gamepad` and a clock, the way `InputDeviceService.observeGamepads` is.
     *
     * `quiet` records what is held without turning a page — the first frame
     * after polling starts.
     */
    sample(pad: Gamepad | null, now: number, quiet = false): void {
        for (const direction of DIRECTIONS) {
            const travel = this.travel(pad, direction);
            const repeatAt = this.held.get(direction);
            if (repeatAt === undefined) {
                if (travel < BALANCE.dialogPagePullPress) continue;
                if (quiet) {
                    this.held.set(direction, Infinity);
                    continue;
                }
                this.held.set(direction, now + BALANCE.dialogPageRepeatDelayMs);
                // The pill on the touch deck is not a pad in the player's
                // hand; `InputDeviceService` ignores it for the same reason.
                if (pad && pad.index !== VIRTUAL_PAD_INDEX) this.inputDevice.use('gamepad');
                this.turns$$.next(direction);
                continue;
            }
            if (travel <= BALANCE.dialogPagePullRelease) {
                this.held.delete(direction);
            } else if (now >= repeatAt) {
                this.held.set(direction, now + BALANCE.dialogPageRepeatMs);
                this.turns$$.next(direction);
            }
        }
    }

    /** The furthest any button bound to this direction is held. */
    private travel(pad: Gamepad | null, direction: PageDirection): number {
        if (!pad) return 0;
        const action =
            direction === 1 ? INPUT_ACTIONS.DIALOG_PAGE_NEXT : INPUT_ACTIONS.DIALOG_PAGE_PREV;
        let travel = 0;
        for (const index of this.bindings.buttonsFor(action)) {
            travel = Math.max(travel, buttonTravel(pad.buttons[index]));
        }
        return travel;
    }

    private start(): void {
        const win = this.document.defaultView;
        this.sample(activeGamepad(), performance.now(), true);
        win?.addEventListener('gamepadconnected', this.wake);
        win?.addEventListener('pointerdown', this.wake, { capture: true, passive: true });
        this.wake();
    }

    private stop(): void {
        const win = this.document.defaultView;
        win?.removeEventListener('gamepadconnected', this.wake);
        win?.removeEventListener('pointerdown', this.wake, { capture: true });
        win?.cancelAnimationFrame?.(this.frame);
        this.running = false;
        this.frame = 0;
        this.held.clear();
    }

    /**
     * Start the frame loop if it is parked. It parks whenever there is
     * nothing to read (below), and two things end that: a pad connecting —
     * the browser only exposes one after its first press — and a touch,
     * which is how the deck's L/R pills arrive (a pill sets the synthetic
     * pad's button in its own pointerdown, before the frame this schedules).
     */
    private readonly wake = (): void => {
        const win = this.document.defaultView;
        if (this.running || this.listeners === 0) return;
        if (typeof win?.requestAnimationFrame !== 'function') return;
        this.running = true;
        this.frame = win.requestAnimationFrame(this.poll);
    };

    private readonly poll = (): void => {
        const pad = activeGamepad();
        this.sample(pad, performance.now());
        if (!this.worthPolling(pad)) {
            this.running = false;
            return;
        }
        this.frame = this.document.defaultView!.requestAnimationFrame(this.poll);
    };

    /**
     * A physical pad is read every frame, as the lib and gameplay read it.
     * No pad, or only the touch deck at rest, parks the loop: an idle
     * synthetic pad has nothing to say until a finger lands, and a loop that
     * never parks is one a spec's `vi.runAllTimers()` cannot finish.
     */
    private worthPolling(pad: Gamepad | null): boolean {
        if (!pad) return false;
        if (pad.index !== VIRTUAL_PAD_INDEX) return true;
        return this.held.size > 0 || pad.buttons.some(button => button.pressed);
    }
}
