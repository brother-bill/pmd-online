import { DOCUMENT } from '@angular/common';
import {
    DestroyRef,
    Injectable,
    inject,
    makeEnvironmentProviders,
    provideAppInitializer,
    type EnvironmentProviders,
} from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';
import { isRecord } from '../../../shared/lib/util/is-record';
import { BuildVersionService, DEV_BUILD_VERSION } from '../build-version/build-version.service';
import { SceneService } from '../scene/scene.service';
import { CrashReportService } from './crash-report.service';

/** sessionStorage: what this tab was showing, there only while the page is on screen. */
export const TAB_CRASH_MARKER_KEY = 'pmd-tab-on-screen';

/** Where and how a tab the browser ended is sent. */
export const TAB_CRASH_REPORT = { where: 'tab-crash', message: 'the browser ended the tab while it was on screen' } as const;

/** What the marker holds, and all the report says. Never a player, a save or a party. */
export interface TabCrashMarker {
    /** The Phaser scene's key; `none` before the first one and on a page with no game (the wiki). */
    readonly scene: string;
    readonly orientation: 'portrait' | 'landscape';
    readonly pixelRatio: string;
    /** The build the page was running, which need not be the one that reports it. */
    readonly build: string;
    /** When the page started, and when it last said it was on screen (epoch ms). Absent from a marker of a build before 2026-12-27. */
    readonly since?: number;
    readonly at?: number;
}

/** A stored marker, or null when there is none or it is not one. */
export function parseTabCrashMarker(raw: string | null): TabCrashMarker | null {
    if (raw === null) return null;
    let value: unknown;
    try {
        value = JSON.parse(raw);
    } catch {
        return null;
    }
    if (!isRecord(value)) return null;
    const { scene, orientation, pixelRatio, build } = value;
    if (typeof scene !== 'string' || typeof pixelRatio !== 'string' || typeof build !== 'string') return null;
    if (orientation !== 'portrait' && orientation !== 'landscape') return null;
    const { since, at } = value;
    const times = typeof since === 'number' && typeof at === 'number' ? { since, at } : {};
    return { scene, orientation, pixelRatio, build, ...times };
}

/** A span as a tag: the first of these it is under, `longer`, or `unknown` when it was not measured. */
const SPANS: readonly (readonly [label: string, minutes: number])[] = [
    ['<30s', 0.5], ['<2m', 2], ['<10m', 10], ['<30m', 30], ['<2h', 120],
];
export function spanTag(ms: number | undefined): string {
    if (ms === undefined || !(ms >= 0)) return 'unknown';
    return SPANS.find(([, minutes]) => ms < minutes * 60_000)?.[0] ?? 'longer';
}

/**
 * Whether a page that found a marker is a session the browser RESTORED, not
 * a page it killed: a browser closed with the game on screen and opened again.
 * Chromium ends the page of a closing browser without `pagehide`; Firefox
 * sends it, but restores the sessionStorage it had saved before. In both the
 * restored tab says `back_forward` and still has the marker (measured in
 * Chromium 148 and Firefox ESR, 2026-12-27); a tab Chromium killed says `reload`.
 *
 * Never for WebKit, which is every browser on an iPhone: it reloads a killed
 * page as a back/forward load (`WebPageProxy::launchProcessForReload`), so
 * `back_forward` is what a real one may say there.
 */
export function isRestoredSession(navigation: string, userAgent: string): boolean {
    const webKit = /AppleWebKit/.test(userAgent) && !/Chrom(?:e|ium)\//.test(userAgent);
    return navigation === 'back_forward' && !webKit;
}

/**
 * Reports a tab the browser killed, on the page that comes after it
 * (docs/ios-compat-audit.md, section 7: Safari's "A problem repeatedly
 * occurred"). A killed page runs no code, so nothing can be sent as it dies.
 *
 * A marker sits in sessionStorage while the page is on screen, and is taken
 * off when the page is hidden or goes away (`pagehide`). A reload, a closed
 * tab, a link followed and an app put in the background all do one of those.
 * So a marker still there at the next boot means the page ended with
 * neither, and that boot sends one report: the scene, the orientation, the
 * pixel ratio and the build, as they were on the page that died.
 *
 * A browser that was closed and brought its tabs back is not reported
 * (`isRestoredSession`): 9 of the first 21 reports were that, all on a
 * desktop (Sentry PMD-ONLINE-HA, 2026-12-27).
 *
 * What it cannot tell apart, so a count is a ceiling:
 *  - Safari closed and opened again, if it ends the page without `pagehide`
 *    too. The `away` tag sorts these: a page Safari killed is back within
 *    seconds, a browser opened again usually is not;
 *  - a tab opened with a copy of this one's sessionStorage (duplicated, or
 *    `window.open` with its opener) while this one is on screen.
 *
 * The `navigation` tag sorts these out in Chromium 148: a killed tab that is
 * reloaded says `reload`, and a copied one `navigate` (2026-12-24). `ran` is
 * how long the page had been up: memory that grows ends one late, not early.
 *
 * What it misses: a page killed in the background (the marker is off by
 * then, and the player was not looking), one killed before Angular started,
 * one that Chromium or Firefox brought back from its history, and a browser
 * that refuses sessionStorage.
 */
