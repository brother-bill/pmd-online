import { Injectable, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import type { PmdRunState } from '../../../core/services/database/database.service';
import { SaveService } from '../../../core/services/save/save.service';
import { ScreenNoticeService } from '../../../core/services/screen-notice/screen-notice.service';

/**
 * Going back into a run that holds the wallet (owner 2026-12-23,
 * `save/sos-wallet.ts`), for every way in: the expedition board and the
 * gate, a party's rejoin, and the dungeon's own door. The purse goes to the
 * bank and the held Poké is the purse again, before anything of the run
 * starts, and a notice says so when something was banked.
 */
@Injectable({ providedIn: 'root' })
export class SosWalletReturnService {
    private readonly save = inject(SaveService);
    private readonly auth = inject(PmdAuthService);
    private readonly notices = inject(ScreenNoticeService);
    private readonly trans = inject(TranslationService);

    /** False when the save changed hands, and then the run must not be entered. */
    async handBack(state: PmdRunState): Promise<boolean> {
        const account = this.auth.accountVersion;
        const moved = await this.save.resumeSosWallet(state, () => this.auth.accountVersion === account);
        if (!moved) return false;
        if (moved.banked > 0) {
            // What the run found is carried beside the wallet, so the amount
            // is the one the SOS window and the expedition board named.
            const held = moved.held + Math.max(0, state.money ?? 0);
            this.notices.show({
                text: this.t('story.rescue.wallet-back', { banked: String(moved.banked), held: String(held) }),
                dismissLabel: this.t('story.rescue.ended.ok'),
            });
        }
        return true;
    }

    private t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
