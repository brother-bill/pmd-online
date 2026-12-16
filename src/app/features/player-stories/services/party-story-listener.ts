import { EnvironmentInjector, Injectable, InjectionToken, inject, runInInjectionContext } from '@angular/core';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import type { StoryShareHave, StorySharePack, StorySharePhase } from '../../multiplayer/lib/story-share';
import type { PackSessionService } from './pack-session.service';

/**
 * The party's story channels, heard from boot (doc 90 §9, PS-12): a party
 * member may offer a story at any moment, before this client has opened
 * anything of the feature. This file is on the boot path and holds no more
 * than the session's slots; the sitting itself (`PackSessionService`, the
 * player, the validator) is the feature's chunk, fetched when the first
 * story message arrives, and every message heard meanwhile is handed over
 * in order once it is in. A failed fetch (a deploy mid-session) drops what
 * was queued and is asked for again by the next message.
 *
 * Started by the game host (`PhaserGameComponent`), as the party invite is.
 */

/** The real session, from its chunk, built in the app's injector. */
export type PackSessionLoader = (injector: EnvironmentInjector) => Promise<PackSessionService>;

let sessionLoad: Promise<typeof PackSessionService> | null = null;

function loadPackSession(): Promise<typeof PackSessionService> {
    sessionLoad ??= import('./pack-session.service').then(
        module => module.PackSessionService,
        (error: unknown) => {
            sessionLoad = null;
            throw error;
        },
    );
    return sessionLoad;
}

/** How the listener reaches the sitting: the lazy chunk above (a spec hands in its own). */
export const PACK_SESSION_LOADER = new InjectionToken<PackSessionLoader>('PACK_SESSION_LOADER', {
    providedIn: 'root',
    factory: () => async injector => {
        const service = await loadPackSession();
        return runInInjectionContext(injector, () => inject(service));
    },
});

type Heard = (session: PackSessionService) => void;

@Injectable({ providedIn: 'root' })
export class PartyStoryListener {
    private readonly party = inject(PartySessionService);
    private readonly injector = inject(EnvironmentInjector);
    private readonly loader = inject(PACK_SESSION_LOADER);
    private readonly crashReports = inject(CrashReportService);
    private session: PackSessionService | null = null;
    private loading: Promise<void> | null = null;
    private queue: Heard[] = [];
    private started = false;

    start(): void {
        if (this.started) return;
        this.started = true;
        this.party.onStoryPhase = (message: StorySharePhase, from: string) => this.hear(session => session.receivePhase(message, from));
        this.party.onStoryHave = (message: StoryShareHave, from: string) => this.hear(session => session.receiveHave(message, from));
        this.party.onStoryPack = (message: StorySharePack, from: string) => this.hear(session => session.receivePack(message, from));
        // Leaving touches only a session already loaded: with none, there is no sitting to end.
        this.party.onStoryPeerLeave = peerId => this.session?.peerLeft(peerId);
        this.party.onStorySessionLeave = () => this.session?.sessionLeft();
    }

    private hear(handle: Heard): void {
        if (this.session) {
            handle(this.session);
            return;
        }
        this.queue.push(handle);
        this.loading ??= this.loader(this.injector).then(
            session => {
                this.session = session;
                const queued = this.queue;
                this.queue = [];
                for (const heard of queued) heard(session);
            },
            (error: unknown) => {
                this.loading = null;
                this.queue = [];
                this.crashReports.reportRejection('player-stories/party-listener')(error);
            },
        );
    }
}
