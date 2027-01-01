import { Injectable, inject, isDevMode, signal } from '@angular/core';
import { ConnectionHealthService } from '@singularity/ngx-ui';
import { environment } from '../../../../environments/environment';
import { DEV_TOOLS } from '../../../core/services/dev-state/dev-tools';
import { AssetService } from '../../../core/services/asset.service';
import { parseSquareV5Contract } from '../scenes/hub-world/square-v5-contract';
import type { SquareV5Contract } from '../scenes/hub-world/square-v5-contract';
import { contractFingerprint, parseSquareV5Atlas } from '../scenes/hub-world/square-v5-atlas';
import type { SquareV5Atlas } from '../scenes/hub-world/square-v5-atlas';
import { SQUARE_V5_PREFIX } from '../scenes/hub-world/square-v5-layout';
import { SQUARE_V5_FIXED_FILES, SQUARE_V5_MANIFEST, parseSquareV5Manifest, squareV5ManifestPath } from '../scenes/hub-world/square-v5-manifest';
import type { SquareV5Files } from '../scenes/hub-world/square-v5-manifest';
import { BALANCE } from '../../../shared/config/balance.config';
import { timeoutSignal } from '../../../shared/lib/util/timeout-signal';

/** `?square-v5-base=<url>`, persisted: a folder holding v5's export (`square-v5.json` and its files). */
export const SQUARE_V5_BASE_KEY = 'pmd:square-v5-base';
const SQUARE_V5_BASE_PARAM = 'square-v5-base';

/** What the Developer preview row stored before v5 shipped; cleared on sight. */
const RETIRED_PREVIEW_KEYS = ['pmd:square-v2', 'pmd:square-v3-base', 'pmd:square-v4-base'] as const;

/**
 * Whether square v5 is on the CDN, as far as this session knows.
 *
 * `unknown` until a square entry tried to load it. `missing` sticks for the
 * session, so a square entry never asks for a 404 twice; a reload asks
 * again, which is how art the operator uploads mid-session gets picked up.
 */
export type SquarePaintingAvailability = 'unknown' | 'available' | 'missing';

/** Which square a test pinned this session to (`useTestSquare`). */
export type SquareTestChoice = 'v5' | 'shipped';

/**
 * Where Pokémon Square v5 comes from (owner-approved 2026-10-23: the square
 * for every player).
 *
 * v5 is built from its art contract under the CDN prefix
 * `feature/hub-world/square-v5/`: the hashed `square-v5.<fnv>.json` its
 * `manifest.json` names (`square-v5-manifest.ts`), else the fixed
 * `square-v5.json`. Every square entry asks for it (`wanted`)
 * unless this session already learned it is missing, in which case the
 * square before it (`5327.png`, `SQUARE_LAYOUT`) loads instead — the scene's
 * `pickSquareLayout`.
 *
 * For art iteration an admin under `?dev` (`DebugToolsService.canUseDevTools`)
 * can point v5 at a local export folder with `?square-v5-base=<url>`; behind
 * a closed gate a stored base is ignored, so a stale base never reaches a
 * player's square.
 */
@Injectable({ providedIn: 'root' })
export class SquarePaintingService {
    private readonly tools = inject(DEV_TOOLS);
    private readonly assets = inject(AssetService);
    private readonly health = inject(ConnectionHealthService);

    private storedV5Base = readBaseParam(locationSearch(), SQUARE_V5_BASE_PARAM, SQUARE_V5_BASE_KEY);
    private readonly _availability = signal<SquarePaintingAvailability>('unknown');
    private testGate = false;
    private testChoice: SquareTestChoice | null = null;
    private v5Answer?: Promise<SquareV5Contract | null>;
    private v5AtlasAnswer?: Promise<SquareV5Atlas | null>;

    /** v5's availability this session. */
    readonly availability = this._availability.asReadonly();

    constructor() {
        forgetRetiredPreview();
    }

    /** May the local folder override be used? `?dev` and an admin (or a test). */
    private devGate(): boolean {
        return this.testGate || this.tools.canUseDevTools();
    }

