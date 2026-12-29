import { readFileSync } from 'node:fs';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PlayerAliasService } from '../../../../../core/services/alias/player-alias.service';
import type { PlayerAlias } from '../../../../../core/services/alias/player-alias.service';
import { PmdAuthService } from '../../../../../core/services/auth/pmd-auth.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { PlaytimeService } from '../../../../../core/services/playtime/playtime.service';
import { HOME_SCREEN_SAVE_HINT } from '../../../../../core/services/storage-persistence/home-screen-hint';
import { PmdAccountMenuComponent } from '../../../../../shared/components/account-menu/pmd-account-menu.component';
import { SignInDialogComponent } from '../../../../../shared/components/dialog/sign-in-dialog/sign-in-dialog.component';
import { ONLINE_FEATURES } from '../../../../../shared/lib/http/online-features';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { LOCAL_TEAM_CARD } from '../../../services/local-team-card';
import type { LocalTeamCard } from '../../../services/local-team-card';
import { DisplayNameDialogComponent } from '../display-name-dialog/display-name-dialog.component';
import { AccountSettingsSectionComponent } from './account-settings-section.component';

const en = JSON.parse(readFileSync('public/i18n/en.json', 'utf8')) as Record<string, unknown>;

/** An en.json string by dotted key, `{{param}}`s filled: what the real pack renders. */
function english(key: string, params: Record<string, string | number> = {}): string {
    const value = key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], en);
    if (typeof value !== 'string') throw new Error(`no English row for ${key}`);
    return value.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params[name] ?? ''));
}

