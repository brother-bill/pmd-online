import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, effect, inject, signal } from '@angular/core';
import { Dialog } from '@angular/cdk/dialog';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { mergeMap } from 'rxjs';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { PlayerAliasService } from '../../../../../core/services/alias/player-alias.service';
import { PmdAuthService } from '../../../../../core/services/auth/pmd-auth.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { injectText } from '../../../../../core/services/i18n/inject-text';
import { PlaytimeService } from '../../../../../core/services/playtime/playtime.service';
import { HOME_SCREEN_SAVE_HINT } from '../../../../../core/services/storage-persistence/home-screen-hint';
import { PmdAccountMenuComponent } from '../../../../../shared/components/account-menu/pmd-account-menu.component';
import { SignInDialogComponent } from '../../../../../shared/components/dialog/sign-in-dialog/sign-in-dialog.component';
import { OnlineUnavailableComponent } from '../../../../../shared/components/online-unavailable/online-unavailable.component';
import { ONLINE_FEATURES } from '../../../../../shared/lib/http/online-features';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { loadSpeciesPortraitUrl, portraitOf, speciesPortrait } from '../../../../../shared/lib/portraits/species-portrait';
import type { PortraitSubject } from '../../../../../shared/lib/portraits/species-portrait';
import { LOCAL_TEAM_CARD } from '../../../services/local-team-card';
import type { LocalTeamCard } from '../../../services/local-team-card';
import { openDisplayNameDialog } from '../display-name-dialog/display-name-dialog.component';

/**
 * What the section says about this device's account.
 *
 * - `signed-out`: no session. Progress lives on this device only.
 * - `checking`: a stored session whose profile is still being fetched at boot.
 * - `signed-in`: a session and its profile (the email is shown).
 * - `unreachable`: a session whose profile could not be fetched. The service
 *   keeps a session it could not validate (an unreachable api-time is not
 *   evidence against it), so the player is still signed in. The account
 *   details are what is missing.
 * - `signing-out`: Sign out was pressed and api-time has not answered yet.
 *   Still signed in: the session cookies are cleared by that answer.
 * - `sign-out-failed`: api-time could not be reached, so the cookies are
 *   still set and a reload would sign the player straight back in. Said
 *   plainly, with the one button turned into the retry (review of #1386: a
 *   screen saying "signed out" over a live session is the failure that
 *   matters on a shared computer).
 */
export type AccountSectionState = 'signed-out' | 'checking' | 'signed-in' | 'unreachable' | 'signing-out' | 'sign-out-failed';

