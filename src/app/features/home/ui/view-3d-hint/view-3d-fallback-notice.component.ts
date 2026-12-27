import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, inject, input, output } from '@angular/core';
import { LibGameButtonDirective, LibGamepadButton } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { openIssueReport } from '../../../../core/dialogs/issue-report.dialog';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { INPUT_ACTIONS } from '../../../../shared/config/input-bindings.config';
import { activeGamepad, padButtonPressed } from '../../../../shared/lib/input/gamepad-poll';
import { acceptsTypedText } from '../../../../shared/lib/input/typed-text';
import { ONLINE_FEATURES } from '../../../../shared/lib/http/online-features';
import { firstRowControl, padRoutesHeld, stepRowControl } from '../../lib/camp-hud-focus';
import { Camp3dWalkService } from '../../services/camp-3d-walk.service';

/** The notice's line: by surface, and by whether the device cannot draw 3D or the view stopped. */
const ONLY_2D_LINES = {
    camp: { device: 'story.home.view3d.only-2d.camp', failed: 'story.home.view3d.only-2d.camp-failed' },
    room: { device: 'story.home.view3d.only-2d.room', failed: 'story.home.view3d.only-2d.room-failed' },
} as const;

/** The row's arrow keys: back or on along its buttons. */
const ROW_ARROWS: Readonly<Record<string, 1 | -1>> = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };

/** The pad buttons the row reads while it holds focus. */
const PAD_ROW_BUTTONS: readonly number[] = [
    LibGamepadButton.DPAD_LEFT, LibGamepadButton.DPAD_RIGHT, LibGamepadButton.DPAD_UP, LibGamepadButton.DPAD_DOWN,
    LibGamepadButton.A, LibGamepadButton.B,
];

/**
 * The ONE notice of 2D-only mode (owner 2026-12-21, `View2dOnlyService`),
 * for the room and the camp (`Home3dWalkHostComponent`,
 * `Camp3dWalkHostComponent`): "your device can't show this in 3D, so this
 * is a simple camp (or room) you can't decorate; please report a bug". The
 * walk service puts it up once per visit in that mode, and once per failure
 * where the 3D view stopped this session.
 *
 * Its buttons: "Report a bug" opens the game's issue report (the hub
 * menu's, `openIssueReport`; only in a build with a server, where a report
 * can be sent); "Try 3D again" only where the 3D failed this session and
 * could be tried again (`retry`); and dismiss.
 *
 * It is not a dialog and takes no focus by itself: the 2D walker's keys and
 * the pad are heard on the window and must stay live, so it sits at the top
 * of the stage, clear of the walker, and only its own box takes the
 * pointer. Tab reaches its buttons as any control. The straight way there,
 * for the keyboard and the only one for a pad, is the camp's own
 * `CAMP_HUD_FOCUS` (F6, or the right stick pushed up), named under the line
 * off touch: it focuses the first button and holds the walker
 * (`Camp3dWalkService.hudFocus`, read by the plot scene for the camp and
 * the room alike) while the row takes the arrows and the d-pad, A presses,
 * and B, Escape or the same key again hands focus back. Enter and Space are
 * the buttons' own.
 *
 * Leaving the room or the camp takes it down too. A canvas sibling's text
 * (ui-scale.config.ts): one font size off `--ui-magnification`, `em` for
 * the rest, the 44px tap floor in real px.
 */