describe('Settings → Account section', () => {
    let auth: {
        isSignedIn: ReturnType<typeof signal<boolean>>;
        user: ReturnType<typeof signal<{ id: number; email: string } | null>>;
        resolving: ReturnType<typeof signal<boolean>>;
        logoutState: ReturnType<typeof signal<'idle' | 'signing-out' | 'failed'>>;
        signOut: ReturnType<typeof vi.fn>;
        switchAccount: ReturnType<typeof vi.fn>;
    };
    let dialogs: {
        open: ReturnType<typeof vi.fn>;
        confirm: ReturnType<typeof vi.fn>;
        drivesInput: ReturnType<typeof vi.fn>;
        claimInput: ReturnType<typeof vi.fn>;
    };
    let alias: {
        alias: ReturnType<typeof signal<PlayerAlias | null>>;
        load: ReturnType<typeof vi.fn>;
        reset: ReturnType<typeof vi.fn>;
        unfitName: ReturnType<typeof vi.fn>;
    };
    let teamRead: ReturnType<typeof vi.fn>;
    let portraits: { getManifest: ReturnType<typeof vi.fn>; preloadTraits: ReturnType<typeof vi.fn>; buildImageUrl: ReturnType<typeof vi.fn> };
    let playtime: { totalSeconds: ReturnType<typeof signal<number>> };
    let host: HTMLElement;
    let fixture: ComponentFixture<AccountSettingsSectionComponent>;

    const status = (): HTMLElement => host.querySelector<HTMLElement>('#account-section-state')!;
    const action = (): HTMLButtonElement => host.querySelector<HTMLButtonElement>('[data-testid="settings-account-action"]')!;
    const text = (node: Element): string => node.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    const card = (): HTMLElement => host.querySelector<HTMLElement>('[data-testid="settings-player-card"]')!;
    const cardName = (): HTMLElement | null => host.querySelector<HTMLElement>('[data-testid="settings-player-name"]');
    const portrait = (): HTMLImageElement | null => card().querySelector('img');
    /** The account menu's trigger (ngx-ui's `lib-account-menu`), or null when the button stands instead. */
    const menuTrigger = (): HTMLButtonElement | null => host.querySelector<HTMLButtonElement>('.lib-account-menu__trigger');
    /** The account menu, as the section hears it: its two outputs. */
    const menu = (): PmdAccountMenuComponent =>
        fixture.debugElement.query(By.directive(PmdAccountMenuComponent)).componentInstance as PmdAccountMenuComponent;

    function render(state: {
        signedIn: boolean;
        user?: { id: number; email: string } | null;
        resolving?: boolean;
        /** The pseudonym `GET /pmd/players/me` answers with; null leaves it unfetched. */
        me?: PlayerAlias | null;
        /** What the save holds for a guest card; null is a device with no save. */
        team?: LocalTeamCard | null;
        /** `PlaytimeService.totalSeconds` at render; 0 when left out. */
        playedSeconds?: number;
        /** False is the community build (`ONLINE_FEATURES`). */
        online?: boolean;
        /** iOS in a browser tab (`HOME_SCREEN_SAVE_HINT`); false when left out. */
        homeScreenHint?: boolean;
    }): void {
        auth = {
            isSignedIn: signal(state.signedIn),
            user: signal(state.user ?? null),
            resolving: signal(state.resolving ?? false),
            logoutState: signal<'idle' | 'signing-out' | 'failed'>('idle'),
            // The real service drops the session in one go once api-time
            // confirms: the profile goes with it.
            signOut: vi.fn(() => {
                auth.isSignedIn.set(false);
                auth.user.set(null);
            }),
            switchAccount: vi.fn(),
        };
        dialogs = {
            open: vi.fn(),
            confirm: vi.fn(async () => true),
            // Settings is the top dialog.
            drivesInput: vi.fn(() => true),
            claimInput: vi.fn(() => () => undefined),
        };
        const fetched = signal<PlayerAlias | null>(null);
        alias = {
            alias: fetched,
            load: vi.fn(async () => {
                if (state.me) fetched.set(state.me);
                return fetched();
            }),
            reset: vi.fn(() => fetched.set(null)),
            unfitName: vi.fn((): string | null => null),
        };
        teamRead = vi.fn(async () => state.team ?? null);
        portraits = {
            getManifest: vi.fn(async () => ({ variants: new Proxy({}, { get: () => ({ traits: ['Normal'] }) }) })),
            preloadTraits: vi.fn(async () => undefined),
            buildImageUrl: vi.fn((dexId: string) => `https://cdn.test/${dexId}.png`),
        };
        playtime = { totalSeconds: signal(state.playedSeconds ?? 0) };
        TestBed.configureTestingModule({
            providers: [
                { provide: ONLINE_FEATURES, useValue: state.online ?? true },
                { provide: PlaytimeService, useValue: playtime },
                { provide: PmdAuthService, useValue: auth },
                { provide: DialogService, useValue: dialogs },
                { provide: PlayerAliasService, useValue: alias },
                { provide: LOCAL_TEAM_CARD, useValue: { read: teamRead } },
                { provide: PortraitLoaderService, useValue: portraits },
                { provide: TranslationService, useValue: { instant: english } },
                { provide: HOME_SCREEN_SAVE_HINT, useValue: state.homeScreenHint ?? false },
            ],
        });
        fixture = TestBed.createComponent(AccountSettingsSectionComponent);
        fixture.autoDetectChanges();
        host = fixture.nativeElement as HTMLElement;
        document.body.appendChild(host);
    }

    afterEach(() => {
        host?.remove();
        TestBed.resetTestingModule();
    });

    it('is a named section with a heading, and its state line is a polite live region the button is described by', () => {
        render({ signedIn: false });
        const section = host.querySelector('section')!;
        const heading = host.querySelector('h2')!;
        expect(text(heading)).toBe(english('story.settings.account.title'));
        expect(section.getAttribute('aria-labelledby')).toBe(heading.id);
        expect(status().getAttribute('role')).toBe('status');
        expect(status().getAttribute('aria-live')).toBe('polite');
        expect(status().getAttribute('aria-atomic')).toBe('true');
        expect(action().getAttribute('aria-describedby')).toBe(status().id);
        expect(action().type).toBe('button');
        expect(action().classList).toContain('lib-game-btn');
    });

    describe('signed out', () => {
        beforeEach(() => render({ signedIn: false }));

        it('says progress is on this device only and offers Sign in', () => {
            expect(status().dataset['state']).toBe('signed-out');
            expect(text(status())).toBe(english('story.settings.account.signedOut'));
            expect(text(status())).toContain('this device only');
            expect(text(action())).toBe(english('story.settings.account.signIn'));
        });

        it('opens the existing sign-in dialog over Settings', () => {
            action().click();
            expect(dialogs.open).toHaveBeenCalledWith(SignInDialogComponent);
            expect(dialogs.confirm).not.toHaveBeenCalled();
            expect(auth.signOut).not.toHaveBeenCalled();
        });

        it('turns into the account menu when a sign-in lands, and focus left on nothing goes to its trigger', async () => {
            action().focus();
            auth.isSignedIn.set(true);
            auth.user.set({ id: 7, email: 'player@example.com' });
            TestBed.tick();
            expect(action()).toBeNull();
            expect(text(status())).toBe(english('authSignIn.signedInAs', { email: 'player@example.com' }));
            expect(text(menuTrigger()!)).toBe(english('authSignIn.menu.account'));
            await vi.waitFor(() => expect(document.activeElement).toBe(menuTrigger()));
        });

        it('leaves focus alone while another dialog is on top of Settings', async () => {
            dialogs.drivesInput.mockReturnValue(false);
            action().focus();
            auth.isSignedIn.set(true);
            auth.user.set({ id: 7, email: 'player@example.com' });
            TestBed.tick();
            await fixture.whenStable();
            expect(document.activeElement).not.toBe(menuTrigger());
        });
    });

    describe('signed in', () => {
        beforeEach(() => render({ signedIn: true, user: { id: 7, email: 'player@example.com' } }));

        it("shows the sign-in dialog's account line (the email) and the account menu in place of the button", () => {
            expect(status().dataset['state']).toBe('signed-in');
            expect(text(status())).toBe(english('authSignIn.signedInAs', { email: 'player@example.com' }));
            expect(action()).toBeNull();
            expect(menuTrigger()!.tagName).toBe('BUTTON');
            expect(text(menuTrigger()!)).toBe(english('authSignIn.menu.account'));
        });

        it('Switch account asks nothing: it ends the session through the service and forgets the pseudonym', () => {
            menu().switchAccount.emit();
            expect(auth.switchAccount).toHaveBeenCalledOnce();
            expect(alias.reset).toHaveBeenCalledOnce();
            expect(dialogs.confirm).not.toHaveBeenCalled();
            expect(auth.signOut).not.toHaveBeenCalled();
        });

        it('asks first, on the safe answer, then signs out, forgets the pseudonym and hands focus to Sign in', async () => {
            menuTrigger()!.focus();
            menu().signOut.emit();
            expect(dialogs.confirm).toHaveBeenCalledWith(expect.objectContaining({
                title: english('story.settings.account.signOutTitle'),
                body: english('story.settings.account.signOutBody'),
                confirmLabel: english('authSignIn.signOut'),
                cancelLabel: english('authSignIn.cancel'),
                defaultTo: 'cancel',
            }));
            await vi.waitFor(() => expect(auth.signOut).toHaveBeenCalledOnce());
            expect(alias.reset).toHaveBeenCalledOnce();
            TestBed.tick();
            // The menu went with the account: focus moves to the button that
            // replaced it, and the live line says what happened.
            expect(menuTrigger()).toBeNull();
            expect(text(action())).toBe(english('story.settings.account.signIn'));
            expect(text(status())).toBe(english('story.settings.account.signedOut'));
            await vi.waitFor(() => expect(document.activeElement).toBe(action()));
        });

        it('stays signed in when the player says no', async () => {
            dialogs.confirm.mockResolvedValue(false);
            menu().signOut.emit();
            await vi.waitFor(() => expect(dialogs.confirm).toHaveBeenCalledOnce());
            await Promise.resolve();
            expect(auth.signOut).not.toHaveBeenCalled();
            expect(alias.reset).not.toHaveBeenCalled();
            expect(status().dataset['state']).toBe('signed-in');
        });

        it('does nothing if the session already ended while the prompt was up', async () => {
            let answer!: (yes: boolean) => void;
            dialogs.confirm.mockReturnValue(new Promise<boolean>(resolve => (answer = resolve)));
            menu().signOut.emit();
            auth.isSignedIn.set(false);
            auth.user.set(null);
            answer(true);
            await Promise.resolve();
            await Promise.resolve();
            expect(auth.signOut).not.toHaveBeenCalled();
        });
    });

    describe('a sign-out api-time has not confirmed', () => {
        beforeEach(() => render({ signedIn: true, user: { id: 7, email: 'player@example.com' } }));

        it('says it is signing out, keeps the menu (its items disabled), and ignores a second choice meanwhile', () => {
            auth.logoutState.set('signing-out');
            TestBed.tick();
            expect(status().dataset['state']).toBe('signing-out');
            expect(text(status())).toBe(english('story.settings.account.signingOut'));
            expect(menuTrigger()).not.toBeNull();
            menu().signOut.emit();
            menu().switchAccount.emit();
            expect(dialogs.confirm).not.toHaveBeenCalled();
            expect(auth.signOut).not.toHaveBeenCalled();
            expect(auth.switchAccount).not.toHaveBeenCalled();
        });

        it('a failed one says the device is still signed in, and the menu\'s Sign out is the retry, with no second prompt', () => {
            auth.logoutState.set('failed');
            TestBed.tick();
            expect(status().dataset['state']).toBe('sign-out-failed');
            expect(status().getAttribute('role')).toBe('status');
            expect(text(status())).toBe(english('story.settings.account.signOutFailed'));
            expect(text(status())).toContain('still signed in');
            expect(menuTrigger()).not.toBeNull();
            menu().signOut.emit();
            expect(dialogs.confirm).not.toHaveBeenCalled();
            expect(auth.signOut).toHaveBeenCalledOnce();
        });
    });

    describe('a sign-out api-time has not confirmed, before the account details arrived', () => {
        beforeEach(() => render({ signedIn: true, user: null }));

        it('keeps the one button (no email for a menu), aria-disabled so it keeps focus, and ignores a second press', () => {
            const button = action();
            button.focus();
            auth.logoutState.set('signing-out');
            TestBed.tick();
            expect(status().dataset['state']).toBe('signing-out');
            // aria-disabled, never disabled: a disabled button drops focus to the page.
            expect(button.disabled).toBe(false);
            expect(button.getAttribute('aria-disabled')).toBe('true');
            expect(document.activeElement).toBe(button);
            button.click();
            expect(dialogs.confirm).not.toHaveBeenCalled();
            expect(auth.signOut).not.toHaveBeenCalled();
        });

        it('a failed one turns the button into the retry, with no second prompt', () => {
            const button = action();
            auth.logoutState.set('failed');
            TestBed.tick();
            expect(action()).toBe(button);
            expect(text(button)).toBe(english('story.settings.account.retrySignOut'));
            expect(button.hasAttribute('aria-disabled')).toBe(false);
            // Native and in the tab order, so a keyboard or pad player reaches and presses it.
            expect(button.tabIndex).toBe(0);
            button.click();
            expect(dialogs.confirm).not.toHaveBeenCalled();
            expect(auth.signOut).toHaveBeenCalledOnce();
        });
    });

    describe('signed in, account server unreachable', () => {
        beforeEach(() => render({ signedIn: true, user: null, resolving: false }));

        it('says the session stands but the account cannot be reached, and still offers Sign out', () => {
            expect(status().dataset['state']).toBe('unreachable');
            expect(text(status())).toBe(english('story.settings.account.unreachable'));
            expect(text(action())).toBe(english('authSignIn.signOut'));
        });

        it('reads "checking" while a restored session is still being validated', () => {
            auth.resolving.set(true);
            TestBed.tick();
            expect(status().dataset['state']).toBe('checking');
            expect(text(status())).toBe(english('story.settings.account.checking'));
        });

        it('moves to the account line, and the button to the account menu, once the profile answers', () => {
            auth.user.set({ id: 7, email: 'player@example.com' });
            TestBed.tick();
            expect(status().dataset['state']).toBe('signed-in');
            expect(text(status())).toContain('player@example.com');
            expect(action()).toBeNull();
            expect(menuTrigger()).not.toBeNull();
        });
    });

    describe('the player card (owner, 2026-11-28: moved here from the main menu\'s Account dialog)', () => {
        const me: PlayerAlias = { name: 'Watchful Barboach #9836', avatar: 'Barboach' };

        it('signed in: the pseudonym with its number, its portrait, and "Signed in as" the email', async () => {
            render({ signedIn: true, user: { id: 7, email: 'player@example.com' }, me });
            await vi.waitFor(() => expect(cardName()).not.toBeNull());
            expect(alias.load).toHaveBeenCalled();
            expect(text(cardName()!)).toBe('Watchful Barboach #9836');
            expect(text(status())).toBe(english('authSignIn.signedInAs', { email: 'player@example.com' }));
            // Barboach is dex 339: the portrait is the pseudonym's species, not the save's leader.
            await vi.waitFor(() => expect(portrait()?.getAttribute('src')).toBe('https://cdn.test/0339.png'));
            expect(teamRead).not.toHaveBeenCalled();
            expect(host.querySelector('[data-testid="settings-player-guest-hint"]')).toBeNull();
        });

        it('is decorative apart from its words, and adds nothing focusable ahead of the account menu', async () => {
            render({ signedIn: true, user: { id: 7, email: 'player@example.com' }, me });
            await vi.waitFor(() => expect(portrait()).not.toBeNull());
            expect(portrait()!.getAttribute('alt')).toBe('');
            expect(card().querySelector('.card-portrait')!.getAttribute('aria-hidden')).toBe('true');
            const focusable = 'button, a[href], input, select, textarea, [tabindex]';
            expect(card().querySelectorAll(focusable)).toHaveLength(0);
            // The account menu's trigger first; the Display name row's Change comes after it.
            expect(host.querySelector(focusable)).toBe(menuTrigger());
        });

        it('signed in before the pseudonym answers: no name yet, and the account line still reads', () => {
            render({ signedIn: true, user: { id: 7, email: 'player@example.com' }, me: null });
            expect(cardName()).toBeNull();
            expect(portrait()).toBeNull();
            expect(text(status())).toContain('player@example.com');
        });

        it("signed out: the save's team name and its leader's face, and that signing in gives a number", async () => {
            render({
                signedIn: false,
                team: { teamName: 'Team Tide', leaderSpecies: 'Piplup', leaderLook: { shiny: false, arrivedAs: null } },
            });
            await vi.waitFor(() => expect(text(cardName()!)).toBe('Team Tide'));
            expect(alias.load).not.toHaveBeenCalled();
            await vi.waitFor(() => expect(portrait()?.getAttribute('src')).toBe('https://cdn.test/0393.png'));
            expect(text(status())).toBe(english('story.settings.account.signedOut'));
            expect(text(host.querySelector('[data-testid="settings-player-guest-hint"]')!)).toBe(
                english('story.settings.account.guestNumber'),
            );
            expect(text(action())).toBe(english('story.settings.account.signIn'));
        });

        it('signed out on an iPhone in Safari: one line says signing in or the Home Screen keeps the save', async () => {
            render({ signedIn: false, team: null, homeScreenHint: true });
            await vi.waitFor(() => expect(teamRead).toHaveBeenCalledOnce());
            const line = host.querySelector('[data-testid="settings-keep-save-hint"]');
            expect(text(line!)).toBe(english('story.settings.account.keepSaveIos'));
            // Under the state line, plain text: not a second live region.
            expect(line!.getAttribute('role')).toBeNull();
            expect(line!.getAttribute('aria-live')).toBeNull();
            expect(text(status())).toBe(english('story.settings.account.signedOut'));
        });

        it('says nothing about the Home Screen elsewhere, or once signed in', async () => {
            render({ signedIn: false, team: null });
            await vi.waitFor(() => expect(teamRead).toHaveBeenCalledOnce());
            expect(host.querySelector('[data-testid="settings-keep-save-hint"]')).toBeNull();
            host.remove();
            TestBed.resetTestingModule();

            render({ signedIn: true, user: { id: 7, email: 'player@example.com' }, homeScreenHint: true });
            expect(host.querySelector('[data-testid="settings-keep-save-hint"]')).toBeNull();
        });

        it('signed out with no save yet (the main menu, before Play): "Guest", no portrait, Sign in', async () => {
            render({ signedIn: false, team: null });
            await vi.waitFor(() => expect(teamRead).toHaveBeenCalledOnce());
            expect(text(cardName()!)).toBe(english('story.settings.account.guest'));
            expect(portrait()).toBeNull();
            expect(text(action())).toBe(english('story.settings.account.signIn'));
        });

        it('a sign-out finished here turns the card from the pseudonym to the team', async () => {
            render({
                signedIn: true,
                user: { id: 7, email: 'player@example.com' },
                me,
                team: { teamName: 'Team Tide', leaderSpecies: null, leaderLook: {} },
            });
            await vi.waitFor(() => expect(text(cardName()!)).toBe('Watchful Barboach #9836'));
            menu().signOut.emit();
            await vi.waitFor(() => expect(auth.signOut).toHaveBeenCalledOnce());
            TestBed.tick();
            await vi.waitFor(() => expect(text(cardName()!)).toBe('Team Tide'));
            // No leader in this save: no face, rather than the pseudonym's left behind.
            expect(portrait()).toBeNull();
        });
    });

    describe('time played (#5150)', () => {
        const timePlayed = (): HTMLElement | null => host.querySelector<HTMLElement>('[data-testid="settings-time-played"]');

        it('shows hours and floored minutes on the card: 3900s is "1 h 5 min"', () => {
            render({ signedIn: true, user: { id: 1, email: 'ash@example.com' }, playedSeconds: 3900 });
            expect(text(timePlayed()!)).toBe('Time played: 1 h 5 min');
            expect(card().contains(timePlayed())).toBe(true);
        });

        it('says minutes only under an hour, floored: 2700s is "45 min", 2759s still 45', () => {
            render({ signedIn: false, playedSeconds: 2759 });
            expect(text(timePlayed()!)).toBe('Time played: 45 min');
            playtime.totalSeconds.set(2700);
            TestBed.tick();
            expect(text(timePlayed()!)).toBe('Time played: 45 min');
        });

        it('never caps the hours', () => {
            render({ signedIn: false, playedSeconds: 1234 * 3600 + 59 * 60 + 59 });
            expect(text(timePlayed()!)).toBe('Time played: 1234 h 59 min');
        });

        it("shows signed out (a guest's time counts), on the card", () => {
            render({ signedIn: false, playedSeconds: 3900 });
            expect(text(timePlayed()!)).toBe('Time played: 1 h 5 min');
            expect(card().contains(timePlayed())).toBe(true);
        });

        it('shows in the community build, under the notice, with no card', () => {
            render({ signedIn: false, online: false, playedSeconds: 2700 });
            expect(host.querySelector('[data-testid="settings-player-card"]')).toBeNull();
            expect(host.querySelector('app-online-unavailable')).not.toBeNull();
            expect(text(timePlayed()!)).toBe('Time played: 45 min');
        });

        it('updates when the total changes, and is plain text rather than a live region', () => {
            render({ signedIn: false, playedSeconds: 59 });
            expect(text(timePlayed()!)).toBe('Time played: 0 min');
            playtime.totalSeconds.set(3600);
            TestBed.tick();
            expect(text(timePlayed()!)).toBe('Time played: 1 h 0 min');
            for (let node: HTMLElement | null = timePlayed(); node && node !== host; node = node.parentElement) {
                expect(node.getAttribute('role')).toBeNull();
                expect(node.getAttribute('aria-live')).toBeNull();
            }
        });
    });

    describe('the Display name row (signed in only)', () => {
        const ME: PlayerAlias = { name: 'Brave Charizard #4821', avatar: 'Charizard' };
        const row = (): HTMLElement | null => host.querySelector<HTMLElement>('[data-testid="settings-display-name"]');
        const change = (): HTMLButtonElement => host.querySelector<HTMLButtonElement>('[data-testid="settings-display-name-change"]')!;

        it('shows the name other players see, with a Change button named for what it changes', async () => {
            render({ signedIn: true, user: { id: 7, email: 'player@example.com' }, me: ME });
            await vi.waitFor(() => expect(row()).not.toBeNull());
            expect(text(row()!)).toContain(english('story.settings.account.name.row'));
            expect(text(host.querySelector('[data-testid="settings-display-name-value"]')!)).toBe(ME.name);
            expect(text(change())).toBe(english('story.settings.account.name.change'));
            // Label in name (WCAG 2.5.3): the accessible name starts with the visible word.
            expect(change().getAttribute('aria-label')).toBe(english('story.settings.account.name.changeLabel'));
            expect(change().getAttribute('aria-label')!.startsWith(text(change()))).toBe(true);
            expect(change().classList).toContain('lib-game-btn');
            // The account menu's trigger stays the first focusable element in the section.
            expect(host.querySelector('button')).toBe(menuTrigger());
        });

        it('opens the display name form over Settings, starting from the name now', async () => {
            render({ signedIn: true, user: { id: 7, email: 'player@example.com' }, me: ME });
            await vi.waitFor(() => expect(row()).not.toBeNull());
            change().click();
            expect(dialogs.open).toHaveBeenCalledWith(DisplayNameDialogComponent, { data: { current: ME.name } });
        });

        it('says so in the form when the stored name is one other players are not shown', async () => {
            render({ signedIn: true, user: { id: 7, email: 'player@example.com' }, me: ME });
            alias.unfitName.mockReturnValue('Example');
            await vi.waitFor(() => expect(row()).not.toBeNull());
            change().click();
            expect(dialogs.open).toHaveBeenCalledWith(DisplayNameDialogComponent, { data: { current: ME.name, unfit: 'Example' } });
        });

        it("follows the card: a stored name moves the row and the card's headline together", async () => {
            render({ signedIn: true, user: { id: 7, email: 'player@example.com' }, me: ME });
            await vi.waitFor(() => expect(row()).not.toBeNull());
            // As the real service: a load answers the card it holds (the stub's
            // first answer would otherwise be set again).
            alias.load.mockImplementation(async () => alias.alias());
            alias.alias.set({ name: 'Blaze', avatar: 'Charizard' });
            TestBed.tick();
            expect(text(host.querySelector('[data-testid="settings-display-name-value"]')!)).toBe('Blaze');
            expect(text(cardName()!)).toBe('Blaze');
        });

        it('is not drawn signed out, before the card is fetched, or while a sign-out is pending', async () => {
            render({ signedIn: false });
            await Promise.resolve();
            expect(row()).toBeNull();
            host.remove();
            TestBed.resetTestingModule();

            render({ signedIn: true, user: { id: 7, email: 'player@example.com' }, me: null });
            await Promise.resolve();
            expect(row()).toBeNull();
            alias.alias.set(ME);
            TestBed.tick();
            expect(row()).not.toBeNull();
            auth.logoutState.set('signing-out');
            TestBed.tick();
            expect(row()).toBeNull();
        });
    });
});
