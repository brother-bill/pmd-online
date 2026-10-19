import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import type { MinecraftAccountLinkState } from '@singularity/contracts';
import { MINECRAFT_LINK } from '../../../shared/config/balance.config';
import { bearerHeader, pmdApiUrl } from '../../../shared/lib/http/pmd-api';
import { retryAfterDelayMs } from '../../../shared/lib/http/retry-after';
import { mintId } from '../../../shared/lib/util/mint-id';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { CrashReportService } from '../crash-report/crash-report.service';
import {
    minecraftLinkErrorCode,
    parseMinecraftLinkStart,
    parseMinecraftLinkState,
} from './minecraft-link-parse';

/**
 * Where the player's Minecraft link stands, as the Options row shows it.
 * `checking` is before the first answer; `unknown` is a read that failed with
 * nothing to show, which the row offers to try again.
 */
export type MinecraftLinkPhase =
    | 'signedOut'
    | 'checking'
    | 'unknown'
    | 'unavailable'
    | 'unlinked'
    | 'awaitingProof'
    | 'awaitingConfirmation'
    | 'linked';

/** The sentence under the row after something happened. */
export type MinecraftLinkNotice =
    | 'linked'
    | 'cancelled'
    | 'unlinked'
    | 'expired'
    | 'conflict'
    | 'rate'
    | 'unavailable'
    | 'signedOut';

const BASE = '/minecraft/account-link';

interface Answer {
    status: number;
    body: unknown;
    retryAfter: string | null;
}

/** `stale`: the answer belongs to a request this store has since disowned. */
type Outcome = Answer | 'offline' | 'no-session' | 'stale';

/**
 * Options → Minecraft: link this account to a Minecraft player by a one-time
 * code typed in-game (api-time's `minecraft/account-link`, whose README is
 * the protocol). pmd-online hosts the flow itself: `/api` is same-origin, so
 * the `__Host-minecraftLink` binding cookie is first-party here.
 *
 * The behaviour mirrors client-time's `MinecraftAccountLinkStore`:
 *
 *  - polls, at `MINECRAFT_LINK.pollIntervalMs` (3s) or slower, ONLY while the
 *    code waits for its proof, and never while the page is hidden;
 *  - a 429 (or a 503) parks every request until its `Retry-After`;
 *  - a 401/403 is "signed out" for this row;
 *  - the code is held in a signal of THIS store and nowhere else. It is never
 *    in a URL, a log, a crash report or analytics, and it dies with the
 *    dialog: the server shows it once, so a dialog opened again mid-challenge
 *    offers a new code instead.
 *
 * Provided by the row component, not in root: the code is component-owned.
 * On `fetch`, like every api-time call (`pmd-api.ts`), with this game's
 * bearer session — and the challenge is bound to a hash of that very token,
 * which is why `start` asks for one with the challenge's life still on it.
 */
@Injectable()
export class MinecraftLinkStore {
    private readonly auth = inject(PmdAuthService);
    private readonly document = inject(DOCUMENT);
    private readonly crashReports = inject(CrashReportService);

    /** Bumped to disown every request in flight (account switch, a write, the dialog closing). */
    private generation = 0;
    private alive = true;
    private reading = false;
    private accountKey = '';
    private pollTimer: ReturnType<typeof setTimeout> | undefined;
    private expiryTimer: ReturnType<typeof setTimeout> | undefined;
    private cooldownTimer: ReturnType<typeof setTimeout> | undefined;

    readonly state = signal<MinecraftAccountLinkState | null>(null);
    /** The one-time code, only between a Start and the challenge moving on. */
    readonly code = signal<string | null>(null);
    readonly busy = signal(false);
    /** Epoch ms until which the server asked for quiet (`Retry-After`). */
    readonly retryAt = signal<number | null>(null);
    readonly notice = signal<MinecraftLinkNotice | null>(null);
    readonly copyStatus = signal<'copied' | 'failed' | null>(null);
    readonly blocked = computed(() => this.busy() || this.retryAt() !== null);

