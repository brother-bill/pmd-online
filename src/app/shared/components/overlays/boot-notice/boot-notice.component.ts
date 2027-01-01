import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
    LibGameButtonDirective,
    LibGamepadButton,
    LibGamepadInputDevice,
    LibGamepadService,
    LibProgressBarComponent,
} from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { BootWatchService } from '../../../../core/services/boot-watch/boot-watch.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { bootPercent } from '../../../../core/boot/boot-watch';
import { injectText } from '../../../../core/services/i18n/inject-text';
import { CONNECTION_STATUS_URL } from '../../../config/connection.config';

/** The notice's pad actions, namespaced. */
const PAD = { RETRY: 'pmdBootRetry', RELOAD: 'pmdBootReload' } as const;

/**
 * A for Try again (Reload when there is nothing to retry), X for Reload. The
 * loading screen has no other use for either: its "press anything" gate only
 * appears once loading is over, and this notice is gone by then.
 */
export const BOOT_NOTICE_PAD_BUTTONS = { retry: LibGamepadButton.A, reload: LibGamepadButton.X } as const;

/**
 * "Still loading. This can take a little longer after an update."
 * (2026-10-28, reworded 2027-01-01): the boot watchdog's notice, from `BootWatchService.phase()`. Eight
 * seconds in it names the step and its progress; thirty seconds in it adds
 * Try again (only when something is waiting to be retried), Reload and the
 * status page. It replaces `index.html`'s inline copy once Angular is up.
 * When a boot file got no answer at all, the first line names the server it
 * was asked of (`BootWatchService.failedHost`), with a line on what usually
 * stands between a player and one server: a network filter, a firewall, or
 * that server being down (Discord, 2026-12-05).
 *
 * It never takes focus and never blocks the boot underneath: `role="status"`,
 * so a screen reader hears it without losing its place, and the buttons are
 * real buttons for Tab and touch. A pad reaches them through A and X.
 *
 * Screen space, outside every canvas box, where `--ui-font-scale` is the
 * `:root` 1: it magnifies the chat widget's way (ui-scale.config.ts), ONE
 * font size off `--ui-magnification` on the host and `em` for every other
 * length, real px only for the bottom margin (with its safe-area inset) and
 * the 24px tap floor. It is up while the HUD overlay is not, so what it reads
 * then is `AppComponent`'s viewport estimate of the same model. An explicit
 * unitless line-height. --pmd-z-boot-notice (1000) puts it over the pre-boot
 * splash (999) and under a CDK dialog raised during boot (the overlay
 * container, also 1000, comes later in the document).
 */
