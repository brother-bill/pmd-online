import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { SceneLedgerService } from '../../../services/scene-ledger.service';
import type { SceneLedgerGroup, SceneLedgerRow } from '../../../lib/scene-ledger';

/**
 * The scene ledger (R86): every story scene this save has seen, by act in
 * story order, each one a card that replays it in the story box.
 *
 * Opened from the Team Log's Story page. Read-only: a replay shows the
 * lines and nothing else (`SceneLedgerService` says why that holds), so it
 * is safe in a party too. A scene the save has not seen is not listed.
 *
 * Rows are ngx-ui card buttons: Tab and the dialog's roving walk reach
 * them from a keyboard or a pad, Enter or Space (or A) replays, and the
 * story box opens over this dialog, so focus comes back to the row the
 * player chose. The body scrolls, as every non-chooser's does.
 */
@Component({
    selector: 'app-scene-ledger-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent, LibGameButtonDirective],
    template: `
        <app-pmd-dialog-frame [label]="t('story.ledger.title')" scroll="body">
            <h2 class="title" pmdDialogHeader>{{ t('story.ledger.title') }}</h2>
            <div class="ledger" data-testid="scene-ledger">
                @if (loaded()) {
                    @if (groups().length === 0) {
                        <p class="ledger-hint" data-testid="scene-ledger-empty">{{ t('story.ledger.empty') }}</p>
                    } @else {
                        <p class="ledger-hint">{{ t('story.ledger.hint') }}</p>
                        @for (group of groups(); track group.campaignId) {
                            <h3 class="ledger-act" [id]="'scene-ledger-' + group.campaignId">{{ t(group.nameKey) }}</h3>
                            <ul class="ledger-rows" role="list" [attr.aria-labelledby]="'scene-ledger-' + group.campaignId">
                                @for (row of group.rows; track row.beatId) {
                                    <li>
                                        <button
                                            type="button"
                                            libGameBtn
                                            variant="card"
                                            class="ledger-row"
                                            [attr.data-beat]="row.beatId"
                                            [attr.aria-busy]="playing() === row.beatId"
                                            (click)="replay(row)">
                                            <span class="ledger-glyph" aria-hidden="true">▶</span>
                                            <span class="ledger-name">{{ t(row.titleKey) }}</span>
                                        </button>
                                    </li>
                                }
                            </ul>
                        }
                    }
                }
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 420px;
            }

            .title {
                margin: 0 0 8px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .ledger {
                min-height: calc(30dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .ledger-hint {
                margin: 0 0 6px;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.5;
                opacity: 0.8;
            }

            .ledger-act {
                margin: 10px 0 4px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                /* Screen space: an explicit line box, never the normal keyword. */
                line-height: 1.4;
                color: var(--pmd-gold-bright);
            }

            .ledger-rows {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            .ledger-row {
                display: flex;
                align-items: baseline;
                gap: 8px;
                width: 100%;
                min-height: 44px;
                margin-bottom: 4px;
                text-align: left;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.4;
            }

            .ledger-glyph {
                font-size: max(var(--ui-text-floor, 0px), calc(9px * var(--ui-font-scale, 1)));
                line-height: 1.4;
                color: var(--pmd-info);
            }
        `,
    ],
})
export class SceneLedgerDialogComponent {
    private readonly trans = inject(TranslationService);
    private readonly ledger = inject(SceneLedgerService);
    private readonly crashReports = inject(CrashReportService);

    protected readonly groups = signal<SceneLedgerGroup[]>([]);
    protected readonly loaded = signal(false);
    /** The scene being replayed: a second press while it plays does nothing. */
    protected readonly playing = signal<string | null>(null);

    constructor() {
        void this.ledger
            .groups()
            .then(groups => this.groups.set(groups))
            .catch(this.crashReports.reportRejection('scene-ledger/groups'))
            .finally(() => this.loaded.set(true));
    }

    protected replay(row: SceneLedgerRow): void {
        if (this.playing() !== null) return;
        this.playing.set(row.beatId);
        void this.ledger
            .replay(row.beatId)
            .catch(this.crashReports.reportRejection('scene-ledger/replay'))
            .finally(() => this.playing.set(null));
    }

    /** Key → prose; a missing key renders AS the key (authors see gaps). */
    protected t(key: string): string {
        const value = this.trans.instant(key);
        return typeof value === 'string' ? value : key;
    }
}
