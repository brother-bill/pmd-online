import { DestroyRef, Injectable, Injector, inject } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import { readAuthFlowResult } from '@singularity/ngx-auth';
import { DialogService } from '../dialog/dialog.service';
import { PmdAuthService } from './pmd-auth.service';
import { CrashReportService } from '../crash-report/crash-report.service';
import { takeBareGoogleReturn, takeBrowserAuthCallback, takeDiscordReturn, takeTwitchReturn } from './browser-auth-callback';
import type { SignInDialogData } from './sign-in-dialog-data';

/** The results a redirect flow returns with when it set the session cookies. */
const SIGNED_IN_RESULTS: ReadonlySet<string> = new Set(['signed_in', 'linked', 'link_mismatch']);

/** OAuth results must reach the player even when the account panel is closed. */
@Injectable({ providedIn: 'root' })
export class AuthFlowHostService {
    private readonly router = inject(Router);
    private readonly auth = inject(PmdAuthService);
    private readonly dialogs = inject(DialogService);
    private readonly crashes = inject(CrashReportService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly injector = inject(Injector);
    private installed = false;
    private lastCallback: string | null = null;

    installHost(): void {
        if (this.installed) return;
        this.installed = true;
        const initial = takeBrowserAuthCallback();
        const fromTwitch = takeTwitchReturn();
        const fromDiscord = takeDiscordReturn();
        if (initial) this.consume(initial, { fromTwitch, fromDiscord });
        else if (takeBareGoogleReturn()) void this.confirmBareReturn().catch(this.crashes.reportRejection('auth flow bare return'));
        const subscription = this.router.events.pipe(
            filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        ).subscribe(event => {
            this.consume(event.urlAfterRedirects);
        });
        this.destroyRef.onDestroy(() => subscription.unsubscribe());
    }

    private consume(callback: string, data: SignInDialogData = {}): void {
        const result = readAuthFlowResult(this.router, callback);
        if (!result || this.lastCallback === callback) return;
        this.lastCallback = callback;
        void this.show(result, data).catch(this.crashes.reportRejection('auth flow dialog'));
    }

    /**
     * Back from Google sign-in with nothing in the URL (`takeBareGoogleReturn`):
     * api-time's plain success looks exactly like the player backing out of
     * Google's page, so the session decides. Signed in: the same dialog and
     * save reconcile as a `?auth=signed_in` return. Not signed in: they backed
     * out (every failure carries `?auth=`), and there is nothing to say.
     */
    private async confirmBareReturn(): Promise<void> {
        await this.auth.sessionReady;
        if (!this.auth.isSignedIn()) return;
        await this.show('signed_in');
    }

    /**
     * The sign-in dialog, opened by a notice that asks the player to sign in
     * again (the cloud save paused on a refused session, `SyncService`).
     * The dialog stays a lazy chunk, as it is from every other door.
     *
     * A page can still read as signed in when api-time has refused the save:
     * the session renewal that would have said so never got an answer, and
     * the last-user hint stands in for it. Such a page would show the
     * signed-in view and no way to sign in, so it asks the server again
     * first (`recheckSession`). The dialog then shows whichever answer comes
     * back, and a session the server still accepts resumes the save.
     */
    async openSignIn(): Promise<void> {
        if (this.auth.isSignedIn()) this.auth.recheckSession();
        const { SignInDialogComponent } = await import('../../../shared/components/dialog/sign-in-dialog/sign-in-dialog.component');
        this.dialogs.open(SignInDialogComponent, { autoFocus: 'first-tabbable', restoreFocus: true });
    }

    /**
     * The second half of Switch account (`PmdAuthService.switchAccount`),
     * run once api-time confirmed the old session's logout: Google's
     * auto-select goes off, so the account the player is leaving is not
     * chosen for them again, and the sign-in dialog shows Google's button,
     * which opens Google's account picker. A sign-in dialog already open
     * (the switch was chosen in it) turns to that same signed-out view by
     * itself, so a second one is not stacked over it.
     */
    async openSwitchAccount(): Promise<void> {
        void this.auth.disableGoogleAutoSelect();
        // A sign-in dialog holds `onSignedIn` for as long as it is open.
        if (this.auth.onSignedIn) return;
        const { SignInDialogComponent } = await import('../../../shared/components/dialog/sign-in-dialog/sign-in-dialog.component');
        this.dialogs.open<unknown, SignInDialogData>(SignInDialogComponent, {
            autoFocus: 'first-tabbable',
            restoreFocus: true,
            data: { switchAccount: true },
        });
    }

    /**
     * The sign-in dialog, saying how the flow ended. `data.fromTwitch` (the
     * tab left for Twitch) lets it name Twitch in a `not_configured` notice,
     * which Google's redirect returns too, and `data.fromDiscord` gives a
     * Discord sign-in or link its own words.
     */
    private async show(result: Parameters<PmdAuthService['handleAuthFlowResult']>[0], data: SignInDialogData = {}): Promise<void> {
        const { SignInDialogComponent } = await import('../../../shared/components/dialog/sign-in-dialog/sign-in-dialog.component');
        // The dialog installs the existing interactive save-resolution callback.
        this.dialogs.open<unknown, SignInDialogData>(SignInDialogComponent, { autoFocus: 'first-tabbable', restoreFocus: true, data });
        await this.auth.handleAuthFlowResult(result);
        if (SIGNED_IN_RESULTS.has(result) && this.auth.flowResult() === result && this.auth.isSignedIn() && !this.auth.onSignedIn) {
            // Closing the dialog while the session was confirmed must not skip save reconciliation.
            const { SyncService } = await import('../sync/sync.service');
            // eslint-disable-next-line pmd/no-injector-get -- the class exists only once its import() resolved
            await this.injector.get(SyncService).resolveOnLogin();
        }
    }
}
