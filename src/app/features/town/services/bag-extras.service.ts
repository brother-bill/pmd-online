import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { BagExtrasDialogComponent, type BagExtrasData } from '../ui/dialog/bag-extras-dialog/bag-extras-dialog.component';

/**
 * A town bag with more stacks than slots (doc 104 §7), on every visit to the
 * square: the stacks that do not fit move to storage (`SaveService.moveBagExtrasToStorage`)
 * and one message lists them. Nothing to move shows nothing.
 */
@Injectable({ providedIn: 'root' })
export class BagExtrasService {
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly dialogs = inject(DialogService);

    /** `alive`: false once the visit is over. The items have moved all the same; the message is not shown. */
    async moveOnArrival(alive: () => boolean): Promise<void> {
        const moved = await this.save.moveBagExtrasToStorage();
        if (moved.length === 0) return;
        this.sync.markDirty();
        if (!alive()) return;
        const ref = this.dialogs.open<BagExtrasDialogComponent, BagExtrasData, void>(BagExtrasDialogComponent, {
            data: { moved },
        });
        await firstValueFrom(ref.closed, { defaultValue: undefined });
    }
}
