import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';

import { BALANCE } from '../../../shared/config/balance.config';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { BuildVersionService } from '../build-version/build-version.service';
import { GraphicsSettingsService } from '../graphics/graphics-settings.service';
import {
    DEVICE_REPORT_GPU,
    DEVICE_REPORT_VIEW,
    DEVICE_REPORT_WINDOW,
    DeviceReportService,
    deviceReportRecorded,
    type DeviceGpu,
    type DeviceReportNavigator,
    type DeviceReportWindow,
} from './device-report.service';

/** A window as the report reads one: the pad listener is kept so a spec can fire it. */
function fakeWindow(navigator: DeviceReportNavigator = {}, size = { w: 1280, h: 720, dpr: 2 }) {
    let padListener: (() => void) | null = null;
    const win: DeviceReportWindow = {
        innerWidth: size.w,
        innerHeight: size.h,
        devicePixelRatio: size.dpr,
        navigator,
        addEventListener: (_type, listener) => {
            padListener = listener;
        },
        removeEventListener: () => {
            padListener = null;
        },
    };
    return { win, connectPad: () => padListener?.() };
}

interface Setup {
    navigator?: DeviceReportNavigator;
    signedIn?: boolean;
    view?: '2d' | '3d' | null;
    gpu?: DeviceGpu | null;
    preset?: string | null;
}

function setup(options: Setup = {}) {
    const signedIn = signal(options.signedIn ?? true);
    const sessionStarted$ = new Subject<void>();
    const sessionChangedElsewhere$ = new Subject<void>();
    const { win, connectPad } = fakeWindow(options.navigator ?? { maxTouchPoints: 0 });
    const gpuReads = vi.fn(() => (options.gpu === undefined ? { webgl2: true, renderer: 'ANGLE (Apple, Apple M2, OpenGL 4.1)' } : options.gpu));
    TestBed.configureTestingModule({
        providers: [
            { provide: PmdAuthService, useValue: { isSignedIn: signedIn, sessionStarted$, sessionChangedElsewhere$ } },
            { provide: BuildVersionService, useValue: { version: signal('2026.11.29+abc1234') } },
            { provide: GraphicsSettingsService, useValue: { preset: signal(options.preset === undefined ? 'high' : options.preset) } },
            { provide: DEVICE_REPORT_VIEW, useValue: () => (options.view === undefined ? '3d' : options.view) },
            { provide: DEVICE_REPORT_GPU, useValue: gpuReads },
            { provide: DEVICE_REPORT_WINDOW, useValue: win },
        ],
    });
    const service = TestBed.inject(DeviceReportService);
    service.start();
    return { service, signedIn, sessionStarted$, sessionChangedElsewhere$, connectPad, gpuReads };
}

type Report = Partial<Record<'v' | 'vw' | 'vh' | 'dpr' | 'touch' | 'pad' | 'gl' | 'preset' | 'app' | 'pv' | 'persist', string>>;

const report = async (service: DeviceReportService): Promise<Report> =>
    Object.fromEntries(new URLSearchParams(await service.header())) as Report;

