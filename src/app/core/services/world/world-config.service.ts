import { Injectable, isDevMode, signal } from '@angular/core';
import { environment } from '../../../../environments/environment';

/**
 * Where Zosma is (doc 50 §7.3): `environment.worldUrl`, unless the e2e suite
 * has pointed this client at a relay of its own.
 *
 * Every reader of the relay's address goes through here — the room factory
 * (`WORLD_ROOM`), the directory, the Zosma row and the Tab menu's row — so
 * the one override reaches all of them at once. `url()` is a plain method,
 * not a snapshot, because the component specs set `environment.worldUrl`
 * before building what they test and a snapshot taken at injection would
 * miss it; the override is a signal, so a `computed` that asked while no
 * world was configured asks again once one is.
 */
@Injectable({ providedIn: 'root' })
export class WorldConfigService {
    private readonly testRelay = signal<string | null>(null);

    /** The relay's socket URL (`wss://…`), or '' when no world is configured. */
    url(): string {
        return this.testRelay() ?? environment.worldUrl;
    }

    /** Is there a world at all? With none, no world UI exists (doc 50 §7.3). */
    configured(): boolean {
        return this.url() !== '';
    }

    /**
     * Ask for a world ticket with no account session. Only a test relay's:
     * its `POST /pmd/world/ticket` is the suite's `page.route` stub, which
     * mints with the relay's own secret and needs no bearer — and a spec
     * that signed in for real would switch on save sync, the Post and every
     * other signed-in path the relay has nothing to do with.
     */
    ticketsWithoutSession(): boolean {
        return this.testRelay() !== null;
    }

    /**
     * Point this client at a local relay (`__pmdTestApi.useWorldRelay`),
     * for the two-player Zosma e2e. Refused outside a dev build or the e2e
     * build's `environment.debugHooks`: `?debug` installs the test hooks on a
     * production build too, and this one is not for players.
     */
    useTestRelay(url: string): void {
        if (!isDevMode() && !environment.debugHooks) {
            throw new Error('WorldConfigService.useTestRelay: debug hooks only');
        }
        this.testRelay.set(url);
    }
}
