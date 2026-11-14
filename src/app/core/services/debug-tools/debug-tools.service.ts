import {
    DestroyRef,
    Injectable,
    InjectionToken,
    Injector,
    type ProviderToken,
    effect,
    inject,
    isDevMode,
    signal,
    untracked,
} from '@angular/core';
import { environment } from '../../../../environments/environment';
import { debugQuery, devQuery } from '../../../shared/lib/debug/debug-query';
import { spriteLoadMeter } from '../../../shared/lib/dungeon/dungeon-player/sprite-load-meter';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { CrashReportService } from '../crash-report/crash-report.service';
import { pmdApiFetch } from '../../../shared/lib/http/pmd-api';
import { TestApiHooks, type TestApiHookSink } from '../test-api/test-api-hooks.service';

/**
 * The permission that makes an account an admin, as api-time's catalogue
 * names it (`AdminPermission` in `@singularity/contracts`). It is the one
 * client-time's `AdminGuard` opens `/admin` on. A string here rather than an
 * import: the contracts package's root carries zod, and this is one
 * membership test.
 */
export const ADMIN_ACCESS_PERMISSION = 'admin:access';

/**
 * Whether this is a non-production build (dev, e2e). Such a build waives the
 * ADMIN half of the gate, so local work needs no sign-in. A token, not a
 * direct `environment` read, so a spec can stand in a production build.
 */
export const DEBUG_TOOLS_DEV_BUILD = new InjectionToken<boolean>('DEBUG_TOOLS_DEV_BUILD', {
    providedIn: 'root',
    factory: () => !environment.production,
});

/**
 * Whether `__pmdTestApi` goes up at boot with no `?debug`: a dev build, or the
 * e2e build (`environment.debugHooks`), which is optimised and so is not
 * `isDevMode()`. Any other build opens it only behind
 * {@link debugToolsAllowed}. A token so a spec can stand in either build.
 */
export const TEST_API_BUILD = new InjectionToken<boolean>('TEST_API_BUILD', {
    providedIn: 'root',
    factory: () => isDevMode() || environment.debugHooks,
});

/** The loaded test API: what `TestApiHooks` reports to, and its installer. */
export interface LoadableTestApi extends TestApiHookSink {
    install(): void;
}

/**
 * Fetches the test API's chunk and resolves its service (audit PMD-06).
 *
 * The ONE reference to `test-api.service.ts` outside its own folder, and a
 * dynamic `import()`, so the ~4,800-line file is a lazy chunk that only a dev
 * build, the e2e build or an admin under `?debug` ever downloads.
 * `test-api-chunk.spec.ts` holds that. It resolves the service's TOKEN, not
 * an instance: the chunk lands a moment later, and only the caller knows
 * whether its injector is still alive by then. A token so a spec can count
 * loads.
 */
export const TEST_API_LOADER = new InjectionToken<() => Promise<ProviderToken<LoadableTestApi>>>(
    'TEST_API_LOADER',
    {
        providedIn: 'root',
        factory: () => async () => (await import('../test-api/test-api.service')).TestApiService,
    },
);

/** What the gate is decided on. */
export interface DebugToolsGate {
    /** The page was opened with `?debug` (`debugQuery()`). */
    readonly debugMode: boolean;
    /** A non-production build: see {@link DEBUG_TOOLS_DEV_BUILD}. */
    readonly devBuild: boolean;
    /** The signed-in account holds {@link ADMIN_ACCESS_PERMISSION}. */
    readonly admin: boolean;
}

/**
 * THE rule for the developer tools (owner, 2026-10-12): debug mode is on AND
 * the player is a signed-in admin. A non-production build waives the admin
 * half and keeps the `?debug` half, so a dev build plays like production
 * until `?debug` is asked for, exactly as it did before the admin half.
 */
export function debugToolsAllowed(gate: DebugToolsGate): boolean {
    return gate.debugMode && (gate.devBuild || gate.admin);
}