    /** A read failed and there is no state to show. */
    private readonly failed = signal(false);
    /** These routes answered 401/403: the server no longer takes this session. */
    private readonly rejected = signal(false);

    readonly phase = computed<MinecraftLinkPhase>(() => {
        if (!this.auth.isSignedIn() || this.rejected()) return 'signedOut';
        const state = this.state();
        if (!state) return this.failed() ? 'unknown' : 'checking';
        if (state.availability !== 'available') return 'unavailable';
        if (state.challenge?.state === 'awaiting_proof') return 'awaitingProof';
        if (state.challenge?.state === 'awaiting_confirmation') return 'awaitingConfirmation';
        return state.association ? 'linked' : 'unlinked';
    });

    constructor() {
        // A sign-in, a sign-out or another account: nothing read for the old one may stay.
        effect(() => {
            const signedIn = this.auth.isSignedIn();
            const key = `${signedIn}:${this.auth.accountVersion}`;
            untracked(() => {
                if (key === this.accountKey) return;
                this.accountKey = key;
                this.reset();
                if (signedIn) this.reload();
            });
        });
        const onVisibility = (): void => this.onVisibility();
        this.document.addEventListener('visibilitychange', onVisibility);
        inject(DestroyRef).onDestroy(() => {
            this.alive = false;
            this.reset();
            this.document.removeEventListener('visibilitychange', onVisibility);
        });
    }

    /** Read the state. Quietly does nothing while a request or a cooldown is running. */
    reload(): void {
        if (!this.alive || this.reading || this.blocked() || this.phase() === 'signedOut') return;
        this.stopPoll();
        this.reading = true;
        this.failed.set(false);
        this.send('GET', BASE).then(outcome => {
            if (outcome === 'stale') return;
            this.settle(outcome, false, body => {
                const state = parseMinecraftLinkState(body);
                if (state) this.accept(state, true);
                return state !== null;
            });
        }).catch(this.crashReports.reportRejection('minecraft-link/read'));
    }

    /** Ask for a code. True when one arrived (the row moves focus to it). */
    async start(): Promise<boolean> {
        const phase = this.phase();
        const allowed = phase === 'unlinked' || (phase === 'awaitingProof' && !this.code());
        if (!allowed || this.blocked()) return false;
        this.beginWrite();
        // A new challenge replaces the old one server-side; the local copy goes now.
        this.dropChallenge();
        const outcome = await this.send(
            'POST',
            `${BASE}/challenge`,
            // A UUID in any secure context; outside one the `__Host-` cookie
            // cannot be set either, and the server's 400 reads as unavailable.
            { idempotencyKey: mintId() },
            MINECRAFT_LINK.startTokenValidityMs,
        );
        if (outcome === 'stale') return false;
        let started = false;
        this.settle(outcome, true, body => {
            const value = parseMinecraftLinkStart(body);
            const state = this.state();
            if (!value || !state) return false;
            this.accept({
                ...state,
                challenge: {
                    challengeId: value.challengeId,
                    expiresAt: value.expiresAt,
                    state: 'awaiting_proof',
                    pendingConfirmation: null,
                },
            });
            if (this.state()?.challenge?.challengeId === value.challengeId) {
                this.code.set(value.code);
                started = true;
            }
            return true;
        });
        return started;
    }

    /** Drop the code, or the Minecraft player waiting to be confirmed. */
    async cancel(): Promise<void> {
        const phase = this.phase();
        if ((phase !== 'awaitingProof' && phase !== 'awaitingConfirmation') || this.blocked()) return;
        this.beginWrite();
        this.dropChallenge();
        await this.write('DELETE', `${BASE}/challenge`, undefined, 'cancelled');
    }

