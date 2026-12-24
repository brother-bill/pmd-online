import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { Scene } from 'phaser';

import { environment } from '../../../../environments/environment';
import { BuildVersionService, DEV_BUILD_VERSION } from '../build-version/build-version.service';
import { SceneService } from '../scene/scene.service';
import { CrashReportService, SENTRY_SDK_LOADER } from './crash-report.service';
import { provideCrashReporting } from './crash-reporting-error-handler';
import {
    TAB_CRASH_MARKER_KEY,
    TAB_CRASH_REPORT,
    TabCrashMarkerService,
    parseTabCrashMarker,
    type TabCrashMarker,
} from './tab-crash-marker';

const DIED: TabCrashMarker = { scene: 'PersonalityQuiz', orientation: 'landscape', pixelRatio: '3', build: '2026.12.22+51242ad' };

const stored = () => parseTabCrashMarker(sessionStorage.getItem(TAB_CRASH_MARKER_KEY));
const sceneNamed = (key: string) => ({ scene: { key } }) as unknown as Scene;

/** Lets the build stamp's `then`s run. */
const settled = () => new Promise<void>(resolve => setTimeout(resolve, 0));

function setVisibility(state: DocumentVisibilityState): void {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
    document.dispatchEvent(new Event('visibilitychange'));
}

function setWindow(width: number, height: number, ratio: number): void {
    vi.stubGlobal('innerWidth', width);
    vi.stubGlobal('innerHeight', height);
    vi.stubGlobal('devicePixelRatio', ratio);
    window.dispatchEvent(new Event('resize'));
}

/** One page load in this tab: sessionStorage is what the last one left. */
function boot() {
    TestBed.resetTestingModule();
    const version = signal(DEV_BUILD_VERSION);
    let stamp!: () => void;
    const loading = new Promise<void>(resolve => {
        stamp = () => {
            version.set('2026.12.24+abc1234');
            resolve();
        };
    });
    const captureDegradation = vi.fn();
    TestBed.configureTestingModule({
        providers: [
            { provide: CrashReportService, useValue: { captureDegradation } },
            { provide: BuildVersionService, useValue: { version, load: () => loading, runningMain: () => 'main-ABC.js' } },
        ],
    });
    const scenes = TestBed.inject(SceneService);
    TestBed.inject(TabCrashMarkerService).start();
    return { scenes, captureDegradation, stamp };
}

/** The page dies with no event at all: what it left is there when the next one boots. */
function killedAndReloaded() {
    const left = sessionStorage.getItem(TAB_CRASH_MARKER_KEY);
    TestBed.resetTestingModule();
    if (left !== null) sessionStorage.setItem(TAB_CRASH_MARKER_KEY, left);
    return boot();
}

