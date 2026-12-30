import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogFootRowDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-foot-row.directive';

/** How the notice was answered: Accept recorded by api-time, or anything else (Stay offline, Escape, B). */
export type OnlineConsentChoice = 'accepted' | 'declined';

/**
 * What one press of Accept came to: recorded (`accepted`), api-time not
 * reached (`failed`), this build's notice older than api-time's (`outdated`),
 * or the account banned, which accepting does not lift (`banned`; the ban is
 * shown by the service).
 */
export type OnlineConsentAcceptResult = 'accepted' | 'failed' | 'outdated' | 'banned';

export interface OnlineConsentDialogData {
    /** `POST /pmd/online/consent` at this build's version. Never rejects. */
    accept: () => Promise<OnlineConsentAcceptResult>;
}

type SendState = 'idle' | 'sending' | 'failed' | 'outdated';

/**
 * The online-play notice (`OnlineConsentService.gate`), shown before the
 * first online mode an account starts, and again whenever the notice's text
 * changes (`ONLINE_CONSENT_VERSION`). Its text is the owner's, word for word
 * (`online_consent.notice`; `online-consent-notice.spec.ts` pins it to the
 * version).
 *
 * An `alertdialog` through `DialogService`, so the CDK traps focus inside it
 * and gives focus back to the control that opened it when it closes. The
 * container is described by the notice itself (`ariaDescribedBy`), so a
 * screen reader reads the text with the question. Accept stays on screen
 * until api-time has recorded it: a failure is said in the status line
 * (`role="status"`) and Accept can be pressed again. Stay offline, Escape,
 * the pad's B and the backdrop all decline, and declining changes nothing:
 * the player keeps playing offline. Over a party room that is already open
 * (`OnlineConsentService.askForOpenRoom`) only the two buttons answer it, and
 * Stay offline leaves the party.
 */
@Component({
    selector: 'app-online-consent-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFootRowDirective, PmdDialogFrameComponent, TranslatePipe],
    template: `
        <app-pmd-dialog-frame [label]="'online_consent.label' | translate">
            <h2 class="title" id="online-consent-title" pmdDialogHeader>{{ 'online_consent.title' | translate }}</h2>
            <p class="body notice" id="online-consent-notice">{{ 'online_consent.notice' | translate }}</p>
            <p class="body">{{ 'online_consent.offline_note' | translate }}</p>
            <p class="status" role="status" data-testid="online-consent-status">{{ statusText() }}</p>

            <div class="choices" appPmdDialogFootRow>
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action"
                    data-testid="online-consent-accept"
                    [attr.aria-busy]="sending() ? 'true' : null"
                    (click)="accept()">
                    {{ 'online_consent.accept' | translate }}
                </button>
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action"
                    data-testid="online-consent-decline"
                    (click)="decline()">
                    {{ 'online_consent.decline' | translate }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 480px;
            }

            .title {
                margin: 0 0 6px;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .body {
                margin: 0 0 8px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.35;
            }

            .notice {
                font-size: calc(13px * var(--ui-font-scale, 1));
            }

            .status {
                min-height: 1.3em;
                margin: 0;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.3;
                color: var(--pmd-warn);
            }

            .choices {
                display: grid;
                grid-template-columns: 1fr 1fr;
                padding-top: var(--ui-space-4, 8px);
            }

            /* A finger's 44 CSS px at every zoom (2.5.5). */
            .action {
                --lib-game-btn-font-size: calc(14px * var(--ui-font-scale, 1));
                min-height: calc(44 * var(--ui-real-px, 1px));
                margin-inline: var(--ui-space-3, 6px);
                padding: var(--ui-space-3, 6px);
            }

            @media (max-height: 500px) {
                .body {
                    margin-bottom: var(--ui-space-1, 2px);
                    line-height: 1.25;
                }
            }
        `,
    ],
})
export class OnlineConsentDialogComponent {
    private readonly dialogRef = inject<DialogRef<OnlineConsentChoice>>(DialogRef);
    private readonly data = inject<OnlineConsentDialogData>(DIALOG_DATA);
    private readonly translate = inject(TranslateService);

    private readonly state = signal<SendState>('idle');
    protected readonly sending = computed(() => this.state() === 'sending');

    protected readonly statusText = computed(() => {
        switch (this.state()) {
            case 'sending':
                return this.t('online_consent.sending');
            case 'failed':
                return this.t('online_consent.failed');
            case 'outdated':
                return this.t('online_consent.outdated');
            case 'idle':
                return '';
        }
    });

    protected async accept(): Promise<void> {
        // A second press while the first is out sends nothing more; focus
        // stays on the button, which says it is busy.
        if (this.sending()) return;
        this.state.set('sending');
        const result = await this.data.accept();
        switch (result) {
            case 'accepted':
                this.dialogRef.close('accepted');
                return;
            case 'banned':
                this.dialogRef.close('declined');
                return;
            case 'failed':
            case 'outdated':
                this.state.set(result);
                return;
        }
    }

    protected decline(): void {
        this.dialogRef.close('declined');
    }

    private t(key: string): string {
        return String(this.translate.instant(key));
    }
}