    /** Should this entry try square v5? Yes, unless it is known missing or a test chose the shipped square. */
    wanted(): boolean {
        if (this.testChoice === 'shipped') return false;
        return this._availability() !== 'missing';
    }

    /** v5's local folder (`?square-v5-base=`), behind the developer gate. */
    v5Base(): string | null {
        return this.devGate() ? this.storedV5Base : null;
    }

    /** A v5 file's URL: the local folder, else the CDN prefix `feature/hub-world/square-v5/`. */
    v5Url(path: string): string {
        if (path.startsWith('data:')) return path;
        const relative = path.replace(/^\/+/, '');
        const base = this.v5Base();
        return base ? `${base}/${relative}` : this.assets.getAssetUrl(`${SQUARE_V5_PREFIX}/${relative}`);
    }

    /**
     * v5's contract, fetched and read once a session (a reload asks again).
     * Null when it is not there, not JSON, or not a contract — reported on
     * the console. No answer at all (offline) is forgotten, so the next
     * entry asks again. Which contract is current comes from the manifest
     * first (`v5Files`), then the contract and its atlas index (`v5Atlas`)
     * are asked for together: two round trips, not three.
     *
     * All of it has `BALANCE.squareV5AnswerLimitMs`. A request that is taken
     * and never answered counts as no answer: the shipped square this time,
     * v5 asked for again on the next entry.
     */
    v5Contract(): Promise<SquareV5Contract | null> {
        if (!this.v5Answer) {
            const limit = timeoutSignal(BALANCE.squareV5AnswerLimitMs);
            const files = this.v5Files(limit);
            const read = files.then(found => (found ? this.fetchContract(found, limit) : null));
            const index = files.then(found => (found?.atlas ? this.fetchAtlasIndex(this.v5Url(found.atlas), limit) : null));
            this.v5Answer = read.then(answer => answer?.contract ?? null);
            this.v5AtlasAnswer = Promise.all([files, read, index]).then(([found, answer, body]) => readAtlas(found?.atlas ?? '', answer, body));
        }
        return this.v5Answer;
    }

    /**
     * v5's sprite atlas (`square-v5-atlas.ts`), read with the contract: null
     * when there is none, or it was cut from another contract, and every
     * sheet then loads on its own.
     */
    v5Atlas(): Promise<SquareV5Atlas | null> {
        void this.v5Contract();
        return this.v5AtlasAnswer ?? Promise.resolve(null);
    }

    /**
     * Which contract and atlas index to read. A local folder has no manifest
     * (it is the exporter's output, not a publication) and is read by the
     * fixed names; the CDN's manifest is asked for with this minute's query,
     * so no cache can hold an old one for longer (#7222). No manifest, or one
     * that is not readable, is the fixed names too. Null when the manifest
     * got no answer at all, which forgets this attempt like the contract's.
     */
    private async v5Files(signal: AbortSignal): Promise<SquareV5Files | null> {
        if (this.v5Base()) return SQUARE_V5_FIXED_FILES;
        let res: Response;
        try {
            res = await fetch(this.v5Url(squareV5ManifestPath(Date.now(), BALANCE.squareV5ManifestFreshMs)), { signal });
        } catch {
            this.forgetV5();
            return null;
        }
        if (!res.ok) return SQUARE_V5_FIXED_FILES;
        let body: unknown;
        try {
            body = await res.json();
        } catch {
            if (signal.aborted) {
                this.forgetV5();
                return null;
            }
            console.warn(`[SquareV5] ${SQUARE_V5_MANIFEST} is not JSON; reading the fixed names`);
            return SQUARE_V5_FIXED_FILES;
        }
        const { files, problem } = parseSquareV5Manifest(body);
        if (problem) console.warn(`[SquareV5] ${SQUARE_V5_MANIFEST}: ${problem}; reading the fixed names`);
        return files ?? SQUARE_V5_FIXED_FILES;
    }

    /** No answer proves nothing: the next entry asks again. */
    private forgetV5(): void {
        this.v5Answer = undefined;
        this.v5AtlasAnswer = undefined;
    }

