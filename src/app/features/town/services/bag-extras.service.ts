import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import type { PmdRunState } from '../../../core/services/database/database.service';
import { SaveService, type MovedExtra } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { PIT_ID } from '../../../shared/config/pit-config';
import { BALANCE } from '../../../shared/config/balance.config';
import { BagExtrasDialogComponent, type BagExtrasData } from '../ui/dialog/bag-extras-dialog/bag-extras-dialog.component';

/**
 * What the bag limits move out of the town bag (doc 104 §7), and the one
 * message that lists it. Nothing to move shows nothing.
 *
 * - On every visit to the square: the stacks a bag has no slots for.
 * - As a team sets out: everything past one stack of each item.
 *
 * The same message lists what permanent boosts above their limit came back as.
 */
@Injectable({ providedIn: 'root' })
export class BagExtrasService {
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly dialogs = inject(DialogService);

    /** `alive`: false once the visit is over. The items have moved all the same; the message is not shown. */
    async moveOnArrival(alive: () => boolean): Promise<void> {
        await this.tell(await this.save.moveBagExtrasToStorage(), 'slots', alive);
    }

    /**
     * Before a team leaves for a dungeon. `parked` is the run it goes back to,
     * whose own copies count toward the one stack. The Pit's resume leaves the
     * town bag in town (doc 104 §6), so nothing is taken out of it.
     */
    async moveOnSetOut(parked: PmdRunState | null, alive: () => boolean): Promise<void> {
        if (!BALANCE.bagLimits.enabled || parked?.dungeonId === PIT_ID) return;
        await this.tell(await this.save.moveSetOutExtrasToStorage(parked?.inventory ?? []), 'set-out', alive);
    }

    /**
     * Permanent boosts above the limit come back as items (`boost-return.ts`),
     * and the player is told what came, once. On every visit, since any save
     * or arrival can bring one. A visit that ended first leaves the message
     * for the next.
     */
    async returnBoosts(alive: () => boolean): Promise<void> {
        if (await this.save.returnExtraBoosts()) this.sync.markDirty();
        await this.tellBoosts(alive);
    }

    /** What came back from boosts since the player was last told, an evolution's included. */
    async tellBoosts(alive: () => boolean): Promise<void> {
        const moved = await this.save.untoldBoostReturns();
        if (moved.length === 0 || !alive()) return;
        await this.tell(moved, 'boost-limit', alive);
        await this.save.boostReturnsTold();
    }

    private async tell(moved: readonly MovedExtra[], why: BagExtrasData['why'], alive: () => boolean): Promise<void> {
        if (moved.length === 0) return;
        this.sync.markDirty();
        if (!alive()) return;
        const ref = this.dialogs.open<BagExtrasDialogComponent, BagExtrasData, void>(BagExtrasDialogComponent, {
            data: { moved, why },
        });
        await firstValueFrom(ref.closed, { defaultValue: undefined });
    }
}
