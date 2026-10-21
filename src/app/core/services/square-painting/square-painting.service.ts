import { Injectable, computed, inject, signal } from '@angular/core';
import { DebugToolsService } from '../debug-tools/debug-tools.service';
import { AssetService } from '../asset.service';
import {
    SQUARE_V3_PAINTING,
    SQUARE_V3_PAINTING_ABOVE,
} from '../../../shared/config/square-painting.config';

/**
 * The toggle's stored choice. Still the key the v2 row wrote: it is the same
 * row and the same preference ("show me the preview square"), so an admin
 * who had v2 on now sees v3.
 */
const STORAGE_KEY = 'pmd:square-v2';

/** `?square-v3-base=<url>`, persisted: where the preview's art comes from before it is on the CDN. */
export const SQUARE_ART_BASE_KEY = 'pmd:square-v3-base';
const SQUARE_ART_BASE_PARAM = 'square-v3-base';

/**
 * Whether the square-v3 pair is on the CDN, as far as this session knows.
 *
 * `unknown` until something asked: the Settings row's probe or a square
 * entry that tried to load it. `missing` sticks for the session, so a square
 * entry never asks for a 404 twice; a reload asks again, which is how a pair
 * the operator uploads mid-session gets picked up.
 */
export type SquarePaintingAvailability = 'unknown' | 'available' | 'missing';

/**
 * Settings → Developer → "Square v3 preview" (owner, 2026-10-20; v3 2026-10-21).
 *
 * The choice between the shipped square (`5327.png`, 944×704) and the v3
 * square (`square-v3.png`, 960×704, its own layout: `square-v3-layout.ts`).
 * Off by default, and the row exists only behind the developer-settings gate
 * (`DebugToolsService.canUseDevSettings`: `?dev` and an admin). A stored
 * "on" behind a closed gate is ignored rather than cleared, so an admin who
 * opens the game without `?dev` plays the square everybody plays, and gets
 * their preview back the next time they ask for it.
 *
 * Persisted per browser in localStorage, like `UiSettingsService`, under
 * its own key: this is not an interface setting and must never travel with
 * one. The square reads `wanted()` when it is entered, so a change applies
 * on the next entry (`HubWorldScene.resolveDescriptor`).
 */
@Injectable({ providedIn: 'root' })
export class SquarePaintingService {
    private readonly tools = inject(DebugToolsService);
    private readonly assets = inject(AssetService);

    private readonly _enabled = signal(readStored());
    /** The preview art's local base, if one was given (see `artBase`). */
    private readonly storedBase = readArtBase(locationSearch());
    private readonly _availability = signal<SquarePaintingAvailability>('unknown');
    private probing?: Promise<void>;

    /** The stored choice, whether or not the gate is open. */
    readonly enabled = this._enabled.asReadonly();
    readonly availability = this._availability.asReadonly();
    /** The pair is known to be absent: the row shows as unavailable. */
    readonly unavailable = computed(() => this._availability() === 'missing');

    /** Does the Settings row exist? `?dev` and an admin (or a dev build). */
    visible(): boolean {
        return this.tools.canUseDevSettings();
    }

    /** Should the square try the repaint on this entry? */
    wanted(): boolean {
        return this.visible() && this._enabled() && this._availability() !== 'missing';
    }

    /**
     * Where the preview's art comes from when it is not the CDN: a local
     * server (`pipeline/bin/serve-staging.sh`-style, CORS `*`) named by
     * `?square-v3-base=http://localhost:8790`, remembered in this browser
     * until `?square-v3-base=` clears it. Only behind the same gate as the
     * row, so a stale base can never reach a player's square; and it moves
     * ONLY the preview's own files (`url`), never the rest of the game's
     * assets the way `?assets=` does.
     */
    artBase(): string | null {
        return this.visible() ? this.storedBase : null;
    }

    /** A preview file's URL: under the local base when there is one, else the CDN. */
    url(path: string): string {
        if (path.startsWith('data:')) return path;
        const base = this.artBase();
        return base ? `${base}/${path.replace(/^\/+/, '')}` : this.assets.getAssetUrl(path);
    }

    setEnabled(value: boolean): void {
        this._enabled.set(value);
        try {
            if (value) localStorage.setItem(STORAGE_KEY, '1');
            else localStorage.removeItem(STORAGE_KEY);
        } catch {
            /* storage full/blocked — the choice stays session-only */
        }
    }

    /** What a square entry learned by loading the pair. */
    markAvailability(available: boolean): void {
        this._availability.set(available ? 'available' : 'missing');
    }

    /**
     * Ask the CDN whether both layers are there, once a session, so the row
     * can say "unavailable" before anybody turns it on. A HEAD per layer: a
     * 404 on either is `missing`. A request that never got an answer (offline,
     * a CORS refusal of HEAD) proves nothing and leaves `unknown`, and the
     * square's own load decides.
     */
    probe(): Promise<void> {
        if (this._availability() !== 'unknown') return Promise.resolve();
        this.probing ??= this.headBoth().finally(() => (this.probing = undefined));
        return this.probing;
    }

    private async headBoth(): Promise<void> {
        try {
            const answers = await Promise.all(
                [SQUARE_V3_PAINTING, SQUARE_V3_PAINTING_ABOVE].map(path =>
                    fetch(this.url(path), { method: 'HEAD' }),
                ),
            );
            // A square entry may have answered while the probe was out.
            if (this._availability() !== 'unknown') return;
            this.markAvailability(answers.every(res => res.ok));
        } catch {
            /* no answer is not a 404 */
        }
    }
}

function readStored(): boolean {
    try {
        return localStorage.getItem(STORAGE_KEY) === '1';
    } catch {
        return false;
    }
}

function locationSearch(): string {
    try {
        return window.location.search;
    } catch {
        return '';
    }
}

/**
 * The local base from the URL (persisting it, or clearing it on an empty
 * value), else the stored one. Read once, when the service is made; whether
 * it is USED is `artBase()`'s gate, asked on every call.
 */
export function readArtBase(search: string): string | null {
    const params = new URLSearchParams(search);
    try {
        if (params.has(SQUARE_ART_BASE_PARAM)) {
            const value = (params.get(SQUARE_ART_BASE_PARAM) ?? '').trim().replace(/\/+$/, '');
            if (/^https?:\/\//i.test(value)) {
                localStorage.setItem(SQUARE_ART_BASE_KEY, value);
                return value;
            }
            localStorage.removeItem(SQUARE_ART_BASE_KEY);
            return null;
        }
        const stored = localStorage.getItem(SQUARE_ART_BASE_KEY);
        return stored && /^https?:\/\//i.test(stored) ? stored : null;
    } catch {
        return null;
    }
}
