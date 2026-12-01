import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, Subject } from 'rxjs';

import { BALANCE } from '../../../shared/config/balance.config';
import { pmdCall } from '../../../shared/lib/http/pmd-call';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { BuildVersionService } from '../build-version/build-version.service';
import { GraphicsSettingsService } from '../graphics/graphics-settings.service';
import { DEVICE_REPORT_HEADER } from './device-report';
import { deviceReportInterceptor, isPmdApiUrl } from './device-report.interceptor';
import { DEVICE_REPORT_GPU, DEVICE_REPORT_VIEW, DEVICE_REPORT_WINDOW, DeviceReportService } from './device-report.service';

/** Lets the report's one await (the platform version) settle, so the request reaches the backend. */
const settle = () => new Promise<void>(resolve => setTimeout(resolve));

describe('deviceReportInterceptor', () => {
    let http: HttpClient;
    let backend: HttpTestingController;
    let signedIn: ReturnType<typeof signal<boolean>>;
    let sessionStarted$: Subject<void>;
    let now: number;

    beforeEach(() => {
        signedIn = signal(true);
        sessionStarted$ = new Subject<void>();
        now = 1_000_000;
        vi.spyOn(Date, 'now').mockImplementation(() => now);
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(withInterceptors([deviceReportInterceptor])),
                provideHttpClientTesting(),
                { provide: PmdAuthService, useValue: { isSignedIn: signedIn, sessionStarted$, sessionChangedElsewhere$: new Subject<void>() } },
                { provide: BuildVersionService, useValue: { version: signal('dev') } },
                { provide: GraphicsSettingsService, useValue: { preset: signal('high') } },
                { provide: DEVICE_REPORT_VIEW, useValue: () => '3d' },
                { provide: DEVICE_REPORT_GPU, useValue: () => ({ webgl2: true, renderer: 'ANGLE (Google, SwiftShader)' }) },
                {
                    provide: DEVICE_REPORT_WINDOW,
                    useValue: {
                        innerWidth: 1280,
                        innerHeight: 720,
                        devicePixelRatio: 1,
                        navigator: { maxTouchPoints: 0 },
                        addEventListener: () => undefined,
                        removeEventListener: () => undefined,
                    },
                },
            ],
        });
        TestBed.inject(DeviceReportService).start();
        http = TestBed.inject(HttpClient);
        backend = TestBed.inject(HttpTestingController);
    });

    afterEach(() => {
        backend.verify();
        vi.restoreAllMocks();
    });

    /** Sends GET `url`, answers it with `status`, and returns the device header it went with (null for none). */
    async function send(url: string, status = 200, method: 'GET' | 'PUT' = 'GET'): Promise<string | null> {
        const answer = firstValueFrom(method === 'GET' ? http.get(url) : http.put(url, {})).catch(() => undefined);
        await settle();
        const request = backend.expectOne(url);
        const header = request.request.headers.get(DEVICE_REPORT_HEADER);
        request.flush(status === 200 ? {} : { message: 'refused' }, { status, statusText: String(status) });
        await answer;
        return header;
    }

    it('reports on the boot cloud sync, GET /pmd/save', async () => {
        const header = await send('/api/pmd/save');
        expect(header).not.toBeNull();
        expect(Object.fromEntries(new URLSearchParams(header ?? ''))).toEqual({
            v: '1',
            vw: '1280',
            vh: '720',
            dpr: '1',
            touch: '0',
            pad: '0',
            gl: 'ANGLE (Google, SwiftShader)',
            preset: '3d-high',
            app: 'dev',
        });
    });

    it('counts a 404 (no cloud save yet) as reported', async () => {
        expect(await send('/api/pmd/save', 404)).not.toBeNull();
        expect(await send('/api/pmd/save')).toBeNull();
    });

    it('then waits 30 minutes, and rides on whatever signed-in /pmd request goes next', async () => {
        expect(await send('/api/pmd/save')).not.toBeNull();
        expect(await send('/api/pmd/save', 200, 'PUT')).toBeNull();
        now += BALANCE.deviceReport.intervalMs - 1;
        expect(await send('/api/pmd/daily')).toBeNull();
        now += 1;
        expect(await send('/api/pmd/daily')).not.toBeNull();
        expect(await send('/api/pmd/save', 200, 'PUT')).toBeNull();
    });

    it('never goes on a guest request', async () => {
        signedIn.set(false);
        expect(await send('/api/pmd/save')).toBeNull();
        expect(await send('/api/pmd/population')).toBeNull();
    });

    it('never goes to another host, another api-time route or the admin API', async () => {
        expect(await send('https://assets.tahatime.com/pmd/manifest.json')).toBeNull();
        expect(await send('https://example.test/api/pmd/save')).toBeNull();
        expect(await send('/api/auth/current-user')).toBeNull();
        expect(await send('/api/admin/pmd/devices')).toBeNull();
        expect(await send('/api/pmdx')).toBeNull();
        // Still due: none of those carried it.
        expect(await send('/api/pmd/save')).not.toBeNull();
    });

    it('is due again on the next request after a refused session, so pmdCall retry carries it', async () => {
        expect(await send('/api/pmd/save', 401)).not.toBeNull();
        expect(await send('/api/pmd/save')).not.toBeNull();
        expect(await send('/api/pmd/save')).toBeNull();
    });

    it('is due again after a request with no answer', async () => {
        const answer = firstValueFrom(http.get('/api/pmd/save')).catch(() => undefined);
        await settle();
        const request = backend.expectOne('/api/pmd/save');
        expect(request.request.headers.has(DEVICE_REPORT_HEADER)).toBe(true);
        request.error(new ProgressEvent('error'));
        await answer;
        expect(await send('/api/pmd/save')).not.toBeNull();
    });

    it('is due again after a request canceled by its caller', async () => {
        const controller = new AbortController();
        const result = pmdCall(context => http.get('/api/pmd/save', { context, observe: 'response' }), {
            timeoutMs: 10_000,
            signal: controller.signal,
        });
        await settle();
        const request = backend.expectOne('/api/pmd/save');
        expect(request.request.headers.has(DEVICE_REPORT_HEADER)).toBe(true);
        controller.abort();
        expect(await result).toMatchObject({ refusal: 'aborted' });
        expect(request.cancelled).toBe(true);
        expect(await send('/api/pmd/save')).not.toBeNull();
    });

    it('reports again for a new account session', async () => {
        expect(await send('/api/pmd/save')).not.toBeNull();
        sessionStarted$.next();
        expect(await send('/api/pmd/save')).not.toBeNull();
    });

    it('only one of two requests at once carries it', async () => {
        const a = firstValueFrom(http.get('/api/pmd/save')).catch(() => undefined);
        const b = firstValueFrom(http.get('/api/pmd/daily')).catch(() => undefined);
        await settle();
        const save = backend.expectOne('/api/pmd/save');
        const daily = backend.expectOne('/api/pmd/daily');
        expect(save.request.headers.has(DEVICE_REPORT_HEADER)).toBe(true);
        expect(daily.request.headers.has(DEVICE_REPORT_HEADER)).toBe(false);
        save.flush({});
        daily.flush({});
        await Promise.all([a, b]);
    });
});

