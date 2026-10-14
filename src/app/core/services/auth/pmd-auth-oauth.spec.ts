import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { AuthService } from '@singularity/ngx-auth';
import { ApiAvailabilityService } from '@singularity/ngx-ui';
import { PmdAuthService } from './pmd-auth.service';

const pending = {
    provider: 'twitch', displayName: 'Private name', emailHint: 'b•••@gmail.com',
    existingProviders: ['google'], expiresAt: '2099-01-01T00:00:00Z',
};

describe('PMD OAuth adapter', () => {
    let auth: PmdAuthService;
    let http: HttpTestingController;
    beforeEach(() => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
                { provide: ApiAvailabilityService, useValue: { state: signal('available') } }],
        });
        auth = TestBed.inject(PmdAuthService);
        http = TestBed.inject(HttpTestingController);
    });
    afterEach(() => {
        http.verify();
        vi.restoreAllMocks();
    });

    it('hides Twitch until the server explicitly enables it', async () => {
        expect(auth.twitchAvailable()).toBe(false);
        const loaded = auth.loadAuthProviders();
        http.expectOne(request => request.url.endsWith('/auth/providers')).flush({ google: true, twitch: true });
        await loaded;
        expect(auth.twitchAvailable()).toBe(true);
        const start = vi.spyOn(AuthService.prototype, 'signInWithTwitch').mockImplementation(() => undefined);
        auth.signInWithTwitch();
        expect(start).toHaveBeenCalledOnce();
        expect(auth.isSignedIn()).toBe(false);
        expect(localStorage.getItem('pmd-auth-tokens')).toBeNull();
    });

    it('keeps Twitch hidden on outage and does not start the flow', async () => {
        const loaded = auth.loadAuthProviders();
        http.expectOne(request => request.url.endsWith('/auth/providers')).flush({}, { status: 503, statusText: 'Unavailable' });
        await loaded;
        const start = vi.spyOn(AuthService.prototype, 'signInWithTwitch');
        auth.signInWithTwitch();
        expect(start).not.toHaveBeenCalled();
    });

    it('uses the pending flow cookie and only continues with an existing provider', async () => {
        const loaded = auth.handleAuthFlowResult('link_required');
        const request = http.expectOne(request => request.url.endsWith('/auth/link/pending'));
        expect(request.request.withCredentials).toBe(true);
        request.flush(pending);
        await loaded;
        expect(auth.pendingLink()?.emailHint).toBe('b•••@gmail.com');
        const google = vi.spyOn(AuthService.prototype, 'signInWithGoogle').mockImplementation(() => undefined);
        const twitch = vi.spyOn(AuthService.prototype, 'signInWithTwitch').mockImplementation(() => undefined);
        auth.continuePendingLink('twitch');
        expect(twitch).not.toHaveBeenCalled();
        auth.continuePendingLink('google');
        expect(google).toHaveBeenCalledOnce();
        const cancelled = auth.cancelPendingLink();
        const cancel = http.expectOne(request => request.url.endsWith('/auth/link/pending'));
        expect(cancel.request.method).toBe('DELETE');
        cancel.flush(null);
        expect(await cancelled).toBe(true);
        expect(auth.pendingLink()).toBeNull();
    });

    it('reports an expired link instead of offering a provider', async () => {
        const loaded = auth.handleAuthFlowResult('link_required');
        http.expectOne(request => request.url.endsWith('/auth/link/pending')).flush({}, { status: 404, statusText: 'Not Found' });
        await loaded;
        expect(auth.flowResult()).toBe('link_mismatch');
        expect(auth.pendingLink()).toBeNull();
    });

    it.each(['signed_in', 'linked', 'denied', 'email_unverified', 'link_mismatch',
        'identity_in_use', 'not_configured', 'provider_unavailable'] as const)(
        'reports %s without treating the URL as a bearer session', async result => {
            await auth.handleAuthFlowResult(result);
            expect(auth.flowResult()).toBe(result);
            expect(auth.isSignedIn()).toBe(false);
            expect(localStorage.getItem('pmd-auth-tokens')).toBeNull();
        },
    );
});
