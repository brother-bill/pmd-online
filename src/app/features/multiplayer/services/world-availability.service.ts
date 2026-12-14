import { DestroyRef, Injectable, Injector, computed, effect, inject, untracked } from '@angular/core';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import {
    WORLD_UNAVAILABLE_MESSAGE,
    WORLD_UNAVAILABLE_WHERE,
    isIdleDrop,
    recheckDelayMs,
    recoversOnItsOwn,
    reportsIdleDrop,
    worldUnavailableBudgetMessage,
    worldUnavailableCause,
    worldUnavailableTags,
    type WorldUnavailableCause,
    type WorldUnavailableFacts,
} from '../lib/world-availability';
import { PartySessionService } from './party-session.service';
import { WorldConfigService } from './world-config.service';
import { WorldDirectoryService } from './world-directory.service';

/**
 * Zosma reading "unavailable", said out loud (owner 2026-12-02: a player saw
 * it for a while before 18:47 UTC, then it worked, and nothing anywhere said
 * why).
 *
 * `cause` is why the Zosma row shows "unavailable" now
 * (`worldUnavailableCause`, held to `zosmaRowView` by its spec), whether or
 * not the row is open. Each time it becomes a cause:
 *
 *  - one connectivity breadcrumb (`world-unavailable`), so any report sent
 *    after it shows it;
 *  - at most once per session per cause, one Sentry warning, "Town world
 *    unavailable", tagged with the cause and the moment's facts
 *    (`worldUnavailableTags`: the loss's reason, the last close code, the
 *    tries made, the last directory try's milliseconds, `navigator.onLine`).
 *    No name and no id: the tags are closed words and numbers. The weather
 *    (`socket-lost`, `directory-network`, `directory-timeout`, or any cause
 *    but the server's while the browser says it is offline) goes through the
 *    crash reporter's budget first (`worldUnavailableBudgetMessage`,
 *    2026-12-12): counted every time, sent on a sampled share of days.
 *
 * An idle drop (`isIdleDrop`: the relay's `bye{idle}`, a socket that stopped
 * answering pings, most often a tab frozen in the background) is not an
 * outage, since the next Join opens the world again (Sentry
 * PMD-ONLINE-52/5Q, 2026-12-14). It gets the breadcrumb and nothing else,
 * not even the budget's count, until the session has had
 * `idleDropsBeforeReport` of them (`reportsIdleDrop`). A reconnect after one
 * that fails is lost with another reason and reported as any loss, and every
 * report carries the session's idle drops so far (`idle_drops`).
 *
 * And while it lasts, if waiting can mend it (`recoversOnItsOwn`), it checks
 * again by itself after `recheckMinMs`, doubling to `recheckMaxMs`: it asks
 * the directory, and for a lost socket (or a relay restart that outlasted
 * its two minutes) it opens the world again once the
 * directory answers (asking for the world the player last asked for). The
 * backoff starts over only once the world is back (`in`, or a directory
 * outside one); a rejoin that is lost again keeps climbing. The row's Try
 * again stays.
 */
@Injectable({ providedIn: 'root' })
export class WorldAvailabilityService {
    private readonly session = inject(PartySessionService);
    private readonly directory = inject(WorldDirectoryService);
    private readonly auth = inject(PmdAuthService);
    private readonly config = inject(WorldConfigService);
    private readonly crashReports = inject(CrashReportService);
    private readonly injector = inject(Injector);
    private readonly destroyRef = inject(DestroyRef);

    /** Why the Zosma row reads "unavailable" now, or null. */
    readonly cause = computed<WorldUnavailableCause | null>(() =>
        worldUnavailableCause({
            configured: this.config.configured(),
            signedIn: this.auth.isSignedIn() || this.config.ticketsWithoutSession(),
            state: this.session.worldState(),
            directory: this.directory.worlds(),
            directoryFailure: this.directory.lastLoad()?.failure ?? null,
        }),
    );

    private started = false;
    private current: WorldUnavailableCause | null = null;
    /** Causes already sent to Sentry this session. */
    private readonly reported = new Set<WorldUnavailableCause>();
    private recheckTimer: ReturnType<typeof setTimeout> | null = null;
    /** Idle drops this session (`isIdleDrop`). */
    private idleDrops = 0;
    /** How many re-checks this spell of unavailability has scheduled (the backoff's step). */
    private recheckStep = 0;

