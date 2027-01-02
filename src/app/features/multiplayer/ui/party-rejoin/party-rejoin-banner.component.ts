import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LibGameButtonDirective, LibGamepadButton, LibGamepadInputDevice, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { injectText } from '../../../../core/services/i18n/inject-text';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { PartyRejoinService } from '../../services/party-rejoin.service';
import { PartySessionService } from '../../services/party-session.service';

/** The banner's pad actions, namespaced. */
const PAD = {
    /** Try again, when the banner offers it. */
    RETRY: 'pmdRejoinRetry',
    /** The banner's "no": Cancel while in flight, Dismiss otherwise. */
    CLOSE: 'pmdRejoinClose',
} as const;

/** Y and X: the two face buttons the square's walker leaves free (A talks, B runs). */
export const REJOIN_PAD_BUTTONS = { retry: LibGamepadButton.Y, close: LibGamepadButton.X } as const;

/**
 * "Rejoining ABC123…" (owner, 2026-09-21).
 *
 * The rejoin is automatic but never silent and never irreversible: a player
 * who refreshed in order to LEAVE a party must be able to get out, so the
 * in-flight state carries a Cancel that leaves the room and forgets the code.
 * A window that found nobody (or no network) offers Try again beside
 * Dismiss (doc 52 §3.2); Dismiss is where the code is forgotten. Every other
 * state is a report the player can dismiss.
 *
 * The same banner says that the party service cannot be reached
 * (`PartyRejoinService.unreachable`, doc 49 §6 item 5) for a room opened any
 * other way, with Try again and Dismiss. It waits while a dialog is up: Play
 * Together says the same thing there, and one of them is enough.
 *
 * Every button is a real button, so keyboard (Tab, Enter/Space) and touch
 * reach it as they reach anything. A pad reaches it through Y (Try again)
 * and X (Cancel / Dismiss), shown on the buttons while a pad is the device
 * in use — but only in the square with no dialog up: the rejoin runs on hub
 * entry, and a banner that outlived it must not take X or Y from a dungeon
 * or a dialog.
 *
 * Screen space (a sibling of the canvas in `phaser-game.component.html`), so
 * no ancestor scales it and `--ui-font-scale` is the `:root` 1 — an inert
 * hook out here. It magnifies the chat widget's way (ui-scale.config.ts): ONE
 * font size off `--ui-magnification` on the host, every other length in `em`
 * off it, real px only for the 24px tap floor (a floor on the rendered
 * target). The line-height is an explicit unitless number, because the font
 * size varies with the setting and `normal` re-rounds at every used size.
 *
 * `role="status"` rather than an alert: this is progress, not an error, and a
 * screen reader should hear it without losing its place.
 */
