import { Injectable, computed, inject, isDevMode, signal } from '@angular/core';
import { environment } from '../../../../environments/environment';
import { DebugToolsService } from '../debug-tools/debug-tools.service';
import { AssetService } from '../asset.service';
import {
    SQUARE_V3_PAINTING,
    SQUARE_V3_PAINTING_ABOVE,
} from '../../../shared/config/square-painting.config';
import { parseSquareV4Contract } from '../../scenes/hub-world/square-v4-contract';
import type { SquareV4Contract } from '../../scenes/hub-world/square-v4-contract';
import { SQUARE_V4_CONTRACT, SQUARE_V4_PREFIX } from '../../scenes/hub-world/square-v4-layout';
import { parseSquareV5Contract } from '../../scenes/hub-world/square-v5-contract';
import type { SquareV5Contract } from '../../scenes/hub-world/square-v5-contract';
import { SQUARE_V5_CONTRACT, SQUARE_V5_PREFIX } from '../../scenes/hub-world/square-v5-layout';

/** Which square the Developer row asks for. */
export type SquarePreviewChoice = 'off' | 'v3' | 'v4' | 'v5';
export const SQUARE_PREVIEW_CHOICES: readonly SquarePreviewChoice[] = ['off', 'v3', 'v4', 'v5'];
type Preview = Exclude<SquarePreviewChoice, 'off'>;

/**
 * The row's stored choice. Still the key the v2 row wrote ("1" was "the
 * preview square", which is v3 today), so an admin who had it on keeps v3;
 * v4 stores "v4", v5 "v5".
 */
const STORAGE_KEY = 'pmd:square-v2';

/** `?square-v3-base=<url>`, persisted: where the v3 preview's art comes from before it is on the CDN. */
export const SQUARE_ART_BASE_KEY = 'pmd:square-v3-base';
const SQUARE_ART_BASE_PARAM = 'square-v3-base';
/** `?square-v4-base=<url>`, persisted: a folder holding v4's export (`square-v4.json` and its files). */
export const SQUARE_V4_BASE_KEY = 'pmd:square-v4-base';
const SQUARE_V4_BASE_PARAM = 'square-v4-base';
/** `?square-v5-base=<url>`, persisted: a folder holding v5's export (`square-v5.json` and its files). */
export const SQUARE_V5_BASE_KEY = 'pmd:square-v5-base';
const SQUARE_V5_BASE_PARAM = 'square-v5-base';

/**
 * Whether a preview square is on the CDN, as far as this session knows.
 *
 * `unknown` until something asked: the Settings row's probe or a square
 * entry that tried to load it. `missing` sticks for the session, so a square
 * entry never asks for a 404 twice; a reload asks again, which is how art
 * the operator uploads mid-session gets picked up.
 */
export type SquarePaintingAvailability = 'unknown' | 'available' | 'missing';

/**
 * Settings → Developer → "Square preview" (owner, 2026-10-20; v3 2026-10-21;
 * v4 2026-10-22).
 *
 * The choice between the shipped square (`5327.png`), the v3 square
 * (`square-v3-layout.ts`) and the v4 square, which is built from its art
 * contract (`square-v4-layout.ts`). Off by default, and the row exists only
 * behind the developer-settings gate (`DebugToolsService.canUseDevSettings`:
 * `?dev` and an admin). A stored choice behind a closed gate is ignored
 * rather than cleared, so an admin who opens the game without `?dev` plays
 * the square everybody plays, and gets their preview back the next time they
 * ask for it.
 *
 * Persisted per browser in localStorage under its own key: this is not an
 * interface setting and must never travel with one. The square reads
 * `wanted()` when it is entered, so a change applies on the next entry.
 */
@Injectable({ providedIn: 'root' })
export class SquarePaintingService {
    private readonly tools = inject(DebugToolsService);
    private readonly assets = inject(AssetService);

    private readonly _choice = signal<SquarePreviewChoice>(readStored());
    /** The previews' local bases, if given (see `artBase` / `v4Base`). */
    private readonly storedBase = readArtBase(locationSearch());
    private storedV4Base = readBaseParam(locationSearch(), SQUARE_V4_BASE_PARAM, SQUARE_V4_BASE_KEY);
    private storedV5Base = readBaseParam(locationSearch(), SQUARE_V5_BASE_PARAM, SQUARE_V5_BASE_KEY);
    private readonly _availability = signal<Record<Preview, SquarePaintingAvailability>>(unknownAll());
    private probing?: Promise<void>;
    private testGate = false;
    private v4Answer?: Promise<SquareV4Contract | null>;
    private v5Answer?: Promise<SquareV5Contract | null>;