describe('TabCrashMarkerService (docs/ios-compat-audit.md, section 7)', () => {
    beforeEach(() => {
        sessionStorage.clear();
        vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        TestBed.resetTestingModule();
        sessionStorage.clear();
    });

    it('a page killed on screen is one report on the next load: what it was showing, and nothing else', async () => {
        const first = boot();
        first.stamp();
        await settled();
        setWindow(844, 390, 3);
        first.scenes.setCurrentScene(sceneNamed('PersonalityQuiz'));

        const second = killedAndReloaded();
        second.stamp();
        await settled();

        expect(first.captureDegradation).not.toHaveBeenCalled();
        expect(second.captureDegradation.mock.calls).toEqual([
            [
                TAB_CRASH_REPORT.where,
                TAB_CRASH_REPORT.message,
                {
                    scene: 'PersonalityQuiz',
                    orientation: 'landscape',
                    pixel_ratio: '3',
                    build: '2026.12.24+abc1234',
                    navigation: expect.any(String),
                },
            ],
        ]);
    });

    it('is reported once: the load after that says nothing', async () => {
        sessionStorage.setItem(TAB_CRASH_MARKER_KEY, JSON.stringify(DIED));
        const first = boot();
        first.stamp();
        await settled();
        expect(first.captureDegradation).toHaveBeenCalledTimes(1);

        window.dispatchEvent(new Event('pagehide'));
        const second = boot();
        second.stamp();
        await settled();
        expect(second.captureDegradation).not.toHaveBeenCalled();
    });

    it('a second kill is a second report', async () => {
        sessionStorage.setItem(TAB_CRASH_MARKER_KEY, JSON.stringify(DIED));
        boot();
        const next = killedAndReloaded();
        next.stamp();
        await settled();
        expect(next.captureDegradation).toHaveBeenCalledTimes(1);
    });

    it('waits for the build stamp: the tracker reads its release at the first report', async () => {
        sessionStorage.setItem(TAB_CRASH_MARKER_KEY, JSON.stringify(DIED));
        const page = boot();
        await settled();
        expect(page.captureDegradation).not.toHaveBeenCalled();
        page.stamp();
        await settled();
        expect(page.captureDegradation).toHaveBeenCalledTimes(1);
        expect(page.captureDegradation.mock.calls[0][2]).toMatchObject({ build: DIED.build });
    });

    it('gets through the real reporter as one warning, on a tracker that knows its build', async () => {
        const dsn = environment.sentryDsn;
        environment.sentryDsn = 'https://0123456789abcdef0123456789abcdef@o1.ingest.us.sentry.io/2';
        try {
            vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            sessionStorage.setItem(TAB_CRASH_MARKER_KEY, JSON.stringify(DIED));
            const sdk = { init: vi.fn(), addBreadcrumb: vi.fn(), captureException: vi.fn(), captureMessage: vi.fn() };
            const version = signal(DEV_BUILD_VERSION);
            const load = async () => version.set('2026.12.24+abc1234');
            TestBed.configureTestingModule({
                providers: [
                    provideCrashReporting(),
                    { provide: SENTRY_SDK_LOADER, useValue: async () => sdk },
                    { provide: BuildVersionService, useValue: { version, load, runningMain: () => null } },
                ],
            });
            TestBed.inject(TabCrashMarkerService).start();
            await settled();

            expect(sdk.init.mock.calls[0][0]).toMatchObject({ release: '2026.12.24+abc1234' });
            expect(sdk.captureMessage.mock.calls).toEqual([
                [
                    TAB_CRASH_REPORT.message,
                    {
                        level: 'warning',
                        fingerprint: [TAB_CRASH_REPORT.where, TAB_CRASH_REPORT.message],
                        tags: {
                            where: TAB_CRASH_REPORT.where,
                            scene: DIED.scene,
                            orientation: DIED.orientation,
                            pixel_ratio: DIED.pixelRatio,
                            build: DIED.build,
                            navigation: expect.any(String),
                        },
                    },
                ],
            ]);
        } finally {
            environment.sentryDsn = dsn;
        }
    });

    it.each([
        ['pagehide (a reload, a closed tab, a link)', () => window.dispatchEvent(new Event('pagehide'))],
        ['hidden (another app, another tab, a locked phone)', () => setVisibility('hidden')],
    ])('%s takes the marker off', (_name, leave) => {
        boot();
        expect(stored()).not.toBeNull();
        leave();
        expect(stored()).toBeNull();
    });

    it('a page in the background stays unmarked, whatever happens there, until it is back', () => {
        const page = boot();
        setVisibility('hidden');
        page.scenes.setCurrentScene(sceneNamed('HubWorld'));
        setWindow(390, 844, 3);
        page.stamp();
        expect(stored()).toBeNull();

        setVisibility('visible');
        expect(stored()).toMatchObject({ scene: 'HubWorld', orientation: 'portrait' });
    });

    it('a page that comes back from the back/forward cache is marked again', () => {
        boot();
        window.dispatchEvent(new Event('pagehide'));
        window.dispatchEvent(new Event('pageshow'));
        expect(stored()).not.toBeNull();
    });

    it('a page put away before the stamp lands is not marked by it', async () => {
        const page = boot();
        window.dispatchEvent(new Event('pagehide'));
        page.stamp();
        await settled();
        expect(stored()).toBeNull();
    });

    it('follows the scene, the phone being turned and the build stamp', async () => {
        const page = boot();
        setWindow(390, 844, 3);
        expect(stored()).toEqual({ scene: 'none', orientation: 'portrait', pixelRatio: '3', build: 'main-ABC.js' });

        page.scenes.setCurrentScene(sceneNamed('BeachIntro'));
        setWindow(844, 390, 2.6250001);
        page.stamp();
        await settled();
        expect(stored()).toEqual({ scene: 'BeachIntro', orientation: 'landscape', pixelRatio: '2.63', build: '2026.12.24+abc1234' });
    });

    it('a browser that refuses sessionStorage boots as before, and reports nothing', async () => {
        vi.stubGlobal('sessionStorage', {
            getItem: () => { throw new Error('denied'); },
            setItem: () => { throw new Error('denied'); },
            removeItem: () => { throw new Error('denied'); },
        });
        const page = boot();
        page.stamp();
        await settled();
        window.dispatchEvent(new Event('pagehide'));
        expect(page.captureDegradation).not.toHaveBeenCalled();
    });

    it.each([null, '', 'true', '{', '[]', '{"scene":"Hub"}', JSON.stringify({ ...DIED, orientation: 'up' })])(
        'reads %j as no marker',
        raw => expect(parseTabCrashMarker(raw)).toBeNull(),
    );
});
