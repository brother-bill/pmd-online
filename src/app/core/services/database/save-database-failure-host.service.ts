import { Injectable, Injector, effect, inject } from '@angular/core';
import { DialogService } from '../dialog/dialog.service';
import { DatabaseService } from './database.service';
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
 */
@Injectable({ providedIn: 'root' })
export class SaveDatabaseFailureHostService {
    private readonly db = inject(DatabaseService);
    private readonly dialogs = inject(DialogService);
    private readonly injector = inject(Injector);

    private showing = false;
    private watching = false;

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