/**
 * Settings → Account (owner, 2026-11-10), the dialog's FIRST section, so a
 * player can see at a glance whether this device is signed in. Sessions
 * moving to cookies (#3928) signed every player out once, and this is where
 * they saw it.
 *
 * Since 2026-11-28 it is also the ONE account screen (owner: "consolidate the
 * account and settings dialog … just remove the account option"): the main
 * menu's Account row is gone, and its player card is here. The card is the
 * portrait and the name other players see, over the state line:
 *
 * - signed in: the account's pseudonym with its number ("Watchful Barboach
 *   #9836", `PlayerAliasService`, one fetch a session), its portrait, and
 *   "Signed in as <email>" (`authSignIn.signedInAs`: the email, shown to its
 *   owner only, never a provider's display name);
 * - signed out: the save's team name and its leader's face
 *   (`LOCAL_TEAM_CARD`), or "Guest" on a device with no save yet. A guest
 *   has no number: the pseudonym is derived on the server from the account
 *   id, so the card says that signing in gives one.
 *
 * Signing IN is the shared sign-in dialog, stacked over Settings: it owns
 * Google, Twitch (when the server offers it) and the save sync narrated
 * after an interactive sign-in. Sign out, and its Try again when api-time
 * could not be reached, are here.
 *
 * Beside the card, one control, which follows the state. With the account
 * known (its email), it is the shared account menu (`PmdAccountMenuComponent`,
 * ngx-ui's `lib-account-menu`): "Account", and in it "Signed in as" the
 * email, Switch account and Sign out. Otherwise it is one button: Sign in
 * signed out, and Sign out while the account details are still being
 * fetched or cannot be (`checking`, `unreachable`), when there is no email
 * for a menu to show. When the one gives way to the other (a sign-out
 * finished, a sign-in finished in the stacked dialog) and focus was left on
 * nothing, it lands on the new control; the line the control sits beside is
 * a polite live region, so the change is spoken. The card itself holds
 * nothing focusable, so the control is still the first focusable element in
 * the dialog and where its initial focus lands. Sign out asks first, from
 * the menu as from the button: an A or Enter carried in from the menu that
 * opened Settings must not sign anybody out. A sign-out api-time never
 * confirmed turns it into Try again (the menu's "Try signing out again"),
 * which does not ask again (the player already said yes); while one is in
 * flight the button is `aria-disabled`, never `disabled`, so it keeps focus,
 * and the menu's items are disabled.
 *
 * Switch account does not ask: choosing it in the menu is already the
 * second step. It ends this session (`PmdAuthService.switchAccount`), and
 * once api-time confirmed that, the sign-in dialog opens over Settings with
 * Google's button, which offers Google's account picker. What happens to
 * the save is the same as for a sign-out and then a sign-in.
 *
 * The card also says how long this save has been played ("Time played:
 * 1 h 5 min", #5150), from `PlaytimeService.totalSeconds`, in every state: a
 * guest's time counts too. The community build has no card (only the
 * online-unavailable notice), so there the same line is a plain paragraph
 * under the notice. It is plain text, never a live region: the total moves
 * every minute or so, and a screen reader must not announce each one.
 *
 * On an iPhone or iPad in a browser tab (not a Home Screen app), a guest's
 * card adds one calm line under the state (iPhone audit A2): Safari deletes
 * a site's storage after 7 days without a visit, and signing in or adding
 * the game to the Home Screen keeps the save
 * (`HOME_SCREEN_SAVE_HINT`).
 *
 * Signed in, a Display name row sits under the card: the name other
 * players see, and Change, which opens `DisplayNameDialogComponent` over
 * Settings (`PUT /pmd/players/me/name`). The dialog's answer is the new card,
 * stored by `PlayerAliasService`, so the card's headline and the row both
 * move with it. The row needs the card fetched (the dialog starts from the
 * name now) and is not drawn while a sign-out is pending. It comes after the
 * account button, which stays the first focusable element.
 *
 * Screen space inside a CDK pane, so real px, like the dialog's own rows.
 */