/** What the developer settings are decided on: `?dev` instead of `?debug`. */
export interface DevSettingsGate {
    /** The page was opened with `?dev` (`devQuery()`). */
    readonly devMode: boolean;
    readonly devBuild: boolean;
    readonly admin: boolean;
}

/**
 * THE rule for the developer settings (owner, 2026-10-20): `?dev` in the URL
 * AND a signed-in admin — the same shape as {@link debugToolsAllowed}, and a
 * non-production build waives the admin half for the same reason. These are
 * Settings rows that preview art or layout the owner has not made the
 * default (the square v3 preview), so a player never sees
 * one and a stored choice behind a closed gate is ignored.
 */
export function devSettingsAllowed(gate: DevSettingsGate): boolean {
    return gate.devMode && (gate.devBuild || gate.admin);
}

/** What the sprite viewer is decided on: either flag, the build, the admin grant. */
export interface SpriteViewerGate extends DebugToolsGate {
    /** The page was opened with `?dev` (`devQuery()`). */
    readonly devMode: boolean;
}

/**
 * THE rule for the sprite viewer (owner request 2026-11-14), reached from
 * the F3 menu and from Settings under `?dev`: a dev or e2e build opens it,
 * as it opens the F3 menu, with no flag at all; a production build opens it
 * only for a signed-in admin under `?debug` or `?dev`. A player never does.
 */
export function spriteViewerAllowed(gate: SpriteViewerGate): boolean {
    return gate.devBuild || ((gate.debugMode || gate.devMode) && gate.admin);
}

/** The slice of `GET /admin/rbac/me` this reads. */
interface RbacMe {
    permissions?: unknown;
}

/**
 * The single gate for every developer tool: the dungeon's debug hotkeys
 * (ESC generator, P species swap, N/G floor skips), the tile-grid overlay,
 * the O offset-point overlay, district placeholder markers and click logger,
 * the F3 debug menu, and `__pmdTestApi` in a production build — which is
 * loaded from here, as its own chunk, once the gate opens
 * ({@link DebugToolsService.installTestApi}).
 *
 * ## Where "admin" comes from
 *
 * `/auth/current-user` carries no role or permission. The API reports them on
 * `GET /admin/rbac/me`, which answers ANY signed-in user (an empty list for
 * someone with no role, never a 403), and client-time's `AdminPermissionsService`
 * / `AdminGuard` decide on that same answer. This asks it with the player's
 * existing cookie session, keyed to `PmdAuthService.user()`: each signed-in
 * user starts one load, and signing out drops the grant at once.
 *
 * It is only asked when it can matter — a production build opened with
 * `?debug` or `?dev` — so a player's boot never makes the request at all.
 *
 * A failed load grants nothing. Nothing here is a security boundary (the
 * tools change only the player's own local game); it keeps them out of a
 * player's hands.
 */
@Injectable({ providedIn: 'root' })
export class DebugToolsService {
    private readonly auth = inject(PmdAuthService);
    private readonly devBuild = inject(DEBUG_TOOLS_DEV_BUILD);
    private readonly testApiBuild = inject(TEST_API_BUILD);
    private readonly loadTestApiChunk = inject(TEST_API_LOADER);
    private readonly testApiHooks = inject(TestApiHooks);
    private readonly injector = inject(Injector);
    /** The injector went down (an app or a spec torn down) while a load was in flight. */
    private destroyed = false;
    /** The test API's load, once started (a failed one clears it for a retry). */
    private testApiLoad: Promise<void> | null = null;

    private readonly _admin = signal(false);
    /** The signed-in account is an admin, as `/admin/rbac/me` answered. */
    readonly admin = this._admin.asReadonly();