    /** "Yes, that Minecraft player is me." */
    async confirm(): Promise<void> {
        if (this.phase() !== 'awaitingConfirmation' || this.blocked() || this.armExpiry()) return;
        const challenge = this.state()?.challenge;
        const pending = challenge?.pendingConfirmation;
        if (!challenge || !pending) return;
        this.beginWrite();
        await this.write(
            'POST',
            `${BASE}/challenge/confirm`,
            { challengeId: challenge.challengeId, confirmationId: pending.confirmationId },
            'linked',
        );
    }

    /** Remove the link. The row asks "are you sure" first. */
    async unlink(): Promise<void> {
        if (this.phase() !== 'linked' || this.blocked()) return;
        this.beginWrite();
        await this.write('DELETE', BASE, undefined, 'unlinked');
    }

    async copy(): Promise<void> {
        const code = this.code();
        if (!code) return;
        const generation = this.generation;
        const current = (): boolean => generation === this.generation && this.code() === code;
        try {
            const clipboard = this.document.defaultView?.navigator.clipboard;
            if (!clipboard) throw new Error('clipboard unavailable');
            await clipboard.writeText(code);
            if (current()) this.copyStatus.set('copied');
        } catch {
            if (current()) this.copyStatus.set('failed');
        }
    }

    // ─── internals ───

    private beginWrite(): void {
        this.invalidate();
        this.stopPoll();
        this.notice.set(null);
        this.busy.set(true);
    }

    /** A write that answers with the state, and the notice its success earns. */
    private async write(
        method: 'POST' | 'DELETE',
        path: string,
        json: object | undefined,
        done: MinecraftLinkNotice,
    ): Promise<void> {
        const outcome = await this.send(method, path, json);
        if (outcome === 'stale') return;
        this.settle(outcome, true, body => {
            const state = parseMinecraftLinkState(body);
            if (!state) return false;
            this.accept(state);
            this.notice.set(done);
            return true;
        });
    }

