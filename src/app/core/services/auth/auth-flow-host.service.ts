import { DestroyRef, Injectable, inject } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import { readAuthFlowResult } from '@singularity/ngx-auth';
import { DialogService } from '../dialog/dialog.service';
import { PmdAuthService } from './pmd-auth.service';
import { CrashReportService } from '../crash-report/crash-report.service';

/** OAuth results must reach the player even when the account panel is closed. */
@Injectable({ providedIn: 'root' })
export class AuthFlowHostService {
    private readonly router = inject(Router);
    private readonly auth = inject(PmdAuthService);
    private readonly dialogs = inject(DialogService);
    private readonly crashes = inject(CrashReportService);
    private readonly destroyRef = inject(DestroyRef);
    private installed = false;

    installHost(): void {
        if (this.installed) return;
        this.installed = true;
        const subscription = this.router.events.pipe(
            filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        ).subscribe(event => {
            const result = readAuthFlowResult(this.router, event.urlAfterRedirects);
            if (result) void this.show(result).catch(this.crashes.reportRejection('auth flow dialog'));
        });
        this.destroyRef.onDestroy(() => subscription.unsubscribe());
    }

    private async show(result: Parameters<PmdAuthService['handleAuthFlowResult']>[0]): Promise<void> {
        await this.auth.handleAuthFlowResult(result);
        const { SignInDialogComponent } = await import('../../../shared/components/dialog/sign-in-dialog/sign-in-dialog.component');
        this.dialogs.open(SignInDialogComponent, { autoFocus: 'first-tabbable', restoreFocus: true });
    }
}