    /** The stored choice, whether or not the gate is open. */
    readonly choice = this._choice.asReadonly();
    /** A preview is chosen (either one). */
    readonly enabled = computed(() => this._choice() !== 'off');
    /** The chosen preview's availability; `unknown` with nothing chosen. */
    readonly availability = computed<SquarePaintingAvailability>(() => {
        const choice = this._choice();
        return choice === 'off' ? 'unknown' : this._availability()[choice];
    });
    /** The chosen preview is known to be absent: the row says so. */
    readonly unavailable = computed(() => this.availability() === 'missing');

    /** Does the Settings row exist? `?dev` and an admin (or a dev build). */
    visible(): boolean {
        return this.testGate || this.tools.canUseDevSettings();
    }

    /** Which preview the square should try on this entry, if any. */
    wanted(): Preview | null {
        const choice = this._choice();
        if (!this.visible() || choice === 'off') return null;
        return this._availability()[choice] === 'missing' ? null : choice;
    }

    /**
     * Where the v3 preview's art comes from when it is not the CDN: a local
     * server (CORS `*`) named by `?square-v3-base=http://localhost:8790`,
     * remembered in this browser until `?square-v3-base=` clears it. Only
     * behind the same gate as the row, so a stale base can never reach a
     * player's square; and it moves ONLY the preview's own files (`url`),
     * never the rest of the game's assets the way `?assets=` does.
     */
    artBase(): string | null {
        return this.visible() ? this.storedBase : null;
    }

    /** v4's local folder (`?square-v4-base=`): the export dir itself, served with CORS. */
    v4Base(): string | null {
        return this.visible() ? this.storedV4Base : null;
    }

    /** v5's local folder (`?square-v5-base=`), as v4's. */
    v5Base(): string | null {
        return this.visible() ? this.storedV5Base : null;
    }

    /** A v3 preview file's URL: under the local base when there is one, else the CDN. */
    url(path: string): string {
        if (path.startsWith('data:')) return path;
        const base = this.artBase();
        return base ? `${base}/${path.replace(/^\/+/, '')}` : this.assets.getAssetUrl(path);
    }

    /**
     * A v4 file's URL, from its path relative to the contract: the local
     * folder when there is one, else the CDN prefix `feature/hub-world/square-v4/`.
     */
    v4Url(path: string): string {
        return this.contractUrl(path, this.v4Base(), SQUARE_V4_PREFIX);
    }

    /** A v5 file's URL: the local folder, else the CDN prefix `feature/hub-world/square-v5/`. */
    v5Url(path: string): string {
        return this.contractUrl(path, this.v5Base(), SQUARE_V5_PREFIX);
    }

    private contractUrl(path: string, base: string | null, prefix: string): string {
        if (path.startsWith('data:')) return path;
        const relative = path.replace(/^\/+/, '');
        return base ? `${base}/${relative}` : this.assets.getAssetUrl(`${prefix}/${relative}`);
    }

    /**
     * v4's contract, fetched and read once a session (a reload asks again).
     * Null when it is not there, not JSON, or not a contract — reported on
     * the console, since only an admin previewing it can get here.
     */
    v4Contract(): Promise<SquareV4Contract | null> {
        this.v4Answer ??= this.fetchContract(this.v4Url(SQUARE_V4_CONTRACT), 'SquareV4', parseSquareV4Contract, () => (this.v4Answer = undefined));
        return this.v4Answer;
    }

    /** v5's contract, as v4's. */
    v5Contract(): Promise<SquareV5Contract | null> {
        this.v5Answer ??= this.fetchContract(this.v5Url(SQUARE_V5_CONTRACT), 'SquareV5', parseSquareV5Contract, () => (this.v5Answer = undefined));
        return this.v5Answer;
    }

    private async fetchContract<T>(
        url: string,
        tag: string,
        parse: (raw: unknown) => { contract: T | null; problems: readonly string[] },
        forget: () => void,
    ): Promise<T | null> {
        const file = url.split('/').pop()?.split('?')[0] ?? url;
        let res: Response;
        try {
            res = await fetch(url);
        } catch {
            // No answer proves nothing: the next entry asks again.
            forget();
            return null;
        }
        if (!res.ok) return null;
        let body: unknown;
        try {
            body = await res.json();
        } catch {
            console.warn(`[${tag}] ${file} is not JSON`);
            return null;
        }
        const { contract, problems } = parse(body);
        if (problems.length) console.warn(`[${tag}] ${file}: ${problems.join('; ')}`);
        return contract;
    }

    setChoice(choice: SquarePreviewChoice): void {
        this._choice.set(choice);
        try {
            if (choice === 'off') localStorage.removeItem(STORAGE_KEY);
            else localStorage.setItem(STORAGE_KEY, choice === 'v3' ? '1' : choice);
        } catch {
            /* storage full/blocked — the choice stays session-only */
        }
    }

