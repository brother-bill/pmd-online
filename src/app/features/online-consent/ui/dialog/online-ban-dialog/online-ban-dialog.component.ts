import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslatePipe } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogFootRowDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-foot-row.directive';

export interface OnlineBanDialogData {
    /** When the ban ends (ISO 8601); null for a ban with no end, or one whose details were not read. */
    until: string | null;
    /** Whether the standing was read at all: false when only the world ticket's refusal is known. */
    known: boolean;
    /** Where the player appeals (https, from the standing); null when this deployment has none. */
    appealUrl: string | null;
}

/**
 * "Online play is closed for this account": a ban in force, met at the
 * online-play gate (`OnlineConsentService`) or as a world ticket's 403
 * `online_banned`. Says until when, that offline play goes on, and links the
 * appeal page when api-time names one.
 *
 * An `alertdialog` through `DialogService` (focus trapped, and given back
 * when it closes). The appeal is a real link (`<a href>`, a new tab, said in
 * its accessible name); Close, Escape, the pad's B and the backdrop close it.
 */
@Component({
    selector: 'app-online-ban-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFootRowDirective, PmdDialogFrameComponent, TranslatePipe],
    template: `
        <app-pmd-dialog-frame [label]="'online_consent.ban.label' | translate">
            <h2 class="title" id="online-ban-title" pmdDialogHeader>{{ 'online_consent.ban.title' | translate }}</h2>
            <div id="online-ban-body">
                <p class="body" data-testid="online-ban-until">{{ endText() }}</p>
                <p class="body">{{ 'online_consent.ban.offline' | translate }}</p>
            </div>

            <div class="choices" appPmdDialogFootRow>
                @if (data.appealUrl; as appealUrl) {
                    <a
                        libGameBtn variant="secondary" class="action"
                        data-testid="online-ban-appeal"
                        [href]="appealUrl" target="_blank" rel="noopener noreferrer"
                        >{{ 'online_consent.ban.appeal' | translate
                        }}<span class="sr-only"> {{ 'online_consent.ban.new_tab' | translate }}</span></a
                    >
                }
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action"
                    data-testid="online-ban-close"
                    (click)="close()">
                    {{ 'online_consent.ban.close' | translate }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 440px;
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

            .choices {
                display: flex;
                flex-wrap: wrap;
                justify-content: center;
                padding-top: var(--ui-space-4, 8px);
            }

            /* A finger's 44 CSS px at every zoom (2.5.5). */
            .action {
                --lib-game-btn-font-size: calc(14px * var(--ui-font-scale, 1));
                flex: 1 1 0;
                min-height: calc(44 * var(--ui-real-px, 1px));
                margin-inline: var(--ui-space-3, 6px);
                padding: var(--ui-space-3, 6px);
                text-align: center;
                text-decoration: none;
            }
        `,
    ],
})
export class OnlineBanDialogComponent {
    private readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    protected readonly data = inject<OnlineBanDialogData>(DIALOG_DATA);
    private readonly translate = inject(TranslationService);

    /** Until when, in the player's language; or that it does not end; or that the details are not known. */
    protected readonly endText = computed(() => {
        if (!this.data.known) return this.t('online_consent.ban.unknown');
        const until = this.data.until === null ? Number.NaN : Date.parse(this.data.until);
        if (Number.isNaN(until)) return this.t('online_consent.ban.permanent');
        const lang = this.translate.getCurrentLang() || undefined;
        const when = new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' }).format(until);
        return this.t('online_consent.ban.until', { when });
    });

    protected close(): void {
        this.dialogRef.close();
    }

    private t(key: string, params?: Record<string, unknown>): string {
        return String(this.translate.instant(key, params));
    }
}