@Component({
    selector: 'app-view-3d-fallback-notice',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective],
    host: {
        '(document:keydown)': 'onKeydown($event)',
        '(document:focusin)': 'onFocusIn($event)',
        '(document:focusout)': 'onFocusOut($event)',
        '(document:pointerdown)': 'onPointerDown($event)',
        '(window:blur)': 'leaveFocus(true)',
    },
    template: `
        <div class="notice" role="alert" [attr.data-surface]="surface()">
            <p>{{ t(message()) }}</p>
            <div class="actions">
                @if (online) {
                    <button libGameBtn type="button" data-command="report" (click)="report()">{{ t('story.issueReport.open') }}</button>
                }
                @if (retry()) {
                    <button libGameBtn variant="secondary" type="button" data-command="retry" (click)="retried.emit()">{{ t('story.home.view3d.retry') }}</button>
                }
                <button libGameBtn variant="secondary" type="button" data-command="dismiss" (click)="dismissed.emit()">{{ t('story.home.view3d.fallback-dismiss') }}</button>
            </div>
            @if (focusPrompt(); as prompt) {
                <p class="prompt">{{ prompt }}</p>
            }
        </div>
    `,
    styles: [`
        :host { position: absolute; inset: 0 0 auto 0; display: flex; justify-content: center; pointer-events: none; }
        .notice {
            pointer-events: auto;
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 0.6em;
            margin-top: 0.6em;
            padding: 0.4em 0.8em;
            max-width: min(90%, 40em);
            background: var(--pmd-panel-bg);
            color: #fff;
            font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
            font-size: max(12px, calc(12px * var(--ui-magnification, 3)));
            line-height: 1.35;
        }
        p { margin: 0; flex: 1 1 16em; }
        .prompt { flex-basis: 100%; font-size: 0.85em; }
        .actions { display: flex; flex-wrap: wrap; gap: 0.6em; }
        button { flex: 0 0 auto; min-width: 44px; min-height: 44px; }
    `],
})
export class View3dFallbackNoticeComponent {
    /** Which picture is 2D-only: the camp or the room. */
    readonly surface = input.required<'camp' | 'room'>();
    /** The 3D failed this session and may be tried again ("Try 3D again" shown). False where the device cannot draw 3D. */
    readonly retry = input(false);
    readonly retried = output<void>();
    readonly dismissed = output<void>();
    private readonly trans = inject(TranslationService);
    private readonly dialogs = inject(DialogService);
    private readonly input = inject(InputDeviceService);
    private readonly bindings = inject(InputBindingsService);
    private readonly walk = inject(Camp3dWalkService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly document = inject(DOCUMENT);
    /** A report is sent to the server: no button in a build without one (as the hub menu). */
    protected readonly online = inject(ONLINE_FEATURES);
    /** The focus mode's claim on the pad and the arrows; null outside the mode. */
    private releaseFocus: (() => void) | null = null;
    /** Where focus was before the mode, to hand it back. */
    private returnFocus: HTMLElement | null = null;
    /** The pad route was held a frame ago (edge detection). */
    private padWasDown = false;
    /** The row's pad buttons held a frame ago (edge detection). */
    private padHeld: readonly number[] = [];

    /** The device cannot, or the view stopped: two lines per surface. */
    protected readonly message = computed(() => ONLY_2D_LINES[this.surface()][this.retry() ? 'failed' : 'device']);

    /** "[F6] On-screen buttons" (or "[R↑] …" on a pad); nothing on touch, where a finger taps the buttons. */
    protected readonly focusPrompt = computed(() => this.input.device() === 'touch'
        ? null
        : this.input.boundPrompt(this.t('story.home.view3d.camp.hud-focus'), INPUT_ACTIONS.CAMP_HUD_FOCUS));

    constructor() {
        // The pad's way in, polled each frame as the gameplay input world is
        // (`gamepad-poll.ts`): a stick flick is no button LibGamepadService hears.
        const view = this.document.defaultView;
        if (view && typeof view.requestAnimationFrame === 'function') {
            let frame = 0;
            const tick = () => {
                this.readPad(activeGamepad());
                frame = view.requestAnimationFrame(tick);
            };
            frame = view.requestAnimationFrame(tick);
            inject(DestroyRef).onDestroy(() => view.cancelAnimationFrame(frame));
        }
        inject(DestroyRef).onDestroy(() => this.leaveFocus(false));
    }

    /** "Report a bug": the game's issue report, as the hub menu opens it. The notice stays until dismissed. */
    protected report(): void {
        this.leaveFocus(false);
        openIssueReport(this.dialogs);
    }

    /** F6 (or its remap): into the buttons, or back out; Escape and the arrows while in. */
    onKeydown(event: KeyboardEvent): void {
        if (event.defaultPrevented) return;
        if (this.releaseFocus && event.key === 'Escape') {
            event.preventDefault();
            this.leaveFocus(true);
            return;
        }
        const step = this.releaseFocus ? ROW_ARROWS[event.key] : undefined;
        if (step) {
            event.preventDefault();
            this.stepRow(step);
            return;
        }
        if (this.bindings.actionFor(event, [INPUT_ACTIONS.CAMP_HUD_FOCUS]) !== INPUT_ACTIONS.CAMP_HUD_FOCUS) return;
        if (event.target instanceof Element && acceptsTypedText(event.target)) return;
        if (!this.releaseFocus && this.dialogs.hasOpenDialogs()) return;
        event.preventDefault();
        if (!event.repeat) this.stepFocus();
    }

    /** Focus landing anywhere outside the buttons ends the mode, without pulling it back. */
    onFocusIn(event: FocusEvent): void {
        if (!this.releaseFocus) return;
        if (event.target instanceof Node && this.row()?.contains(event.target)) return;
        this.leaveFocus(false);
    }

    /**
     * Focus going nowhere: a button gone from under it, or Tab past the page's
     * last control. No focusin tells of that.
     */
    onFocusOut(event: FocusEvent): void {
        if (!this.releaseFocus || event.relatedTarget !== null) return;
        setTimeout(() => {
            const active = this.document.activeElement;
            if (active === null || active === this.document.body) this.leaveFocus(false);
        });
    }

    /**
     * A press anywhere but on the buttons ends the mode. The game's canvas
     * takes no focus, so a click on it moves focus nowhere and `onFocusIn`
     * never hears of it: the walker stood still until Escape (owner
     * 2026-12-26: "i get soft locked from this").
     */
    onPointerDown(event: PointerEvent): void {
        const target = event.composedPath()[0] ?? event.target;
        if (this.releaseFocus && !(target instanceof Node && this.row()?.contains(target))) this.leaveFocus(true);
    }

    /** Into the first button, or out of the mode when it is on. Public for specs. */
    stepFocus(): void {
        if (this.releaseFocus) {
            this.leaveFocus(true);
            return;
        }
        const row = this.row();
        const first = firstRowControl(row);
        if (!row || !first) return;
        const active = this.document.activeElement;
        this.returnFocus = active instanceof HTMLElement && active !== this.document.body ? active : null;
        this.releaseFocus = this.dialogs.claimInput({ element: row, cancel: () => this.leaveFocus(true), selfDriven: true });
        this.padHeld = PAD_ROW_BUTTONS.filter(button => padButtonPressed(activeGamepad(), button));
        this.walk.setHudFocus(true);
        first.focus();
    }

    /** Is the mode on? For specs. */
    focusHeld(): boolean {
        return this.releaseFocus !== null;
    }

    /** One frame of the pad: the route in or out, then the row's d-pad, A and B while in. */
    private readPad(pad: Gamepad | null): void {
        const down = padRoutesHeld(pad, this.bindings.buttonsFor(INPUT_ACTIONS.CAMP_HUD_FOCUS), this.padWasDown);
        if (down && !this.padWasDown && (this.releaseFocus || !this.dialogs.hasOpenDialogs())) this.stepFocus();
        this.padWasDown = down;
        const held = PAD_ROW_BUTTONS.filter(button => padButtonPressed(pad, button));
        const fresh = held.filter(button => !this.padHeld.includes(button));
        this.padHeld = held;
        if (!this.releaseFocus || this.dialogs.hasOpenDialogs()) return;
        for (const button of fresh) {
            if (button === LibGamepadButton.B) {
                this.leaveFocus(true);
                return;
            }
            if (button === LibGamepadButton.A) {
                const active = this.document.activeElement;
                if (active instanceof HTMLElement && this.row()?.contains(active)) active.click();
                return;
            }
            this.stepRow(button === LibGamepadButton.DPAD_LEFT || button === LibGamepadButton.DPAD_UP ? -1 : 1);
        }
    }

    private row(): HTMLElement | null {
        return this.host.nativeElement.querySelector<HTMLElement>('.actions');
    }

    private stepRow(direction: 1 | -1): void {
        stepRowControl(this.row(), this.document.activeElement, direction)?.focus();
    }

    /** End the mode; `restore` puts focus back where it was before it. */
    protected leaveFocus(restore: boolean): void {
        const release = this.releaseFocus;
        if (!release) return;
        this.releaseFocus = null;
        release();
        this.walk.setHudFocus(false);
        const back = this.returnFocus;
        const row = this.row();
        this.returnFocus = null;
        if (!restore) return;
        const active = this.document.activeElement;
        if (back?.isConnected) back.focus();
        else if (active instanceof HTMLElement && row?.contains(active)) active.blur();
    }

    protected t(key: string): string {
        const value = this.trans.instant(key);
        return typeof value === 'string' ? value : key;
    }
}
