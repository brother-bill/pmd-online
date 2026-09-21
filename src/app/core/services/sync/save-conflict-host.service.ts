import { Injectable, Injector, effect, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { DialogService } from '../dialog/dialog.service';
import {
    SaveConflictDialogComponent,
    type SaveConflictChoice,
} from '../../../shared/components/dialog/save-conflict-dialog/save-conflict-dialog.component';
import { SyncService } from './sync.service';
import type { SaveConflict } from './sync.service';

/**
 * Puts `SyncService.conflict()` on screen, wherever the player happens to be.
 *
 * The prompt cannot belong to the sign-in dialog any more. A conflict is now
 * raised from two places that have no dialog in front of them — the boot
 * reconciliation of a silently restored session, and a 409 from a
 * mid-session checkpoint push — so the host is app-wide and the dialog is
 * opened by whoever is hosting the game, not by whoever asked the question.
 *
 * `installHost()` is called once from `AppComponent`. Injecting this service
 * is also what constructs `SyncService` at boot, which is what starts the
 * reconciliation in the first place.
 */
@Injectable({ providedIn: 'root' })
export class SaveConflictHostService {
    private readonly sync = inject(SyncService);
    private readonly dialogs = inject(DialogService);
    private readonly injector = inject(Injector);

    /** The offer currently on screen — one prompt at a time, never a stack. */
    private showing: SaveConflict | null = null;
    private watching = false;

    /**
     * Start watching. The effect is created HERE rather than in the
     * constructor, and not behind an "installed" flag read inside one: an
     * effect that returns early because the host was not ready yet would not
     * run again — `conflict()` has not changed — and the offer raised during
     * boot would sit on the signal with nothing showing it.
     */
    installHost(): void {
        if (this.watching) return;
        this.watching = true;
        effect(
            () => {
                const conflict = this.sync.conflict();
                if (!conflict || this.showing) return;
                void this.ask(conflict);
            },
            { injector: this.injector },
        );
    }

    private async ask(conflict: SaveConflict): Promise<void> {
        this.showing = conflict;
        try {
            const ref = this.dialogs.open<SaveConflictDialogComponent, SaveConflict>(
                SaveConflictDialogComponent,
                {
                    // A question the player must answer, like DialogService.confirm:
                    // the role goes on the CDK container, and there is no dismiss
                    // (see the component's doc for why).
                    role: 'alertdialog',
                    disableClose: true,
                    data: conflict,
                },
            );
            // DialogService types `closed` as the component; it emits the choice.
            const choice = (await firstValueFrom(ref.closed)) as unknown as SaveConflictChoice;
            if (choice === 'server') {
                await this.sync.keepServerSave();
            } else if (choice === 'local') {
                await this.sync.keepLocalSave();
            }
        } finally {
            this.showing = null;
        }
    }
}
