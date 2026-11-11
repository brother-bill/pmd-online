import { DestroyRef, Injectable, Injector, inject } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import { readAuthFlowResult } from '@singularity/ngx-auth';
import { DialogService } from '../dialog/dialog.service';
import { PmdAuthService } from './pmd-auth.service';
import { CrashReportService } from '../crash-report/crash-report.service';
import { takeBrowserAuthCallback } from './browser-auth-callback';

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
        if (initial) this.consume(initial);
        const subscription = this.router.events.pipe(
            filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        ).subscribe(event => {
            this.consume(event.urlAfterRedirects);
        });
        this.destroyRef.onDestroy(() => subscription.unsubscribe());
    }

    private consume(callback: string): void {
        const result = readAuthFlowResult(this.router, callback);
        if (!result || this.lastCallback === callback) return;
        this.lastCallback = callback;
        void this.show(result).catch(this.crashes.reportRejection('auth flow dialog'));
    }

    private async show(result: Parameters<PmdAuthService['handleAuthFlowResult']>[0]): Promise<void> {
        const { SignInDialogComponent } = await import('../../../shared/components/dialog/sign-in-dialog/sign-in-dialog.component');
        // The dialog installs the existing interactive save-resolution callback.
        this.dialogs.open(SignInDialogComponent, { autoFocus: 'first-tabbable', restoreFocus: true });
        await this.auth.handleAuthFlowResult(result);
        if (SIGNED_IN_RESULTS.has(result) && this.auth.flowResult() === result && this.auth.isSignedIn() && !this.auth.onSignedIn) {
            // Closing the dialog while the session was confirmed must not skip save reconciliation.
            const { SyncService } = await import('../sync/sync.service');
            await this.injector.get(SyncService).resolveOnLogin();
        }
    }
}