@Component({
    selector: 'app-boot-notice',
    standalone: true,
    imports: [LibGameButtonDirective, LibProgressBarComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (visible()) {
        <div class="notice" role="status" data-nosnippet [attr.data-phase]="watch.phase()">
            <p class="message">{{ message() }}</p>
            @if (watch.failedHost()) {
            <p class="host-hint">{{ t('boot_notice.host_hint') }}</p>
            }
            <p class="step">{{ stepLine() }}</p>
            <lib-progress-bar
                class="bar"
                [mode]="watch.progress() === null ? 'indeterminate' : 'determinate'"
                [value]="percent()"
                [ariaLabel]="message()" />
            @if (stuck()) {
            <p class="stuck">{{ t('boot_notice.stuck') }}</p>
            <div class="actions">
                @if (watch.canRetry()) {
                <button type="button" libGameBtn variant="secondary" class="action" (click)="watch.retry()">
                    @if (padHints()) {<span class="glyph" aria-hidden="true">{{ retryGlyph() }}</span>}
                    {{ t('boot_notice.retry') }}
                </button>
                }
                <button type="button" libGameBtn variant="secondary" class="action" (click)="watch.reload()">
                    @if (padHints()) {<span class="glyph" aria-hidden="true">{{ reloadGlyph() }}</span>}
                    {{ t('boot_notice.reload') }}
                </button>
                <a class="status" [href]="statusUrl" target="_blank" rel="noopener">{{ t('boot_notice.status_link') }}</a>
            </div>
            }
        </div>
        }
    `,
    styles: [
        `
            :host {
                font-size: max(12px, calc(12px * var(--ui-magnification, 3)));
            }

            .notice {
                position: fixed;
                left: 50%;
                bottom: max(16px, env(safe-area-inset-bottom));
                transform: translateX(-50%);
                z-index: var(--pmd-z-boot-notice);
                box-sizing: border-box;
                width: min(43em, 92vw);
                padding: 0.85em 1.15em;
                /* The rejoin banner's panel: white at 0.5 over --pmd-panel-bg
                   is 5.2:1 for the edge (WCAG 1.4.11). */
                border: max(1px, 0.08em) solid rgba(255, 255, 255, 0.5);
                border-radius: 0.5em;
                background: var(--pmd-panel-bg);
                color: #fff;
                /* UI_FALLBACK_LINE_HEIGHT: the dash and the Japanese lines
                   come from the fallback face. */
                line-height: 1.2;
                text-align: center;
                /* Clicks go through to the loading screen under it (its
                   tap-to-start gate is the whole canvas); only the buttons
                   and the link take them. A loading curtain that swallowed
                   pointer events was reverted on 2026-10-28 (#1174). */
                pointer-events: none;
            }

            .message {
                margin: 0 0 0.35em;
                font-size: 1.25em;
                color: var(--pmd-warn);
            }

            .host-hint,
            .step,
            .stuck {
                margin: 0 0 0.5em;
                font-size: 1.1em;
            }

            .bar {
                display: block;
                margin: 0.35em 0 0.65em;
            }

            .actions {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                justify-content: center;
                gap: 0.85em;
            }

            .action,
            .status {
                pointer-events: auto;
            }

            .action {
                flex: 0 0 auto;
                font-size: 1.1em;
                /* A tap target, not only a click one (WCAG 2.5.8). */
                min-height: 24px;
            }

            .status {
                font-size: 1.1em;
                color: var(--pmd-gold);
            }

            .glyph {
                margin-right: 0.35em;
                color: var(--pmd-gold);
            }
        `,
    ],
})
export class BootNoticeComponent {
    protected readonly t = injectText();
    protected readonly watch = inject(BootWatchService);
    private readonly trans = inject(TranslationService);
    private readonly inputDevice = inject(InputDeviceService);
    private readonly gamepad = inject(LibGamepadService);

    protected readonly statusUrl = CONNECTION_STATUS_URL;
    protected readonly retryGlyph = computed(() => this.inputDevice.padGlyph(BOOT_NOTICE_PAD_BUTTONS.retry));
    protected readonly reloadGlyph = computed(() => this.inputDevice.padGlyph(BOOT_NOTICE_PAD_BUTTONS.reload));

    protected readonly visible = computed(() => {
        const phase = this.watch.phase();
        return phase === 'slow' || phase === 'stuck';
    });
    protected readonly stuck = computed(() => this.watch.phase() === 'stuck');
    /** The slow line, or the server a boot file got no answer from when one did not. */
    protected readonly message = computed(() => {
        const host = this.watch.failedHost();
        return host ? String(this.trans.instant('boot_notice.host_failed', { host })) : this.t('boot_notice.slow');
    });
    protected readonly percent = computed(() => bootPercent(this.watch.progress() ?? 0));
    protected readonly stepLine = computed(() => {
        const step = this.t(this.watch.step());
        if (this.watch.progress() === null) return step;
        return String(this.trans.instant('boot_notice.progress', { step, percent: this.percent() }));
    });

    constructor() {
        this.gamepad.registerAction(PAD.RETRY, { gamepad: { buttons: [BOOT_NOTICE_PAD_BUTTONS.retry] } });
        this.gamepad.registerAction(PAD.RELOAD, { gamepad: { buttons: [BOOT_NOTICE_PAD_BUTTONS.reload] } });
        const destroyRef = inject(DestroyRef);
        this.gamepad
            .buttonEvents()
            .pipe(takeUntilDestroyed(destroyRef))
            .subscribe(event => {
                // On release, once per press: a held button repeats `down`.
                if (event.type !== 'up' || event.device === LibGamepadInputDevice.KEYBOARD) return;
                if (!this.stuck()) return;
                if (event.action === PAD.RETRY) this.watch.retry();
                else if (event.action === PAD.RELOAD) this.watch.reload();
            });
        const release = () => {
            this.gamepad.unregisterAction(PAD.RETRY);
            this.gamepad.unregisterAction(PAD.RELOAD);
        };
        destroyRef.onDestroy(release);
        // The boot is over for good: A and X go back to the game.
        effect(() => {
            if (this.watch.phase() === 'done') release();
        });
    }

    /** Pad glyphs on the buttons, while a pad is what the player is holding. */
    protected padHints(): boolean {
        return this.inputDevice.device() === 'gamepad';
    }
}
