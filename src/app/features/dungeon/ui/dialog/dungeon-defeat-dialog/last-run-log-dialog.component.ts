import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import type { Provider } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import {
    DungeonRunService,
    LAST_RUN_LOG_PAGE_SIZE,
} from '../../../services/dungeon-run.service';
import { provideDialog } from '../../../../../core/services/dialog/dialog-key';
import { LAST_RUN_LOG_DIALOG } from '../../../../../core/dialogs/last-run-log.dialog';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { DungeonLogPagesComponent, injectLanguageChanges } from './dungeon-log-pages.component';

/**
 * The hub's "Last Expedition" page: the previous run's combat log, opened
 * from the Team Log's footer after the run is over (`LAST_RUN_LOG_DIALOG`;
 * it was a row of the Tab menu's Team page until 2026-12-06).
 *
 * It is the defeat dialog's log reader (`DungeonLogPagesComponent`) over a
 * different slot — `DungeonRunService.lastRunLog`, the one bounded copy the
 * run's close left behind — so a clear, an escape and a Rest are readable
 * afterwards the same way a defeat always was. The slot is `{ key, params }`
 * lines, never prose, and every string here is a computed over the language
 * stream: switching language with the page open re-translates it in place.
 *
 * Reachability: the Team Log's button is a plain button (click / tap, Enter,
 * Space, pad A) and inside the dialog the shared roving walk moves between Older and
 * Newer; the frame's X (and B, and Escape) closes it. With no run behind it yet the page still opens and says so,
 * rather than being a row that silently does nothing.
 */
@Component({
    selector: 'app-last-run-log-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent, DungeonLogPagesComponent],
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
        </app-pmd-dialog-frame>
    `,
    styles: [`
        app-pmd-dialog-frame { width: 520px; }
        p { font-size: calc(13px * var(--ui-font-scale, 1)); line-height: 1.3; margin: 0 0 12px; }
        .note, .empty { color: var(--pmd-gold); }
    `],
})
export class LastRunLogDialogComponent {
    static readonly dialogKey = LAST_RUN_LOG_DIALOG;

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
        };
    });

    private t(key: string, params?: Record<string, unknown>): string {
        return String(this.trans.instant(key, params));
    }
}

/** `LAST_RUN_LOG_DIALOG` is this component (the Team Log opens it by key). Provided once, in `app.config.ts`. */
export function provideLastRunLogDialog(): Provider {
    return provideDialog(LastRunLogDialogComponent);
}