    /** Start watching. Idempotent; the game host calls it once at boot. */
    start(): void {
        if (this.started) return;
        this.started = true;
        effect(() => {
            const cause = this.cause();
            untracked(() => this.causeChanged(cause));
        }, { injector: this.injector });
        this.destroyRef.onDestroy(() => this.stopRecheck());
    }

    private causeChanged(cause: WorldUnavailableCause | null): void {
        const before = this.current;
        this.current = cause;
        if (cause === null) {
            this.stopRecheck();
            // A rejoin under way keeps its place in the backoff.
            if (this.session.worldState().state !== 'connecting') this.recheckStep = 0;
            return;
        }
        if (cause !== before) this.announce(cause);
        if (recoversOnItsOwn(cause, this.session.worldState())) this.scheduleRecheck();
        else this.stopRecheck();
    }

    /** The facts of this moment, for the breadcrumb and the report. */
    facts(cause: WorldUnavailableCause): WorldUnavailableFacts {
        const state = this.session.worldState();
        const link = this.session.worldLinkFacts();
        const load = this.directory.lastLoad();
        const fromDirectory = cause.startsWith('directory-');
        return {
            reason: state.state === 'lost' || state.state === 'refused' ? state.reason : null,
            lastCloseCode: link.lastCloseCode,
            attempts: fromDirectory ? (load?.attempts ?? 0) : link.attempts,
            directoryMs: load?.durationMs ?? null,
            online: typeof navigator === 'undefined' ? null : navigator.onLine,
            idleDrops: this.idleDrops,
        };
    }

    private announce(cause: WorldUnavailableCause): void {
        const idle = isIdleDrop(cause, this.session.worldState());
        if (idle) this.idleDrops += 1;
        const facts = this.facts(cause);
        const tags = worldUnavailableTags(cause, facts);
        this.crashReports.connectivityBreadcrumb({
            event: 'world-unavailable',
            attempt: Math.max(1, Number(tags['attempts']) || 1),
            facts: {
                cause: tags['cause'],
                world_reason: tags['reason'],
                close_code: tags['close_code'],
                directory_ms: tags['directory_ms'],
                online: tags['online'],
            },
        });
        // An idle drop is a breadcrumb until the session has had enough of them.
        if (idle && !reportsIdleDrop(this.idleDrops)) return;
        // The weather (a lost socket, a directory that failed outright or
        // timed out, an offline browser) is an expected-network kind: the
        // budget counts every spell and sends a sampled few.
        const admitted = this.crashReports.admitDegradation(WORLD_UNAVAILABLE_WHERE, worldUnavailableBudgetMessage(cause, facts.online));
        if (!admitted || this.reported.has(cause)) return;
        this.reported.add(cause);
        this.crashReports.captureMessage(WORLD_UNAVAILABLE_MESSAGE, {
            tags: { ...tags, ...admitted },
            fingerprint: [WORLD_UNAVAILABLE_WHERE, cause],
            level: 'warning',
        });
    }

    private scheduleRecheck(): void {
        if (this.recheckTimer !== null) return;
        const delay = recheckDelayMs(this.recheckStep);
        this.recheckStep += 1;
        this.recheckTimer = setTimeout(() => {
            this.recheckTimer = null;
            void this.recheck().catch(this.crashReports.reportRejection(WORLD_UNAVAILABLE_WHERE));
        }, delay);
    }

    private stopRecheck(): void {
        if (this.recheckTimer !== null) clearTimeout(this.recheckTimer);
        this.recheckTimer = null;
    }

    /** One re-check: ask the directory, and open a lost world again once it answers. */
    private async recheck(): Promise<void> {
        const cause = this.cause();
        if (cause === null || !recoversOnItsOwn(cause, this.session.worldState())) return;
        const worlds = await this.directory.load();
        const now = this.cause();
        if ((now === 'socket-lost' || now === 'relay-restart') && worlds !== null && recoversOnItsOwn(now, this.session.worldState())) {
            this.session.joinWorld(this.session.worldRequested());
        }
        // Still unavailable with the same cause: the effect will not run again, so go on from here.
        const after = this.cause();
        if (after !== null && recoversOnItsOwn(after, this.session.worldState())) this.scheduleRecheck();
    }
}