@Component({
    selector: 'app-account-settings-section',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, OnlineUnavailableComponent, PmdAccountMenuComponent],
    template: `
        <section aria-labelledby="account-section-title">
            <h2 id="account-section-title" class="title">{{ t('story.settings.account.title') }}</h2>
            @if (!online) {
            <app-online-unavailable class="account-row" data-state="unavailable" />
            <p class="time-played-line" data-testid="settings-time-played">{{ timePlayed() }}</p>
            } @else {
            <div class="account-row">
                <!-- The player card. Its picture is decorative (the name
                     beside it says who it is), and nothing in it takes focus. -->
                <div class="player-card" data-testid="settings-player-card">
                    <span class="card-portrait" aria-hidden="true">
                        @if (portraitUrl(); as url) {
                        <img [src]="url" alt="" />
                        }
                    </span>
                    <div class="card-text">
                        @if (cardName(); as name) {
                        <p class="card-name" data-testid="settings-player-name">{{ name }}</p>
                        }
                        <p
                            id="account-section-state"
                            class="account-state"
                            role="status"
                            aria-live="polite"
                            aria-atomic="true"
                            [attr.data-state]="state()">
                            {{ statusText() }}
                        </p>
                        @if (state() === 'signed-out') {
                        <p class="card-hint" data-testid="settings-player-guest-hint">{{ t('story.settings.account.guestNumber') }}</p>
                        @if (homeScreenHint) {
                        <p class="card-hint" data-testid="settings-keep-save-hint">{{ t('story.settings.account.keepSaveIos') }}</p>
                        }
                        }
                        <p class="card-time" data-testid="settings-time-played">{{ timePlayed() }}</p>
                    </div>
                </div>
                @if (menuShown()) {
                <app-pmd-account-menu
                    class="account-action"
                    (switchAccount)="switchAccount()"
                    (signOut)="onAction()" />
                } @else {
                <button
                    type="button"
                    libGameBtn
                    variant="secondary"
                    class="account-action"
                    data-testid="settings-account-action"
                    aria-describedby="account-section-state"
                    [attr.aria-disabled]="state() === 'signing-out' ? 'true' : null"
                    (click)="onAction()">
                    {{ actionLabel() }}
                </button>
                }
            </div>
            @if (displayName(); as name) {
            <div class="account-row name-row" data-testid="settings-display-name">
                <p class="name-text">
                    <span class="name-label">{{ t('story.settings.account.name.row') }}</span>
                    <span class="name-value" data-testid="settings-display-name-value">{{ name }}</span>
                </p>
                <button
                    type="button"
                    libGameBtn
                    variant="secondary"
                    class="name-change"
                    data-testid="settings-display-name-change"
                    [attr.aria-label]="t('story.settings.account.name.changeLabel')"
                    (click)="changeName(name)">
                    {{ t('story.settings.account.name.change') }}
                </button>
            </div>
            }
            }
        </section>
    `,
    styles: [
        `
            :host {
                display: block;
            }

            /* The first heading in the dialog: no rule above it. */
            .title {
                margin: 0 0 calc(14px * var(--ui-chrome, 1));
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            /* The card and its button share a row, and the button wraps
               under the card when the pane is too narrow for both (a phone
               held upright). */
            .account-row {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                justify-content: space-between;
                gap: calc(10px * var(--ui-chrome, 1));
                margin-bottom: var(--ui-space-5);
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.5;
            }

            .player-card {
                flex: 1 1 16em;
                min-width: 0;
                display: flex;
                align-items: center;
                gap: calc(10px * var(--ui-chrome, 1));
            }

            /* A fixed frame, so the text does not move when the portrait
               arrives (or never does). */
            .card-portrait {
                flex: none;
                width: 48px;
                height: 48px;
                border-radius: 4px;
                background: var(--pmd-panel-top);
                border: 1px solid var(--pmd-panel-frame);
                overflow: hidden;
            }

            .card-portrait img {
                display: block;
                width: 100%;
                height: 100%;
                image-rendering: pixelated;
            }

            .card-text {
                flex: 1;
                min-width: 0;
            }

            .card-text p {
                margin: 0;
                overflow-wrap: anywhere;
            }

            /* The name other players read is the headline; the account line
               under it is the footnote. */
            .card-name {
                font-weight: bold;
                font-size: calc(15px * var(--ui-font-scale, 1));
                color: var(--pmd-gold);
            }

            .card-hint {
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                opacity: 0.8;
            }

            .account-action {
                flex: none;
            }

            /* The label above the name, both in the card's text size. */
            .name-text {
                flex: 1 1 16em;
                min-width: 0;
                margin: 0;
                display: flex;
                flex-direction: column;
                overflow-wrap: anywhere;
            }

            .name-label {
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                opacity: 0.8;
            }

            .name-value {
                font-weight: bold;
            }

            .name-change {
                flex: none;
            }

            /* The community build's time line, under the notice: the card's
               text size and line box, as a row of its own. */
            .time-played-line {
                margin: 0 0 var(--ui-space-5);
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.5;
            }
        `,
    ],
})
export class AccountSettingsSectionComponent {
    protected readonly t = injectText();
    protected readonly auth = inject(PmdAuthService);
    /** False in the community build: no account to show, only the notice. */
    protected readonly online = inject(ONLINE_FEATURES);
    private readonly dialogs = inject(DialogService);
    private readonly trans = inject(TranslationService);
    private readonly aliases = inject(PlayerAliasService);
    private readonly localTeam = inject(LOCAL_TEAM_CARD);
    private readonly portraits = inject(PortraitLoaderService);
    private readonly playtime = inject(PlaytimeService);
    /** iOS in a browser tab: the guest line about keeping the save shows. */
    protected readonly homeScreenHint = inject(HOME_SCREEN_SAVE_HINT);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly injector = inject(Injector);

