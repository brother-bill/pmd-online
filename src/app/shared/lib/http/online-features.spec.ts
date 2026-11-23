import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { onlineOnlyMark } from '../../../core/services/dialog/online-only';
import {
    OnlineUnavailableDialogComponent,
    provideOnlineUnavailableDialog,
} from '../../components/dialog/online-unavailable-dialog/online-unavailable-dialog.component';
import { OnlineUnavailableComponent } from '../../components/online-unavailable/online-unavailable.component';
import { pmdCall } from './pmd-call';
import { apiBase, apiConfigured, isNoApiUrl, NO_API_BASE, offlineBuildInterceptor, ONLINE_FEATURES } from './online-features';

/**
 * The community build's one switch (`environment.community.ts`: no api-time)
 * and what hangs off it: every API URL lands under `NO_API_BASE`, and both
 * ways out (HttpClient, fetch) refuse such a URL before the network.
 */
describe('online features (the community build has no server)', () => {
    it('reads an empty base, and only an empty one, as no server', () => {
        expect(apiConfigured('/api')).toBe(true);
        expect(apiConfigured('https://api.example.test')).toBe(true);
        expect(apiConfigured('')).toBe(false);
        expect(apiConfigured('   ')).toBe(false);
    });

    it('hands out a base nothing requests in place of an empty one', () => {
        expect(apiBase('/api')).toBe('/api');
        expect(apiBase('')).toBe(NO_API_BASE);
        // …which the monitors would otherwise read as "every same-origin URL".
        expect(isNoApiUrl(`${NO_API_BASE}/pmd/save`)).toBe(true);
        expect(isNoApiUrl(NO_API_BASE)).toBe(true);
        expect(isNoApiUrl('/api/pmd/save')).toBe(false);
        expect(isNoApiUrl('/no-apis/x')).toBe(false);
        expect(isNoApiUrl('i18n/en.json')).toBe(false);
        expect(isNoApiUrl('https://elsewhere.example/no-api/x')).toBe(false);
    });

    it('the builds with a server keep every feature on', () => {
        // The unit suite runs on the dev environment, `/api`.
        expect(TestBed.inject(ONLINE_FEATURES)).toBe(true);
    });

    describe('offlineBuildInterceptor', () => {
        let http: HttpClient;
        let backend: HttpTestingController;

        beforeEach(() => {
            TestBed.configureTestingModule({
                providers: [provideHttpClient(withInterceptors([offlineBuildInterceptor])), provideHttpClientTesting()],
            });
            http = TestBed.inject(HttpClient);
            backend = TestBed.inject(HttpTestingController);
        });

        afterEach(() => backend.verify());

        it('refuses an API request in a build with no server before it is sent', async () => {
            const answer = firstValueFrom(http.get(`${NO_API_BASE}/pmd/population`)).catch((error: unknown) => error);
            const error = (await answer) as { status: number };
            expect(error.status).toBe(0);
            // Nothing reached the backend: `verify()` fails on an unmatched one.
            backend.expectNone(() => true);
        });

        it('reads as `offline` through pmdCall, the generated client\'s path', async () => {
            const result = await pmdCall(ctx => http.get(`${NO_API_BASE}/pmd/daily`, { context: ctx, observe: 'response' }), {
                timeoutMs: 1000,
            });
            expect(result).toMatchObject({ ok: false, refusal: 'offline', status: null });
            backend.expectNone(() => true);
        });

        it('passes every other request through untouched', async () => {
            const answer = firstValueFrom(http.get('/api/pmd/population'));
            backend.expectOne('/api/pmd/population').flush({ ok: 1 });
            expect(await answer).toEqual({ ok: 1 });
        });
    });
});

/** Keys come back as themselves, so the spec asserts which key, not its wording. */
const KEYS = { provide: TranslateService, useValue: { instant: (key: string) => key } };

@Component({ standalone: true, template: '<p class="online-dialog">online</p>' })
class OnlineOnlyStubComponent {
    static readonly onlineOnly = { titleKey: 'story.market.title' } as const;
}

@Component({ standalone: true, template: '<p class="local-dialog">local</p>' })
class LocalStubComponent {}

describe('online-only dialogs', () => {
    afterEach(() => TestBed.inject(DialogService).closeAll());

    it('reads the mark off a component class', () => {
        expect(onlineOnlyMark(OnlineOnlyStubComponent)).toEqual({ titleKey: 'story.market.title' });
        expect(onlineOnlyMark(LocalStubComponent)).toBeNull();
        expect(onlineOnlyMark(null)).toBeNull();
    });

    it('opens as itself in a build with a server', () => {
        TestBed.configureTestingModule({ providers: [KEYS, provideOnlineUnavailableDialog()] });
        const ref = TestBed.inject(DialogService).open(OnlineOnlyStubComponent);
        expect(ref.componentInstance).toBeInstanceOf(OnlineOnlyStubComponent);
    });

    it('opens as the notice, titled for the feature, in a build with no server', () => {
        TestBed.configureTestingModule({ providers: [KEYS, provideOnlineUnavailableDialog(), { provide: ONLINE_FEATURES, useValue: false }] });
        const dialogs = TestBed.inject(DialogService);
        const ref = dialogs.open(OnlineOnlyStubComponent);
        expect(ref.componentInstance).toBeInstanceOf(OnlineUnavailableDialogComponent);
        TestBed.tick();
        expect(document.querySelector('.online-dialog')).toBeNull();
        const pane = document.querySelector('app-online-unavailable-dialog')!;
        expect(pane.textContent).toContain('story.market.title');
        expect(pane.querySelector('app-online-unavailable')?.textContent).toContain('online_unavailable.title');
        // A local dialog is never swapped.
        expect(dialogs.open(LocalStubComponent).componentInstance).toBeInstanceOf(LocalStubComponent);
    });
});

describe('OnlineUnavailableComponent', () => {
    it('says the build has no online features, and that the save is local unless compact', () => {
        TestBed.configureTestingModule({ imports: [OnlineUnavailableComponent], providers: [KEYS] });
        const fixture = TestBed.createComponent(OnlineUnavailableComponent);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.getAttribute('role')).toBe('note');
        expect(host.textContent).toContain('online_unavailable.title');
        expect(host.textContent).toContain('online_unavailable.body');
        fixture.componentRef.setInput('compact', true);
        fixture.detectChanges();
        expect(host.textContent).not.toContain('online_unavailable.body');
    });
});
