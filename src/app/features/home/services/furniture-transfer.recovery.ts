import { Injectable, inject } from '@angular/core';
import { LoggerService } from '../../../core/services/logger/logger.service';
import { SaveService } from '../../../core/services/save/save.service';
import { FurnitureTransferJournal } from '../../../shared/lib/save-repair/furniture-transfer.journal';
import { decideTransferRepair, isPlaced } from '../../../shared/lib/save-repair/transfer-recovery';
import type {
    PmdFurnitureTransfer,
    PmdFurnitureTransferOutcome,
} from '../../../core/services/database/database.service';
import type { TransferRepair } from '../../../shared/lib/save-repair/transfer-recovery';

/**
 * Finishes — or reverses — furniture transfers that nobody finished
 * (doc 22 §5.4).
 *
 * A transfer between the player's things and the home is two writes in two
 * RxDB collections. The editor compensates for a REFUSED second write, but
 * a process that dies between the two, or a compensating write that itself
 * fails, was unrecoverable: the piece stayed placed AND owned, and the only
 * remedy was for the player to notice the extra copy.
 *
 * So every transfer leaves a ledger row (`FurnitureTransferJournal`), and
 * this reads the ones left open against the save as it actually stands:
 * `instanceId` says whether the layout write landed, `expectOwned` whether
 * the inventory write did. `decideTransferRepair` turns those two facts into
 * the one action that restores the invariant — the piece exists once, on one
 * side — and this applies it.
 *
 * Runs from `HomeEditorStore.load()`, which is the single loader both the
 * plot scene and the editor go through, so it happens before anything can
 * read a layout or a palette built from a half-finished transfer, and
 * before the editor can start another one.
 */
@Injectable({ providedIn: 'root' })
export class FurnitureTransferRecovery {
    private readonly save = inject(SaveService);
    private readonly journal = inject(FurnitureTransferJournal);
    private readonly logger = inject(LoggerService);

    /** One pass at a time; a second caller awaits the first's answer. */
    private running: Promise<number> | null = null;

    /**
     * Repair everything left open, and report how many rows actually moved
     * something (a settle-only row is not a repair). Never throws: a load
     * that cannot repair must still load — an unrepaired row stays open and
     * the next load tries again, which is strictly better than a home the
     * player cannot open at all.
     */
    recover(): Promise<number> {
        this.running ??= this.run()
            .catch(error => {
                this.logger.warn('[home] furniture transfer recovery failed', error);
                return 0;
            })
            .finally(() => { this.running = null; });
        return this.running;
    }

    private async run(): Promise<number> {
        const pending = await this.journal.pending();
        if (pending.length === 0) return 0;
        let repaired = 0;
        for (const row of pending) {
            if (await this.repair(row)) repaired++;
        }
        return repaired;
    }

    private async repair(row: PmdFurnitureTransfer): Promise<boolean> {
        // Re-read per row: an earlier repair in this same pass may have
        // moved the very copies this one is about to count.
        const home = await this.save.getHome();
        const repair = decideTransferRepair(row, {
            placed: isPlaced(home.rooms, row.instanceId),
            owned: await this.save.ownedFurnitureCopies(row.itemId),
        });
        if (repair.action === 'settle') {
            await this.journal.settle(row.id, repair.outcome);
            return false;
        }
        const outcome = await this.apply(row, repair);
        // Left open: the next load reads the save afresh and finishes it.
        if (!outcome) return false;
        this.logger.warn(
            `[home] repaired an interrupted furniture transfer: ${row.itemId} ${outcome}`,
            row,
        );
        await this.journal.settle(row.id, outcome);
        return outcome !== 'abandoned';
    }

    /**
     * What came of the repair; null when a read or write of it failed, which
     * says nothing about the piece. A repair is decided from what the save
     * holds at the time, so trying again never moves a second copy.
     */
    private async apply(
        row: PmdFurnitureTransfer,
        repair: TransferRepair,
    ): Promise<PmdFurnitureTransferOutcome | null> {
        try {
            switch (repair.action) {
                case 'debit': {
                    if (await this.save.consumeFromStorage(row.itemId, 1)) return 'debited';
                    if (await this.save.removeFromBag(row.itemId, 1)) return 'debited';
                    // Every copy is stuck or locked, so the extra one cannot
                    // be taken out of the player's things. Take the placement
                    // instead: the transfer is undone rather than finished,
                    // and either way the piece stops existing twice.
                    return (await this.save.removeHomePlacement(row.instanceId))
                        ? 'unplaced'
                        : 'abandoned';
                }
                case 'credit':
                    await this.save.bankToStorage(row.itemId, 1);
                    return 'credited';
                case 'unplace':
                    return (await this.save.removeHomePlacement(row.instanceId))
                        ? 'unplaced'
                        : 'abandoned';
            }
        } catch (error) {
            this.logger.warn('[home] furniture transfer repair failed', error);
            return null;
        }
        return 'abandoned';
    }
}