    protected readonly signedIn = computed(() => this.auth.isSignedIn());

    /** The save's team and leader, read while signed out; null with no save. */
    private readonly guestCard = signal<LocalTeamCard | null>(null);
    /** Bumped on every guest read, so a slow read never lands over a newer one. */
    private guestRead = 0;

    /** The face the card shows: the pseudonym's signed in, the leader's signed out. */
    private readonly face = computed<PortraitSubject | null>(() => {
        if (this.auth.isSignedIn()) {
            const me = this.aliases.alias();
            // The pseudonym's avatar is a species the player picked, not a Pokémon they have.
            return me ? speciesPortrait(me.avatar) : null;
        }
        const card = this.guestCard();
        return card?.leaderSpecies ? portraitOf({ species: card.leaderSpecies, ...card.leaderLook }) : null;
    }, { equal: (a, b) => JSON.stringify(a) === JSON.stringify(b) });
    /** The face's portrait; null while loading, and when the art is missing. */
    protected readonly portraitUrl = signal<string | null>(null);
    /** Bumped on every portrait load, for the same reason as `guestRead`. */
    private portraitLoad = 0;

    constructor() {
        if (!this.online) return;
        // Signed in: the pseudonym, one fetch a session (the service keeps it).
        effect(() => {
            if (!this.auth.isSignedIn()) return;
            void this.aliases.load().catch(() => null);
        });
        // Signed out: the save's team, read each time the state turns to it
        // (opening Settings, or a sign-out finished here).
        effect(() => {
            if (this.auth.isSignedIn()) return;
            const read = ++this.guestRead;
            void this.localTeam
                .read()
                .catch(() => null)
                .then(card => {
                    if (read === this.guestRead) this.guestCard.set(card);
                });
        });
        // The button and the menu swap places when the state moves; focus on
        // the one that went is left on nothing, so it goes to the new one.
        // The swap usually happens under a dialog stacked over Settings (the
        // sign-in dialog), whose focus restore then aims at the control that
        // is gone: so it is checked again whenever a dialog closes.
        effect(() => {
            this.menuShown();
            afterNextRender(() => this.refocusIfLost(), { injector: this.injector });
        });
        inject(Dialog)
            .afterOpened.pipe(mergeMap(ref => ref.closed), takeUntilDestroyed())
            .subscribe(() => setTimeout(() => this.refocusIfLost()));
        effect(() => {
            const face = this.face();
            const load = ++this.portraitLoad;
            this.portraitUrl.set(null);
            if (!face) return;
            // Best-effort: no portrait, and the name still reads.
            void loadSpeciesPortraitUrl(this.portraits, face)
                .catch(() => null)
                .then(url => {
                    if (load === this.portraitLoad) this.portraitUrl.set(url);
                });
        });
    }

    /**
     * The name on the card: the pseudonym with its number signed in (nothing
     * until it has been fetched), the save's team name signed out, and
     * "Guest" on a device with no save yet.
     */
    protected cardName(): string | null {
        if (this.auth.isSignedIn()) return this.aliases.alias()?.name ?? null;
        return this.guestCard()?.teamName || this.t('story.settings.account.guest');
    }

    /**
     * The Display name row's name: the card's `alias` (a chosen name or the
     * pseudonym), signed in with the card fetched; null hides the row.
     */
    protected readonly displayName = computed(() => {
        if (this.state() !== 'signed-in') return null;
        return this.aliases.alias()?.name ?? null;
    });

    /**
     * The account menu, not the button: signed in (or signing out) with the
     * account known, since the menu shows its email.
     */
    protected readonly menuShown = computed(() => {
        const state = this.state();
        const signedIn = state === 'signed-in' || state === 'signing-out' || state === 'sign-out-failed';
        return signedIn && this.auth.user() !== null;
    });