@Injectable({ providedIn: 'root' })
export class TabCrashMarkerService {
    private readonly document = inject(DOCUMENT);
    private readonly destroyRef = inject(DestroyRef);
    private readonly scenes = inject(SceneService);
    private readonly build = inject(BuildVersionService);
    private readonly crashReports = inject(CrashReportService);

    private started = false;
    /** The marker as last written, so a resize drag does not write the same one each frame. */
    private written: string | null = null;
    private readonly since = Date.now();

    /** Reports what the last page in this tab left, then marks this one. Called once, at boot. */
    start(): void {
        const win = this.document.defaultView;
        if (this.started || !win) return;
        this.started = true;

        // Taken off before it is reported: one crash is one report.
        const left = parseTabCrashMarker(this.read());
        this.clear();
        // The build stamp first. The tracker reads its release once, at the
        // first report, so one sent before the stamp lands would leave every
        // later report of this page without a build. `load` never rejects.
        const stamped = this.build.load();
        if (left && !isRestoredSession(this.navigationType(), win.navigator.userAgent)) {
            const away = left.at === undefined ? undefined : this.since - left.at;
            void stamped.then(() => this.report(left, away));
        }

        const mark = () => this.mark();
        const clear = () => this.clear();
        const visibility = () => (this.onScreen() ? this.mark() : this.clear());
        this.document.addEventListener('visibilitychange', visibility);
        win.addEventListener('pagehide', clear);
        // Back from the back/forward cache, where `pagehide` took it off.
        win.addEventListener('pageshow', mark);
        // A turned phone, and a window moved to a screen of another density.
        win.addEventListener('resize', mark);
        // As the scene starts, before it loads: loading is when memory grows.
        const offVisit = this.scenes.onVisitStart(mark);
        // Says when the page was last alive: a page that dies leaves no other trace of it.
        const beat = win.setInterval(() => {
            if (this.written !== null) this.mark(true);
        }, BALANCE.tabCrashBeatMs);
        this.destroyRef.onDestroy(() => {
            win.clearInterval(beat);
            this.document.removeEventListener('visibilitychange', visibility);
            win.removeEventListener('pagehide', clear);
            win.removeEventListener('pageshow', mark);
            win.removeEventListener('resize', mark);
            offVisit();
            this.clear();
        });

        this.mark();
        // Again once the build has its name.
        void stamped.then(() => {
            if (this.written !== null) this.mark();
        });
    }

    private onScreen(): boolean {
        return this.document.visibilityState === 'visible';
    }

    private mark(beat = false): void {
        if (!this.onScreen()) return;
        const now = this.now();
        const marker = JSON.stringify(now);
        if (marker === this.written && !beat) return;
        try {
            this.document.defaultView?.sessionStorage.setItem(
                TAB_CRASH_MARKER_KEY, JSON.stringify({ ...now, since: this.since, at: Date.now() }));
            this.written = marker;
        } catch {
            // Storage refused or full: this tab's crash goes unreported.
        }
    }

    private clear(): void {
        this.written = null;
        try {
            this.document.defaultView?.sessionStorage.removeItem(TAB_CRASH_MARKER_KEY);
        } catch {
            // Storage refused: nothing was marked either.
        }
    }

    private read(): string | null {
        try {
            return this.document.defaultView?.sessionStorage.getItem(TAB_CRASH_MARKER_KEY) ?? null;
        } catch {
            return null;
        }
    }

    private now(): TabCrashMarker {
        const win = this.document.defaultView;
        const version = this.build.version();
        return {
            scene: this.scenes.getCurrentScene()?.scene.key ?? 'none',
            orientation: win && win.innerWidth > win.innerHeight ? 'landscape' : 'portrait',
            // Two decimals: a zoomed desktop page has a long fraction.
            pixelRatio: String(Math.round((win?.devicePixelRatio ?? 1) * 100) / 100),
            build: version === DEV_BUILD_VERSION ? (this.build.runningMain() ?? version) : version,
        };
    }

    private report(left: TabCrashMarker, away: number | undefined): void {
        this.crashReports.captureDegradation(TAB_CRASH_REPORT.where, TAB_CRASH_REPORT.message, {
            scene: left.scene,
            orientation: left.orientation,
            pixel_ratio: left.pixelRatio,
            build: left.build,
            navigation: this.navigationType(),
            ran: spanTag(left.at === undefined || left.since === undefined ? undefined : left.at - left.since),
            away: spanTag(away),
        });
    }

    /** How this page was reached: `reload` when the browser (or the player) reloaded it in place. */
    private navigationType(): string {
        const [entry] = this.document.defaultView?.performance.getEntriesByType?.('navigation') ?? [];
        return (entry as PerformanceNavigationTiming | undefined)?.type ?? 'unknown';
    }
}

/** Marks the page from boot, before the language pack bootstrap waits on. */
export function provideTabCrashMarker(): EnvironmentProviders {
    return makeEnvironmentProviders([provideAppInitializer(() => inject(TabCrashMarkerService).start())]);
}
