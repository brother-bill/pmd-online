import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Dialog } from '@angular/cdk/dialog';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { SignInDialogComponent } from './sign-in-dialog.component';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { PlayerAliasService } from '../../../../core/services/alias/player-alias.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { PortraitLoaderService } from '../../../lib/portraits/portrait-loader.service';

function setup(data?: { fromTwitch?: boolean; fromDiscord?: boolean }) {
    TestBed.resetTestingModule();
    const auth = {
        signInAvailable: true, isSignedIn: signal(false), user: signal(null),
        twitchAvailable: signal(false), discordAvailable: signal(false), flowResult: signal<string | null>(null),
        pendingLink: signal<{ emailHint: string; existingProviders: ('google' | 'twitch' | 'discord')[] } | null>(null),
        flowBusy: signal(false), loadAuthProviders: vi.fn(async () => undefined),
        renderSignInButton: vi.fn(async (host: HTMLElement) => {
            host.innerHTML = '<button>Sign in with Google</button>';
            return true;
        }),
        signInWithTwitch: vi.fn(), signInWithDiscord: vi.fn(), continuePendingLink: vi.fn(),
        cancelPendingLink: vi.fn(async () => true),
    };
    TestBed.configureTestingModule({
        imports: [SignInDialogComponent, TranslateModule.forRoot()],
        providers: [
            { provide: PmdAuthService, useValue: auth },
            { provide: PlayerAliasService, useValue: { alias: signal(null) } },
            { provide: SyncService, useValue: {} },
            { provide: PortraitLoaderService, useValue: {} },
        ],
    });
    TestBed.inject(TranslateService).setTranslation('en', {
        authSignIn: { label: 'Account and cloud saves', twitch: 'Sign in with Twitch',
            continue: 'Continue with {{provider}}', cancel: 'Cancel', close: 'Close',
            linked: 'Accounts linked.', linkRequired: 'Account {{email}} exists. Use {{provider}}.',
            notConfigured: 'This sign-in provider is not configured yet.',
            twitchNotConfigured: 'Twitch sign-in is not available right now.',
            discord: 'Sign in with Discord', emailUnverified: 'Verify your email, then try again.',
            identityInUse: 'This sign-in identity already belongs to another account.',
            discordLinked: 'Discord linked.',
            discordEmailUnverified: 'Your Discord account has no verified email. Sign in with Google or Twitch, then link Discord in Settings.',
            discordIdentityInUse: 'That Discord account is already linked to another player.',
            discordNotConfigured: 'Discord sign-in is not available right now.' },
    });
    TestBed.inject(TranslateService).use('en');
    const trigger = document.createElement('button');
    document.body.appendChild(trigger);
    trigger.focus();
    const ref = TestBed.inject(Dialog).open(SignInDialogComponent, { autoFocus: 'first-tabbable', restoreFocus: true, data });
    return { auth, ref, trigger, flush: async () => {
        TestBed.tick();
        await Promise.resolve();
        TestBed.tick();
    } };
}

describe('Twitch sign-in dialog', () => {
    afterEach(() => {
        TestBed.inject(Dialog).closeAll();
        document.querySelectorAll('body > button').forEach(button => button.remove());
    });

    it('keeps Google first and only offers Twitch after availability is known', async () => {
        const { auth, flush } = setup();
        await flush();
        expect(document.querySelector('.twitch-button')).toBeNull();
        auth.twitchAvailable.set(true);
        await flush();
        const buttons = [...document.querySelectorAll('cdk-dialog-container button')];
        expect(buttons[0].textContent).toContain('Sign in with Google');
        expect(buttons[1].textContent).toContain('Sign in with Twitch');
        (buttons[1] as HTMLButtonElement).click();
        expect(auth.signInWithTwitch).toHaveBeenCalledOnce();
        expect(document.querySelector('.twitch-button img')?.getAttribute('alt')).toBe('');
    });

    it('announces the masked account, requires explicit continuation, and cancels', async () => {
        const { auth, ref, flush } = setup();
        auth.flowResult.set('link_required');
        auth.pendingLink.set({ emailHint: 'b•••@gmail.com', existingProviders: ['google'] });
        await flush();
        const status = document.querySelector('[aria-live="polite"]');
        expect(status?.textContent).toContain('b•••@gmail.com');
        expect(status?.textContent).toContain('Google');
        expect(auth.continuePendingLink).not.toHaveBeenCalled();
        const buttons = [...document.querySelectorAll('cdk-dialog-container button')] as HTMLButtonElement[];
        buttons.find(button => button.textContent?.includes('Continue with Google'))!.click();
        expect(auth.continuePendingLink).toHaveBeenCalledExactlyOnceWith('google');
        buttons.find(button => button.textContent?.includes('Cancel'))!.click();
        await flush();
        expect(auth.cancelPendingLink).toHaveBeenCalledOnce();
        expect(ref.componentInstance).toBeNull();
    });

    it('names Twitch in a not_configured notice only when the flow came back from Twitch', async () => {
        const fromTwitch = setup({ fromTwitch: true });
        fromTwitch.auth.flowResult.set('not_configured');
        await fromTwitch.flush();
        expect(document.querySelector('[aria-live="polite"]')?.textContent?.trim()).toBe('Twitch sign-in is not available right now.');
        TestBed.inject(Dialog).closeAll();

        // Google's redirect returns not_configured too, and so does any other door.
        const other = setup();
        other.auth.flowResult.set('not_configured');
        await other.flush();
        expect(document.querySelector('[aria-live="polite"]')?.textContent?.trim()).toBe('This sign-in provider is not configured yet.');
    });

    it('moves focus into the named modal and restores it when Escape dismisses it', async () => {
        const { trigger, flush } = setup();
        await flush();
        await vi.waitFor(() => expect(document.querySelector('cdk-dialog-container')?.contains(document.activeElement)).toBe(true));
        expect(document.querySelector('cdk-dialog-container')?.getAttribute('aria-label')).toBe('Account and cloud saves');
        const event = new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true });
        document.activeElement?.dispatchEvent(event);
        await vi.waitFor(() => expect(document.querySelector('cdk-dialog-container')).toBeNull());
        expect(document.activeElement).toBe(trigger);
    });
});

