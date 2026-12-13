import { DOCUMENT } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { DestroyRef, Injectable, Injector, computed, effect, inject, signal, untracked, type Provider } from '@angular/core';
import { OnlineStandingSchema, orderPlayerNotices, pmdOnline, type OnlineStanding } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { ONLINE_PLAY_GATE, type OnlinePlayGate } from '../../../core/services/online/online-play-gate';
import { BALANCE } from '../../../shared/config/balance.config';
import { ONLINE_FEATURES } from '../../../shared/lib/http/online-features';
import { pmdRoute } from '../../../shared/lib/http/pmd-route';
import { HeartbeatScheduler } from '../../multiplayer/lib/presence/heartbeat-scheduler';

/**
 * The player's online standing (the anti-cheat system's player-facing wire,
 * `online-standing.ts` in `@singularity/pmd-contracts`): what admins told
 * them, and whether a ban is in force. The state and the requests;
 * `PlayerNoticesHostService` puts it on screen.
 *
 * - **Reading it.** `GET /pmd/online/standing` at every account session's
 *   start (`PmdAuthService.sessionStarted$`), and every
 *   `BALANCE.playerNotices.pollIntervalMs` while signed in and the tab is
 *   visible (`HeartbeatScheduler`, no grace when hidden). The presence
 *   heartbeat is not reused: it is anonymous on purpose, and a standing is
 *   an account's. A failed read keeps the last standing; an answer for an
 *   account that is no longer signed in is dropped.
 * - **Acknowledging it.** `POST /pmd/online/notices/{id}/ack`, whose answer
 *   is the standing again.
 * - **Closing online play.** This is the `ONLINE_PLAY_GATE`: a notice that
 *   must be acknowledged (`mustAcknowledge`) and has not been, or a ban in
 *   force, closes it. A join the gate refuses calls `explain`, which the
 *   host answers by showing the notice (or the ban).
 *
 * Depends on the session and HttpClient alone, on purpose: the party
 * session injects it as the gate, so nothing here may reach back to the
 * party (the dialogs, the cloud save) at construction.
 */
@Injectable({ providedIn: 'root' })
export class PlayerNoticesService implements OnlinePlayGate {
    private readonly document = inject(DOCUMENT);
    private readonly injector = inject(Injector);
    private readonly destroyRef = inject(DestroyRef);
    private readonly online = inject(ONLINE_FEATURES);
    private readonly auth = inject(PmdAuthService);
    /** The standing and the acknowledgment, through their route definitions (`pmdRoute`). */
    private readonly http = inject(HttpClient);

    private readonly _standing = signal<OnlineStanding | null>(null);
    /** The last standing api-time answered for the account signed in; null for a guest or before the first answer. */
    readonly standing = this._standing.asReadonly();

    /** The notices not acknowledged yet, in the server's order (newest first). */
    readonly pending = computed(() => (this._standing()?.notices ?? []).filter(notice => notice.acknowledgedAt === null));

    private readonly closed = computed(() => {
        if (!this.auth.isSignedIn()) return false;
        const standing = this._standing();
        if (standing === null) return false;
        return standing.ban !== null || this.pending().some(notice => notice.mustAcknowledge);
    });

    private readonly _putOff = signal<ReadonlySet<string>>(new Set());
    /**
     * Notices closed on this page without an acknowledgment api-time
     * recorded: put off ("Close for now"), or dismissed with the
     * acknowledgment failing. Not shown again until the next read, or (a
     * must-acknowledge one) until the player tries to go online.
     */
    readonly putOff = this._putOff.asReadonly();

    private readonly _explainAsked = signal(0);
    /** Counts `explain` calls the gate was closed for; the host shows why on each. */
    readonly explainAsked = this._explainAsked.asReadonly();

    private started = false;
    private reading = false;
    private readonly scheduler = new HeartbeatScheduler(() => void this.refresh(), {
        intervalMs: BALANCE.playerNotices.pollIntervalMs,
        pauseAfterHiddenMs: 0,
    });

    blocked(): boolean {
        return this.closed();
    }

    explain(): void {
        if (!this.closed()) return;
        // A must-acknowledge notice put off is due again: the player asked to go online.
        const owed = this.pending().find(notice => notice.mustAcknowledge);
        if (owed) this.bringBack(owed.id);
        this._explainAsked.update(count => count + 1);
    }

    /** Hold `id` back until the next read (`putOff`). */
    putOffNotice(id: string): void {
        this._putOff.update(ids => new Set([...ids, id]));
    }

    private bringBack(id: string): void {
        if (!this._putOff().has(id)) return;
        this._putOff.update(ids => new Set([...ids].filter(other => other !== id)));
    }

    start(): void {
        // The community build has no server to ask.
        if (this.started || !this.online) return;
        this.started = true;

        const onVisibility = () => this.scheduler.setHidden(this.document.visibilityState === 'hidden');
        this.document.addEventListener('visibilitychange', onVisibility);
        onVisibility();

        // Every new account session: another account's standing is not this one's.
        const sessions = this.auth.sessionStarted$.subscribe(() => {
            this.forget();
            void this.refresh();
        });

        // The poll runs while there is an account to ask about; its first
        // tick is the read at start.
        const signedIn = effect(
            () => {
                const on = this.auth.isSignedIn();
                untracked(() => {
                    if (on) {
                        this.scheduler.start();
                        return;
                    }
                    this.scheduler.stop();
                    this.forget();
                });
            },
            { injector: this.injector, manualCleanup: true },
        );

        this.destroyRef.onDestroy(() => {
            sessions.unsubscribe();
            signedIn.destroy();
            this.scheduler.stop();
            this.document.removeEventListener('visibilitychange', onVisibility);
        });
    }

    /** Read the standing now. A failed read, or one answered for another account, changes nothing. */
    async refresh(): Promise<void> {
        if (this.reading || !this.auth.isSignedIn()) return;
        this.reading = true;
        const asked = this.account();
        try {
            const answer = await pmdRoute(pmdOnline.pmdGetOnlineStanding, {}, {
                http: this.http,
                schema: OnlineStandingSchema,
                timeoutMs: BALANCE.playerNotices.requestTimeoutMs,
                session: this.auth,
            });
            if (!answer.ok || !this.stillAccount(asked)) return;
            this.adopt(answer.data);
            // A fresh read asks again about everything still pending.
            this._putOff.set(new Set());
        } finally {
            this.reading = false;
        }
    }

    /** Record that the player read notice `id`. True when api-time recorded it. */
    async acknowledge(id: string): Promise<boolean> {
        const asked = this.account();
        const answer = await pmdRoute(pmdOnline.pmdAcknowledgeOnlineNotice, { params: { id } }, {
            http: this.http,
            schema: OnlineStandingSchema,
            timeoutMs: BALANCE.playerNotices.requestTimeoutMs,
            session: this.auth,
        });
        if (!answer.ok) return false;
        if (this.stillAccount(asked)) this.adopt(answer.data);
        return true;
    }

    private account(): number | null {
        return this.auth.user()?.id ?? null;
    }

    private stillAccount(asked: number | null): boolean {
        return this.auth.isSignedIn() && this.account() === asked;
    }

    private adopt(standing: OnlineStanding): void {
        this._standing.set({ ...standing, notices: orderPlayerNotices(standing.notices) });
    }

    private forget(): void {
        this._standing.set(null);
        this._putOff.set(new Set());
    }
}

/** Makes `PlayerNoticesService` the `ONLINE_PLAY_GATE` (called in `app.config.ts`). */
export function providePlayerNotices(): Provider {
    return { provide: ONLINE_PLAY_GATE, useExisting: PlayerNoticesService };
}
