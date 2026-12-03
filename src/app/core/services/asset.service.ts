import { Injectable, isDevMode } from '@angular/core';
import { environment } from '../../../environments/environment';
import { devFlag } from '../../shared/lib/util/debug-query';

/**
 * localStorage key holding the asset-base override (doc 30 §3.4). Set with
 * `?assets=http://localhost:8788`, cleared with a bare `?assets=`.
 */
export const ASSET_BASE_OVERRIDE_KEY = 'pmd-asset-base';

/** The narrow slice of `Storage` the override needs (specs pass a fake). */
export interface AssetBaseStorage {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
    removeItem(key: string): void;
}

export interface AssetBaseResolution {
    /** The base URL to join every asset path onto. */
    base: string;
    /** Non-null only when an override is in force — the debug menu shows it. */
    override: string | null;
}

/** Trailing slashes are joined back on in `getAssetUrl`; never keep two. */
function normalizeBase(value: string): string {
    return value.trim().replace(/\/+$/, '');
}

/**
 * Resolve the asset base from the environment plus the debug override.
 *
 * Pure so the gate is testable without a `vi.mock('@angular/core')`: the
 * one thing this MUST get right is that a production build with no flag (`?dev`, alias `?debug`)
 * ignores the override completely — including a `pmd-asset-base` left in
 * localStorage by an earlier dev session on the same origin. A stale key
 * silently pointing a real player's client at `localhost:8788` would be a
 * blank game, so the gate is checked before the storage read, not after.
 *
 * `?assets=<url>` persists (so a reload, or the scene transitions that
 * follow one, keep pointing at the staging server); `?assets=` with an
 * empty value clears it. No `assets` param at all leaves the stored value
 * alone and uses it.
 */
export function resolveAssetBase(opts: {
    /** `window.location.search`, including the leading `?`. */
    search: string;
    storage: AssetBaseStorage | null;
    devMode: boolean;
    fallback: string;
}): AssetBaseResolution {
    const fallback = normalizeBase(opts.fallback ?? '');
    const params = new URLSearchParams(opts.search);
    if (!opts.devMode && !devFlag(opts.search)) return { base: fallback, override: null };

    const param = params.get('assets');
    if (param !== null) {
        const value = normalizeBase(param);
        try {
            if (value) opts.storage?.setItem(ASSET_BASE_OVERRIDE_KEY, value);
            else opts.storage?.removeItem(ASSET_BASE_OVERRIDE_KEY);
        } catch {
            /* private mode / storage disabled — the override still applies this session */
        }
        return value ? { base: value, override: value } : { base: fallback, override: null };
    }

    let stored: string | null = null;
    try {
        stored = opts.storage?.getItem(ASSET_BASE_OVERRIDE_KEY) ?? null;
    } catch {
        stored = null;
    }
    const value = stored ? normalizeBase(stored) : '';
    return value ? { base: value, override: value } : { base: fallback, override: null };
}

/**
 * Service to handle loading assets from either local or CDN sources
 * depending on the environment configuration.
 *
 * This is the ONLY URL joiner in the app — the override below is what lets
 * the owner judge staged assets (`pipeline/bin/serve-staging.sh`) before
 * they are uploaded, so nothing may bypass it with its own `environment`
 * read. See `docs/asset-cdn.md`.
 */
@Injectable({
    providedIn: 'root',
})
export class AssetService {
    private readonly assetBaseUrl: string;
    private readonly override: string | null;

    constructor() {
        // Read ONCE, at construction: this is a root singleton, so every
        // consumer sees one base for the life of the page even if the URL
        // is rewritten later (the router drops query params on navigation).
        const resolved = resolveAssetBase({
            search: typeof window === 'undefined' ? '' : window.location.search,
            storage: typeof window === 'undefined' ? null : safeLocalStorage(),
            devMode: isDevMode(),
            fallback: environment.assetBaseUrl,
        });
        this.assetBaseUrl = resolved.base;
        this.override = resolved.override;
        if (this.override) {
            console.warn(`[Assets] base overridden → ${this.override} (?assets= to clear)`);
        }
    }

    /**
     * The staging base in force, or null when assets come from the
     * configured CDN. The Dev tools hub renders this so an override can
     * never be forgotten about.
     */
    getBaseOverride(): string | null {
        return this.override;
    }

    /**
     * Get the full URL for any asset
     * @param path The relative path to the asset (e.g., 'sprites/0001/0000/Walk-Anim.png')
     * @returns The complete URL to the asset
     *
     * An absolute http(s) URL is returned as it is: a caller that already
     * resolved one (the square preview's local base, `SquarePaintingService.url`)
     * hands it through code that joins every path onto the base.
     */
    getAssetUrl(path: string): string {
        if (/^https?:\/\//i.test(path)) return path;
        const base = (this.assetBaseUrl || '').replace(/\/+$/, '');
        // The same rule for a same-origin base (`/assets-local`, the dev and
        // community builds): a path already under it was resolved once, and
        // joining it again asked for `/assets-local/assets-local/…` (the
        // square's base.png, 2026-12-03).
        if (base.startsWith('/') && path.startsWith(`${base}/`)) return path;
        // Remove any leading slashes to ensure consistent path joining
        const clean = path.replace(/^\/+/, '');
        return base ? `${base}/${clean}` : `/assets/${clean}`;
    }
}

/** localStorage throws outright in some privacy modes — never at boot. */
function safeLocalStorage(): AssetBaseStorage | null {
    try {
        return window.localStorage;
    } catch {
        return null;
    }
}