describe('Discord sign-in dialog', () => {
    afterEach(() => {
        TestBed.inject(Dialog).closeAll();
        document.querySelectorAll('body > button').forEach(button => button.remove());
    });

    const notice = (): string | undefined => document.querySelector('[aria-live="polite"]')?.textContent?.trim();

    it('offers Discord only once GET /auth/providers says so, as a game button after Google and Twitch', async () => {
        const { auth, flush } = setup();
        auth.twitchAvailable.set(true);
        await flush();
        expect(document.querySelector('[data-testid="sign-in-discord"]')).toBeNull();
        auth.discordAvailable.set(true);
        await flush();
        // The frame's own (icon) close button carries no text.
        const buttons = [...document.querySelectorAll<HTMLButtonElement>('cdk-dialog-container button')].filter(button => button.textContent?.trim());
        expect(buttons.map(button => button.textContent?.trim())).toEqual(['Sign in with Google', 'Sign in with Twitch', 'Sign in with Discord']);
        const discord = buttons[2];
        expect(discord.type).toBe('button');
        expect(discord.hasAttribute('libgamebtn')).toBe(true);
        discord.click();
        expect(auth.signInWithDiscord).toHaveBeenCalledOnce();
    });

    it('is a way in on its own: a server offering only Discord is not "unconfigured"', async () => {
        const { auth, flush } = setup();
        auth.signInAvailable = false;
        auth.discordAvailable.set(true);
        await flush();
        expect(document.querySelector('[data-testid="sign-in-discord"]')).not.toBeNull();
    });

    it('tells a Discord account with no verified email to sign in another way and link Discord in Settings', async () => {
        const fromDiscord = setup({ fromDiscord: true });
        fromDiscord.auth.flowResult.set('email_unverified');
        await fromDiscord.flush();
        expect(notice()).toBe('Your Discord account has no verified email. Sign in with Google or Twitch, then link Discord in Settings.');
        TestBed.inject(Dialog).closeAll();

        // Google's own email_unverified keeps its own words.
        const other = setup();
        other.auth.flowResult.set('email_unverified');
        await other.flush();
        expect(notice()).toBe('Verify your email, then try again.');
    });

    it.each([
        ['linked', 'Discord linked.'],
        ['identity_in_use', 'That Discord account is already linked to another player.'],
        ['not_configured', 'Discord sign-in is not available right now.'],
        ['denied', 'Sign-in was canceled'],
    ])('says how a Discord flow ended: %s', async (result, words) => {
        const { auth, flush } = setup({ fromDiscord: true });
        auth.flowResult.set(result);
        TestBed.inject(TranslateService).setTranslation('en', { authSignIn: { denied: 'Sign-in was canceled' } }, true);
        await flush();
        expect(notice()).toBe(words);
    });

    it('names Discord on a pending link that needs a Discord sign-in', async () => {
        const { auth, flush } = setup();
        auth.flowResult.set('link_required');
        auth.pendingLink.set({ emailHint: 'b•••@gmail.com', existingProviders: ['discord'] });
        await flush();
        expect(notice()).toContain('Discord');
        const continueDiscord = [...document.querySelectorAll<HTMLButtonElement>('cdk-dialog-container button')]
            .find(button => button.textContent?.includes('Continue with Discord'));
        continueDiscord!.click();
        expect(auth.continuePendingLink).toHaveBeenCalledExactlyOnceWith('discord');
    });
});
