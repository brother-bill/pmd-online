import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { UiSettingsService } from '../../../core/services/ui-settings/ui-settings.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { isPromptSnoozed, readPromptSnoozedUntil, snoozePrompt } from '../lib/prompt-snooze';
import {
    FriendlyFireDialogComponent,
    type FriendlyFireWarningAnswer,
    type FriendlyFireWarningData,
} from '../ui/dialog/friendly-fire-dialog/friendly-fire-dialog.component';
import { DungeonRunService } from './dungeon-run.service';

/** Where "Don't ask again for 24 hours" is stamped on this device (`prompt-snooze.ts`). */
export const FRIENDLY_FIRE_SNOOZE_KEY = 'pmd:friendly-fire-snoozed-until';

/**
 * When the friendly-fire prompt (`FriendlyFireDialogComponent`) is asked,
 * for all three places a move is cast: the move wheel, the move cards and
 * the ground menu's Moves page.
 *
 * Owner request 2026-12-09: Earthquake asked every single time. So it asks
 * once per dungeon run, and a Yes answers it for the rest of that run (No
 * answers only that cast). The run is `DungeonRunService.runInstanceId`,
 * fresh at every run start and shared by a party's followers, so the next
 * run asks again. Settings → Controls, "Warn before moves that hit my
 * team" (`UiSettingsService.warnFriendlyFire`, on by default), turns the
 * prompt off altogether.
 *
 * Owner 2026-12-10 (Discord: "I have to say yes every time I use
 * Earthquake"): the prompt also carries "Don't ask again for 24 hours",
 * the carried-Poké warning's snooze, stamped on this device and honored
 * whichever button was pressed. It spans runs, and the setting still wins
 * either way.
 */
@Injectable({ providedIn: 'root' })
export class FriendlyFireGuardService {
    private readonly dialog = inject(DialogService);
    private readonly settings = inject(UiSettingsService);
    private readonly run = inject(DungeonRunService);

    /** The run a Yes was given in; '' while none has been. */
    private confirmedRun = '';

    /**
     * Would a cast that catches `alliesInBlast` teammates ask first? False
     * when nobody is in the blast, the setting is off, the prompt is
     * snoozed on this device, or this run already said yes; the caster
     * then submits at once, in the same turn.
     */
    shouldAsk(alliesInBlast: number): boolean {
        if (alliesInBlast <= 0) return false;
        if (!this.settings.warnFriendlyFire()) return false;
        if (isPromptSnoozed(Date.now(), readPromptSnoozedUntil(FRIENDLY_FIRE_SNOOZE_KEY), BALANCE.friendlyFireSnoozeMs)) {
            return false;
        }
        const runId = this.run.runInstanceId();
        return runId === '' || runId !== this.confirmedRun;
    }

    /**
     * Ask, remember a Yes for this run, and stamp the snooze when its box
     * was ticked. Resolves true at once when `shouldAsk` is false. The move
     * name is a registry name, shown as is (moves stay English).
     */
    async confirm(moveName: string, alliesInBlast: number): Promise<boolean> {
        if (!this.shouldAsk(alliesInBlast)) return true;
        const runId = this.run.runInstanceId();
        const ref = this.dialog.open<FriendlyFireDialogComponent, FriendlyFireWarningData, FriendlyFireWarningAnswer>(
            FriendlyFireDialogComponent,
            {
                data: { move: moveName, alliesInBlast },
                // A question the player must answer, as the confirm it
                // replaced: alertdialog, and only its buttons close it.
                role: 'alertdialog',
                disableClose: true,
            },
            { prompt: true },
        );
        const answer = await firstValueFrom(ref.closed);
        if (answer?.snooze) snoozePrompt(FRIENDLY_FIRE_SNOOZE_KEY, Date.now(), BALANCE.friendlyFireSnoozeMs);
        const go = answer?.go === true;
        if (go && runId !== '') this.confirmedRun = runId;
        return go;
    }
}
