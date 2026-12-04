import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, Injector, effect, inject } from '@angular/core';
import {
    SERVER_NOTICE_HEADER,
    SERVER_RELEASE_HEADER,
    ServerReleaseSchema,
    parseServerNoticeHeader,
    type PresenceHeartbeatRequest,
} from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { Scenes } from '../../../shared/enums/scenes';
import { pmdApiFetch } from '../../../shared/lib/http/pmd-api';
import { timeoutSignal } from '../../../shared/lib/util/timeout-signal';
import { HeartbeatScheduler } from '../lib/presence/heartbeat-scheduler';
import { UUID_V4, uuidV4 } from '../lib/presence/uuid-v4';
import { SceneService } from '../../../core/services/scene/scene.service';
import { ONLINE_FEATURES } from '../../../shared/lib/http/online-features';
import { ServerNoticeService, type ServerNoticeReport } from './server-notice.service';

/** The tab's session id: one per tab, kept across a reload of it. */
export const PRESENCE_SESSION_KEY = 'pmd:presence-session';

/** The scenes in front of the title's "Press START": no one has played yet. */
const BEFORE_PLAY: ReadonlySet<string> = new Set([Scenes.Boot, Scenes.Preloader, Scenes.Intro, Scenes.Title]);

/**
 * The server notice and release a heartbeat's answer carries, or null for
 * an answer that is not the 204 (a failure says nothing about either).
 * A malformed header is no notice and no release.
 */
export function heartbeatServerReport(response: Pick<Response, 'status' | 'headers'>): ServerNoticeReport | null {
    if (response.status !== 204) return null;
    const release = ServerReleaseSchema.safeParse(response.headers.get(SERVER_RELEASE_HEADER));
    return {
        notice: parseServerNoticeHeader(response.headers.get(SERVER_NOTICE_HEADER)),
        release: release.success ? release.data : null,
    };
}

/** True once the live scene is past the title screen (the menu, or anything after it). */
export function isPastTitle(sceneKey: string | undefined): boolean {
    return !!sceneKey && !BEFORE_PLAY.has(sceneKey);
}

/**
 * This tab's id in sessionStorage, minted on first use. A stored value that
 * is not a v4 UUID is replaced (api-time refuses it); where storage is
 * refused, a fresh one each call.
 */
export function presenceSessionId(storage: Pick<Storage, 'getItem' | 'setItem'> | null): string {
    try {
        const stored = storage?.getItem(PRESENCE_SESSION_KEY);
        if (stored && UUID_V4.test(stored)) return stored;
        const minted = uuidV4();
        storage?.setItem(PRESENCE_SESSION_KEY, minted);
        return minted;
    } catch {
        return uuidV4();
    }
}

/**
 * "37 playing now" (#3524): this tab says it is being played.
 *
 * Proof of play is getting past the title screen: the first scene after
 * "Press START" (the main menu, or wherever `?title=0` lands) starts the
 * heartbeat, `POST /api/pmd/presence/heartbeat { sid }`, once at once and
 * every `BALANCE.presence.heartbeatIntervalMs`. api-time counts a sid seen
 * in the last 90 s as online. A tab sitting on the film or the title is not
 * counted.
 *
 * - **The sid** is a v4 UUID in sessionStorage: one per tab, the same one
 *   across a reload (so a reload is not a second player), gone when the tab
 *   closes.
 * - **A hidden tab** keeps beating for `hiddenPauseAfterMs`, then stops,
 *   and starts again (with a beat at once) when it is shown or the window is
 *   focused (`HeartbeatScheduler`).
 * - **Guests and signed-in players are the same**: no token, no account,
 *   no install id, just the sid. The server never ties a heartbeat to
 *   anyone, and neither does this.
 *
 * - **The planned restart notice** rides on the answer: its 204 carries
 *   `X-PMD-Notice` and `X-PMD-Release`, handed to `ServerNoticeService`.
 *   A failed beat hands over nothing.
 *
 * Nothing waits on it and nothing reports it: a beat that fails is the next
 * beat's to make.
 */
@Injectable({ providedIn: 'root' })
export class PresenceHeartbeatService {
    private readonly document = inject(DOCUMENT);
    private readonly scenes = inject(SceneService);
    private readonly injector = inject(Injector);
    private readonly destroyRef = inject(DestroyRef);
    private readonly online = inject(ONLINE_FEATURES);
    private readonly serverNotice = inject(ServerNoticeService);

    private started = false;
    private sessionId: string | null = null;
    private readonly scheduler = new HeartbeatScheduler(() => void this.beat(), {
        intervalMs: BALANCE.presence.heartbeatIntervalMs,
        pauseAfterHiddenMs: BALANCE.presence.hiddenPauseAfterMs,
    });

    start(): void {
        // The community build has no server to beat to.
        if (this.started || !this.online) return;
        this.started = true;

        const onVisibility = () => this.scheduler.setHidden(this.document.visibilityState === 'hidden');
        const onFocus = () => this.scheduler.setHidden(false);
        const view = this.document.defaultView;
        this.document.addEventListener('visibilitychange', onVisibility);
        view?.addEventListener('focus', onFocus);
        onVisibility();

        const watch = effect(
            () => {
                if (!isPastTitle(this.scenes.currentScene()?.scene?.key)) return;
                this.scheduler.start();
                watch.destroy();
            },
            { injector: this.injector, manualCleanup: true },
        );

        this.destroyRef.onDestroy(() => {
            watch.destroy();
            this.scheduler.stop();
            this.document.removeEventListener('visibilitychange', onVisibility);
            view?.removeEventListener('focus', onFocus);
        });
    }

    private async beat(): Promise<void> {
        this.sessionId ??= presenceSessionId(this.sessionStorage());
        const body: PresenceHeartbeatRequest = { sid: this.sessionId };
        let response: Response;
        try {
            response = await pmdApiFetch('/pmd/presence/heartbeat', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
                keepalive: true,
                signal: timeoutSignal(BALANCE.presence.requestTimeoutMs),
            });
        } catch {
            /* offline: the next beat tries again */
            return;
        }
        const report = heartbeatServerReport(response);
        if (report) this.serverNotice.heard(report);
    }

    private sessionStorage(): Storage | null {
        try {
            return this.document.defaultView?.sessionStorage ?? null;
        } catch {
            return null;
        }
    }
}
