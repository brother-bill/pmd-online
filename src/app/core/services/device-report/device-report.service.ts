import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, InjectionToken, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { merge } from 'rxjs';

import { BALANCE } from '../../../shared/config/balance.config';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { BuildVersionService } from '../build-version/build-version.service';
import { GraphicsSettingsService } from '../graphics/graphics-settings.service';
import { deviceReportHeader, type DeviceFacts } from './device-report';

/**
 * Which picture the player has the home views in: `3d` when the room or the
 * camp opens in 3D, `2d` when both are 2D, null when nothing says (a spec).
 * The home feature owns those choices, so it is a seam
 * (`provideDeviceReportView`, called in `app.config.ts`).
 */
export type DeviceReportView = () => '2d' | '3d' | null;

export const DEVICE_REPORT_VIEW = new InjectionToken<DeviceReportView>('DEVICE_REPORT_VIEW', {
    providedIn: 'root',
    factory: () => () => null,
});

/** What the GPU probe reads: can the device draw the 3D views, and its renderer string ('' where hidden). */
export interface DeviceGpu {
    readonly webgl2: boolean;
    readonly renderer: string;
}

/**
 * The device's GPU, read once a session, or null when nothing says (a spec).
 * The probe is one trial WebGL2 context, released at once, and the renderer
 * the string the 3D views pick their graphics preset from. It is a seam the
 * home feature fills (`provideDeviceReportView`, from its main-chunk gate
 * `home-3d-capability.ts`), because the trial lives in `shared/lib/three`,
 * which a boot-time core service may not import (`lakeside-chunk.spec.ts`).
 */
export const DEVICE_REPORT_GPU = new InjectionToken<() => DeviceGpu | null>('DEVICE_REPORT_GPU', {
    providedIn: 'root',
    factory: () => () => null,
});

/** The part of `navigator` the report reads. */
export interface DeviceReportNavigator {
    readonly maxTouchPoints?: number;
    getGamepads?(): readonly (Gamepad | null)[];
    readonly userAgentData?: {
        getHighEntropyValues?(hints: string[]): Promise<{ platformVersion?: unknown }>;
    };
    readonly storage?: {
        persisted?(): Promise<boolean>;
    };
}

/** The part of `window` the report reads; `document.defaultView` in the app, a stand-in in a spec. */
export interface DeviceReportWindow {
    readonly innerWidth: number;
    readonly innerHeight: number;
    readonly devicePixelRatio: number;
    readonly navigator: DeviceReportNavigator;
    addEventListener(type: 'gamepadconnected', listener: () => void): void;
    removeEventListener(type: 'gamepadconnected', listener: () => void): void;
}

export const DEVICE_REPORT_WINDOW = new InjectionToken<DeviceReportWindow | null>('DEVICE_REPORT_WINDOW', {
    providedIn: 'root',
    factory: () => inject(DOCUMENT).defaultView as unknown as DeviceReportWindow | null,
});

/**
 * Did api-time get as far as recording the report? It records in an
 * interceptor that runs after the session guard, before the handler, so
 * any answer from the handler means it did, a 4xx included (a `GET
 * /pmd/save` with no cloud save is a 404). Not when the guard refused it
 * (401, 403, a rate limit's 429), not with no answer, and not from a 5xx,
 * which may be the proxy in front.
 */
export function deviceReportRecorded(status: number): boolean {
    return status >= 200 && status < 500 && status !== 401 && status !== 403 && status !== 429;
}

/**
 * When the device report rides on a request, and what it says
 * (`device-report.ts` for the format; api-time's `pmd/devices/README.md`
 * for what is kept, and for how long).
 *
 * **When.** On the first signed-in `/pmd` request of each account session
 * (whichever of the boot cloud sync's `GET /pmd/save` and the Helper
 * badge's `GET /pmd/players/me` goes first), and again on the first one at
 * least `BALANCE.deviceReport.intervalMs` (30 minutes) after the last report
 * the server recorded. `deviceReportInterceptor` asks `claim()` before each
 * such request and calls `settle()` when it ends. One request carries it at
 * a time, and a report that did not land (no answer, a refused session) is
 * due again on the next request. A new account session, here or in another
 * tab, starts the clock over, so each account gets its report. Never for a
 * guest: `claim()` is false whenever `isSignedIn()` is.
 *
 * **What.** Read at the moment of the request, so a resized window or a new
 * graphics preset is reported as it is now. The GPU probe makes one trial
 * context, once a session. The platform version is the one async read
 * (`userAgentData.getHighEntropyValues`), started in `start()` so it has
 * long answered by the first report, and waited for at most
 * `BALANCE.deviceReport.platformVersionWaitMs`. `navigator.storage.persisted()`
 * (iPhone audit A2/T5: is a granted `persist()` what keeps an iPhone's save
 * past Safari's 7 days?) is read at the moment of each report, under the same
 * bound, because `StoragePersistenceService` may have been granted it since.
 */
