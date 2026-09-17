import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    HostListener,
    effect,
    inject,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LibGamepadButton, LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { UI_SFX_VOLUME } from '../../../config/ui-sfx.config';
import { activeGamepad } from '../../../lib/input/gamepad-poll';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { FishingService } from '../../../../core/services/fishing/fishing.service';

/** Overlay-prefixed pad action ids (doc 10 input worlds). */
const PAD_ACTIONS = {
    HOLD: 'fishingHold',
    LEAVE: 'fishingLeave',
} as const;

/**
 * The cast → bite → strike → reel minigame view (doc 27 §3). Pure DOM over
 * the hub scene: the state machine lives in FishingService; this component
 * forwards input (keyboard Space/E, pad A, touch hold-button), renders the
 * tension/progress bars and the placeholder bobber (no art exists yet —
 * primitives with a ?debug label), announces every message in a live
 * region, and honours the app-level reduced-motion opt-out by scaling all
 * movement with --ui-motion-shift.
 */
@Component({
    selector: 'app-fishing-overlay',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (fishing.active()) {
            <div class="fishing" role="group" [attr.aria-label]="t('story.fishing.ui.title')">
                <div class="pond-stage" aria-hidden="true">
                    @if (debug) {
                        <span class="debug-label">bobber/splash placeholder</span>
                    }
                    <div
                        class="bobber"
                        [class.bobbing]="fishing.phase() === 'wait'"
                        [class.splash]="fishing.phase() === 'bite' || fishing.phase() === 'landed'"
                    ></div>
                </div>

                <div class="panel">
                    <h2 class="mode-label">{{ t('story.fishing.ui.active') }}</h2>
                    <p class="phase-line" role="status">{{ phaseText() }}</p>

                    @if (fishing.phase() === 'reel' && !fishing.simpleReel()) {
                        <div class="bars">
                            <div
                                class="bar"
                                role="progressbar"
                                [attr.aria-label]="t('story.fishing.ui.progress')"
                                [attr.aria-valuenow]="pct(fishing.snapshot()?.progress)"
                                aria-valuemin="0"
                                aria-valuemax="100"
                            >
                                <div class="fill progress" [style.width.%]="pct(fishing.snapshot()?.progress)"></div>
                            </div>
                            <div
                                class="bar"
                                role="progressbar"
                                [attr.aria-label]="t('story.fishing.ui.tension')"
                                [attr.aria-valuenow]="pct(fishing.snapshot()?.tension)"
                                aria-valuemin="0"
                                aria-valuemax="100"
                            >
                                <div class="fill tension" [style.width.%]="pct(fishing.snapshot()?.tension)"></div>
                            </div>
                            @if (fishing.snapshot()?.pulling) {
                                <p class="pull-warning" role="status">{{ t('story.fishing.ui.release') }}</p>
                            }
                        </div>
                    }

                    <div class="log" role="log" aria-live="polite" [attr.aria-label]="t('story.fishing.ui.log')">
                        @for (msg of fishing.messages(); track $index) {
                            <p class="msg" [attr.aria-label]="msg">{{ msg }}</p>
                        }
                    </div>

                    <div class="controls">
                        @if (isResult()) {
                            <button type="button" class="pmd-button action" (click)="castAgain()">
                                {{ t('story.fishing.ui.castAgain') }}
                            </button>
                        } @else {
                            <button
                                type="button"
                                class="pmd-button pmd-button--primary action hold-button"
                                (pointerdown)="onHoldStart($event)"
                                (pointerup)="onHoldEnd()"
                                (pointercancel)="onHoldEnd()"
                                (keydown.enter)="fishing.press()"
                                (keyup.enter)="fishing.release()"
                            >
                                {{ holdLabel() }}
                            </button>
                        }
                        <button type="button" class="pmd-button action" (click)="fishing.end()">
                            {{ t('story.fishing.ui.leave') }}
                        </button>
                    </div>
                    <p class="hint">{{ t('story.fishing.ui.hint', { strike: inputDevice.choose('Space/E', 'Ⓐ', t('story.fishing.ui.strike')), leave: inputDevice.choose('Esc', 'Ⓑ', t('story.fishing.ui.leave')) }) }}</p>
                </div>
            </div>
        }
    `,
    styles: [
        `
            :host {
                display: block;
                pointer-events: none;
            }
            .fishing {
                position: absolute;
                inset: 0;
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: flex-end;
                /* Design space: .overlay-wrapper's transform already applies
                   --ui-scale, so a raw px value IS the scaled one. */
                padding-bottom: 24px;
                gap: 12px;
            }
            .pond-stage {
                position: relative;
                height: 64px;
                display: flex;
                align-items: flex-end;
                justify-content: center;
            }
            .debug-label {
                position: absolute;
                top: -14px;
                font-size: 9px;
                color: #ffd54f;
                background: rgba(0, 0, 0, 0.6);
                padding: 1px 4px;
            }
            /* Placeholder bobber: a red/white primitive until real art lands. */
            .bobber {
                width: 18px;
                height: 18px;
                border-radius: 50%;
                background: linear-gradient(#ff5350 50%, #f8f8f8 50%);
                border: 2px solid #20242c;
            }
            .bobber.bobbing {
                animation: bob 1.6s ease-in-out infinite;
            }
            .bobber.splash {
                animation: splash 420ms ease-out;
                box-shadow: 0 0 0 6px rgba(128, 216, 255, 0.45);
            }
            @keyframes bob {
                0%,
                100% {
                    transform: translateY(0);
                }
                50% {
                    /* Offset only — --ui-motion-shift 0 stills the bobber. */
                    transform: translateY(calc(6px * var(--ui-motion-shift, 1)));
                }
            }
            @keyframes splash {
                from {
                    transform: translateY(calc(-10px * var(--ui-motion-shift, 1)));
                }
                to {
                    transform: translateY(0);
                }
            }
            .panel {
                pointer-events: auto;
                /* --ui-box-w is the design box in DESIGN px (the container
                   size ÷ --ui-scale), which is what "92% of the screen"
                   means in here. Raw vw would measure the real viewport and
                   then be scaled by the wrapper on top of that. */
                width: min(420px, calc(var(--ui-box-w, 1920px) * 0.92));
                background: var(--hud-panel-bg);
                border: var(--hud-panel-border);
                border-radius: 6px;
                padding: 10px 14px;
                color: white;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                text-shadow: var(--hud-text-shadow);
            }
            .mode-label {
                margin: 0 0 6px;
                font-size: calc(14px * var(--ui-font-scale, 1));
            }
            .phase-line {
                margin: 0 0 6px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                color: var(--pmd-gold-bright);
            }
            .bars {
                margin-bottom: 6px;
            }
            .bar {
                height: 10px;
                background: rgba(255, 255, 255, 0.12);
                border: 1px solid rgba(255, 255, 255, 0.35);
                border-radius: 3px;
                margin-bottom: 4px;
                overflow: hidden;
            }
            .fill {
                height: 100%;
            }
            .fill.progress {
                background: #80d8ff;
            }
            .fill.tension {
                background: #ff5350;
            }
            .pull-warning {
                margin: 0;
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: #ff5350;
            }
            .log {
                max-height: 72px;
                overflow-y: auto;
                margin-bottom: 6px;
            }
            .msg {
                margin: 0;
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1.4;
            }
            .controls {
                display: flex;
                gap: 8px;
                flex-wrap: wrap;
            }
            .action {
                font-size: calc(11px * var(--ui-font-scale, 1));
                padding: 6px 12px;
                /* At the shared magnification floor, 56 design px still
                   provides a 24px touch target. */
                min-width: 56px;
                min-height: 56px;
            }
            .hold-button {
                touch-action: none;
                user-select: none;
            }
            .hint {
                margin: 6px 0 0;
                font-size: calc(9px * var(--ui-font-scale, 1));
                opacity: 0.75;
            }
        `,
    ],
})
export class FishingOverlayComponent {
    protected readonly inputDevice = inject(InputDeviceService);
    protected readonly fishing = inject(FishingService);
    private readonly gamepad = inject(LibGamepadService);
    private readonly dialogService = inject(DialogService);
    private readonly soundFx = inject(LibSoundFxService);
    private readonly trans = inject(TranslationService);
    private readonly destroyRef = inject(DestroyRef);

    protected readonly debug =
        typeof window !== 'undefined' && window.location.search.includes('debug');

    private lastPhase = 'idle';

    constructor() {
        this.gamepad.registerAction(PAD_ACTIONS.HOLD, {
            gamepad: { buttons: [LibGamepadButton.A] },
        });
        this.gamepad.registerAction(PAD_ACTIONS.LEAVE, {
            gamepad: { buttons: [LibGamepadButton.B] },
        });
        this.gamepad
            .buttonEvents()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(event => {
                if (!this.fishing.active() || this.dialogService.hasOpenDialogs()) return;
                if (event.action === PAD_ACTIONS.HOLD) {
                    if (event.type === 'down') this.fishing.press();
                    else this.fishing.release();
                } else if (event.action === PAD_ACTIONS.LEAVE && event.type === 'down') {
                    this.fishing.end();
                }
            });
        // Phase-edge feedback: SFX on bite/land/lose, pad rumble on the bite.
        effect(() => {
            const phase = this.fishing.phase();
            if (phase === this.lastPhase) return;
            this.lastPhase = phase;
            if (phase === 'bite') {
                this.playSfx('menuConfirm', UI_SFX_VOLUME.textConfirm);
                this.rumble();
            } else if (phase === 'landed') {
                this.playSfx('menuConfirm', UI_SFX_VOLUME.textConfirm);
            } else if (phase === 'missed' || phase === 'escaped') {
                this.playSfx('menuCancel', UI_SFX_VOLUME.menuNav);
            }
        });
        this.destroyRef.onDestroy(() => {
            for (const action of Object.values(PAD_ACTIONS)) this.gamepad.unregisterAction(action);
        });
    }

    @HostListener('document:keydown', ['$event'])
    onKeydown(event: KeyboardEvent): void {
        if (!this.fishing.active() || this.dialogService.hasOpenDialogs()) return;
        if (event.repeat) return;
        if (event.key === ' ' && event.target instanceof Element &&
            event.target.closest('button:not(.hold-button)')) return;
        if (event.key === ' ' || event.key === 'e' || event.key === 'E') {
            event.preventDefault();
            this.fishing.press();
        } else if (event.key === 'Escape') {
            event.preventDefault();
            this.fishing.end();
        }
    }

    @HostListener('document:keyup', ['$event'])
    onKeyup(event: KeyboardEvent): void {
        if (!this.fishing.active() || this.dialogService.hasOpenDialogs()) return;
        if (event.key === ' ' && event.target instanceof Element &&
            event.target.closest('button:not(.hold-button)')) return;
        if (event.key === ' ' || event.key === 'e' || event.key === 'E') {
            event.preventDefault();
            this.fishing.release();
        }
    }

    protected onHoldStart(event: PointerEvent): void {
        (event.target as HTMLElement).setPointerCapture(event.pointerId);
        this.fishing.press();
    }

    protected onHoldEnd(): void {
        this.fishing.release();
    }

    protected castAgain(): void {
        this.fishing.end();
        void this.fishing.start();
    }

    protected isResult(): boolean {
        const phase = this.fishing.phase();
        return phase === 'landed' || phase === 'missed' || phase === 'escaped';
    }

    protected phaseText(): string {
        switch (this.fishing.phase()) {
            case 'starting':
                return this.t('story.fishing.ui.phase.starting');
            case 'wait':
                return this.t('story.fishing.ui.phase.wait');
            case 'bite':
                return this.t('story.fishing.ui.phase.bite');
            case 'reel':
                return this.t('story.fishing.ui.phase.reel');
            case 'landed':
                return this.t('story.fishing.ui.phase.landed');
            case 'missed':
                return this.t('story.fishing.ui.phase.missed');
            case 'escaped':
                return this.t('story.fishing.ui.phase.escaped');
            default:
                return '';
        }
    }

    protected holdLabel(): string {
        return this.fishing.phase() === 'reel'
            ? this.t('story.fishing.ui.holdReel')
            : this.t('story.fishing.ui.strike');
    }

    protected pct(fraction: number | undefined): number {
        return Math.round((fraction ?? 0) * 100);
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    private playSfx(key: string, volume: number): void {
        try {
            this.soundFx.play(key, { volume });
        } catch {
            /* sound not loaded — ignore */
        }
    }

    /** Pad rumble on the bite, where the hardware supports it. */
    private rumble(): void {
        try {
            const pad = activeGamepad();
            const actuator = (
                pad as (Gamepad & { vibrationActuator?: { playEffect?: (type: string, params: object) => Promise<unknown> } }) | null
            )?.vibrationActuator;
            void actuator?.playEffect?.('dual-rumble', {
                duration: 200,
                strongMagnitude: 0.6,
                weakMagnitude: 0.4,
            });
        } catch {
            /* no haptics — ignore */
        }
    }
}
