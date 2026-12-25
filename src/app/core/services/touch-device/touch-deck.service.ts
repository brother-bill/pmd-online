import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, computed, effect, inject, signal } from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';
import { InputDeviceService } from '../input/input-device.service';
import { UiSettingsService, touchDeckShown } from '../ui-settings/ui-settings.service';
import { TouchDeviceService } from './touch-device.service';

/**
 * Is the touch deck (the stick and the buttons) on screen? The ONE answer:
 * the game host mounts the deck by it, and everything that stands out of
 * the deck's way does so only while there is a deck (owner 2026-12-23: with
 * the buttons hidden, a tablet still had its chat top right and the town
 * clock beside it, for a stick that was not there).
 *
 * - `shown`: a touch screen whose deck is up (`touchDeckShown`).
 * - `corners`: that deck floats over the game's bottom corners, a touch
 *   screen on its side. Only then do the chat, the HUD dock, the clock and
 *   the dungeon's bar make room; without it they rest as on a computer.
 *   Upright the deck has a band of its own, and nothing here changes.
 *
 * A stylesheet cannot ask this of a media query, which knows the pointer and
 * not the deck: a component whose styles make room binds a class to
 * `corners` and keeps its touch landscape block under that class.
 *
 * **A tap on a control finishes before the deck comes up.** On Auto a touch
 * brings the deck back, and with it the chat moves across the screen. Doing
 * both on the pointerdown would take the control out from under the finger
 * before its click, so a touch that starts on anything but the game's canvas
 * holds the answer as it was until that touch and its click are over.
 */
@Injectable({ providedIn: 'root' })
export class TouchDeckService {
    private readonly document = inject(DOCUMENT);
    private readonly destroyRef = inject(DestroyRef);
    private readonly touch = inject(TouchDeviceService);
    private readonly settings = inject(UiSettingsService);
    private readonly input = inject(InputDeviceService);

    private readonly asked = computed(
        () =>
            this.touch.isTouchDevice() &&
            touchDeckShown(this.settings.onScreenControls(), this.input.isTouch(), this.settings.touchButtonsHidden()),
    );
    /** A touch on a control began with the deck down, and is not over yet. */
    private readonly held = signal(false);
    /** `shown` as last drawn: what a pointerdown finds, whoever hears it first. */
    private drawn = false;
    private timer: ReturnType<typeof setTimeout> | null = null;
    private started = false;

    readonly shown = computed(() => this.asked() && !this.held());
    readonly corners = computed(() => this.shown() && !this.touch.isPortraitTouch());

    private readonly eightWay = signal(false);
    /**
     * What the player moves off a dungeon floor walks in eight directions
     * only: a café chef on a shift (`KitchenDir`), so the stick shows its
     * eight notches as it does on a floor (owner 2026-12-25). The square, the
     * camps and the café between shifts walk freely and never set it.
     */
    readonly eightDirections = this.eightWay.asReadonly();
    setEightDirections(on: boolean): void {
        this.eightWay.set(on);
    }

    constructor() {
        effect(() => {
            this.drawn = this.shown();
        });
    }

    /** Listens for the touches that hold the answer. Called by the game host. */
    start(): void {
        const view = this.document.defaultView;
        if (this.started || !view) return;
        this.started = true;
        const down = (event: PointerEvent) => {
            if (event.pointerType !== 'touch' && event.pointerType !== 'pen') return;
            this.clearTimer();
            this.held.set(!this.drawn && !(event.target instanceof HTMLCanvasElement));
        };
        // Not pointercancel: the browser sends it when it takes a touch over
        // to scroll, with the finger still down on the list.
        const up = (event: Event) => {
            if (!this.held() || ('touches' in event && (event as TouchEvent).touches.length > 0)) return;
            this.release(BALANCE.touchDeckTapSettleMs);
        };
        const click = () => {
            if (this.held()) this.release(0);
        };
        const events: readonly (readonly [string, (event: never) => void])[] = [
            ['pointerdown', down],
            ['pointerup', up],
            ['touchend', up],
            ['touchcancel', up],
            ['click', click],
        ];
        for (const [name, listener] of events) view.addEventListener(name, listener as EventListener, true);
        this.destroyRef.onDestroy(() => {
            this.clearTimer();
            for (const [name, listener] of events) view.removeEventListener(name, listener as EventListener, true);
        });
    }

    private release(afterMs: number): void {
        this.clearTimer();
        this.timer = setTimeout(() => {
            this.timer = null;
            this.held.set(false);
        }, afterMs);
    }

    private clearTimer(): void {
        if (this.timer !== null) clearTimeout(this.timer);
        this.timer = null;
    }
}
