import { Injectable, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { UiSettingsService } from '../../../core/services/ui-settings/ui-settings.service';
import { confirmFriendlyFire } from '../ui/hud/friendly-fire-confirm';
import { DungeonRunService } from './dungeon-run.service';

/**
 * When the friendly-fire prompt (`friendly-fire-confirm.ts`) is asked, for
 * all three places a move is cast: the move wheel, the move cards and the
 * ground menu's Moves page.
 *
 * Owner request 2026-12-09: Earthquake asked every single time. So it asks
 * once per dungeon run, and a Yes answers it for the rest of that run (No
 * answers only that cast). The run is `DungeonRunService.runInstanceId`,
 * fresh at every run start and shared by a party's followers, so the next
 * run asks again. Settings → Controls, "Warn before moves that hit my
 * team" (`UiSettingsService.warnFriendlyFire`, on by default), turns the
 * prompt off altogether.
 */
@Injectable({ providedIn: 'root' })
export class FriendlyFireGuardService {
    private readonly dialog = inject(DialogService);
    private readonly settings = inject(UiSettingsService);
    private readonly run = inject(DungeonRunService);
    private readonly trans = inject(TranslationService);

    /** The run a Yes was given in; '' while none has been. */
    private confirmedRun = '';

    /**
     * Would a cast that catches `alliesInBlast` teammates ask first? False
     * when nobody is in the blast, the setting is off, or this run already
     * said yes; the caster then submits at once, in the same turn.
     */
    shouldAsk(alliesInBlast: number): boolean {
        if (alliesInBlast <= 0) return false;
        if (!this.settings.warnFriendlyFire()) return false;
        const runId = this.run.runInstanceId();
        return runId === '' || runId !== this.confirmedRun;
    }

    /**
     * Ask, and remember a Yes for this run. Resolves true at once when
     * `shouldAsk` is false. The move name is a registry name, shown as is.
     */
    async confirm(moveName: string, alliesInBlast: number): Promise<boolean> {
        if (!this.shouldAsk(alliesInBlast)) return true;
        const runId = this.run.runInstanceId();
        const go = await confirmFriendlyFire(this.dialog, moveName, alliesInBlast, (key, params) =>
            String(this.trans.instant(key, params)),
        );
        if (go && runId !== '') this.confirmedRun = runId;
        return go;
    }
}
