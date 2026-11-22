import { Injectable, inject } from '@angular/core';
import type { DialogRef } from '@angular/cdk/dialog';
import { PLANTING_GUIDE_DIALOG } from '../../../core/dialogs/planting-guide.dialog';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../core/services/save/save.service';
import { GardenService } from './garden.service';

/** Set once the planting guide has been shown on this save (it syncs with the profile's story flags). */
export const PLANTING_GUIDE_SEEN_FLAG = 'garden.planting-guide.seen';

/**
 * When the planting guide opens (#4607): once per save, the first time the
 * bag holds a watering can of any tier, and on request from the wiki.
 *
 * `maybeShow()` has two callers: the Kecleon shop, right after a can is
 * bought, and arriving at your own plot, which catches the cans that came
 * any other way (a grant, a trade, a save that already had one). Both may
 * ask at once, so a call made while one is still deciding gets that one's
 * answer rather than a second dialog.
 */
@Injectable({ providedIn: 'root' })
export class PlantingGuideService {
    private readonly garden = inject(GardenService);
    private readonly save = inject(SaveService);
    private readonly dialogs = inject(DialogService);

    private deciding: Promise<boolean> | null = null;

    /**
     * Open the guide if this save has a watering can and has never seen it,
     * then remember that it has. Resolves true when it opened.
     */
    maybeShow(): Promise<boolean> {
        this.deciding ??= this.decide().finally(() => {
            this.deciding = null;
        });
        return this.deciding;
    }

    /** Open the guide regardless of the flag (the wiki's "How planting works"). */
    show(): DialogRef<void, unknown> {
        return this.dialogs.openDialog(PLANTING_GUIDE_DIALOG);
    }

    private async decide(): Promise<boolean> {
        if (await this.save.getStoryFlag(PLANTING_GUIDE_SEEN_FLAG)) return false;
        if (!(await this.garden.hasWateringCan())) return false;
        this.show();
        await this.save.setStoryFlag(PLANTING_GUIDE_SEEN_FLAG);
        return true;
    }
}