    readonly state = computed<AccountSectionState>(() => {
        if (!this.auth.isSignedIn()) return 'signed-out';
        const logout = this.auth.logoutState();
        if (logout === 'signing-out') return 'signing-out';
        if (logout === 'failed') return 'sign-out-failed';
        if (this.auth.user()) return 'signed-in';
        return this.auth.resolving() ? 'checking' : 'unreachable';
    });

    /** A method, like the dialog's own lines: the language is not a signal. */
    protected statusText(): string {
        switch (this.state()) {
            case 'signed-in':
                return this.trans.instant('authSignIn.signedInAs', { email: this.auth.user()?.email ?? '' }) as string;
            case 'checking':
                return this.t('story.settings.account.checking');
            case 'unreachable':
                return this.t('story.settings.account.unreachable');
            case 'signed-out':
                return this.t('story.settings.account.signedOut');
            case 'signing-out':
                return this.t('story.settings.account.signingOut');
            case 'sign-out-failed':
                return this.t('story.settings.account.signOutFailed');
        }
    }

    /**
     * "Time played: 1 h 5 min", or "Time played: 45 min" under an hour.
     * Minutes are floored and hours never capped. A method for the same
     * reason as `statusText`; the signal it reads still re-renders it.
     */
    protected timePlayed(): string {
        const seconds = this.playtime.totalSeconds();
        const totalMinutes = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds / 60) : 0;
        const hours = Math.floor(totalMinutes / 60);
        const minutes = totalMinutes % 60;
        if (hours === 0) return this.trans.instant('story.settings.account.timePlayedMinutes', { minutes }) as string;
        return this.trans.instant('story.settings.account.timePlayed', { hours, minutes }) as string;
    }

    protected actionLabel(): string {
        switch (this.state()) {
            case 'signed-out':
                return this.t('story.settings.account.signIn');
            case 'sign-out-failed':
                return this.t('story.settings.account.retrySignOut');
            default:
                return this.t('authSignIn.signOut');
        }
    }

    protected onAction(): void {
        switch (this.state()) {
            case 'signed-out':
                this.signIn();
                return;
            case 'signing-out':
                return; // api-time has not answered the press yet
            case 'sign-out-failed':
                // Already confirmed once: this is the same sign-out, again.
                this.auth.signOut();
                return;
            default:
                void this.signOut();
        }
    }

    /**
     * Switch account: this session ends, and the sign-in dialog then opens
     * over Settings (`PmdAuthService.switchAccount`). The pseudonym goes
     * with the session, as on Sign out.
     */
    protected switchAccount(): void {
        if (!this.auth.isSignedIn() || this.state() === 'signing-out') return;
        this.auth.switchAccount();
        this.aliases.reset();
    }

    /**
     * Focus on nothing (the control that held it is gone) while this section
     * is in the top dialog: the account control takes it.
     */
    private refocusIfLost(): void {
        const active = document.activeElement;
        if (active && active !== document.body) return;
        if (!this.dialogs.drivesInput(this.host.nativeElement)) return;
        const control = this.host.nativeElement.querySelector<HTMLElement>(
            '[data-testid="settings-account-action"], .lib-account-menu__trigger',
        );
        control?.focus();
    }

    /** Change: the display name form, over Settings; its answer updates the card here. */
    protected changeName(current: string): void {
        const unfit = this.aliases.unfitName('display');
        openDisplayNameDialog(this.dialogs, { current, ...(unfit === null ? {} : { unfit }) });
    }

    /** The existing sign-in dialog, over Settings, so closing it lands back here. */
    private signIn(): void {
        this.dialogs.open(SignInDialogComponent);
    }

    private async signOut(): Promise<void> {
        const confirmed = await this.dialogs.confirm({
            title: this.t('story.settings.account.signOutTitle'),
            body: this.t('story.settings.account.signOutBody'),
            confirmLabel: this.t('authSignIn.signOut'),
            cancelLabel: this.t('authSignIn.cancel'),
            defaultTo: 'cancel',
        });
        if (!confirmed || !this.auth.isSignedIn()) return;
        this.auth.signOut();
        // As the sign-in dialog's own Sign out: the next account on this
        // device is another player, and a stale pseudonym would be the wrong
        // name on the right email.
        this.aliases.reset();
    }
}
