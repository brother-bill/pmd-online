import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import { IssueReportInputService } from '../../../../core/services/input/issue-report-input.service';
import { TranslationService } from '@singularity/ngx-utils';
import {
    setVirtualButton as setPadButton,
    setVirtualPadEnabled,
    setVirtualStick as setPadStick,
} from '../../../lib/input/virtual-pad';

/**
 * On-screen touch controls that impersonate a standard-mapping gamepad, so
 * every existing input consumer works unchanged. Each press/stick move is
 * written to BOTH input worlds (doc 10):
 *  - virtual-pad.ts → polled by Phaser gameplay via activeGamepad()
 *  - LibGamepadService.setVirtual* → event stream for menus/dialogs/HUD
 *
 * The stick additionally synthesizes d-pad presses (with hysteresis) into
 * the UI world only, so flicking it scrolls menus — hardware sticks don't
 * do that, but on touch there's no separate d-pad to fall back to.
 *
 * Layout is pure CSS: portrait = an opaque deck in normal flow below the
 * canvas (phaser-game.component.scss gives it the remaining height);
 * landscape = translucent fixed overlays in the canvas corners.
 * Mount it only on touch devices (TouchDeviceService).
 */
@Component({
    selector: 'app-touch-controls',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <!-- touchstart preventDefault: Safari ignores pointerdown's
             preventDefault for compatibility mouse events — without this,
             every tap ALSO fires mousedown/click ~300ms later, stealing
             focus to these buttons (breaking the dialog A-confirm) and
             double-firing on DOM menus. Chrome honors pointerdown alone. -->
        <div
            class="deck"
            (contextmenu)="$event.preventDefault()"
            (touchstart)="$event.preventDefault()">
            <div class="top-row">
            <button
                type="button"
                class="pill shoulder-l"
                [attr.aria-label]="aria.l"
                (pointerdown)="press($event, BTN.LT)"
                (pointerup)="release($event, BTN.LT)"
                (pointercancel)="release($event, BTN.LT)"
                (lostpointercapture)="release($event, BTN.LT)"
            >
                L
            </button>
            <button
                type="button"
                class="pill start"
                [attr.aria-label]="aria.start"
                (pointerdown)="press($event, BTN.START)"
                (pointerup)="release($event, BTN.START)"
                (pointercancel)="release($event, BTN.START)"
                (lostpointercapture)="release($event, BTN.START)"
            >
                START
            </button>
            <button
                type="button"
                class="pill report"
                [attr.aria-label]="reportLabel()"
                [title]="reportLabel()"
                (touchstart)="$event.stopPropagation()"
                (click)="reports.open()"
            ><span aria-hidden="true">!</span></button>
            <button
                type="button"
                class="pill shoulder-r"
                [attr.aria-label]="aria.r"
                (pointerdown)="press($event, BTN.RT)"
                (pointerup)="release($event, BTN.RT)"
                (pointercancel)="release($event, BTN.RT)"
                (lostpointercapture)="release($event, BTN.RT)"
            >
                R
            </button>
            </div>

            <div class="main-row">
            <div
                class="stick-base"
                role="slider"
                [attr.aria-label]="aria.move"
                (pointerdown)="stickDown($event)"
                (pointermove)="stickMove($event)"
                (pointerup)="stickEnd($event)"
                (pointercancel)="stickEnd($event)"
                (lostpointercapture)="stickEnd($event)"
            >
                <div
                    class="stick-knob"
                    [class.engaged]="stickEngaged()"
                    [style.transform]="'translate(' + knob().x + 'px,' + knob().y + 'px)'"
                ></div>
            </div>

            <div class="diamond">
                @for (btn of faceButtons; track btn.index) {
                    <button
                        type="button"
                        class="face"
                        [class]="'face face-' + btn.key"
                        [style.grid-area]="btn.key"
                        [attr.aria-label]="btn.aria"
                        (pointerdown)="press($event, btn.index)"
                        (pointerup)="release($event, btn.index)"
                        (pointercancel)="release($event, btn.index)"
                        (lostpointercapture)="release($event, btn.index)"
                    >
                        {{ btn.label }}
                    </button>
                }
            </div>
            </div>
        </div>
    `,
    styles: [
        `
            :host {
                display: block;
                touch-action: none;
                user-select: none;
                -webkit-user-select: none;
                -webkit-touch-callout: none;
            }

            .deck {
                height: 100%;
            }

            button,
            .stick-base {
                touch-action: none;
            }

            button {
                display: flex;
                align-items: center;
                justify-content: center;
                border: 2px solid rgba(255, 255, 255, 0.35);
                background: rgba(20, 20, 28, 0.75);
                color: rgba(255, 255, 255, 0.85);
                font-weight: 700;
                padding: 0;
            }

            button:active {
                background: rgba(90, 90, 110, 0.85);
                border-color: rgba(255, 255, 255, 0.7);
            }

            .pill {
                border-radius: 999px;
                height: 42px;
                min-width: 72px;
                font-size: 15px;
                letter-spacing: 0.08em;
            }

            .report { min-width: 44px; }
            .report:focus-visible { outline: 3px solid var(--pmd-gold); outline-offset: 2px; }

            .face {
                border-radius: 50%;
                width: var(--face-size, 60px);
                height: var(--face-size, 60px);
                font-size: 20px;
            }

            .face-a { border-color: rgba(110, 220, 130, 0.6); }
            .face-b { border-color: rgba(235, 110, 110, 0.6); }
            .face-x { border-color: rgba(110, 160, 235, 0.6); }
            .face-y { border-color: rgba(235, 210, 110, 0.6); }

            /* Nintendo layout: A on the right, B on the bottom */
            .diamond {
                display: grid;
                grid-template-areas:
                    '. y .'
                    'x . a'
                    '. b .';
                gap: 2px;
            }

            .stick-base {
                position: relative;
                width: var(--stick-size, 140px);
                height: var(--stick-size, 140px);
                border-radius: 50%;
                border: 2px solid rgba(255, 255, 255, 0.3);
                background: radial-gradient(
                    circle,
                    rgba(40, 40, 52, 0.7) 0%,
                    rgba(20, 20, 28, 0.75) 100%
                );
            }

            .stick-knob {
                position: absolute;
                inset: 0;
                margin: auto;
                width: 42%;
                height: 42%;
                border-radius: 50%;
                background: rgba(180, 180, 200, 0.8);
                border: 2px solid rgba(255, 255, 255, 0.5);
                pointer-events: none;
            }

            .stick-knob.engaged {
                background: rgba(220, 220, 240, 0.95);
            }

            /* ── Portrait: opaque deck below the canvas ─────────────────── */
            @media (orientation: portrait) {
                .deck {
                    display: flex;
                    flex-direction: column;
                    padding: 10px 16px calc(32px + env(safe-area-inset-bottom));
                    background: #16161c;
                }

                /* Two independent rows so a narrow phone never couples the
                   shoulder row's width to the stick+diamond row's width
                   (a shared grid min-content overflowed at 412px) */
                /* The band --pmd-touch-shoulder-h reserves. The chat log
                   docks under the canvas with position: fixed and would
                   otherwise land on these three buttons — read that token's
                   comment before changing this height. */
                .top-row {
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    min-height: var(--pmd-touch-shoulder-h, 62px);
                }

                .start { min-width: 72px; }

                /* Clusters anchor to the bottom of the deck, where thumbs rest */
                .main-row {
                    flex: 1;
                    min-height: 0;
                    display: flex;
                    justify-content: space-between;
                    align-items: flex-end;
                    padding-top: 12px;
                }

                .stick-base { --stick-size: clamp(110px, 34vw, 170px); }
                .diamond { --face-size: clamp(48px, 15vw, 72px); }
            }

            /* ── Landscape: translucent overlays over the canvas ────────── */
            @media (orientation: landscape) {
                .deck {
                    position: fixed;
                    inset: 0;
                    pointer-events: none;
                    z-index: 50;
                }

                /* rows only exist for portrait flow — flatten them here so
                   every control positions against the viewport */
                .top-row,
                .main-row {
                    display: contents;
                }

                /* The canvas fills the whole landscape screen now, so these
                   sit over live game — ghost-faint until touched */
                button,
                .stick-base {
                    pointer-events: auto;
                    opacity: 0.22;
                }

                button:active,
                .stick-base:active {
                    opacity: 0.8;
                }

                /* One 24px edge gap + hardware inset per side; every fixed
                   control derives from these (change the gap in ONE place) */
                .stick-base,
                .diamond,
                .shoulder-l,
                .shoulder-r {
                    position: fixed;
                    --edge-l: calc(24px + env(safe-area-inset-left));
                    --edge-r: calc(24px + env(safe-area-inset-right));
                    --edge-b: calc(24px + env(safe-area-inset-bottom));
                }

                .stick-base {
                    left: var(--edge-l);
                    bottom: var(--edge-b);
                    --stick-size: clamp(110px, 22vh, 150px);
                }

                .diamond {
                    right: var(--edge-r);
                    bottom: var(--edge-b);
                    --face-size: clamp(48px, 10vh, 64px);
                }

                .shoulder-l {
                    left: var(--edge-l);
                    bottom: calc(var(--edge-b) + clamp(110px, 22vh, 150px) + 18px);
                }

                .shoulder-r {
                    right: var(--edge-r);
                    bottom: calc(var(--edge-b) + 3 * clamp(48px, 10vh, 64px) + 22px);
                }

                .report {
                    position: fixed;
                    left: calc(50% + 50px);
                    bottom: calc(8px + env(safe-area-inset-bottom));
                    opacity: 1;
                }

                .start {
                    position: fixed;
                    left: 50%;
                    transform: translateX(-50%);
                    bottom: calc(8px + env(safe-area-inset-bottom));
                    height: 34px;
                    min-width: 84px;
                    font-size: 12px;
                }
            }
        `,
    ],
})
export class TouchControlsComponent {
    protected readonly reports = inject(IssueReportInputService);
    private readonly gamepad = inject(LibGamepadService);
    private readonly trans = inject(TranslationService);
    private readonly destroyRef = inject(DestroyRef);

    protected readonly BTN = LibGamepadButton;
    protected reportLabel(): string { return this.trans.instant('story.issueReport.open'); }

    protected readonly aria = {
        move: this.trans.instant('touch_controls.move'),
        l: this.trans.instant('touch_controls.l'),
        r: this.trans.instant('touch_controls.r'),
        start: this.trans.instant('touch_controls.start'),
    };

    /** Xbox-style diamond: Y top, X left, B right, A bottom (matches HUD hints). */
    protected readonly faceButtons = [
        { index: LibGamepadButton.Y, key: 'y', label: 'Y', aria: this.trans.instant('touch_controls.y') },
        { index: LibGamepadButton.X, key: 'x', label: 'X', aria: this.trans.instant('touch_controls.x') },
        { index: LibGamepadButton.B, key: 'b', label: 'B', aria: this.trans.instant('touch_controls.b') },
        { index: LibGamepadButton.A, key: 'a', label: 'A', aria: this.trans.instant('touch_controls.a') },
    ] as const;

    /** Knob offset in px from the base center. */
    protected readonly knob = signal({ x: 0, y: 0 });
    protected readonly stickEngaged = signal(false);

    private stickPointer: number | null = null;
    private menuDpad: number | null = null;
    private readonly heldButtons = new Set<number>();

    constructor() {
        setVirtualPadEnabled(true);
        this.destroyRef.onDestroy(() => {
            for (const button of [...this.heldButtons]) this.setButton(button, false);
            this.updateStick(0, 0);
            setVirtualPadEnabled(false);
        });
    }

    protected press(event: PointerEvent, button: number): void {
        // preventDefault also suppresses the synthetic mouse/click events a
        // touch would otherwise generate (no double-firing on DOM menus)
        event.preventDefault();
        capturePointer(event);
        this.setButton(button, true);
    }

    protected release(event: PointerEvent, button: number): void {
        this.setButton(button, false);
    }

    protected stickDown(event: PointerEvent): void {
        event.preventDefault();
        const base = event.currentTarget as HTMLElement;
        capturePointer(event);
        this.stickPointer = event.pointerId;
        this.stickEngaged.set(true);
        this.trackStick(event, base);
    }

    protected stickMove(event: PointerEvent): void {
        if (event.pointerId !== this.stickPointer) return;
        this.trackStick(event, event.currentTarget as HTMLElement);
    }

    protected stickEnd(event: PointerEvent): void {
        if (event.pointerId !== this.stickPointer) return;
        this.stickPointer = null;
        this.stickEngaged.set(false);
        this.knob.set({ x: 0, y: 0 });
        this.updateStick(0, 0);
    }

    private trackStick(event: PointerEvent, base: HTMLElement): void {
        const rect = base.getBoundingClientRect();
        const radius = rect.width / 2;
        let x = (event.clientX - (rect.left + radius)) / radius;
        let y = (event.clientY - (rect.top + radius)) / radius;
        const magnitude = Math.hypot(x, y);
        if (magnitude > 1) {
            x /= magnitude;
            y /= magnitude;
        }
        // Full-radius travel: the knob's CENTER rides out to the base's rim
        // (knob overhangs the rim by its own radius at full tilt), instead of
        // stopping short where its edge met the rim — bigger visual throw
        const knobTravel = radius;
        this.knob.set({ x: x * knobTravel, y: y * knobTravel });
        this.updateStick(x, y);
    }

    /** Every button goes to both input worlds — gameplay polls, UI subscribes. */
    private setButton(button: number, pressed: boolean): void {
        if (pressed) this.heldButtons.add(button);
        else this.heldButtons.delete(button);
        setPadButton(button, pressed);
        this.gamepad.setVirtualButton(button, pressed);
    }

    private updateStick(x: number, y: number): void {
        setPadStick(x, y); // gameplay movement (analog in hub, 8-way snap in dungeon)
        this.gamepad.setVirtualStick(x, y); // move-wheel spoke flicks
        this.syncMenuDpad(x, y); // menu navigation
    }

    /**
     * Dominant-axis 4-way d-pad synthesis with hysteresis (press at 0.5,
     * release at 0.35 so the boundary doesn't chatter). UI world only —
     * gameplay already reads the analog axes, feeding it d-pad presses too
     * would be redundant.
     */
    private syncMenuDpad(x: number, y: number): void {
        const PRESS = 0.5;
        const RELEASE = 0.35;
        const magnitude = Math.hypot(x, y);

        let next = this.menuDpad;
        if (magnitude < RELEASE) {
            next = null;
        } else if (magnitude >= PRESS) {
            next =
                Math.abs(x) >= Math.abs(y)
                    ? x > 0
                        ? LibGamepadButton.DPAD_RIGHT
                        : LibGamepadButton.DPAD_LEFT
                    : y > 0
                      ? LibGamepadButton.DPAD_DOWN
                      : LibGamepadButton.DPAD_UP;
        }

        if (next === this.menuDpad) return;
        if (this.menuDpad !== null) this.gamepad.setVirtualButton(this.menuDpad, false);
        if (next !== null) this.gamepad.setVirtualButton(next, true);
        this.menuDpad = next;
    }
}

/**
 * setPointerCapture throws NotFoundError when the pointer is already gone
 * (ultra-short taps, synthetic/e2e events). Capture is an enhancement —
 * losing it only means a drag that leaves the element stops tracking.
 */
function capturePointer(event: PointerEvent): void {
    try {
        (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    } catch {
        /* keep the press */
    }
}