    constructor() {
        inject(DestroyRef).onDestroy(() => (this.destroyed = true));
        effect(() => {
            const userId = this.auth.user()?.id ?? null;
            untracked(() => {
                this._admin.set(false);
                if (userId !== null && !this.devBuild && (debugQuery() || devQuery())) {
                    void this.loadAdmin(userId);
                }
            });
        });
    }

    /**
     * May the developer tools be used right now? Reads the URL and the admin
     * grant on every call, so a handler that asks at press time is never
     * holding an answer from before `/admin/rbac/me` landed.
     */
    canUseDebugTools(): boolean {
        return debugToolsAllowed({
            debugMode: debugQuery(),
            devBuild: this.devBuild,
            admin: this._admin(),
        });
    }

    /**
     * May the developer settings be shown right now (`devSettingsAllowed`)?
     * A signal read, so a template asking it re-renders when
     * `/admin/rbac/me` lands; the URL half is read on every call.
     */
    canUseDevSettings(): boolean {
        return devSettingsAllowed({
            devMode: devQuery(),
            devBuild: this.devBuild,
            admin: this._admin(),
        });
    }

    /**
     * May the sprite viewer be opened right now (`spriteViewerAllowed`)? A
     * signal read, like `canUseDevSettings`, so a button asking it re-renders
     * when `/admin/rbac/me` lands.
     */
    canUseSpriteViewer(): boolean {
        return spriteViewerAllowed({
            debugMode: debugQuery(),
            devMode: devQuery(),
            devBuild: this.devBuild,
            admin: this._admin(),
        });
    }

    /**
     * Put `window.__pmdTestApi` up when its gate is open (called once, from
     * `AppComponent`'s constructor).
     *
     * - A dev or e2e build ({@link TEST_API_BUILD}) loads it at once. The
     *   sprite meter is switched on synchronously first, so the first scene
     *   entry is measured even though the chunk lands a moment later.
     * - Any other build loads it only behind {@link canUseDebugTools}: an
     *   admin under `?debug`, whose grant lands a round trip after boot, so
     *   this waits for it. Without `?debug` there is nothing to wait for, and
     *   the chunk is never fetched.
     *
     * Either way the API is attached to `TestApiHooks` once installed, and
     * the hooks replay the floor that is already playing.
     */
    installTestApi(): void {
        if (this.testApiBuild) {
            spriteLoadMeter.install(true);
            this.loadTestApi();
            return;
        }
        if (!debugQuery()) return;
        const gate = effect(
            () => {
                if (!this.canUseDebugTools()) return;
                untracked(() => this.loadTestApi(() => gate.destroy()));
            },
            { injector: this.injector },
        );
    }

    private loadTestApi(onLoaded?: () => void): void {
        if (this.testApiLoad) return;
        const load = this.loadTestApiChunk().then(token => {
            if (this.destroyed) return;
            const api = this.injector.get(token);
            api.install();
            this.testApiHooks.attach(api);
            onLoaded?.();
        });
        this.testApiLoad = load;
        load.catch((error: unknown) => {
            // A chunk that failed to load (a deploy mid-session) may be asked
            // for again the next time the gate re-opens.
            if (this.testApiLoad === load) this.testApiLoad = null;
            if (this.destroyed) return;
            this.injector.get(CrashReportService).reportRejection('debug-tools/test-api')(error);
        });
    }

    private async loadAdmin(userId: number): Promise<void> {
        let admin = false;
        try {
            if (!this.auth.isSignedIn()) return;
            const res = await pmdApiFetch('/admin/rbac/me', {}, this.auth);
            if (!res.ok) return;
            const body = (await res.json()) as RbacMe;
            admin =
                Array.isArray(body.permissions) &&
                body.permissions.includes(ADMIN_ACCESS_PERMISSION);
        } catch {
            /* unreachable or malformed: grants nothing */
        }
        // An answer for a user who has since signed out (or been replaced)
        // is about somebody else.
        if (this.auth.user()?.id === userId) this._admin.set(admin);
    }
}
