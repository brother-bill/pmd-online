import { Injectable, InjectionToken, effect, inject, signal, untracked } from '@angular/core';
import { environment } from '../../../../environments/environment';
import { debugQuery, devQuery } from '../../../shared/lib/debug/debug-query';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { bearerHeader, pmdApiUrl } from '../../../shared/lib/http/pmd-api';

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
 * default (the native-density square, doc 42 §13), so a player never sees
 * one and a stored choice behind a closed gate is ignored.
 */
export function devSettingsAllowed(gate: DevSettingsGate): boolean {
    return gate.devMode && (gate.devBuild || gate.admin);
}

/** The slice of `GET /admin/rbac/me` this reads. */
interface RbacMe {
    permissions?: unknown;
}

/**
 * The single gate for every developer tool: the dungeon's debug hotkeys
 * (ESC generator, P species swap, N/G floor skips), the tile-grid overlay,
 * the O offset-point overlay, district placeholder markers and click logger,
 * the F3 debug menu, and `__pmdTestApi` in a production build.
 *
 * ## Where "admin" comes from
 *
 * `/auth/current-user` carries no role or permission. The API reports them on
 * `GET /admin/rbac/me`, which answers ANY signed-in user (an empty list for
 * someone with no role, never a 403), and client-time's `AdminPermissionsService`
 * / `AdminGuard` decide on that same answer. This asks it with the player's
 * existing bearer session, keyed to `PmdAuthService.user()`: each signed-in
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

    private readonly _admin = signal(false);
    /** The signed-in account is an admin, as `/admin/rbac/me` answered. */
    readonly admin = this._admin.asReadonly();

    constructor() {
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

    private async loadAdmin(userId: number): Promise<void> {
        let admin = false;
        try {
            const token = await this.auth.getValidAccessToken();
            if (!token) return;
            const res = await fetch(pmdApiUrl('/admin/rbac/me'), {
                headers: bearerHeader(token),
            });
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
