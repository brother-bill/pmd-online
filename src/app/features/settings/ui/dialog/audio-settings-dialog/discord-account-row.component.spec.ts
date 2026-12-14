import { readFileSync } from 'node:fs';
import { signal } from '@angular/core';
import type { AuthIdentity } from '@singularity/auth-contract';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PmdAuthService } from '../../../../../core/services/auth/pmd-auth.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { DiscordAccountRowComponent } from './discord-account-row.component';

const en = JSON.parse(readFileSync('public/i18n/en.json', 'utf8')) as Record<string, unknown>;

/** An en.json string by dotted key: what the real pack renders. */
function english(key: string): string {
    const value = key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], en);
    if (typeof value !== 'string') throw new Error(`no English row for ${key}`);
    return value;
}

const identity = (provider: AuthIdentity['provider']): AuthIdentity =>
    ({ provider, email: `${provider}@example.com`, emailVerified: true, displayName: `${provider} name`, linkedAt: '2026-12-01T00:00:00.000Z' }) as AuthIdentity;
const google = identity('google');
const discord = identity('discord');

describe('Settings → Sign-in methods → Discord row', () => {
    let auth: {
        accountVersion: number;
        isSignedIn: ReturnType<typeof signal<boolean>>;
        identities: ReturnType<typeof signal<readonly AuthIdentity[] | null>>;
        discordAvailable: ReturnType<typeof signal<boolean>>;
        linkDiscord: ReturnType<typeof vi.fn>;
        unlinkProvider: ReturnType<typeof vi.fn>;
    };
    let dialogs: { confirm: ReturnType<typeof vi.fn> };
    let host: HTMLElement;
    let tick: () => Promise<void>;

    const row = (): HTMLElement | null => host.querySelector('[data-testid="settings-discord-account"]');
    const status = (): string => host.querySelector('[data-testid="settings-discord-account-status"]')?.textContent?.trim() ?? '';
    const action = (): HTMLButtonElement => host.querySelector<HTMLButtonElement>('[data-testid="settings-discord-account-action"]')!;
    const notice = (): HTMLElement => host.querySelector<HTMLElement>('[data-testid="settings-discord-account-notice"]')!;

    function render(state: { identities?: readonly AuthIdentity[] | null; available?: boolean; signedIn?: boolean } = {}): void {
        auth = {
            accountVersion: 1,
            isSignedIn: signal(state.signedIn ?? true),
            identities: signal(state.identities === undefined ? [google] : state.identities),
            discordAvailable: signal(state.available ?? true),
            linkDiscord: vi.fn(async () => 'navigating'),
            unlinkProvider: vi.fn(async () => {
                auth.identities.set([google]);
                return 'unlinked';
            }),
        };
        dialogs = { confirm: vi.fn(async () => true) };
        TestBed.configureTestingModule({
            providers: [
                { provide: PmdAuthService, useValue: auth },
                { provide: DialogService, useValue: dialogs },
                { provide: TranslationService, useValue: { instant: english } },
            ],
        });
        const fixture = TestBed.createComponent(DiscordAccountRowComponent);
        fixture.autoDetectChanges();
        host = fixture.nativeElement as HTMLElement;
        document.body.appendChild(host);
        tick = async () => {
            await fixture.whenStable();
            await Promise.resolve();
            await fixture.whenStable();
        };
    }

    afterEach(() => {
        host?.remove();
        TestBed.resetTestingModule();
    });

    it('says what linking is for, in the words the ticket asked for', () => {
        expect(english('accountMethods.discord.hint')).toBe('Link Discord to show your server roles (SOS Rescuer, Helper, Playtester) as badges on your player card.');
        expect(english('accountMethods.discord.linked')).toBe('Discord: linked');
        expect(english('accountMethods.discord.confirmBody')).toBe('Unlinking removes your Discord badges.');
        expect(english('accountMethods.discord.lastIdentity')).toBe("You can't unlink your only way to sign in.");
        expect(english('authSignIn.discordIdentityInUse')).toBe('That Discord account is already linked to another player.');
        expect(english('authSignIn.discordEmailUnverified')).toBe('Your Discord account has no verified email. Sign in with Google or Twitch, then link Discord in Settings.');
    });

    it('is drawn only signed in, with the methods known, and Discord offered or already linked', async () => {
        render({ available: false });
        expect(row()).toBeNull();
        auth.discordAvailable.set(true);
        await tick();
        expect(row()).not.toBeNull();
        auth.identities.set(null);
        await tick();
        expect(row()).toBeNull();
        // A server with Discord switched off still lets a linked player unlink it.
        auth.discordAvailable.set(false);
        auth.identities.set([google, discord]);
        await tick();
        expect(row()).not.toBeNull();
        auth.isSignedIn.set(false);
        await tick();
        expect(row()).toBeNull();
    });

    describe('not linked', () => {
        it('offers Link Discord, a game button described by the status and the explanation', () => {
            render();
            expect(status()).toBe(english('accountMethods.discord.notLinked'));
            expect(action().textContent?.trim()).toBe('Link Discord');
            expect(action().type).toBe('button');
            expect(action().classList).toContain('lib-game-btn');
            expect(action().getAttribute('aria-label')).toBeNull();
            const describedBy = action().getAttribute('aria-describedby')!.split(' ').map(id => host.querySelector(`#${id}`)?.textContent?.trim());
            expect(describedBy).toEqual([english('accountMethods.discord.notLinked'), english('accountMethods.discord.hint')]);
        });

        it('leaves for Discord, and stays busy while the page goes', async () => {
            render();
            action().click();
            await tick();
            expect(auth.linkDiscord).toHaveBeenCalledOnce();
            expect(action().getAttribute('aria-disabled')).toBe('true');
            action().click();
            expect(auth.linkDiscord).toHaveBeenCalledOnce();
            expect(notice().textContent?.trim()).toBe('');
        });

        it.each([
            ['identity_in_use', 'authSignIn.discordIdentityInUse'],
            ['not_configured', 'accountMethods.discord.notConfigured'],
            ['offline', 'accountMethods.unavailable'],
            ['unavailable', 'accountMethods.unavailable'],
            ['signed-out', 'accountMethods.signedOut'],
        ])('says why a start that stayed on the page did: %s', async (outcome, key) => {
            render();
            auth.linkDiscord.mockResolvedValue(outcome);
            action().click();
            await tick();
            expect(notice().textContent?.trim()).toBe(english(key));
            expect(action().getAttribute('aria-disabled')).toBeNull();
        });
    });

    describe('linked', () => {
        it('says so, with Unlink named for Discord', () => {
            render({ identities: [google, discord] });
            expect(status()).toBe('Discord: linked');
            expect(action().textContent?.trim()).toBe('Unlink');
            // The visible word is in the accessible name (WCAG 2.5.3).
            expect(action().getAttribute('aria-label')).toBe('Unlink Discord');
        });

        it('asks first, Cancel the default, and announces the unlink in the live region', async () => {
            render({ identities: [google, discord] });
            expect(notice().getAttribute('role')).toBe('status');
            expect(notice().getAttribute('aria-live')).toBe('polite');
            action().click();
            await tick();
            expect(dialogs.confirm).toHaveBeenCalledExactlyOnceWith({
                title: english('accountMethods.discord.confirmTitle'),
                body: 'Unlinking removes your Discord badges.',
                confirmLabel: english('accountMethods.discord.unlink'),
                cancelLabel: english('authSignIn.cancel'),
                defaultTo: 'cancel',
            });
            expect(auth.unlinkProvider).toHaveBeenCalledExactlyOnceWith('discord');
            expect(notice().textContent?.trim()).toBe(english('accountMethods.discord.unlinked'));
            // The same button, now Link Discord: focus never had to move.
            expect(action().textContent?.trim()).toBe('Link Discord');
        });

        it('does nothing when the confirm is canceled', async () => {
            render({ identities: [google, discord] });
            dialogs.confirm.mockResolvedValue(false);
            action().click();
            await tick();
            expect(auth.unlinkProvider).not.toHaveBeenCalled();
            expect(notice().textContent?.trim()).toBe('');
        });

        it('will not unlink the only way to sign in: says so without asking', async () => {
            render({ identities: [discord] });
            action().click();
            await tick();
            expect(dialogs.confirm).not.toHaveBeenCalled();
            expect(auth.unlinkProvider).not.toHaveBeenCalled();
            expect(notice().textContent?.trim()).toBe("You can't unlink your only way to sign in.");
        });

        it.each([
            ['last_identity', 'accountMethods.discord.lastIdentity'],
            ['unavailable', 'accountMethods.unavailable'],
        ])('says what api-time answered: %s', async (result, key) => {
            render({ identities: [google, discord] });
            auth.unlinkProvider.mockResolvedValue(result);
            action().click();
            await tick();
            expect(notice().textContent?.trim()).toBe(english(key));
            expect(action().getAttribute('aria-disabled')).toBeNull();
        });

        it('says nothing for an account that changed while it was asking', async () => {
            render({ identities: [google, discord] });
            dialogs.confirm.mockImplementation(async () => {
                auth.accountVersion = 2;
                return true;
            });
            action().click();
            await tick();
            expect(auth.unlinkProvider).not.toHaveBeenCalled();
            expect(notice().textContent?.trim()).toBe('');
        });
    });
});