    /** What a square entry learned by loading the chosen preview. */
    markAvailability(available: boolean): void {
        const choice = this._choice();
        if (choice === 'off') return;
        this._availability.update(all => ({ ...all, [choice]: available ? 'available' : 'missing' }));
    }

    /**
     * Ask the CDN whether the chosen preview is there, once a session per
     * preview, so the row can say "unavailable" before the square is entered.
     * A HEAD per file (v3's two layers, v4's contract): a 404 on any is
     * `missing`. A request that never got an answer (offline, a CORS refusal
     * of HEAD) proves nothing and leaves `unknown`, and the square decides.
     */
    probe(): Promise<void> {
        const choice = this._choice();
        if (choice === 'off' || this._availability()[choice] !== 'unknown') return Promise.resolve();
        this.probing ??= this.head(choice).finally(() => (this.probing = undefined));
        return this.probing;
    }

    private async head(choice: Preview): Promise<void> {
        const urls = choice === 'v3'
            ? [SQUARE_V3_PAINTING, SQUARE_V3_PAINTING_ABOVE].map(path => this.url(path))
            : choice === 'v4' ? [this.v4Url(SQUARE_V4_CONTRACT)] : [this.v5Url(SQUARE_V5_CONTRACT)];
        try {
            const answers = await Promise.all(urls.map(url => fetch(url, { method: 'HEAD' })));
            // A square entry may have answered while the probe was out.
            if (this._availability()[choice] !== 'unknown') return;
            this._availability.update(all => ({ ...all, [choice]: answers.every(res => res.ok) ? 'available' : 'missing' }));
        } catch {
            /* no answer is not a 404 */
        }
    }

    /**
     * `__pmdTestApi.useSquarePreview`: open the gate for this session, pick a
     * preview and (for v4 or v5) its folder, without `?dev` or an admin.
     * Debug hooks only, like `WorldConfigService.useTestRelay`; memory only.
     */
    useTestPreview(choice: SquarePreviewChoice, base?: string): void {
        if (!isDevMode() && !environment.debugHooks) {
            throw new Error('SquarePaintingService.useTestPreview: debug hooks only');
        }
        this.testGate = choice !== 'off';
        this._choice.set(choice);
        const folder = base === undefined ? undefined : base.replace(/\/+$/, '') || null;
        if (folder !== undefined && choice === 'v5') this.storedV5Base = folder;
        else if (folder !== undefined) this.storedV4Base = folder;
        this.v4Answer = undefined;
        this.v5Answer = undefined;
        this._availability.set(unknownAll());
    }
}

function readStored(): SquarePreviewChoice {
    try {
        const stored = localStorage.getItem(STORAGE_KEY);
        return stored === '1' ? 'v3' : stored === 'v4' || stored === 'v5' ? stored : 'off';
    } catch {
        return 'off';
    }
}

function unknownAll(): Record<Preview, SquarePaintingAvailability> {
    return { v3: 'unknown', v4: 'unknown', v5: 'unknown' };
}

function locationSearch(): string {
    try {
        return window.location.search;
    } catch {
        return '';
    }
}

/**
 * A local base from the URL (persisting it, or clearing it on an empty
 * value), else the stored one. Read once, when the service is made; whether
 * it is USED is the gate's call, asked on every use.
 */
function readBaseParam(search: string, param: string, key: string): string | null {
    const params = new URLSearchParams(search);
    try {
        if (params.has(param)) {
            const value = (params.get(param) ?? '').trim().replace(/\/+$/, '');
            if (/^https?:\/\//i.test(value)) {
                localStorage.setItem(key, value);
                return value;
            }
            localStorage.removeItem(key);
            return null;
        }
        const stored = localStorage.getItem(key);
        return stored && /^https?:\/\//i.test(stored) ? stored : null;
    } catch {
        return null;
    }
}

/** `?square-v3-base=` (see `readBaseParam`). */
export function readArtBase(search: string): string | null {
    return readBaseParam(search, SQUARE_ART_BASE_PARAM, SQUARE_ART_BASE_KEY);
}

/** `?square-v4-base=` (see `readBaseParam`). */
export function readV4Base(search: string): string | null {
    return readBaseParam(search, SQUARE_V4_BASE_PARAM, SQUARE_V4_BASE_KEY);
}

/** `?square-v5-base=` (see `readBaseParam`). */
export function readV5Base(search: string): string | null {
    return readBaseParam(search, SQUARE_V5_BASE_PARAM, SQUARE_V5_BASE_KEY);
}