describe('DeviceReportService', () => {
    describe('what it reports', () => {
        it('reads the viewport, the pixel ratio, the GPU, the view and the build', async () => {
            const { service } = setup();
            expect(await report(service)).toEqual({
                v: '1',
                vw: '1280',
                vh: '720',
                dpr: '2',
                touch: '0',
                pad: '0',
                gl: 'ANGLE (Apple, Apple M2, OpenGL 4.1)',
                preset: '3d-high',
                app: '2026.11.29+abc1234',
            });
        });

        it('says touch for a touch screen', async () => {
            const { service } = setup({ navigator: { maxTouchPoints: 5 } });
            expect((await report(service)).touch).toBe('1');
        });

        it('leaves touch out where the browser does not say', async () => {
            const { service } = setup({ navigator: {} });
            expect((await report(service)).touch).toBeUndefined();
        });

        it('says a gamepad once one connected this session, and keeps saying it', async () => {
            const { service, connectPad } = setup();
            expect((await report(service)).pad).toBe('0');
            connectPad();
            expect((await report(service)).pad).toBe('1');
        });

        it('says a gamepad the browser already exposes', async () => {
            const pad = {} as Gamepad;
            const { service } = setup({ navigator: { maxTouchPoints: 0, getGamepads: () => [null, pad] } });
            expect((await report(service)).pad).toBe('1');
        });

        it('reads the platform version from userAgentData', async () => {
            const getHighEntropyValues = vi.fn(async () => ({ platformVersion: '15.0.0' }));
            const { service } = setup({ navigator: { maxTouchPoints: 0, userAgentData: { getHighEntropyValues } } });
            expect((await report(service)).pv).toBe('15.0.0');
            expect(getHighEntropyValues).toHaveBeenCalledOnce();
            expect(getHighEntropyValues).toHaveBeenCalledWith(['platformVersion']);
        });

        it('goes without the platform version when the browser has no userAgentData', async () => {
            const { service } = setup({ navigator: { maxTouchPoints: 0 } });
            const value = await report(service);
            expect(value.pv).toBeUndefined();
            expect(value.vw).toBe('1280');
        });

        it('goes without it when the browser refuses or never answers', async () => {
            const refused = setup({
                navigator: { userAgentData: { getHighEntropyValues: () => Promise.reject(new Error('NotAllowedError')) } },
            });
            expect((await report(refused.service)).pv).toBeUndefined();

            TestBed.resetTestingModule();
            vi.useFakeTimers();
            try {
                const silent = setup({ navigator: { userAgentData: { getHighEntropyValues: () => new Promise(() => undefined) } } });
                const pending = report(silent.service);
                await vi.advanceTimersByTimeAsync(BALANCE.deviceReport.platformVersionWaitMs);
                expect((await pending).pv).toBeUndefined();
            } finally {
                vi.useRealTimers();
            }
        });

        it('reads navigator.storage.persisted() at each report', async () => {
            let kept = false;
            const persisted = vi.fn(async () => kept);
            const { service } = setup({ navigator: { maxTouchPoints: 0, storage: { persisted } } });
            expect((await report(service)).persist).toBe('0');
            // Granted since (StoragePersistenceService asked after the first save).
            kept = true;
            expect((await report(service)).persist).toBe('1');
            expect(persisted).toHaveBeenCalledTimes(2);
        });

        it('goes without persist where there is no Storage API, or it throws or never answers', async () => {
            expect((await report(setup({ navigator: { maxTouchPoints: 0 } }).service)).persist).toBeUndefined();
            TestBed.resetTestingModule();
            const throws = setup({ navigator: { storage: { persisted: () => Promise.reject(new Error('SecurityError')) } } });
            const value = await report(throws.service);
            expect(value.persist).toBeUndefined();
            expect(value.vw).toBe('1280');

            TestBed.resetTestingModule();
            vi.useFakeTimers();
            try {
                const silent = setup({ navigator: { storage: { persisted: () => new Promise(() => undefined) } } });
                const pending = report(silent.service);
                await vi.advanceTimersByTimeAsync(BALANCE.deviceReport.platformVersionWaitMs);
                expect((await pending).persist).toBeUndefined();
            } finally {
                vi.useRealTimers();
            }
        });

        it('says 2d for a player in the 2D views, and for a device that cannot draw 3D', async () => {
            expect((await report(setup({ view: '2d' }).service)).preset).toBe('2d');
            TestBed.resetTestingModule();
            expect((await report(setup({ view: '3d', gpu: { webgl2: false, renderer: '' } }).service)).preset).toBe('2d');
        });

        it('names a Custom video row and the software row', async () => {
            expect((await report(setup({ preset: null }).service)).preset).toBe('3d-custom');
            TestBed.resetTestingModule();
            expect((await report(setup({ preset: 'software' }).service)).preset).toBe('3d-software');
        });

        it('leaves the preset out when the view is not known', async () => {
            expect((await report(setup({ view: null }).service)).preset).toBeUndefined();
        });

        it('leaves the renderer out where the browser hides it', async () => {
            expect((await report(setup({ gpu: { webgl2: true, renderer: '' } }).service)).gl).toBeUndefined();
        });

        it('goes without the renderer, and takes the view at its word, when nothing probes the GPU', async () => {
            const { service, gpuReads } = setup({ gpu: null });
            const value = await report(service);
            expect(value.gl).toBeUndefined();
            expect(value.preset).toBe('3d-high');
            await service.header();
            expect(gpuReads).toHaveBeenCalledOnce();
        });

        it('probes the GPU once a session', async () => {
            const { service, gpuReads } = setup();
            await service.header();
            await service.header();
            expect(gpuReads).toHaveBeenCalledOnce();
        });
    });

    describe('when it is due', () => {
        const T0 = 1_000_000;
        const interval = BALANCE.deviceReport.intervalMs;

        it('is every 30 minutes', () => {
            expect(interval).toBe(30 * 60_000);
        });

        it('is never due for a guest', () => {
            const { service } = setup({ signedIn: false });
            expect(service.claim(T0)).toBe(false);
        });

        it('is due on the first signed-in request, and rides on one request at a time', () => {
            const { service } = setup();
            expect(service.claim(T0)).toBe(true);
            expect(service.claim(T0 + 1)).toBe(false);
        });

        it('waits 30 minutes after a report the server recorded', () => {
            const { service } = setup();
            expect(service.claim(T0)).toBe(true);
            service.settle(true, T0);
            expect(service.claim(T0 + 1)).toBe(false);
            expect(service.claim(T0 + interval - 1)).toBe(false);
            expect(service.claim(T0 + interval)).toBe(true);
        });

        it('is due again at once after one that did not land', () => {
            const { service } = setup();
            expect(service.claim(T0)).toBe(true);
            service.settle(false, T0);
            expect(service.claim(T0 + 1)).toBe(true);
        });

        it('is due again for a new account session, here or in another tab', () => {
            const { service, sessionStarted$, sessionChangedElsewhere$ } = setup();
            service.claim(T0);
            service.settle(true, T0);
            sessionStarted$.next();
            expect(service.claim(T0 + 1)).toBe(true);
            service.settle(true, T0 + 1);
            sessionChangedElsewhere$.next();
            expect(service.claim(T0 + 2)).toBe(true);
        });

        it('stops when the player signs out', () => {
            const { service, signedIn } = setup();
            signedIn.set(false);
            expect(service.claim(T0)).toBe(false);
        });
    });

    describe('deviceReportRecorded', () => {
        it('counts any answer past the session guard', () => {
            for (const status of [200, 204, 400, 404, 409, 413]) expect(deviceReportRecorded(status), String(status)).toBe(true);
        });

        it('does not count a refused session, a rate limit, a 5xx or no answer', () => {
            for (const status of [0, 401, 403, 429, 500, 502, 503]) expect(deviceReportRecorded(status), String(status)).toBe(false);
        });
    });
});
