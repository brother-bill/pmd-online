import { Injectable, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { SaveService } from '../../../core/services/save/save.service';
import { ScreenNoticeService } from '../../../core/services/screen-notice/screen-notice.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { rosterCapWarningStep } from '../../../shared/lib/roster/roster-cap-warning';

/**
 * The warning step the player was last told about, in the profile's synced
 * settings bag, so it needs no schema version and is not repeated every
 * session. Absent: never told, or back below the first step since.
 */
export const ROSTER_CAP_WARNED_SETTING = 'rosterCapWarned';

/**
 * The square's notice that the roster is close to its cap (doc 93 §5.3 item
 * 3): once per step of `rosterCapWarningStep`. Setting Pokémon free lowers
 * the remembered step without a word, so climbing back to it warns again.
 */
@Injectable({ providedIn: 'root' })
export class RosterCapNoticeService {
    private readonly save = inject(SaveService);
    private readonly notices = inject(ScreenNoticeService);
    private readonly trans = inject(TranslationService);

    /**
     * Shows the notice if the roster has reached a step not told yet. True
     * when it did. One screen notice is up at a time, so while another is (a
     * rescued Pokémon that just joined), this one keeps for the next entry
     * and records nothing.
     *
     * The save is a write, long on a busy computer, and another notice can
     * come up during it. That one stays, since it may be said only once, and
     * the step just recorded is taken back, so the next entry tells it.
     */
    async noticeIfNear(): Promise<boolean> {
        const used = await this.save.getRosterCount();
        const step = rosterCapWarningStep(used);
        const busy = this.notices.shown();
        const tell = await this.save.mutateProfile(
            current => {
                const { [ROSTER_CAP_WARNED_SETTING]: stored, ...others } = current.settings ?? {};
                const warned = typeof stored === 'number' ? stored : null;
                const climbed = step !== null && (warned === null || step > warned);
                if (step === warned || (climbed && busy)) return { patch: {}, result: null };
                const settings = step === null ? others : { ...others, [ROSTER_CAP_WARNED_SETTING]: step };
                return { patch: { settings }, result: climbed ? { step, warned } : null };
            },
            // The game's own note: entering the square is not playing the save.
            { housekeeping: true },
        );
        if (!tell) return false;
        if (this.notices.shown()) {
            await this.takeBack(tell.step, tell.warned);
            return false;
        }
        this.notices.show({
            text: this.t('story.register.cap.notice.near', {
                used: used.toLocaleString(),
                cap: BALANCE.rosterCap.toLocaleString(),
            }),
            dismissLabel: this.t('story.register.cap.notice.dismiss'),
        });
        return true;
    }

    /** Puts back the step told before (`warned`), unless something has recorded another than `step` since. */
    private async takeBack(step: number, warned: number | null): Promise<void> {
        await this.save.mutateProfile(
            current => {
                const { [ROSTER_CAP_WARNED_SETTING]: stored, ...others } = current.settings ?? {};
                if (stored !== step) return { patch: {}, result: null };
                const settings = warned === null ? others : { ...others, [ROSTER_CAP_WARNED_SETTING]: warned };
                return { patch: { settings }, result: null };
            },
            { housekeeping: true },
        );
    }

    private t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
