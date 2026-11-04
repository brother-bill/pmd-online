import { Injectable, Injector, effect, inject } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { DialogService } from '../dialog/dialog.service';
import { DatabaseService } from './database.service';
import { SaveDatabaseClosedService } from './save-database-closed';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import type { SaveDatabaseOpenError } from './open-save-database';
import { SaveDatabaseFailureDialogComponent } from '../../../shared/components/dialog/save-database-failure-dialog/save-database-failure-dialog.component';

/**
 * Puts `DatabaseService.openFailure()` on screen, over whatever the player is
 * looking at — at boot that is the title menu, whose Play button would
 * otherwise wait on `DatabaseService.ready` forever.
 *
 * `installHost()` is called once from `AppComponent`, beside the save-conflict
 * host, and the effect is created there for the same reason that one's is: a
 * failure raised before the host was watching must still be shown, and an
 * effect that bailed early would not run again for a signal that never
 * changes after.
 *
 * One dialog per session. The dialog outlives a second failure (a recreate
 * that could not open either) and reports that one itself.
 *
 * It also puts the save CLOSING under a running tab on screen
 * (`SaveDatabaseClosedService`, #3123): one prompt, focus on Reload, saying
 * from what time progress was not kept. Nothing can be flushed first: the
 * server save is built by reading the same closed database, so the honest
 * thing is to say so and offer the reload that reopens it. Declining leaves
 * the game running with nothing being saved, which the prompt says too; it
 * is not asked again this session.
 */
@Injectable({ providedIn: 'root' })
export class SaveDatabaseFailureHostService {
    private readonly db = inject(DatabaseService);
    private readonly dialogs = inject(DialogService);
    private readonly injector = inject(Injector);
    private readonly closedSave = inject(SaveDatabaseClosedService);
    private readonly reloadPage = inject(PAGE_RELOAD);

    private showing = false;
    private watching = false;
    private askedToReload = false;

    installHost(): void {
        if (this.watching) return;
        this.watching = true;
        effect(
            () => {
                const failure = this.db.openFailure();
                if (!failure || this.showing) return;
                this.show(failure);
            },
            { injector: this.injector },
        );
        effect(
            () => {
                const closedAt = this.closedSave.closedAt();
                if (closedAt === null || this.askedToReload || this.showing) return;
                this.askedToReload = true;
                void this.askToReload(closedAt);
            },
            { injector: this.injector },
        );
    }

    private async askToReload(closedAt: number): Promise<void> {
        const time = new Date(closedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
        // Read here rather than injected: the open-failure path above needs no
        // translations, and is the one a broken boot depends on.
        const translate = this.injector.get(TranslateService);
        const t = (key: string, params?: Record<string, string>) => String(translate.instant(key, params));
        const reload = await this.dialogs.confirm({
            title: t('save_closed.title'),
            body: t('save_closed.body', { time }),
            note: t('save_closed.note'),
            confirmLabel: t('save_closed.reload'),
            cancelLabel: t('save_closed.later'),
            defaultTo: 'confirm',
        });
        if (reload) this.reloadPage();
    }

    private show(failure: SaveDatabaseOpenError): void {
        this.showing = true;
        this.dialogs.open<SaveDatabaseFailureDialogComponent, SaveDatabaseOpenError>(
            SaveDatabaseFailureDialogComponent,
            {
                // Nothing behind it works, so there is nothing to dismiss to:
                // the role goes on the CDK container, and Escape does nothing.
                role: 'alertdialog',
                disableClose: true,
                ariaDescribedBy: 'save-db-failure-body',
                data: failure,
            },
        );
    }
}
