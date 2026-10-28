import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { ApiAvailabilityService, ConnectionHealthService, LibGameButtonDirective, connectionBannerState } from '@singularity/ngx-ui';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { CONNECTION_STATUS_URL } from '../../../config/connection.config';

/**
 * "What's going on?" — the connection banner's explanation, in the game
 * (2026-10-28). The banner's link opens `status.html` in a new tab, which a
 * pad cannot do: a gamepad press is not a user gesture to the popup blocker.
 * So Y opens this instead, with the same words and the page's link for later.
 *
 * It reads the live state, so a connection that recovers while it is open
 * says so. One button; ESC, B or a tap outside close it, as it asks nothing.
 */
@Component({
    selector: 'app-connection-status-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('connection_health.dialog.title')">
            <h2 class="title" pmdDialogHeader>{{ t('connection_health.dialog.title') }}</h2>
            <p class="body" role="status">{{ t(stateKey()) }}</p>
            <p class="body">{{ t('connection_health.dialog.saved') }}</p>
            <p class="body">{{ t('connection_health.dialog.retrying') }}</p>
            <p class="body note">
                {{ t('connection_health.dialog.more') }}
                <a [href]="statusUrl" target="_blank" rel="noopener">{{ t('connection_health.status_link') }}</a>
            </p>
            <div class="actions" pmdDialogFooter>
                <button type="button" libGameBtn variant="secondary" cdkFocusInitial (click)="dialogRef.close()">
                    {{ t('connection_health.dialog.ok') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* Screen space (a CDK pane): real px and an explicit line-height
               for the body text; the heading's comes from styles.scss. */
            app-pmd-dialog-frame {
                width: 440px;
            }

            .body {
                margin: 0 0 10px;
                font-size: 13px;
                line-height: 1.2;
            }

            .note {
                font-size: 12px;
            }

            .note a {
                color: var(--pmd-gold);
            }

            .actions {
                display: flex;
                justify-content: flex-end;
            }
        `,
    ],
})
export class ConnectionStatusDialogComponent {
    private readonly trans = inject(TranslationService);
    private readonly availability = inject(ApiAvailabilityService);
    private readonly health = inject(ConnectionHealthService);
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    protected readonly statusUrl = CONNECTION_STATUS_URL;

    protected readonly stateKey = computed(() => {
        switch (connectionBannerState(this.availability.state(), this.health.state())) {
            case 'unreachable':
                return 'connection_health.dialog.unreachable';
            case 'slow':
                return 'connection_health.dialog.slow';
            case 'offline':
                return 'service_availability.offline_description';
            default:
                return 'connection_health.dialog.recovered';
        }
    });

    protected t(key: string): string {
        return String(this.trans.instant(key));
    }
}
