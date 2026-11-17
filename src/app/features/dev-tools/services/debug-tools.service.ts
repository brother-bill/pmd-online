import {
    DestroyRef,
    Injectable,
    computed,
    InjectionToken,
    Injector,
    type ProviderToken,
    effect,
    inject,
    isDevMode,
    signal,
    untracked, type Provider } from '@angular/core';
import { COLLIDER_MARKERS } from '../../../core/scenes/base/collider-markers';
import { DEV_TOOLS } from '../../../core/services/dev-state/dev-tools';
import { environment } from '../../../../environments/environment';
import { devFlag } from '../../../shared/lib/util/debug-query';
import { setMpLogConsole } from '../../multiplayer/lib/mp-debug';
import {
    type DevToolToggle,
    type DevToolToggleState,
    devToolStorage,
    readDevToolToggles,
    writeDevToolToggles,
} from '../../../core/services/dev-state/dev-tool-toggles';
import { spriteLoadMeter } from '../../../shared/lib/sprites/sprite-load-meter';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { pmdApiFetch } from '../../../shared/lib/http/pmd-api';
import { TestApiHooks, type TestApiHookSink } from './test-api-hooks.service';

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
 * Whether this is the dev server's build (`ng serve`, `isDevMode()`), which
 * opens the Dev tools with no flag at all (owner 2026-11-14: "it opens and
 * works from F3 in a dev build with no flag"). The e2e build is optimised,
 * so `isDevMode()` is false there and it needs the flag like production
 * does, which keeps the suite playing like a player. Harmless because
 * opening the gate turns no noisy tool on: every overlay and hotkey is a
 * switch, off by default. A token so a spec can stand in either build.
 */
export const DEV_TOOLS_WITHOUT_FLAG = new InjectionToken<boolean>('DEV_TOOLS_WITHOUT_FLAG', {
    providedIn: 'root',
    factory: () => isDevMode() && !environment.production,
});

/**
 * Whether `__pmdTestApi` goes up at boot with no flag: a dev build, or the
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
 * The app shell provides it (`shell/test-api-loader.ts`): that file holds the
 * one `import()` of `test-api.service.ts`, so the ~4,800-line file is a lazy
 * chunk that only a dev build, the e2e build or an admin under the flag ever
 * downloads, and so this gate does not import what it gates (the test API
 * reads this service). It resolves the service's TOKEN, not an instance: the
 * chunk lands a moment later, and only the caller knows whether its injector
 * is still alive by then. A token so a spec can count loads.
 *
 * Unprovided, a load is refused rather than skipped: a build that left the
 * loader out must say so.
 */
export const TEST_API_LOADER = new InjectionToken<() => Promise<ProviderToken<LoadableTestApi>>>(
    'TEST_API_LOADER',
    {
        providedIn: 'root',
        factory: () => () => Promise.reject(new Error('TEST_API_LOADER is not provided (shell/test-api-loader.ts)')),
    },
);

/** What the gate is decided on. */
export interface DevToolsGate {
    /** The page was opened with `?dev` or its alias `?debug` (`devFlag()`). */
    readonly flag: boolean;
    /** The dev server's build: see {@link DEV_TOOLS_WITHOUT_FLAG}. */
    readonly devServer: boolean;
    /** A non-production build: see {@link DEBUG_TOOLS_DEV_BUILD}. */
    readonly devBuild: boolean;
    /** The signed-in account holds {@link ADMIN_ACCESS_PERMISSION}. */
    readonly admin: boolean;
}

/**
 * THE rule for every developer tool (owner, 2026-10-12, made one rule on
 * 2026-11-14): the dev server's build, with or without the flag; otherwise
 * the developer flag is in the URL AND (this is a non-production build, the
 * e2e build, OR the player is a signed-in admin). A player with the flag and
 * no admin role gets nothing.
 */
export function devToolsAllowed(gate: DevToolsGate): boolean {
    return gate.devServer || (gate.flag && (gate.devBuild || gate.admin));
}

/** The slice of `GET /admin/rbac/me` this reads. */
interface RbacMe {
    permissions?: unknown;
}

/**
 * The single gate for every developer tool, and the Dev tools hub's state.
 *
 * Behind {@link canUseDevTools}: the hub itself (F3, Settings → Dev tools,
 * the main menu's corner button), every tool listed in it (the story and map
 * browsers, the sprite viewer, the dungeon's debug hotkeys and overlays,
 * district collider markers, the time-of-day pin, the square's local art
 * folder, the Colosseum preview), and `__pmdTestApi` in a production build,
 * which is loaded from here as its own chunk once the gate opens
 * ({@link DebugToolsService.installTestApi}).
 *
 * The hub's switches (`dev-tool-toggles.ts`) live here too, so a scene
 * and the hub read one state: {@link isOn} is the stored switch AND the gate.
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
 * It is only asked when it can matter, a production build opened with the
 * flag, so a player's boot never makes the request at all.
 *
 * A failed load grants nothing. Nothing here is a security boundary (the
 * tools change only the player's own local game); it keeps them out of a
 * player's hands.
 */
@Injectable({ providedIn: 'root' })
export class DebugToolsService {
    private readonly auth = inject(PmdAuthService);
    private readonly devBuild = inject(DEBUG_TOOLS_DEV_BUILD);
    private readonly devServer = inject(DEV_TOOLS_WITHOUT_FLAG);
    private readonly testApiBuild = inject(TEST_API_BUILD);
    private readonly loadTestApiChunk = inject(TEST_API_LOADER);
    private readonly testApiHooks = inject(TestApiHooks);
    private readonly crashReports = inject(CrashReportService);
    private readonly injector = inject(Injector);
    /** The injector went down (an app or a spec torn down) while a load was in flight. */
    private destroyed = false;
    /** The test API's load, once started (a failed one clears it for a retry). */
    private testApiLoad: Promise<void> | null = null;

    private readonly _admin = signal(false);
    /** The signed-in account is an admin, as `/admin/rbac/me` answered. */
    readonly admin = this._admin.asReadonly();

    private readonly _toggles = signal<DevToolToggleState>(readDevToolToggles(devToolStorage()));
    private readonly _hubOpen = signal(false);

    constructor() {
        inject(DestroyRef).onDestroy(() => (this.destroyed = true));
        effect(() => {
            const userId = this.auth.user()?.id ?? null;
            untracked(() => {
                this._admin.set(false);
                if (userId !== null && !this.devBuild && devFlag()) {
                    void this.loadAdmin(userId);
                }
            });
        });
        // Netcode console logging follows its switch (and the gate).
        effect(() => setMpLogConsole(this.isOn('netcodeLog')));
    }

    /**
     * May the developer tools be used right now ({@link devToolsAllowed})?
     * Reads the URL on every call and the admin grant as a signal, so a
     * template asking it re-renders when `/admin/rbac/me` lands, and a
     * handler that asks at press time is never holding an older answer.
     */
    canUseDevTools(): boolean {
        return devToolsAllowed({
            flag: devFlag(),
            devServer: this.devServer,
            devBuild: this.devBuild,
            admin: this._admin(),
        });
    }

    // ─── the hub's switches ───

    /** Is switch `id` on? Its stored value AND the gate: a closed gate reads every switch as off. */
    isOn(id: DevToolToggle): boolean {
        const stored = this._toggles()[id];
        return stored && this.canUseDevTools();
    }

    /** The stored value alone, for the hub's checkbox. */
    stored(id: DevToolToggle): boolean {
        return this._toggles()[id];
    }

    /** Set switch `id` and remember it in this browser. Refused (false) behind a closed gate. */
    setToggle(id: DevToolToggle, on: boolean): boolean {
        if (!this.canUseDevTools()) return false;
        const next = { ...this._toggles(), [id]: on };
        this._toggles.set(next);
        // Fail-soft: a browser that refuses storage keeps it for the session.
        writeDevToolToggles(devToolStorage(), next);
        return true;
    }

    /** Flip switch `id` (a hotkey); resolves to its new value, or false behind a closed gate. */
    flipToggle(id: DevToolToggle): boolean {
        if (!this.setToggle(id, !this._toggles()[id])) return false;
        return this._toggles()[id];
    }

    // ─── the hub ───

    /** Is the Dev tools hub up? Never true behind a closed gate. */
    readonly hubOpen = computed(() => this._hubOpen() && this.canUseDevTools());

    /** Open the hub (F3, Settings → Dev tools, the main menu's corner). False behind a closed gate. */
    openHub(): boolean {
        if (!this.canUseDevTools()) return false;
        this._hubOpen.set(true);
        return true;
    }

    closeHub(): void {
        this._hubOpen.set(false);
    }

    /** F3: open or close. */
    toggleHub(): boolean {
        if (this.hubOpen()) {
            this.closeHub();
            return true;
        }
        return this.openHub();
    }

    /**
     * Put `window.__pmdTestApi` up when its gate is open (called once, from
     * `AppComponent`'s constructor).
     *
     * - A dev or e2e build ({@link TEST_API_BUILD}) loads it at once. The
     *   sprite meter is switched on synchronously first, so the first scene
     *   entry is measured even though the chunk lands a moment later.
     * - Any other build loads it only behind {@link canUseDevTools}: an
     *   admin under the flag, whose grant lands a round trip after boot, so
     *   this waits for it. Without the flag there is nothing to wait for, and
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
        if (!devFlag()) return;
        const gate = effect(
            () => {
                if (!this.canUseDevTools()) return;
                untracked(() => this.loadTestApi(() => gate.destroy()));
            },
            { injector: this.injector },
        );
    }

    private loadTestApi(onLoaded?: () => void): void {
        if (this.testApiLoad) return;
        const load = this.loadTestApiChunk().then(token => {
            if (this.destroyed) return;
            // eslint-disable-next-line pmd/no-injector-get -- the token is the loaded chunk's, handed in as a value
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
            this.crashReports.reportRejection('debug-tools/test-api')(error);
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

/** Scenes draw their physics bodies while the dev tools' switch is on. Provided once, in `app.config.ts`. */
export function provideColliderMarkers(): Provider {
    return {
        provide: COLLIDER_MARKERS,
        useFactory: () => {
            const tools = inject(DebugToolsService);
            return () => tools.isOn('colliderMarkers');
        },
    };
}

/** The developer tools are this service. Provided once, in `app.config.ts`. */
export function provideDevTools(): Provider {
    return { provide: DEV_TOOLS, useExisting: DebugToolsService };
}
