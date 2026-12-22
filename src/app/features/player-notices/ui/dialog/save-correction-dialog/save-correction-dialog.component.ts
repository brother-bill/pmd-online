import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import type { SaveCorrectionEntry } from '../../../../../core/services/sync/save-correction';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { itemNameFromEnglish } from '../../../../../shared/lib/items/item-name';
import { documentLocale } from '../../../../../shared/lib/util/intl-locale';
import { correctionLabel, correctionValue, isItemCorrection, type CorrectionLabel } from '../../../lib/correction-labels';

/** The corrections to list, and where to appeal (null when this deployment has nowhere). */
export interface SaveCorrectionDialogData {
    readonly clamps: readonly SaveCorrectionEntry[];
    readonly appealUrl: string | null;
}

interface CorrectionRow {
    readonly path: string;
    readonly label: CorrectionLabel;
    readonly before: string;
    readonly after: string;
}

/**
 * "Some values in your save were corrected": the server stored a save this
 * device pushed with impossible values pulled into range
 * (`SaveResponse.adjusted`), and the game now plays that save
 * (`SyncService.adoptAdjusted`). One notice for the lot, listing each value
 * before and after. Dismissible (OK, Escape, B, the X); nothing to
 * acknowledge on the server, and the list is forgotten on close.
 */
@Component({
    selector: 'app-save-correction-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent, TranslatePipe],
    template: `
        <app-pmd-dialog-frame [label]="'player_notices.correction.title' | translate">
            <h2 class="title" pmdDialogHeader>{{ 'player_notices.correction.title' | translate }}</h2>
            <p class="body">{{ 'player_notices.correction.body' | translate }}</p>

            <table class="changes" data-testid="save-correction-changes">
                <caption>{{ 'player_notices.correction.caption' | translate }}</caption>
                <thead>
                    <tr>
                        <th scope="col">{{ 'player_notices.changes.what' | translate }}</th>
                        <th scope="col">{{ 'player_notices.changes.before' | translate }}</th>
                        <th scope="col">{{ 'player_notices.changes.after' | translate }}</th>
                    </tr>
                </thead>
                <tbody>
                    @for (row of rows; track $index) {
                        <tr>
                            <th scope="row">
                                @if (keyOf(row.label); as key) {
                                    {{ key | translate: paramsOf(row) }}
                                } @else {
                                    <code>{{ pathOf(row.label) }}</code>
                                }
                            </th>
                            <td>{{ row.before }}</td>
                            <td>{{ row.after }}</td>
                        </tr>
                    }
                </tbody>
            </table>

            @if (data.appealUrl; as appealUrl) {
                <p class="body" id="save-correction-appeal-hint">{{ 'player_notices.appeal.hint' | translate }}</p>
                <a libGameBtn variant="secondary" class="action appeal" data-testid="save-correction-appeal"
                    [href]="appealUrl" target="_blank" rel="noopener noreferrer"
                    aria-describedby="save-correction-appeal-hint"
                    >{{ 'player_notices.appeal.link' | translate }}<span class="sr-only"> {{ 'discordLink.newTab' | translate }}</span></a
                >
            }

            <div class="actions" pmdDialogFooter>
                <button type="button" libGameBtn variant="secondary" class="action" data-testid="save-correction-close"
                    cdkFocusInitial (click)="dialogRef.close()">
                    {{ 'player_notices.correction.close' | translate }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 520px;
            }

            .title {
                margin: 0;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .body {
                margin: 0 0 8px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                /* Explicit, never normal: this is screen space. */
                line-height: 1.35;
            }

            .changes {
                width: 100%;
                margin-bottom: 8px;
                table-layout: fixed;
                border-collapse: collapse;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }

            .changes caption {
                text-align: left;
                padding: var(--ui-space-2, 4px) var(--ui-space-3, 6px);
                font-size: calc(13px * var(--ui-font-scale, 1));
                color: var(--pmd-gold);
            }

            .changes th,
            .changes td {
                padding: var(--ui-space-2, 4px) var(--ui-space-3, 6px);
                text-align: left;
                vertical-align: top;
                overflow-wrap: anywhere;
            }

            /* White at 0.5 is >= 4.6:1 on the frame's navy (WCAG 1.4.11). */
            .changes tbody tr {
                border-top: calc(1px * var(--ui-chrome, 1)) solid rgba(255, 255, 255, 0.5);
            }

            .changes thead th {
                font-weight: normal;
                opacity: 0.8;
            }

            .changes tbody th {
                font-weight: normal;
            }

            .appeal {
                display: flex;
                margin-bottom: 8px;
            }

            .actions {
                display: flex;
                justify-content: flex-end;
            }

            /* A finger's 44 CSS px at every zoom (2.5.5). */
            .action {
                --lib-game-btn-font-size: calc(14px * var(--ui-font-scale, 1));
                min-height: calc(44 * var(--ui-real-px, 1px));
                padding: var(--ui-space-3, 6px);
                align-items: center;
                justify-content: center;
            }
        `,
    ],
})
export class SaveCorrectionDialogComponent {
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    protected readonly data = inject<SaveCorrectionDialogData>(DIALOG_DATA);
    private readonly translate = inject(TranslateService);
    private readonly locale = documentLocale(inject(DOCUMENT));

    protected readonly rows: readonly CorrectionRow[] = this.data.clamps.map(clamp => ({
        path: clamp.path,
        label: correctionLabel(clamp),
        before: correctionValue(clamp.before, this.locale),
        after: correctionValue(clamp.after, this.locale),
    }));

    protected keyOf(label: CorrectionLabel): string | null {
        return 'key' in label ? label.key : null;
    }

    /** The label's params, an item's stored English name in the player's language. */
    protected paramsOf({ label, path }: CorrectionRow): Readonly<Record<string, string>> | undefined {
        const params = 'key' in label ? label.params : undefined;
        if (!params || !isItemCorrection(path)) return params;
        return { ...params, name: itemNameFromEnglish(params['name'], (key, values) => String(this.translate.instant(key, values))) };
    }

    protected pathOf(label: CorrectionLabel): string {
        return 'path' in label ? label.path : '';
    }
}