describe('isPmdApiUrl', () => {
    it('is api-time /pmd under a relative base', () => {
        expect(isPmdApiUrl('/api/pmd/save', '/api')).toBe(true);
        expect(isPmdApiUrl('/api/pmd/save?slot=1', '/api')).toBe(true);
        expect(isPmdApiUrl('/api/pmd', '/api')).toBe(true);
        expect(isPmdApiUrl(`${window.location.origin}/api/pmd/save`, '/api')).toBe(true);
    });

    it('is api-time /pmd under an absolute base, and on its origin only', () => {
        expect(isPmdApiUrl('https://api.tahatime.com/api/pmd/save', 'https://api.tahatime.com/api/')).toBe(true);
        expect(isPmdApiUrl('/api/pmd/save', 'https://api.tahatime.com/api')).toBe(false);
        expect(isPmdApiUrl('https://evil.test/api/pmd/save', 'https://api.tahatime.com/api')).toBe(false);
    });

    it('is not the admin API, another route, or a build with no server', () => {
        expect(isPmdApiUrl('/api/admin/pmd/devices', '/api')).toBe(false);
        expect(isPmdApiUrl('/api/pmdx', '/api')).toBe(false);
        expect(isPmdApiUrl('/api/auth/refresh', '/api')).toBe(false);
        expect(isPmdApiUrl('/pmd/save', '/api')).toBe(false);
        expect(isPmdApiUrl('/no-api/pmd/save', '')).toBe(false);
    });
});
