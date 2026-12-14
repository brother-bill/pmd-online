vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { TestBed } from '@angular/core/testing';
import { DefaultUrlSerializer, NavigationEnd, Router } from '@angular/router';
import { Subject } from 'rxjs';
import { AuthFlowHostService } from './auth-flow-host.service';
import { PmdAuthService } from './pmd-auth.service';
import { DialogService } from '../dialog/dialog.service';
import { CrashReportService } from '../crash-report/crash-report.service';

it('consumes callback results once, preserving the route, query and fragment', async () => {
    TestBed.resetTestingModule();
    const serializer = new DefaultUrlSerializer();
    const events = new Subject<NavigationEnd>();
    const navigateByUrl = vi.fn();
    const handled = vi.fn(async () => undefined);
    const open = vi.fn();
    const errors: unknown[] = [];
    TestBed.configureTestingModule({ providers: [
        { provide: Router, useValue: { events, parseUrl: serializer.parse.bind(serializer), navigateByUrl } },
        { provide: PmdAuthService, useValue: { handleAuthFlowResult: handled } },
        { provide: DialogService, useValue: { open } },
        { provide: CrashReportService, useValue: { reportRejection: () => (error: unknown) => errors.push(error) } },
    ] });
    const host = TestBed.inject(AuthFlowHostService);
    host.installHost();
    host.installHost();
    events.next(new NavigationEnd(1, '/wiki?auth=linked&keep=yes#part', '/wiki?auth=linked&keep=yes#part'));
    await vi.waitFor(() => expect(open, String(errors[0] ?? "")).toHaveBeenCalledOnce(), { timeout: 10000 });
    expect(handled).toHaveBeenCalledExactlyOnceWith('linked');
    const tree = navigateByUrl.mock.calls[0][0];
    expect(tree.queryParams).toEqual({ keep: 'yes' });
    expect(tree.fragment).toBe('part');
    expect(navigateByUrl.mock.calls[0][1]).toEqual({ replaceUrl: true });
    expect(open.mock.calls[0][1]).toEqual({ autoFocus: 'first-tabbable', restoreFocus: true, data: {} });
});

it('joins duplicate navigation and reconciles after dialog dismissal once the cookie session is confirmed', async () => {
    const { SyncService } = await import('../sync/sync.service');
    TestBed.resetTestingModule();
    const serializer = new DefaultUrlSerializer();
    const events = new Subject<NavigationEnd>();
    const navigateByUrl = vi.fn();
    let finish!: () => void;
    let outcome: string | null = null;
    const handled = vi.fn(async () => { await new Promise<void>(r => { finish = r; }); outcome = 'signed_in'; });
    const open = vi.fn();
    const resolveOnLogin = vi.fn().mockResolvedValue({ action: 'in-sync' });
    const auth = { handleAuthFlowResult: handled, flowResult: () => outcome, isSignedIn: () => true, onSignedIn: undefined };
    TestBed.configureTestingModule({ providers: [
        { provide: Router, useValue: { events, parseUrl: serializer.parse.bind(serializer), navigateByUrl } },
        { provide: PmdAuthService, useValue: auth },
        { provide: DialogService, useValue: { open } },
        { provide: SyncService, useValue: { resolveOnLogin } },
        { provide: CrashReportService, useValue: { reportRejection: () => vi.fn() } },
    ] });
    const host = TestBed.inject(AuthFlowHostService); host.installHost();
    const url = '/wiki?auth=signed_in&keep=yes#part';
    events.next(new NavigationEnd(1, url, url));
    const tree = navigateByUrl.mock.calls[0][0];
    expect(tree.queryParams).toEqual({ keep: 'yes' });
    events.next(new NavigationEnd(2, url, url));
    await vi.waitFor(() => expect(handled).toHaveBeenCalledExactlyOnceWith('signed_in'), { timeout: 10000 });
    expect(open).toHaveBeenCalledOnce(); expect(resolveOnLogin).not.toHaveBeenCalled();
    finish(); await vi.waitFor(() => expect(resolveOnLogin).toHaveBeenCalledOnce());
});