@Component({
    imports: [LibGameButtonDirective],
    selector: 'app-party-rejoin-banner',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (unreachable()) {
        <div class="banner unreachable" role="status" data-screen-notice-avoid>
            <span class="text">{{ t('story.party.join.no-signaling', { code: session.shareCode() }) }}</span>
            <button type="button" libGameBtn variant="secondary" class="action" (click)="retryUnreachable()">
                @if (padHints()) {<span class="glyph" aria-hidden="true">{{ retryGlyph() }}</span>}
                {{ t('story.party.rejoin.try-again') }}
            </button>
            <button type="button" libGameBtn variant="secondary" class="action" (click)="rejoin.dismissUnreachable()">
                @if (padHints()) {<span class="glyph" aria-hidden="true">{{ closeGlyph() }}</span>}
                {{ t('story.party.rejoin.dismiss') }}
            </button>
        </div>
        } @else if (rejoin.notifying()) {
        <div class="banner" role="status" data-screen-notice-avoid>
            <span class="text">{{ message() }}</span>
            @if (rejoin.status() === 'rejoining') {
            <button type="button" libGameBtn variant="secondary" class="action" (click)="rejoin.cancel()">
                @if (padHints()) {<span class="glyph" aria-hidden="true">{{ closeGlyph() }}</span>}
                {{ t('story.party.rejoin.cancel') }}
            </button>
            } @else {
            @if (rejoin.canTryAgain()) {
            <button type="button" libGameBtn variant="secondary" class="action" (click)="rejoin.tryAgain()">
                @if (padHints()) {<span class="glyph" aria-hidden="true">{{ retryGlyph() }}</span>}
                {{ t('story.party.rejoin.try-again') }}
            </button>
            }
            <button type="button" libGameBtn variant="secondary" class="action" (click)="rejoin.dismiss()">
                @if (padHints()) {<span class="glyph" aria-hidden="true">{{ closeGlyph() }}</span>}
                {{ t('story.party.rejoin.dismiss') }}
            </button>
            }
        </div>
        }
    `,
    styles: [
        `
            :host {
                font-size: max(12px, calc(12px * var(--ui-magnification, 3)));
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
            }

            .banner {
                position: fixed;
                /* The top banner row; transfer (5em) and map preview (9em)
                   stack under it (the story dev slot keeps the top-left). */
                top: 1em;
                left: 50%;
                transform: translateX(-50%);
                z-index: var(--pmd-z-banner);
                /* The buttons drop under the words where both do not fit. */
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                justify-content: center;
                gap: 0.65em 0.85em;
                box-sizing: border-box;
                /* Not shrink-to-fit, which left: 50% bounds to half the screen. */
                width: max-content;
                max-width: min(36em, 92vw);
                padding: 0.65em 1em;
                /* A colour, not --pmd-menu-border: that token is a
                   border-IMAGE value (url(...) 8), which makes a border
                   shorthand invalid, so the declaration was dropped and no
                   edge drawn. White at 0.5 over --pmd-panel-bg is 5.2:1
                   (WCAG 1.4.11); --hud-panel-border, at 0.28, is only 2.4:1. */
                border: max(1px, 0.08em) solid var(--pmd-control-edge);
                border-radius: 0.5em;
                background: var(--pmd-panel-bg);
                color: #fff;
                /* The words wrap to several lines, so a readable one: the
                   font's own 0.625 (UI_FONT_LINE_HEIGHT) is for one line. */
                line-height: 1.3;
            }

            .text {
                font-size: 1.15em;
                flex: 1 1 18em;
                min-width: 0;
                white-space: normal;
            }

            .action {
                flex: 0 0 auto;
                font-size: 1em;
                /* A tap target, not only a click one (WCAG 2.5.8). */
                min-height: 24px;
            }

            .glyph {
                margin-right: 0.35em;
                color: var(--pmd-gold);
            }
        `,
    ],
})
export class PartyRejoinBannerComponent {
    protected readonly t = injectText();
    protected readonly rejoin = inject(PartyRejoinService);
    protected readonly session = inject(PartySessionService);
    private readonly crashReports = inject(CrashReportService);
    private readonly trans = inject(TranslationService);
    private readonly dialogs = inject(DialogService);
    private readonly inputDevice = inject(InputDeviceService);
    private readonly gamepad = inject(LibGamepadService);

    protected readonly retryGlyph = computed(() => this.inputDevice.padGlyph(REJOIN_PAD_BUTTONS.retry));
    protected readonly closeGlyph = computed(() => this.inputDevice.padGlyph(REJOIN_PAD_BUTTONS.close));

    constructor() {
        this.gamepad.registerAction(PAD.RETRY, { gamepad: { buttons: [REJOIN_PAD_BUTTONS.retry] } });
        this.gamepad.registerAction(PAD.CLOSE, { gamepad: { buttons: [REJOIN_PAD_BUTTONS.close] } });
        const destroyRef = inject(DestroyRef);
        this.gamepad
            .buttonEvents()
            .pipe(takeUntilDestroyed(destroyRef))
            .subscribe(event => {
                if (event.type !== 'down' || event.device === LibGamepadInputDevice.KEYBOARD) return;
                if (event.action === PAD.RETRY) this.padRetry();
                else if (event.action === PAD.CLOSE) this.padClose();
            });
        destroyRef.onDestroy(() => {
            this.gamepad.unregisterAction(PAD.RETRY);
            this.gamepad.unregisterAction(PAD.CLOSE);
        });
    }

    /** The "cannot reach the party service" notice, in place of an older rejoin report. */
    protected readonly unreachable = computed(() => this.rejoin.unreachable() && !this.dialogs.hasOpenDialogs());

    protected retryUnreachable(): void {
        this.rejoin.reopenUnreachable().catch(this.crashReports.reportRejection('PartyRejoinBanner.retryUnreachable'));
    }

    /** Pad glyphs on the buttons, while a pad is what the player is holding. */
    protected padHints(): boolean {
        return this.inputDevice.device() === 'gamepad';
    }

    protected message(): string {
        const code = this.rejoin.code() ?? '';
        const seconds = Math.round(this.rejoin.windowMs / 1000);
        switch (this.rejoin.status()) {
            case 'rejoining':
                if (this.rejoin.rejoinUnreachable()) return this.t('story.party.rejoin.no-signaling', { code });
                // A link lost in play holds the room it is in (`PartyRejoinService.linkLost`).
                return this.t(this.rejoin.lostLink() ? 'story.party.rejoin.lost-link' : 'story.party.rejoin.rejoining', { code, seconds });
            case 'rejoined':
                return this.t('story.party.rejoin.rejoined', { code });
            case 'empty':
                // Discovery cannot prove the host vanished; it can only say
                // that nobody answered inside the window.
                // When our own page slept, the teammate's Try again is the one
                // that counts, and only this line can say so.
                return this.t(this.rejoin.staysInRoom() ? 'story.party.rejoin.empty-slept' : 'story.party.rejoin.empty', { code, seconds });
            case 'offline':
                return this.t('story.party.rejoin.offline');
            case 'full':
                return this.trans.instant('story.party.full', {
                    code,
                    max: this.session.maxPlayers,
                });
            default:
                return '';
        }
    }

    private padRetry(): void {
        if (!this.padReaches()) return;
        if (this.unreachable()) this.retryUnreachable();
        else if (this.rejoin.canTryAgain()) this.rejoin.tryAgain();
    }

    private padClose(): void {
        if (!this.padReaches()) return;
        if (this.unreachable()) this.rejoin.dismissUnreachable();
        else if (this.rejoin.status() === 'rejoining') this.rejoin.cancel();
        else this.rejoin.dismiss();
    }

    /** The banner is up, the player is in the square, and no dialog owns the pad. */
    private padReaches(): boolean {
        return (
            (this.unreachable() || this.rejoin.notifying()) &&
            !this.dialogs.hasOpenDialogs() &&
            this.session.localWhereabouts().location === 'hub'
        );
    }
}
