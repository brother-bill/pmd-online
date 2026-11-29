import { readFileSync } from 'node:fs';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import type { TestRequest } from '@angular/common/http/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AUTH_BROWSER_REDIRECT, authInterceptor } from '@singularity/ngx-auth';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PlayerAliasService } from '../../../../../core/services/alias/player-alias.service';
import { LAST_USER_HINT_KEY, LEGACY_TOKEN_STORAGE_KEY } from '../../../../../core/services/auth/pmd-auth.service';
import { providePmdAuth } from '../../../../../core/services/auth/pmd-auth.providers';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { AccountSettingsSectionComponent } from './account-settings-section.component';

/**
 * Settings → Account over the REAL cookie session (owner, 2026-11-10,
 * LIB-05), where `account-settings-section.component.spec.ts` drives a
 * stand-in. The section reads the same public signals it always did; what
 * this pins is that the cookie session still feeds them the way a keyboard
 * or screen-reader player meets them: one native button that keeps focus
 * while its words follow the state, described by a polite live region whose
 * line changes as the session does.
 */

const en = JSON.parse(readFileSync('public/i18n/en.json', 'utf8')) as Record<string, unknown>;

function english(key: string, params: Record<string, string> = {}): string {
    const value = key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], en);
    if (typeof value !== 'string') throw new Error(`no English row for ${key}`);
    return value.replace(/\{\{(\w+)\}\}/g, (_, name: string) => params[name] ?? '');
}

const CURRENT_USER = { id: 7, email: 'owner@example.com', name: 'Owner', created_at: '2026-01-01' };

describe('Settings → Account section over the cookie session', () => {
    let host: HTMLElement;
    let http: HttpTestingController;
    let dialogs: { open: ReturnType<typeof vi.fn>; confirm: ReturnType<typeof vi.fn> };

    const status = (): HTMLElement => host.querySelector<HTMLElement>('#account-section-state')!;
    const action = (): HTMLButtonElement => host.querySelector<HTMLButtonElement>('[data-testid="settings-account-action"]')!;
    const text = (node: Element): string => node.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    const take = (url: string): Promise<TestRequest> => vi.waitFor(() => http.expectOne(url));
    const refused = (req: TestRequest) => req.flush({}, { status: 401, statusText: 'Unauthorized' });

    function render(): void {
        dialogs = { open: vi.fn(), confirm: vi.fn(async () => true) };
        TestBed.configureTestingModule({
            providers: [
                provideRouter([]),
                provideHttpClient(withInterceptors([authInterceptor])),
                provideHttpClientTesting(),
                providePmdAuth(),
                { provide: AUTH_BROWSER_REDIRECT, useValue: vi.fn() },
                { provide: DialogService, useValue: dialogs },
                { provide: PlayerAliasService, useValue: { alias: signal(null), load: vi.fn(async () => null), reset: vi.fn() } },
                { provide: TranslationService, useValue: { instant: english } },
            ],
        });
        http = TestBed.inject(HttpTestingController);
        const fixture = TestBed.createComponent(AccountSettingsSectionComponent);
        fixture.autoDetectChanges();
        host = fixture.nativeElement as HTMLElement;
        document.body.appendChild(host);
    }

    beforeEach(() => localStorage.clear());
    afterEach(() => {
        http.verify({ ignoreCancelled: true });
        host?.remove();
        TestBed.resetTestingModule();
        localStorage.clear();
    });

    it('one native button, described by a polite live region, keeps focus through a sign-out', async () => {
        localStorage.setItem(LAST_USER_HINT_KEY, JSON.stringify({ id: 7 }));
        render();
        // Native, so Enter and Space press it without any key handling here.
        expect(action().tagName).toBe('BUTTON');
        expect(action().type).toBe('button');
        expect(action().getAttribute('aria-describedby')).toBe('account-section-state');
        expect(status().getAttribute('role')).toBe('status');
        expect(status().getAttribute('aria-live')).toBe('polite');

        // A returning player, before the server answers: signed in, checking.
        await vi.waitFor(() => expect(text(status())).toBe(english('story.settings.account.checking')));
        expect(text(action())).toBe(english('authSignIn.signOut'));

        (await take('/api/auth/current-user')).flush(CURRENT_USER);
        await vi.waitFor(() => expect(text(status())).toBe(english('authSignIn.signedInAs', { email: 'owner@example.com' })));

        action().focus();
        action().click();
        // Signed in until api-time has cleared the cookies.
        await vi.waitFor(() => expect(text(status())).toBe(english('story.settings.account.signingOut')));
        expect(dialogs.confirm).toHaveBeenCalledOnce();
        (await take('/api/auth/logout')).flush(null);
        await vi.waitFor(() => expect(text(status())).toBe(english('story.settings.account.signedOut')));
        expect(text(action())).toBe(english('story.settings.account.signIn'));
        expect(document.activeElement, 'focus stays on the one button').toBe(action());
    });

    it('a sign-out api-time never heard: still signed in, said out loud, and Try again finishes it', async () => {
        localStorage.setItem(LAST_USER_HINT_KEY, JSON.stringify({ id: 7 }));
        render();
        (await take('/api/auth/current-user')).flush(CURRENT_USER);
        await vi.waitFor(() => expect(text(status())).toBe(english('authSignIn.signedInAs', { email: 'owner@example.com' })));

        action().focus();
        action().click();
        (await take('/api/auth/logout')).error(new ProgressEvent('error'));
        await vi.waitFor(() => expect(text(status())).toBe(english('story.settings.account.signOutFailed')));
        expect(status().getAttribute('role')).toBe('status');
        expect(text(action())).toBe(english('story.settings.account.retrySignOut'));
        expect(document.activeElement, 'focus stays on the one button').toBe(action());
        // The session is still the cookies' and the hint is still there: a reload signs back in.
        expect(localStorage.getItem(LAST_USER_HINT_KEY)).toBe('{"id":7}');

        action().click();
        expect(dialogs.confirm, 'the retry does not ask again').toHaveBeenCalledOnce();
        (await take('/api/auth/logout')).flush(null);
        await vi.waitFor(() => expect(text(status())).toBe(english('story.settings.account.signedOut')));
        expect(localStorage.getItem(LAST_USER_HINT_KEY)).toBeNull();
    });

    it('offline at boot: still signed in, the account unreachable, Sign out still offered', async () => {
        localStorage.setItem(LAST_USER_HINT_KEY, JSON.stringify({ id: 7 }));
        render();
        (await take('/api/auth/current-user')).error(new ProgressEvent('error'));
        await vi.waitFor(() => expect(text(status())).toBe(english('story.settings.account.unreachable')));
        expect(text(action())).toBe(english('authSignIn.signOut'));
    });

    it('the first load of the cookie build: signed out, offering Sign in', async () => {
        localStorage.setItem(LEGACY_TOKEN_STORAGE_KEY, JSON.stringify({ accessToken: 'a.b.c', refreshToken: 'r' }));
        render();
        await vi.waitFor(() => expect(text(status())).toBe(english('story.settings.account.signedOut')));
        expect(text(action())).toBe(english('story.settings.account.signIn'));
        (await take('/api/auth/logout')).flush(null);
        // No hint, so the one 401 is the answer: no refresh behind it.
        refused(await take('/api/auth/current-user'));
        http.expectNone('/api/auth/refresh');
        await vi.waitFor(() => expect(text(status())).toBe(english('story.settings.account.signedOut')));
        action().click();
        expect(dialogs.open).toHaveBeenCalledOnce();
    });
});