it('a bare return from Google sign-in checks the session, and treats a signed-in one as signed_in', async () => {
    const callbacks = await import('./browser-auth-callback');
    TestBed.resetTestingModule();
    const serializer = new DefaultUrlSerializer();
    const handled = vi.fn(async () => undefined);
    const open = vi.fn();
    let signedIn = true;
    const auth = { handleAuthFlowResult: handled, flowResult: () => 'signed_in', isSignedIn: () => signedIn,
        onSignedIn: () => undefined, sessionReady: Promise.resolve() };
    const configure = () => TestBed.configureTestingModule({ providers: [
        { provide: Router, useValue: { events: new Subject(), parseUrl: serializer.parse.bind(serializer), navigateByUrl: vi.fn() } },
        { provide: PmdAuthService, useValue: auth },
        { provide: DialogService, useValue: { open } },
        { provide: CrashReportService, useValue: { reportRejection: () => vi.fn() } },
    ] });

    // The page left for Google, and api-time's plain success came back bare.
    callbacks.markGoogleRedirect();
    window.history.replaceState({}, '', '/wiki?keep=yes');
    callbacks.captureBrowserAuthCallback();
    expect(sessionStorage.getItem(callbacks.GOOGLE_REDIRECT_PENDING_KEY), 'the mark is spent').toBeNull();
    configure();
    TestBed.inject(AuthFlowHostService).installHost();
    await vi.waitFor(() => expect(handled).toHaveBeenCalledExactlyOnceWith('signed_in'), { timeout: 10000 });
    expect(open).toHaveBeenCalledOnce();

    // Backed out of Google's page: no session, nothing said.
    TestBed.resetTestingModule();
    handled.mockClear();
    open.mockClear();
    signedIn = false;
    callbacks.markGoogleRedirect();
    callbacks.captureBrowserAuthCallback();
    configure();
    TestBed.inject(AuthFlowHostService).installHost();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(handled).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();

    // A plain load with no mark is not a return at all.
    expect(callbacks.takeBareGoogleReturn()).toBe(false);
    window.history.replaceState({}, '', '/');
});

it('tells the dialog a boot-time result came back from Twitch, and only that one', async () => {
    const callbacks = await import('./browser-auth-callback');
    TestBed.resetTestingModule();
    const serializer = new DefaultUrlSerializer();
    const events = new Subject<NavigationEnd>();
    const handled = vi.fn(async () => undefined);
    const open = vi.fn();
    TestBed.configureTestingModule({ providers: [
        { provide: Router, useValue: { events, parseUrl: serializer.parse.bind(serializer), navigateByUrl: vi.fn() } },
        { provide: PmdAuthService, useValue: { handleAuthFlowResult: handled, flowResult: () => 'not_configured' } },
        { provide: DialogService, useValue: { open } },
        { provide: CrashReportService, useValue: { reportRejection: () => vi.fn() } },
    ] });
    callbacks.markTwitchRedirect();
    window.history.replaceState({}, '', '/wiki?auth=not_configured');
    callbacks.captureBrowserAuthCallback();
    TestBed.inject(AuthFlowHostService).installHost();
    await vi.waitFor(() => expect(handled).toHaveBeenCalledExactlyOnceWith('not_configured'), { timeout: 10000 });
    expect(open.mock.calls[0][1]).toEqual({ autoFocus: 'first-tabbable', restoreFocus: true, data: { fromTwitch: true, fromDiscord: false } });

    // A later in-app navigation carrying a result is not that return.
    events.next(new NavigationEnd(1, '/?auth=not_configured', '/?auth=not_configured'));
    await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(2), { timeout: 10000 });
    expect(open.mock.calls[1][1]).toEqual({ autoFocus: 'first-tabbable', restoreFocus: true, data: {} });
    window.history.replaceState({}, '', '/');
});