    private async fetchContract(files: SquareV5Files, signal: AbortSignal): Promise<{ contract: SquareV5Contract; fingerprint: string } | null> {
        const name = files.contract;
        let res: Response;
        try {
            res = await fetch(this.v5Url(name), { signal });
        } catch {
            this.forgetV5();
            return null;
        }
        if (!res.ok) return null;
        let text: string;
        let body: unknown;
        try {
            text = await res.text();
            body = JSON.parse(text);
        } catch {
            if (signal.aborted) this.forgetV5();
            else console.warn(`[SquareV5] ${name} is not JSON`);
            return null;
        }
        const { contract, problems } = parseSquareV5Contract(body);
        if (problems.length) console.warn(`[SquareV5] ${name}: ${problems.join('; ')}`);
        if (!contract) return null;
        const fingerprint = contractFingerprint(text);
        // A hashed name over other bytes means a hashed key was overwritten,
        // which cdn-upload.sh refuses; said, and the contract still used.
        if (files.contractHash && files.contractHash !== fingerprint) {
            console.warn(`[SquareV5] ${name} holds bytes with fingerprint ${fingerprint}, not the ${files.contractHash} its name promises`);
        }
        return { contract, fingerprint };
    }

    /** The atlas index's body, or null when there is none (a 404 is the ordinary answer for a local export). */
    private async fetchAtlasIndex(url: string, signal: AbortSignal): Promise<unknown> {
        try {
            const res = await fetch(url, { signal });
            return res.ok ? await res.json() : null;
        } catch {
            return null;
        }
    }

    /**
     * What a square entry learned by loading v5. A contract that got no
     * answer at all (forgotten, see `v5Contract`) proves nothing and is not
     * recorded, so one dropped request never costs a player v5 for the session.
     */
    markAvailability(available: boolean): void {
        if (!available && this.v5Answer === undefined) return;
        this._availability.set(available ? 'available' : 'missing');
    }

    /**
     * v5's art was asked for and nothing was heard (`BALANCE.squareV5QuietLimitMs`).
     * Nothing is recorded about v5, so the next entry asks again; the
     * connection banner hears of it.
     */
    reportUnanswered(): void {
        this.health.record('timeout', BALANCE.squareV5QuietLimitMs);
    }

    /**
     * `__pmdTestApi.useSquare`: pin this session to v5 (optionally read from
     * `base`, a folder holding its export) or to the shipped square, without
     * `?dev` or an admin. Debug hooks only, like `WorldConfigService.useTestRelay`;
     * memory only. `null` lifts the pin (and the folder) again.
     */
    useTestSquare(choice: SquareTestChoice | null, base?: string): void {
        if (!isDevMode() && !environment.debugHooks) {
            throw new Error('SquarePaintingService.useTestSquare: debug hooks only');
        }
        this.testChoice = choice;
        this.testGate = choice === 'v5' && base !== undefined;
        if (choice === null) this.storedV5Base = readBaseParam(locationSearch(), SQUARE_V5_BASE_PARAM, SQUARE_V5_BASE_KEY);
        else if (base !== undefined) this.storedV5Base = base.replace(/\/+$/, '') || null;
        this.v5Answer = undefined;
        this.v5AtlasAnswer = undefined;
        this._availability.set('unknown');
    }
}

/** The atlas, when the contract arrived and the index (`name`) was cut from it. */
function readAtlas(name: string, answer: { fingerprint: string } | null, body: unknown): SquareV5Atlas | null {
    if (!answer || body === null) return null;
    const { atlas, problem } = parseSquareV5Atlas(body, answer.fingerprint);
    if (problem) console.warn(`[SquareV5] ${name}: ${problem}; loading each sheet on its own`);
    return atlas;
}

function forgetRetiredPreview(): void {
    try {
        for (const key of RETIRED_PREVIEW_KEYS) localStorage.removeItem(key);
    } catch {
        /* storage blocked: nothing was stored either */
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

/** `?square-v5-base=` (see `readBaseParam`). */
export function readV5Base(search: string): string | null {
    return readBaseParam(search, SQUARE_V5_BASE_PARAM, SQUARE_V5_BASE_KEY);
}
