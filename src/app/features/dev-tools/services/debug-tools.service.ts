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
import { NavigationEnd, Router } from '@angular/router';
import { DevToolsAccessSchema } from '@singularity/pmd-contracts';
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
import { isRecord } from '../../../shared/lib/util/is-record';
import { TestApiHooks, type TestApiHookSink } from './test-api-hooks.service';
import { isPmdDexLoaded, loadPmdDex } from '../../../shared/lib/pokemon-data/pmd-generations';

/**
 * api-time's answer to "may this player open the Dev tools?"
 * (`pmdGetDevToolsAccess`, `{ devTools: boolean }`, ticket #4454): true when
 * the account holds the admin permission `admin:access`. It is outside
 * `/admin` on purpose. api-time's admin origin check refuses every cookie
 * `/admin` request from pmd-online.com, so the game never calls an `/admin`
 * route (it used to ask `GET /admin/rbac/me`, and production admins got a
 * 403 `admin_origin_not_allowed`, owner report 2026-11-20).
 */
export const DEV_TOOLS_ACCESS_PATH = '/pmd/dev-tools';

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
    /** The signed-in account is an admin: {@link DEV_TOOLS_ACCESS_PATH} answered `devTools: true`. */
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

/**
 * Why the last {@link DEV_TOOLS_ACCESS_PATH} load granted nothing, when it was
 * not a plain `devTools: false`: `status` is a refusal (a 401 the renewal
 * could not fix, a 429 from its throttle, a 5xx), with api-time's error
 * `code` when the body carried one; `malformed` a 2xx whose body is not the
 * contract's shape; `network` no answer. Said once on the console, never on
 * screen: a player under the flag must not be shown anything either.
 */