it('tells the dialog a boot-time result came back from Discord, signing in or linking', async () => {
    const callbacks = await import('./browser-auth-callback');
    TestBed.resetTestingModule();
    const serializer = new DefaultUrlSerializer();
    const handled = vi.fn(async () => undefined);
    const open = vi.fn();
    TestBed.configureTestingModule({ providers: [
        { provide: Router, useValue: { events: new Subject(), parseUrl: serializer.parse.bind(serializer), navigateByUrl: vi.fn() } },
        { provide: PmdAuthService, useValue: { handleAuthFlowResult: handled, flowResult: () => 'email_unverified' } },
        { provide: DialogService, useValue: { open } },
        { provide: CrashReportService, useValue: { reportRejection: () => vi.fn() } },
    ] });
    callbacks.markDiscordRedirect('sign-in');
    window.history.replaceState({}, '', '/wiki?auth=email_unverified');
    callbacks.captureBrowserAuthCallback();
    TestBed.inject(AuthFlowHostService).installHost();
    await vi.waitFor(() => expect(handled).toHaveBeenCalledExactlyOnceWith('email_unverified'), { timeout: 10000 });
    expect(open.mock.calls[0][1]).toEqual({ autoFocus: 'first-tabbable', restoreFocus: true, data: { fromTwitch: false, fromDiscord: true } });
    window.history.replaceState({}, '', '/');
});

it('openSignIn opens the sign-in dialog, asking the server again first on a page that still reads as signed in', async () => {
    const open = vi.fn();
    const recheckSession = vi.fn();
    let signedIn = false;
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [
        { provide: Router, useValue: { events: new Subject() } },
        { provide: PmdAuthService, useValue: { isSignedIn: () => signedIn, recheckSession } },
        { provide: DialogService, useValue: { open } },
        { provide: CrashReportService, useValue: { reportRejection: () => vi.fn() } },
    ] });
    const host = TestBed.inject(AuthFlowHostService);

    // Signed out (the renewal was refused): straight to the dialog.
    await host.openSignIn();
    expect(recheckSession).not.toHaveBeenCalled();
    expect(open).toHaveBeenCalledOnce();
    expect(open.mock.calls[0][1]).toEqual({ autoFocus: 'first-tabbable', restoreFocus: true });

    // Still signed in on the hint while api-time refused the save: the
    // dialog would show the account and no Sign in, so the session is asked
    // about again and the dialog shows its answer.
    signedIn = true;
    await host.openSignIn();
    expect(recheckSession).toHaveBeenCalledOnce();
    expect(open).toHaveBeenCalledTimes(2);
});

describe('openSwitchAccount (the second half of Switch account)', () => {
    function host(auth: { disableGoogleAutoSelect: ReturnType<typeof vi.fn>; onSignedIn?: () => void }) {
        TestBed.resetTestingModule();
        const open = vi.fn();
        TestBed.configureTestingModule({ providers: [
            { provide: Router, useValue: { events: new Subject<NavigationEnd>() } },
            { provide: PmdAuthService, useValue: auth },
            { provide: DialogService, useValue: { open } },
            { provide: CrashReportService, useValue: { reportRejection: () => vi.fn() } },
        ] });
        return { open, flows: TestBed.inject(AuthFlowHostService) };
    }

    it("turns Google's auto-select off and opens the sign-in dialog, saying it is a switch", async () => {
        const auth = { disableGoogleAutoSelect: vi.fn(async () => undefined) };
        const { open, flows } = host(auth);
        await flows.openSwitchAccount();
        expect(auth.disableGoogleAutoSelect).toHaveBeenCalledOnce();
        expect(open).toHaveBeenCalledOnce();
        expect(open.mock.calls[0][1]).toEqual({ autoFocus: 'first-tabbable', restoreFocus: true, data: { switchAccount: true } });
    });

    it('stacks no second sign-in dialog over one already open (the switch was chosen in it)', async () => {
        const auth = { disableGoogleAutoSelect: vi.fn(async () => undefined), onSignedIn: () => undefined };
        const { open, flows } = host(auth);
        await flows.openSwitchAccount();
        expect(auth.disableGoogleAutoSelect).toHaveBeenCalledOnce();
        expect(open).not.toHaveBeenCalled();
    });
});
