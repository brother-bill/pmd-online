import { DOCUMENT, DestroyRef, Directive, ElementRef, afterNextRender, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LibGameStepperComponent, LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import { BALANCE } from '../../config/balance.config';
import { ConfirmGrace } from '../../lib/input/confirm-grace';

/** A minus or a plus that is down, and what is holding it. */
interface Hold {
    readonly button: HTMLElement;
    readonly by: 'pointer' | 'key' | 'pad';
    timer: ReturnType<typeof setTimeout> | null;
    /** The steps the hold has made by itself. */
    steps: number;
}

/**
 * A held minus or plus goes on stepping, and a little faster as it goes
 * (`BALANCE.holdSteps`): a mouse button, a finger, Enter, Space or the pad's
 * A, all at the one pace (owner 2026-12-31: "we can have holding the button
 * move the quantity up/down").
 *
 * A press and its first step stay the button's own click. This only adds the
 * steps after it, and takes away the clicks a hold would make besides: the
 * repeats of a held Enter or A, which come at a pace of their own, and the
 * click of a finger or a Space let go at the end of a hold.
 *
 * It only ever changes the number. What the number is for has a button of its
 * own, where a held press acts once.
 */
@Directive({
    selector: 'lib-game-stepper[appPmdHoldSteps]',
    standalone: true,
})
export class PmdHoldStepsDirective {
    private readonly stepper = inject(LibGameStepperComponent);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    private readonly gamepad = inject(LibGamepadService);
    private hold: Hold | null = null;
    /** The hold a finger just ended has stepped, so the click that ends it does not. */
    private dropsClick = false;

    constructor() {
        const document = inject(DOCUMENT);
        const destroyRef = inject(DestroyRef);
        const listeners = new AbortController();
        const { signal } = listeners;
        // Captured: the button's own click handler is inside the host.
        this.host.addEventListener('click', event => this.onClick(event), { capture: true, signal });
        this.host.addEventListener('pointerdown', event => this.onPointerDown(event), { signal });
        this.host.addEventListener('keydown', event => this.onKeydown(event), { signal });
        this.host.addEventListener('contextmenu', event => {
            // A long touch is this hold, not a menu.
            if (this.hold?.by === 'pointer') event.preventDefault();
        }, { signal });
        this.host.addEventListener('pointerout', event => {
            const { hold } = this;
            if (hold?.by === 'pointer' && !(event.relatedTarget instanceof Node && hold.button.contains(event.relatedTarget))) this.stop();
        }, { signal });
        this.host.addEventListener('focusout', event => {
            if (this.hold && this.hold.by !== 'pointer' && event.target === this.hold.button) this.stop();
        }, { signal });
        // Wherever it is let go.
        document.addEventListener('pointerup', () => this.onPointerUp(), { capture: true, signal });
        document.addEventListener('pointercancel', () => this.hold?.by === 'pointer' && this.stop(), { capture: true, signal });
        document.addEventListener('keyup', event => this.onKeyup(event), { capture: true, signal });
        this.gamepad.buttonEvents().pipe(takeUntilDestroyed()).subscribe(({ type, button }) => {
            if (type === 'up' && button === LibGamepadButton.A && this.hold?.by === 'pad') this.stop();
        });
        // A long touch selects no text and opens no callout.
        afterNextRender({
            write: () => {
                for (const { style } of this.host.querySelectorAll<HTMLElement>('.lib-game-stepper__step')) {
                    style.setProperty('user-select', 'none');
                    style.setProperty('-webkit-user-select', 'none');
                    style.setProperty('-webkit-touch-callout', 'none');
                }
            },
        });
        destroyRef.onDestroy(() => {
            this.stop();
            listeners.abort();
        });
    }

    private onPointerDown(event: PointerEvent): void {
        this.dropsClick = false;
        const button = this.stepButton(event.target);
        if (button && event.isPrimary && event.button === 0) this.start(button, 'pointer');
    }

    private onPointerUp(): void {
        if (this.hold?.by !== 'pointer') return;
        this.dropsClick = this.hold.steps > 0;
        this.stop();
    }

    private onKeydown(event: KeyboardEvent): void {
        if (event.defaultPrevented || !ConfirmGrace.activates(event.key)) return;
        const button = this.stepButton(event.target);
        if (!button) return;
        if (!event.repeat) this.start(button, 'key');
        // The click of a repeat: the hold has its own pace.
        else if (this.hold?.by === 'key' && event.key === 'Enter') event.preventDefault();
    }

    private onKeyup(event: KeyboardEvent): void {
        if (this.hold?.by !== 'key' || !ConfirmGrace.activates(event.key)) return;
        // Space clicks as it comes up, which after a hold is one step too many.
        if (event.key === ' ' && this.hold.steps > 0) event.preventDefault();
        this.stop();
    }

    /** The first click of a press steps. The pad's repeats are clicks too, and those do not. */
    private onClick(event: MouseEvent): void {
        const button = this.stepButton(event.target);
        if (!button) return;
        // `detail` is 0 for a click no pointer made.
        const endsHold = this.dropsClick && event.detail > 0;
        if (endsHold || this.hold?.by === 'pad') {
            this.dropsClick = false;
            event.preventDefault();
            event.stopImmediatePropagation();
        } else if (!this.hold && this.padIsDown()) {
            this.start(button, 'pad');
        }
    }

    private start(button: HTMLElement, by: Hold['by']): void {
        this.stop();
        const hold: Hold = { button, by, timer: null, steps: 0 };
        this.hold = hold;
        this.next(hold, BALANCE.holdSteps.delayMs);
    }

    private next(hold: Hold, afterMs: number): void {
        hold.timer = setTimeout(() => {
            // A release the pad kept to itself (`DialogService.ignoreHeldConfirm`).
            if (hold.by === 'pad' && !this.padIsDown()) return this.stop();
            this.stepper.stepBy(this.stepOf(hold.button));
            hold.steps++;
            const { firstMs, fasterBy, leastMs } = BALANCE.holdSteps;
            this.next(hold, Math.max(leastMs, firstMs * fasterBy ** hold.steps));
        }, afterMs);
    }

    private stop(): void {
        if (this.hold?.timer) clearTimeout(this.hold.timer);
        this.hold = null;
    }

    private stepButton(target: EventTarget | null): HTMLElement | null {
        return target instanceof Element ? target.closest<HTMLElement>('.lib-game-stepper__step') : null;
    }

    private stepOf(button: HTMLElement): number {
        return button.classList.contains('lib-game-stepper__step--increase') ? this.stepper.step() : -this.stepper.step();
    }

    private padIsDown(): boolean {
        return this.gamepad.heldInputs().buttons.has(LibGamepadButton.A);
    }
}