export type AdminGrantFailure =
    | { readonly kind: 'status'; readonly status: number; readonly code: string | null }
    | { readonly kind: 'malformed'; readonly status: number }
    | { readonly kind: 'network' };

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
 * `/auth/current-user` carries no role or permission. api-time answers the
 * one question the game has on `GET /pmd/dev-tools` ({@link
 * DEV_TOOLS_ACCESS_PATH}): `devTools` is true when the account holds
 * `admin:access`, the permission client-time's `AdminGuard` opens `/admin`
 * on, and it says nothing else about the account's roles. It answers any
 * signed-in user. This asks it with the player's existing cookie session,
 * keyed to `PmdAuthService.user()`: each signed-in user starts one load, and
 * signing out drops the grant at once. No `/admin` route is ever called from
 * the game: api-time's admin origin check refuses them all from this site.
 *
 * It is only asked when it can matter, a production build opened with the
 * flag, so a player's boot never makes the request at all.
 *
 * ## The flag lasts the page (owner report 2026-11-20)
 *
 * The flag is the one the page was LOADED with, kept for as long as the page
 * is up ({@link flagGiven}), not re-read from the address bar alone: a router
 * navigation, or anything else that rewrites the URL without the query, does
 * not close the gate or leave an admin's grant unasked. A flag that turns up
 * later on a router navigation counts from then on too. One that is put on
 * the address bar by hand with `history.replaceState` (the e2e specs about
 * the hub do, and take it off again) is still read live, so it shuts again
 * when it is taken off, as those specs need. A reload without it is a page
 * without it.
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
    /** The signed-in account is an admin, as `GET /pmd/dev-tools` answered. */
    readonly admin = this._admin.asReadonly();
    private readonly _adminFailure = signal<AdminGrantFailure | null>(null);
    /** Why the last `GET /pmd/dev-tools` load granted nothing, if it was refused or unanswered. */
    readonly adminFailure = this._adminFailure.asReadonly();

    /**
     * The flag was on the page's URL at boot, or on a router navigation
     * since. It stays true for the page's life ({@link flagGiven}).
     */
    private readonly flagSeen = signal(devFlag());

    private readonly _toggles = signal<DevToolToggleState>(readDevToolToggles(devToolStorage()));
    private readonly _hubOpen = signal(false);
    private readonly _hubMinimized = signal(false);

    constructor() {
        const destroyRef = inject(DestroyRef);
        destroyRef.onDestroy(() => (this.destroyed = true));
        // A flag that arrives on a router navigation counts from then on.
        const navigations = inject(Router).events.subscribe(event => {
            if (event instanceof NavigationEnd && devFlag()) this.flagSeen.set(true);
        });
        destroyRef.onDestroy(() => navigations.unsubscribe());
        // The grant is asked for each signed-in user once the flag is given,
        // whichever came first.
        effect(() => {
            const userId = this.auth.user()?.id ?? null;
            const flag = this.flagSeen();
            untracked(() => {
                this._admin.set(false);
                this._adminFailure.set(null);
                if (userId !== null && !this.devBuild && flag) {
                    void this.loadAdmin(userId);
                }
            });
        });
        // Netcode console logging follows its switch (and the gate).
        effect(() => setMpLogConsole(this.isOn('netcodeLog')));
    }

    /**
     * Was the developer flag given: on the URL the page loaded with (or a
     * router navigation since), which lasts the page, or on the URL now?
     */
    flagGiven(): boolean {
        return this.flagSeen() || devFlag();
    }

    /**
     * May the developer tools be used right now ({@link devToolsAllowed})?
     * Reads the flag ({@link flagGiven}) and the admin grant as signals, so
     * a template asking it re-renders when `GET /pmd/dev-tools` lands, and a
     * handler that asks at press time is never holding an older answer.
     */
    canUseDevTools(): boolean {
        return devToolsAllowed({
            flag: this.flagGiven(),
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

    /**
     * Is the hub folded to its tab (owner playtest 2026-11-21: "should be
     * wider, with option to minimize/close")? While it is, the panel is
     * down and the game has the keys and the pad again ({@link hubOpen} is
     * false); the tab opens it as it was. Never true behind a closed gate.
     */
    readonly hubMinimized = computed(() => this._hubMinimized() && this.canUseDevTools());

    /**
     * Open the hub (F3, Settings → Dev tools, the main menu's corner, its tab).
     * False behind a closed gate. Its panels read the Pokémon dex, a chunk off
     * the boot path (PMD-04), so from the title, before that chunk is in,
     * the hub opens when it lands.
     */
    openHub(): boolean {
        if (!this.canUseDevTools()) return false;
        if (!isPmdDexLoaded()) {
            loadPmdDex().then(() => this.openHub(), () => undefined);
            return true;
        }
        this._hubMinimized.set(false);
        this._hubOpen.set(true);
        return true;
    }

    /** Close the hub, tab and all. */
    closeHub(): void {
        this._hubOpen.set(false);
        this._hubMinimized.set(false);
    }

    /** Fold the open hub to its tab. Nothing to fold when it is not up. */
    minimizeHub(): void {
        if (!this.hubOpen()) return;
        this._hubOpen.set(false);
        this._hubMinimized.set(true);
    }

    /** F3: open (from shut or from the tab) or close. */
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
     *   this waits for it. Without the flag and an admin's grant the gate
     *   never opens, and the chunk is never fetched.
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
        let failure: AdminGrantFailure | null = null;
        try {
            if (!this.auth.isSignedIn()) return;
            const res = await pmdApiFetch(DEV_TOOLS_ACCESS_PATH, {}, this.auth);
            if (!res.ok) {
                failure = { kind: 'status', status: res.status, code: await refusalCode(res) };
            } else {
                const parsed = DevToolsAccessSchema.safeParse(await readJson(res));
                if (parsed.success) admin = parsed.data.devTools;
                else failure = { kind: 'malformed', status: res.status };
            }
        } catch {
            /* unreachable: grants nothing */
            failure = { kind: 'network' };
        }
        // An answer for a user who has since signed out (or been replaced)
        // is about somebody else.
        if (this.auth.user()?.id !== userId) return;
        this._admin.set(admin);
        this._adminFailure.set(failure);
        // The flag was given and the grant could not be read: say why where
        // whoever typed the flag can look, and nowhere a player is shown.
        if (failure) console.warn(adminFailureLine(failure));
    }
}

/** A body read as JSON, or undefined when it is not JSON. */
async function readJson(res: Response): Promise<unknown> {
    try {
        return (await res.json()) as unknown;
    } catch {
        return undefined;
    }
}

/** The `code` of an api-time error body, if it has one. */
async function refusalCode(res: Response): Promise<string | null> {
    const body = await readJson(res);
    const code = isRecord(body) ? body['code'] : undefined;
    return typeof code === 'string' ? code : null;
}

/** The console line for a grant that could not be read. */
export function adminFailureLine(failure: AdminGrantFailure): string {
    const route = `GET ${DEV_TOOLS_ACCESS_PATH}`;
    switch (failure.kind) {
        case 'status': {
            const code = failure.code ? ` ${failure.code}` : '';
            return `[dev-tools] ${route} refused (${failure.status}${code}): no admin grant, so the Dev tools stay shut`;
        }
        case 'malformed':
            return `[dev-tools] ${route} answered ${failure.status} with a body that is not { devTools: boolean }: no admin grant, so the Dev tools stay shut`;
        case 'network':
            return `[dev-tools] ${route} got no answer: no admin grant, so the Dev tools stay shut`;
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
