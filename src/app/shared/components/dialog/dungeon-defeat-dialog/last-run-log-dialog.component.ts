import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import {
    DungeonRunService,
    LAST_RUN_LOG_PAGE_SIZE,
} from '../../../../core/services/dungeon-run/dungeon-run.service';
import type { DialogService } from '../../../../core/services/dialog/dialog.service';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { DungeonLogPagesComponent, injectLanguageChanges } from './dungeon-log-pages.component';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/**
 * The hub's "Last Expedition" page: the previous run's combat log, opened
 * from the town Tab menu after the run is over.
 *
 * It is the defeat dialog's log reader (`DungeonLogPagesComponent`) over a
 * different slot — `DungeonRunService.lastRunLog`, the one bounded copy the
 * run's close left behind — so a clear, an escape and a Rest are readable
 * afterwards the same way a defeat always was. The slot is `{ key, params }`
 * lines, never prose, and every string here is a computed over the language
 * stream: switching language with the page open re-translates it in place.
 *
 * Reachability: the menu row is a plain button (click / tap, Enter, pad A)
 * and inside the dialog the shared roving walk moves between Older, Newer
 * and Close. With no run behind it yet the page still opens and says so,
 * rather than being a row that silently does nothing.
 */
@Component({
    selector: 'app-last-run-log-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent, DungeonLogPagesComponent],
    template: `
        <app-pmd-dialog-frame [label]="text().title" [title]="text().title" [subtitle]="text().subtitle">
            @if (log(); as run) {
                <p class="summary">{{ text().summary }}</p>
                @if (run.truncated) {
                    <p class="note">{{ text().truncated }}</p>
                }
                @if (run.lines.length) {
                    <app-dungeon-log-pages [lines]="run.lines" [pageSize]="pageSize"
                        [label]="text().log" />
                } @else {
                    <p class="empty">{{ text().noLines }}</p>
                }
            } @else {
                <p class="empty">{{ text().empty }}</p>
            }
            <div pmdDialogFooter class="actions">
                <button type="button" libGameBtn variant="secondary" (click)="dialogRef.close()">
                    {{ text().close }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [`
        app-pmd-dialog-frame { width: 520px; }
        p { font-size: calc(13px * var(--ui-font-scale, 1)); line-height: 1.3; margin: 0 0 12px; }
        .note, .empty { color: var(--pmd-gold); }
        .actions { display: flex; align-items: center; justify-content: flex-end; gap: 8px; }
    `],
})
export class LastRunLogDialogComponent {
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly trans = inject(TranslationService);
    private readonly lang = injectLanguageChanges();
    protected readonly log = inject(DungeonRunService).lastRunLog;
    protected readonly pageSize = LAST_RUN_LOG_PAGE_SIZE;

    protected readonly text = computed(() => {
        this.lang();
        const run = this.log();
        return {
            title: this.t('story.dungeon.lastLog.title'),
            subtitle: run ? run.dungeonName ?? this.t('story.dungeon.lastLog.unnamed') : '',
            summary: run
                ? this.t(`story.dungeon.lastLog.outcome.${run.outcome}`, { floor: run.floor })
                : '',
            truncated: run
                ? this.t('story.dungeon.lastLog.truncated', { count: run.lines.length })
                : '',
            log: this.t('story.dungeon.lastLog.log'),
            noLines: this.t('story.dungeon.lastLog.noLines'),
            empty: this.t('story.dungeon.lastLog.empty'),
            close: this.t('story.dungeon.lastLog.close'),
        };
    });

    private t(key: string, params?: Record<string, unknown>): string {
        return String(this.trans.instant(key, params));
    }
}

/** Open the page — the hub menu's one call. */
export function openLastRunLog(dialogService: DialogService): void {
    dialogService.open(LastRunLogDialogComponent);
}