    private async send(
        method: 'GET' | 'POST' | 'DELETE',
        path: string,
        json?: object,
        minValidityMs = 0,
    ): Promise<Outcome> {
        const generation = this.generation;
        const disowned = (): boolean => !this.alive || generation !== this.generation;
        let token: string | null = null;
        try {
            token = await this.auth.getValidAccessToken(minValidityMs);
        } catch {
            /* a refresh that could not answer: no token, which reads as offline below */
        }
        if (disowned()) return 'stale';
        if (!token) return this.auth.isSignedIn() ? 'offline' : 'no-session';
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), MINECRAFT_LINK.requestTimeoutMs);
        try {
            const res = await fetch(pmdApiUrl(path), {
                method,
                headers: json
                    ? { ...bearerHeader(token), 'Content-Type': 'application/json' }
                    : bearerHeader(token),
                body: json ? JSON.stringify(json) : undefined,
                credentials: 'same-origin',
                cache: 'no-store',
                signal: controller.signal,
            });
            const body: unknown = await res.json().catch(() => null);
            if (disowned()) return 'stale';
            return { status: res.status, body, retryAfter: res.headers.get('Retry-After') };
        } catch {
            return disowned() ? 'stale' : 'offline';
        } finally {
            clearTimeout(timer);
        }
    }

    /**
     * Everything an answer can do besides succeed. A failed READ keeps what is
     * on screen (a code is shown once; a network blip must not take it) and
     * polls on; a failed WRITE says so and re-reads, because it may have
     * happened anyway.
     */
    private settle(outcome: Exclude<Outcome, 'stale'>, write: boolean, ok: (body: unknown) => boolean): void {
        this.busy.set(false);
        this.reading = false;
        if (outcome === 'no-session') {
            this.reset();
            return;
        }
        if (outcome !== 'offline') {
            const { status, body } = outcome;
            if (status >= 200 && status < 300 && ok(body)) return;
            if (status === 401 || status === 403) {
                this.reset();
                this.rejected.set(true);
                this.notice.set('signedOut');
                return;
            }
            if (status === 429 || status === 503) this.coolDown(outcome.retryAfter);
            if (status === 429) {
                this.notice.set('rate');
                this.schedulePoll();
                return;
            }
            if (write && (status === 404 || status === 409)) {
                this.dropChallenge();
                this.notice.set(minecraftLinkErrorCode(body) === 'expired' ? 'expired' : 'conflict');
                this.reload();
                return;
            }
        }
        if (write) {
            this.notice.set('unavailable');
            this.reload();
            return;
        }
        if (this.state()) this.schedulePoll();
        else this.failed.set(true);
    }

    /**
     * Take a state. `fromRead`: a challenge that vanished between two reads
     * was not ended here — it ran out, was replaced, or another tab of this
     * browser confirmed it — and the notice says which.
     */
    private accept(next: MinecraftAccountLinkState, fromRead = false): void {
        const previous = this.state()?.challenge ?? null;
        if (next.challenge?.challengeId !== previous?.challengeId || next.challenge?.state !== 'awaiting_proof') {
            this.code.set(null);
            this.copyStatus.set(null);
        }
        this.state.set(next);
        this.failed.set(false);
        if (fromRead && previous && !next.challenge) {
            const proved = previous.pendingConfirmation?.minecraftUuid;
            this.notice.set(proved && next.association?.minecraftUuid === proved ? 'linked' : 'expired');
        }
        if (next.availability !== 'available') {
            this.dropChallenge();
            return;
        }
        if (!this.armExpiry()) this.schedulePoll();
    }

    /**
     * Time the challenge out where it stands; true when it already has. The
     * pending confirmation's own expiry counts too (the server gives both the
     * challenge's five minutes, and a proof never extends them).
     */
    private armExpiry(): boolean {
        clearTimeout(this.expiryTimer);
        const challenge = this.state()?.challenge;
        if (!challenge) return false;
        const end = Math.min(
            Date.parse(challenge.expiresAt),
            Date.parse(challenge.pendingConfirmation?.expiresAt ?? challenge.expiresAt),
        );
        if (!(end > Date.now())) {
            this.invalidate();
            this.busy.set(false);
            this.dropChallenge();
            this.notice.set('expired');
            return true;
        }
        this.expiryTimer = setTimeout(() => this.armExpiry(), end - Date.now());
        return false;
    }

    private schedulePoll(): void {
        this.stopPoll();
        if (this.state()?.challenge?.state !== 'awaiting_proof' || this.document.hidden) return;
        if (this.phase() !== 'awaitingProof') return;
        const delay = Math.max(MINECRAFT_LINK.pollIntervalMs, (this.retryAt() ?? 0) - Date.now());
        this.pollTimer = setTimeout(() => this.reload(), delay);
    }

    private stopPoll(): void {
        clearTimeout(this.pollTimer);
        this.pollTimer = undefined;
    }

    private coolDown(retryAfter: string | null): void {
        const delay = retryAfterDelayMs(retryAfter, MINECRAFT_LINK.retryFallbackMs);
        this.retryAt.set(Date.now() + delay);
        clearTimeout(this.cooldownTimer);
        this.cooldownTimer = setTimeout(() => {
            this.retryAt.set(null);
            this.reload();
        }, delay);
    }

    /** Hidden: no polling. Back: catch up, unless the code ran out meanwhile. */
    private onVisibility(): void {
        if (this.document.hidden) {
            this.stopPoll();
            return;
        }
        if (this.armExpiry()) return;
        this.reload();
    }

    private invalidate(): void {
        this.generation++;
        this.reading = false;
    }

    private dropChallenge(): void {
        this.code.set(null);
        this.copyStatus.set(null);
        this.stopPoll();
        clearTimeout(this.expiryTimer);
        this.state.update(state => (state?.challenge ? { ...state, challenge: null } : state));
    }

    private reset(): void {
        this.invalidate();
        this.busy.set(false);
        this.dropChallenge();
        clearTimeout(this.cooldownTimer);
        this.retryAt.set(null);
        this.state.set(null);
        this.failed.set(false);
        this.rejected.set(false);
        this.notice.set(null);
    }
}
