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
    expect(handled).toHaveBeenCalledExactlyOnceWith('linked', undefined);
    const tree = navigateByUrl.mock.calls[0][0];
    expect(tree.queryParams).toEqual({ keep: 'yes' });
    expect(tree.fragment).toBe('part');
    expect(navigateByUrl.mock.calls[0][1]).toEqual({ replaceUrl: true });
    expect(open.mock.calls[0][1]).toEqual({ autoFocus: 'first-tabbable', restoreFocus: true });
});

it('strips the code before async redemption, joins duplicate navigation, and reconciles after dialog dismissal', async () => {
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
    window.history.replaceState({}, '', '/wiki?auth=signed_in&authCode=opaque&keep=yes#part');
    const host = TestBed.inject(AuthFlowHostService); host.installHost();
    const url = '/wiki?auth=signed_in&authCode=opaque&keep=yes#part';
    events.next(new NavigationEnd(1, url, url));
    expect(window.location.search).toBe('?keep=yes');
    const tree = navigateByUrl.mock.calls[0][0];
    expect(tree.queryParams).toEqual({ keep: 'yes' });
    events.next(new NavigationEnd(2, url, url));
    await vi.waitFor(() => expect(handled).toHaveBeenCalledExactlyOnceWith('signed_in', 'opaque'), { timeout: 10000 });
    expect(open).toHaveBeenCalledOnce(); expect(resolveOnLogin).not.toHaveBeenCalled();
    finish(); await vi.waitFor(() => expect(resolveOnLogin).toHaveBeenCalledOnce());
    window.history.replaceState({}, '', '/');
});
