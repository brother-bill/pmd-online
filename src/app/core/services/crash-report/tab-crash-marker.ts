import { DOCUMENT } from '@angular/common';
import {
    DestroyRef,
    Injectable,
    inject,
    makeEnvironmentProviders,
    provideAppInitializer,
    type EnvironmentProviders,
} from '@angular/core';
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
    return { scene, orientation, pixelRatio, build };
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
 * What it cannot tell apart, so a count is a ceiling:
 *  - a crash of the whole browser, or a device that lost power, where the
 *    browser restores the tab's sessionStorage afterwards;
 *  - a tab opened with a copy of this one's sessionStorage (duplicated, or
 *    `window.open` with its opener) while this one is on screen.
 *
 * The `navigation` tag sorts these out: in Chromium 148 a killed tab that is
 * reloaded says `reload`, and a copied one `navigate` (2026-12-24).
 *
 * What it misses: a page killed in the background (the marker is off by
 * then, and the player was not looking), one killed before Angular started,
 * and a browser that refuses sessionStorage.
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
        if (left) void stamped.then(() => this.report(left));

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
        this.destroyRef.onDestroy(() => {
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

    private mark(): void {
        if (!this.onScreen()) return;
        const marker = JSON.stringify(this.now());
        if (marker === this.written) return;
        try {
            this.document.defaultView?.sessionStorage.setItem(TAB_CRASH_MARKER_KEY, marker);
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

    private report(left: TabCrashMarker): void {
        this.crashReports.captureDegradation(TAB_CRASH_REPORT.where, TAB_CRASH_REPORT.message, {
            scene: left.scene,
            orientation: left.orientation,
            pixel_ratio: left.pixelRatio,
            build: left.build,
            navigation: this.navigationType(),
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
