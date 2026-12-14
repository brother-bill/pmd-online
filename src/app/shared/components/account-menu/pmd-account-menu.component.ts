import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    Injector,
    afterNextRender,
    inject,
    output,
} from '@angular/core';
import { LibAccountMenuComponent } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';

/** The class `lib-menu` puts on its panel while it is lifted into the overlay (open). */
const OPEN_PANEL_CLASS = 'lib-menu-portaled';

/**
 * The signed-in account, as every account surface of the game shows it:
 * ngx-ui's `lib-account-menu` over `PmdAuthService` (singularity's account
 * management design, §2). The trigger reads "Account" (this app holds no
 * display name, `PmdUser`), and the open menu says "Signed in as" with the
 * email, then Switch account and Sign out. The labels are the active pack's.
 *
 * Draw it only while `auth.user()` names someone: the menu needs the email,
 * and without an account there is no menu (the host shows Sign in instead).
 * Sign out's state is `auth.logoutState()`: every item is disabled while
 * api-time has not answered, and a sign-out it never confirmed says the
 * browser is still signed in and offers another try.
 *
 * It decides nothing itself: Switch account and Sign out are emitted, and
 * the host acts (Settings asks before signing out; both reset the pseudonym
 * they show).
 *
 * The pad: the open panel lives in its own overlay, outside the dialog the
 * menu sits in, where `DialogService`'s pad bridge would walk the DIALOG's
 * controls and B would close the dialog. So while the panel is open it is
 * claimed (`claimInput`): the d-pad moves through the items (an ARIA menu
 * owns its arrows, `DialogService`'s `ARROW_OWNER_SELECTOR`), A chooses, and
 * B closes the menu with Escape, back onto the trigger. The keyboard is
 * Angular Aria's, through `lib-menu`: Enter or Space opens, the arrows and
 * Home/End move, Escape closes.
 */
@Component({
    selector: 'app-pmd-account-menu',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibAccountMenuComponent],
    template: `
        @if (auth.user(); as user) {
        <lib-account-menu
            data-testid="account-menu"
            [email]="user.email"
            [signOutState]="auth.logoutState()"
            [accountLabel]="t('authSignIn.menu.account')"
            [signedInAsLabel]="t('authSignIn.menu.signedInAs')"
            [switchAccountLabel]="t('authSignIn.menu.switchAccount')"
            [signOutLabel]="t('authSignIn.signOut')"
            [signingOutLabel]="t('authSignIn.signingOut')"
            [signOutFailedLabel]="t('authSignIn.menu.signOutFailed')"
            [retrySignOutLabel]="t('authSignIn.menu.retrySignOut')"
            (switchAccount)="switchAccount.emit()"
            (signOut)="signOut.emit()" />
        }
    `,
    styles: [
        `
            :host {
                display: inline-flex;
                min-width: 0;
            }
        `,
    ],
})
export class PmdAccountMenuComponent {
    protected readonly auth = inject(PmdAuthService);
    private readonly dialogs = inject(DialogService);
    private readonly trans = inject(TranslationService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly injector = inject(Injector);

    /** Switch account was chosen (the host calls `PmdAuthService.switchAccount`). */
    readonly switchAccount = output<void>();
    /** Sign out, or its retry after a failure, was chosen. */
    readonly signOut = output<void>();

    /** The menu and panel being watched, and the observer watching the panel. */
    private watched: { menu: Element; panel: HTMLElement; observer: MutationObserver } | null = null;
    private releaseClaim: (() => void) | null = null;

    constructor() {
        const destroyRef = inject(DestroyRef);
        // The menu comes and goes with `user()` (a direct child of this
        // host); its panel is found after each render.
        const watch = (): void => {
            afterNextRender(() => this.watchMenu(), { injector: this.injector });
        };
        watch();
        const observer = new MutationObserver(watch);
        observer.observe(this.host.nativeElement, { childList: true });
        destroyRef.onDestroy(() => {
            observer.disconnect();
            this.unwatch();
        });
    }

    /** A method, like the account screens' own lines: the language is not a signal. */
    protected t(key: string): string {
        return String(this.trans.instant(key));
    }

    /**
     * Watches the panel of the menu drawn now, for the class `lib-menu` puts
     * on it while it is open. The panel is found while it is still inline
     * (closed); it keeps its identity when it is lifted into the overlay.
     */
    private watchMenu(): void {
        const menu = this.host.nativeElement.querySelector('lib-account-menu');
        if (menu === (this.watched?.menu ?? null)) return;
        this.unwatch();
        const panel = menu?.querySelector<HTMLElement>('.lib-menu-panel');
        if (!menu || !panel) return;
        const observer = new MutationObserver(() => this.syncClaim(panel));
        observer.observe(panel, { attributes: true, attributeFilter: ['class'] });
        this.watched = { menu, panel, observer };
        this.syncClaim(panel);
    }

    private unwatch(): void {
        this.watched?.observer.disconnect();
        this.watched = null;
        this.release();
    }

    /** Claims the pad for the panel while it is open, and lets go when it closes. */
    private syncClaim(panel: HTMLElement): void {
        const open = panel.classList.contains(OPEN_PANEL_CLASS);
        if (open && !this.releaseClaim) {
            this.releaseClaim = this.dialogs.claimInput({ element: panel, cancel: () => this.close(panel) });
        } else if (!open) {
            this.release();
        }
    }

    private release(): void {
        this.releaseClaim?.();
        this.releaseClaim = null;
    }

    /**
     * B: Escape on the focused item, the menu's own way out, which closes it
     * and puts focus back on the trigger.
     */
    private close(panel: HTMLElement): void {
        const active = document.activeElement;
        const target = active instanceof HTMLElement && panel.contains(active) ? active : panel;
        target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    }
}
