import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { PartyRejoinService } from '../../../../core/services/party/party-rejoin.service';
import { PartySessionService } from '../../../../core/services/party/party-session.service';

/**
 * "Rejoining ABC123…" (owner, 2026-09-21).
 *
 * The rejoin is automatic but never silent and never irreversible: a player
 * who refreshed in order to LEAVE a party must be able to get out, so the
 * in-flight state carries a Cancel that leaves the room and forgets the code.
 * Every other state is a report the player can dismiss.
 *
 * Screen space (a sibling of the canvas in `phaser-game.component.html`), so
 * lengths are real px, `--ui-font-scale` is 1, and the line-height is an
 * explicit unitless number — `normal` is re-resolved per used font size under
 * `zoom`, which is how pane text stops tracking the viewport.
 *
 * `role="status"` rather than an alert: this is progress, not an error, and a
 * screen reader should hear it without losing its place.
 */
@Component({
    selector: 'app-party-rejoin-banner',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (rejoin.notifying()) {
        <div class="banner" role="status">
            <span class="text">{{ message() }}</span>
            @if (rejoin.status() === 'rejoining' || rejoin.status() === 'retrying') {
            <button type="button" class="pmd-button action" (click)="rejoin.cancel()">
                Cancel
            </button>
            } @else {
            <button type="button" class="pmd-button action" (click)="rejoin.dismiss()">
                Dismiss
            </button>
            }
        </div>
        }
    `,
    styles: [
        `
            .banner {
                position: fixed;
                top: 12px;
                left: 50%;
                transform: translateX(-50%);
                z-index: 70;
                display: flex;
                align-items: center;
                gap: 10px;
                max-width: min(560px, 92vw);
                padding: 8px 12px;
                border: 1px solid var(--pmd-menu-border, rgba(255, 255, 255, 0.4));
                border-radius: 6px;
                background: var(--hud-panel-bg, rgba(12, 14, 24, 0.92));
                color: #fff;
                /* UI_FONT_LINE_HEIGHT. Spelled out rather than interpolated:
                   a styles template literal has to be statically analyzable,
                   and an interpolated one fails the build with a "Failed to
                   resolve styles at position 0" that names another file. */
                line-height: 0.625;
            }

            .text {
                font-size: 14px;
                /* The code and the ellipsis are read, not skimmed — keep the
                   whole line on one row and let the box grow instead. */
                white-space: normal;
            }

            .action {
                flex: 0 0 auto;
                font-size: 12px;
            }
        `,
    ],
})
export class PartyRejoinBannerComponent {
    protected readonly rejoin = inject(PartyRejoinService);
    private readonly session = inject(PartySessionService);
    private readonly trans = inject(TranslationService);

    protected message(): string {
        const code = this.rejoin.code() ?? '';
        switch (this.rejoin.status()) {
            case 'rejoining':
                return this.rejoin.attempt() === 1
                    ? `Rejoining party ${code}…`
                    : `Rejoining party ${code}… Attempt ${this.rejoin.attempt()} of ${this.rejoin.attemptLimit}.`;
            case 'retrying':
                return `Party ${code} did not answer yet. Retrying shortly…`;
            case 'rejoined':
                return `Rejoined party ${code}.`;
            case 'empty':
                // Discovery cannot prove the host vanished; it can only say
                // that every bounded attempt failed to reach one.
                return (
                    `Could not find anyone in party ${code} after ` +
                    `${this.rejoin.attemptLimit} attempts — you are playing solo.`
                );
            case 'offline':
                return 'Could not reach the signaling network — your party is still saved.';
            case 'full':
                return this.trans.instant('story.party.full', {
                    code,
                    max: this.session.maxPlayers,
                });
            default:
                return '';
        }
    }
}
