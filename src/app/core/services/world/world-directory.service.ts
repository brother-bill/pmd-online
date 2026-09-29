import { Injectable, inject, signal } from '@angular/core';
import { WorldDirectorySchema, type WorldDirectory } from '@singularity/pmd-contracts';
import { WorldConfigService } from './world-config.service';

/** A `GET /worlds` that has not answered in this long reads as "Zosma is unavailable" (doc 50 §12). */
const DIRECTORY_TIMEOUT_MS = 4_000;

/**
 * The relay's directory as an https URL: `environment.worldUrl` is the
 * socket (`wss://world.pmd-online.com`), and `GET /worlds` is the same host
 * over http(s) (doc 50 §14). `null` when no world is configured.
 */
export function worldDirectoryUrl(worldUrl: string): string | null {
    if (!worldUrl) return null;
    try {
        const url = new URL(worldUrl);
        url.protocol = url.protocol === 'ws:' ? 'http:' : 'https:';
        url.pathname = `${url.pathname.replace(/\/+$/, '')}/worlds`;
        url.search = '';
        url.hash = '';
        return url.toString();
    } catch {
        return null;
    }
}

/**
 * The public world list (doc 50 §4): `[{ id, name, population, capacity,
 * open }]`, readable before sign-in so the Zosma row can say "Zosma 23/50".
 *
 * No ticket and no api-time: it is the relay's own public endpoint. Fail-soft
 * like every read here — anything but a contract-shaped answer is `null`,
 * which the row shows as "Zosma is unavailable", and P2P parties are
 * untouched.
 */
@Injectable({ providedIn: 'root' })
export class WorldDirectoryService {
    private readonly config = inject(WorldConfigService);
    private readonly _worlds = signal<WorldDirectory | null>(null);
    /** The last directory that loaded, or null (never loaded, or the last load failed). */
    readonly worlds = this._worlds.asReadonly();

    private inFlight: Promise<WorldDirectory | null> | null = null;

    /** Ask the relay for its worlds. Concurrent callers share one request. */
    load(): Promise<WorldDirectory | null> {
        this.inFlight ??= this.fetchDirectory().finally(() => {
            this.inFlight = null;
        });
        return this.inFlight;
    }

    private async fetchDirectory(): Promise<WorldDirectory | null> {
        const url = worldDirectoryUrl(this.config.url());
        if (url === null) {
            this._worlds.set(null);
            return null;
        }
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), DIRECTORY_TIMEOUT_MS);
        try {
            const res = await fetch(url, { signal: controller.signal });
            const parsed = res.ok ? WorldDirectorySchema.safeParse(await res.json()) : null;
            const worlds = parsed?.success ? parsed.data : null;
            this._worlds.set(worlds);
            return worlds;
        } catch {
            this._worlds.set(null);
            return null;
        } finally {
            clearTimeout(timer);
        }
    }
}
