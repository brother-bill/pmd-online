import { DestroyRef, Injectable, inject } from '@angular/core';
import type { SessionAccountChange } from '@singularity/ngx-auth';
import { TranslationService } from '@singularity/ngx-utils';
import { PlayerAliasService } from '../alias/player-alias.service';
import { ScreenNoticeService } from '../screen-notice/screen-notice.service';
import { PmdAuthService } from './pmd-auth.service';

/**
 * Another tab of this browser signed in to another account, or signed out
 * (ngx-auth's `accountChanged$`, `PmdAuthService.accountChangedElsewhere$`).
 * Every tab shares the cookies, so this page is already on the new session;
 * what it still holds for the old account is reloaded here, and the player
 * is told, in the one non-modal line over the game (`ScreenNoticeService`,
 * a polite status region): "You're now signed in as <email> (changed in
 * another tab)." or "You were signed out in another tab."
 *
 * Reloaded: the pseudonym card (`PlayerAliasService`, which names who the
 * player is on the account screens and the player card), dropped and, with
 * an account, fetched again. The account itself (`user()`, its identities
 * and Twitch link) was already republished by the restore. The save is NOT
 * this service's: `SyncService` already reconciles on
 * `sessionChangedElsewhere$` and `sessionStarted$`, and what happens to a
 * local save is unchanged.
 *
 * Started once at boot (`AppComponent`); building it arms nothing.
 */
@Injectable({ providedIn: 'root' })
export class AccountElsewhereService {
    private readonly auth = inject(PmdAuthService);
    private readonly aliases = inject(PlayerAliasService);
    private readonly notices = inject(ScreenNoticeService);
    private readonly trans = inject(TranslationService);
    private readonly destroyRef = inject(DestroyRef);
    private started = false;

    /** Start listening. Idempotent. */
    start(): void {
        if (this.started) return;
        this.started = true;
        const subscription = this.auth.accountChangedElsewhere$.subscribe(change => this.changed(change));
        this.destroyRef.onDestroy(() => subscription.unsubscribe());
    }

    private changed(change: SessionAccountChange): void {
        this.aliases.reset();
        if (change.account && this.auth.isSignedIn()) {
            // Best-effort, as everywhere it is read: no card, and the screens say nothing.
            void this.aliases.load().catch(() => null);
        }
        const email = change.account ? change.account.email ?? this.auth.user()?.email ?? null : null;
        const text = !change.account
            ? this.t('authSignIn.elsewhere.signedOut')
            : email
              ? this.t('authSignIn.elsewhere.signedInAs', { email })
              : this.t('authSignIn.elsewhere.signedIn');
        this.notices.show({ text, dismissLabel: this.t('authSignIn.elsewhere.dismiss') });
    }

    private t(key: string, params?: Record<string, string>): string {
        return String(this.trans.instant(key, params));
    }
}
