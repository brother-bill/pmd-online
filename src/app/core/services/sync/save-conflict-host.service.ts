import { Injectable, Injector, effect, inject } from '@angular/core';
import type { DialogRef } from '@angular/cdk/dialog';
import { firstValueFrom } from 'rxjs';
import { DialogService } from '../dialog/dialog.service';
import {
    SaveConflictDialogComponent,
    type SaveConflictChoice,
} from '../../../shared/components/dialog/save-conflict-dialog/save-conflict-dialog.component';
import {
    ForeignSaveDialogComponent,
    type ForeignSaveChoice,
} from '../../../shared/components/dialog/foreign-save-dialog/foreign-save-dialog.component';
import { SyncService } from './sync.service';
import type { ForeignSaveOffer, SaveConflict } from './sync.service';

/**
 * Puts `SyncService.conflict()` on screen, wherever the player happens to be.
 *
 * The prompt cannot belong to the sign-in dialog any more. A conflict is now
 * raised from two places that have no dialog in front of them — the boot
 * reconciliation of a silently restored session, and a 409 from a
 * mid-session checkpoint push — so the host is app-wide and the dialog is
 * opened by whoever is hosting the game, not by whoever asked the question.
 *
 * It hosts the second question the same way: `SyncService.foreignSave()`,
 * a save from another account found by an account with no cloud save. One
 * dialog at a time. An offer the service WITHDRAWS (a new account session,
 * this tab's or another's, made it moot) closes its dialog unanswered, and
 * whatever is open after that is shown next.
 *
 * Either can come up before the main menu has loaded, so both are opened as
 * a `saveQuestion`: nothing that opens later covers them or takes the focus.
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

    /** Which question is on screen — one prompt at a time, never a stack. */
    private showing: 'conflict' | 'foreign' | null = null;
    /** Closes the dialog on screen without an answer. */
    private withdraw: (() => void) | null = null;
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
                const foreign = this.sync.foreignSave();
                this.showNext(conflict, foreign);
            },
            { injector: this.injector },
        );
    }

    private showNext(conflict: SaveConflict | null, foreign: ForeignSaveOffer | null): void {
        if (this.showing) {
            // Still asking that question (a 409 may have refreshed the
            // offer's data; the answer acts on the current one): leave it be.
            // No longer asking it: close it unanswered.
            const asking = this.showing === 'conflict' ? conflict : foreign;
            if (!asking) this.withdraw?.();
            return;
        }
        if (conflict) void this.askConflict(conflict);
        else if (foreign) void this.askForeign(foreign);
    }

    private async askConflict(conflict: SaveConflict): Promise<void> {
        const choice = await this.ask('conflict', () =>
            this.dialogs.open<SaveConflictDialogComponent, SaveConflict, SaveConflictChoice>(SaveConflictDialogComponent, {
                // A question the player must answer, like DialogService.confirm:
                // the role goes on the CDK container, and there is no dismiss
                // (see the component's doc for why).
                role: 'alertdialog',
                disableClose: true,
                data: conflict,
            }, { saveQuestion: true }),
        );
        if (choice === 'server') {
            await this.sync.keepServerSave();
        } else if (choice === 'local') {
            await this.sync.keepLocalSave();
        }
        this.afterAnswer();
    }

    private async askForeign(offer: ForeignSaveOffer): Promise<void> {
        const choice = await this.ask('foreign', () =>
            this.dialogs.open<ForeignSaveDialogComponent, ForeignSaveOffer, ForeignSaveChoice>(ForeignSaveDialogComponent, {
                // The same kind of question, for the same reason.
                role: 'alertdialog',
                disableClose: true,
                data: offer,
            }, { saveQuestion: true }),
        );
        if (choice === 'adopt') {
            await this.sync.adoptForeignSave();
        } else if (choice === 'new') {
            await this.sync.startNewSave();
        }
        this.afterAnswer();
    }

    /** Open one question and wait for its answer (undefined when withdrawn). */
    private async ask<R, C>(kind: 'conflict' | 'foreign', open: () => DialogRef<R, C>): Promise<R | undefined> {
        this.showing = kind;
        try {
            const ref = open();
            this.withdraw = () => ref.close();
            return await firstValueFrom(ref.closed, { defaultValue: undefined });
        } finally {
            this.showing = null;
            this.withdraw = null;
        }
    }

    /** Whatever the service is asking now (a withdrawn offer's successor), shown next. */
    private afterAnswer(): void {
        this.showNext(this.sync.conflict(), this.sync.foreignSave());
    }
}