@Injectable({ providedIn: 'root' })
export class DeviceReportService {
    private readonly auth = inject(PmdAuthService);
    private readonly build = inject(BuildVersionService);
    private readonly graphics = inject(GraphicsSettingsService);
    private readonly view = inject(DEVICE_REPORT_VIEW);
    private readonly readGpu = inject(DEVICE_REPORT_GPU);
    private readonly win = inject(DEVICE_REPORT_WINDOW);
    private readonly destroyRef = inject(DestroyRef);

    /** When the server last recorded a report this account session, or null before it has. */
    private lastRecordedAt: number | null = null;
    private inFlight = false;
    private started = false;
    private gamepadSeen = false;
    /** The probe's answer, once read; undefined before. */
    private gpu: DeviceGpu | null | undefined;
    private platformVersion: Promise<string | null> = Promise.resolve(null);

    private readonly onGamepad = (): void => {
        this.gamepadSeen = true;
    };

    /** Arms the gamepad listener, asks for the platform version and follows the account session. Once. */
    start(): void {
        if (this.started) return;
        this.started = true;
        this.win?.addEventListener('gamepadconnected', this.onGamepad);
        this.destroyRef.onDestroy(() => this.win?.removeEventListener('gamepadconnected', this.onGamepad));
        this.platformVersion = this.askPlatformVersion();
        merge(this.auth.sessionStarted$, this.auth.sessionChangedElsewhere$)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(() => {
                this.lastRecordedAt = null;
            });
    }

    /** Is a report due on the request about to go out? True reserves it: that request carries it, and `settle()` must follow. */
    claim(now: number = Date.now()): boolean {
        if (this.inFlight || !this.auth.isSignedIn()) return false;
        if (this.lastRecordedAt !== null && now - this.lastRecordedAt < BALANCE.deviceReport.intervalMs) return false;
        this.inFlight = true;
        return true;
    }

    /** The request that carried the claimed report ended; `recorded` when the server got it (`deviceReportRecorded`). */
    settle(recorded: boolean, now: number = Date.now()): void {
        this.inFlight = false;
        if (recorded) this.lastRecordedAt = now;
    }

    /** The header's value as the device stands now. Never rejects. */
    async header(): Promise<string> {
        const [platformVersion, persisted] = await Promise.all([this.bounded(this.platformVersion), this.bounded(this.readPersisted())]);
        return deviceReportHeader({ ...this.facts(), platformVersion, persisted });
    }

    /** Everything but the platform version: synchronous reads. */
    facts(): DeviceFacts {
        const win = this.win;
        const gpu = this.probeGpu();
        const pads = this.readGamepads();
        return {
            viewportWidth: win?.innerWidth ?? null,
            viewportHeight: win?.innerHeight ?? null,
            pixelRatio: win?.devicePixelRatio ?? null,
            touch: typeof win?.navigator.maxTouchPoints === 'number' ? win.navigator.maxTouchPoints > 0 : null,
            gamepad: this.gamepadSeen || pads,
            webglRenderer: gpu && gpu.renderer !== '' ? gpu.renderer : null,
            preset: this.preset(gpu),
            appVersion: this.build.version(),
        };
    }

    /** `2d`, or `3d-<preset>` (`3d-custom` for a Custom row); null when the view is not known. */
    private preset(gpu: DeviceGpu | null): string | null {
        const view = this.view();
        if (view === null) return null;
        if (view === '2d' || gpu?.webgl2 === false) return '2d';
        return `3d-${this.graphics.preset() ?? 'custom'}`;
    }

    private probeGpu(): DeviceGpu | null {
        if (this.gpu !== undefined) return this.gpu;
        try {
            this.gpu = this.readGpu();
        } catch {
            this.gpu = { webgl2: false, renderer: '' };
        }
        return this.gpu;
    }

    /** A pad the browser already exposes counts too (it exposes one only after a press, which fires the event). */
    private readGamepads(): boolean {
        try {
            const pads = this.win?.navigator.getGamepads?.() ?? [];
            return Array.from(pads).some(pad => pad !== null);
        } catch {
            return false;
        }
    }

    private async askPlatformVersion(): Promise<string | null> {
        try {
            const values = await this.win?.navigator.userAgentData?.getHighEntropyValues?.(['platformVersion']);
            const version = values?.platformVersion;
            return typeof version === 'string' && version !== '' ? version : null;
        } catch {
            return null;
        }
    }

    /** `navigator.storage.persisted()`, or null where there is none or it throws. Never rejects. */
    private async readPersisted(): Promise<boolean | null> {
        try {
            const persisted = await this.win?.navigator.storage?.persisted?.();
            return typeof persisted === 'boolean' ? persisted : null;
        } catch {
            return null;
        }
    }

    /** `read`'s answer, or null once `BALANCE.deviceReport.platformVersionWaitMs` has passed. */
    private bounded<T>(read: Promise<T | null>): Promise<T | null> {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const timeout = new Promise<null>(resolve => {
            timer = setTimeout(() => resolve(null), BALANCE.deviceReport.platformVersionWaitMs);
        });
        return Promise.race([read, timeout]).finally(() => clearTimeout(timer));
    }
}
