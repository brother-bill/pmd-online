import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Subject, firstValueFrom } from 'rxjs';
import {
    ONLINE_CONSENT_VERSION,
    ONLINE_STANDING_ERRORS,
    OnlineStandingSchema,
    hasCurrentOnlineConsent,
    pmdOnline,
    type OnlineStanding,
} from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { apiConfigured } from '../../../shared/lib/http/online-features';
import { pmdRoute } from '../../../shared/lib/http/pmd-route';
import { forgetConsent, recordConsent, recordedConsent } from '../lib/consent-record';
import {
    OnlineConsentDialogComponent,
    type OnlineConsentAcceptResult,
    type OnlineConsentDialogData,
    type OnlineConsentChoice,
} from '../ui/dialog/online-consent-dialog/online-consent-dialog.component';
import {
    OnlineBanDialogComponent,
    type OnlineBanDialogData,
} from '../ui/dialog/online-ban-dialog/online-ban-dialog.component';

/** What one gate decided. */
export type OnlineGateOutcome =
    /** Go online: consent is current and no ban is in force, or there is no account to ask about. */
    | 'allowed'
    /** The notice is not accepted: the player declined it, or was not asked. Stay offline. */
    | 'declined'
    /** A ban from online play is in force. Stay offline. */
    | 'banned'
    /** `askForOpenRoom` only: the notice was taken away (a scene handoff) or could not be shown. Ask again later. */
    | 'unanswered';

/**
 * How a gate meets a notice nobody has accepted yet: shows it (`ask`), does
 * not (`quiet`), or shows it for a room that is already open (`open-room`).
 */
type GateMode = 'ask' | 'quiet' | 'open-room';

/**
 * The online-play gate (the anti-cheat system's player-facing side): before
 * any online mode starts, Zosma or a P2P party (and with it a table, a spar,
 * the café, a home visit), the signed-in player must have accepted the
 * online-play notice at its current version (`ONLINE_CONSENT_VERSION`) and
 * must not be banned.
 *
 * `gate()` is the one a player's press goes through: it reads
 * `GET /pmd/online/standing`, and when the notice is not accepted shows it
 * (`OnlineConsentDialogComponent`) and goes online only once
 * `POST /pmd/online/consent` has landed. Declining stays offline, and so does
 * a ban, which is shown with its end and the appeal link
 * (`OnlineBanDialogComponent`). `allowedWithoutAsking()` is the same check
 * with no dialog, for what starts on its own (a reload's party rejoin).
 * `askForOpenRoom()` is for a party room that is open already
 * (`OpenRoomConsentService`): a guest who signed in under one, a notice that
 * changed since it opened, or a ban that began since.
 *
 * What never asks:
 * - offline play: nothing calls the gate until an online mode is chosen;
 * - a guest: the notice is about an account's online save, and there is no
 *   account to record an answer against (api-time's world ticket refuses a
 *   guest anyway, `auth`);
 * - a build with no server (`apiConfigured`).
 *
 * api-time unreachable: the account's acceptance as this device last heard
 * it (`consent-record.ts`) lets it through; with none, the notice is shown
 * and its Accept needs api-time, as always. api-time still enforces the
 * consent and the ban itself on the world ticket and TURN credentials
 * (`WorldTicketService` answers those refusals through `consentRefused` and
 * `banRefused`).
 *
 * One gate at a time: a second online press while the notice is up joins the
 * first gate's answer rather than opening a second notice.
 */
@Injectable({ providedIn: 'root' })
export class OnlineConsentService {
    private readonly auth = inject(PmdAuthService);
    private readonly dialogs = inject(DialogService);
    private readonly http = inject(HttpClient);

    /** A standing that allowed online play, for whom and when it was read. Nothing else is kept. */
    private allowed: { userId: number | null; at: number } | null = null;
    private pending: { mode: GateMode; outcome: Promise<OnlineGateOutcome> } | null = null;

    private readonly accepted = new Subject<void>();
    /**
     * Emits when api-time has said this account's consent is current: the
     * notice's Accept was recorded, or a standing read says it already was.
     */
    readonly accepted$ = this.accepted.asObservable();

    /**
     * True when going online needs nothing read and nothing asked: no
     * account (a guest), no server in this build, or a standing that allowed
     * it within `onlineStandingFreshMs`. Synchronous, so a caller can skip
     * the asynchronous gate, and its delay, whenever this already says yes:
     * `if (!consent.allowedNow() && !(await consent.gate())) return;`.
     */
    allowedNow(): boolean {
        if (!apiConfigured() || !this.auth.isSignedIn()) return true;
        const fresh = this.allowed;
        return fresh !== null && fresh.userId === this.userId() && Date.now() - fresh.at < BALANCE.onlineStandingFreshMs;
    }

    /** Ask the player when they must be asked; resolves true when the online mode may start. */
    async gate(): Promise<boolean> {
        return (await this.check('ask')) === 'allowed';
    }

    /** The same check with no dialog: true only when nothing would have to be asked. */
    async allowedWithoutAsking(): Promise<boolean> {
        return (await this.check('quiet')) === 'allowed';
    }

    /**
     * api-time refused a world ticket 403 `online_consent_required`: what this
     * page believed is stale (the notice was bumped since). Forgets it and
     * gates again, asking. True when the player accepted.
     */
    async consentRefused(): Promise<boolean> {
        this.forgetAllowed();
        return this.gate();
    }

    /**
     * api-time refused an OPEN party room its TURN credentials 403
     * `online_consent_required`: the same notice, over a room the player is
     * already in. Declining it there costs them the party, so only its two
     * buttons answer it: Escape, B and the backdrop do not close it, and one
     * a scene handoff closed is `unanswered`, not declined. `unanswered` too
     * while another gate is asking, whose answer is about that press.
     *
     * Refused as `banned` (403 `online_banned`) it reads the standing all the
     * same, since the ban may have ended before the player could be told; a
     * standing that cannot be read leaves api-time's refusal as the answer.
     */
    async askForOpenRoom(refusal: 'consent-required' | 'banned'): Promise<OnlineGateOutcome> {
        if (this.pending && this.pending.mode !== 'quiet') return 'unanswered';
        const banned = refusal === 'banned';
        // A ban says nothing against the acceptance this device remembers.
        if (banned) this.allowed = null;
        else this.forgetAllowed();
        return this.check('open-room', banned);
    }

    /** What this page and this device believed about the account's consent is stale. */
    private forgetAllowed(): void {
        this.allowed = null;
        const userId = this.userId();
        if (userId !== null) forgetConsent(userId);
    }

    /**
     * api-time refused a world ticket 403 `online_banned`: reads the standing
     * for the ban's end and the appeal link, and shows them. Resolves when the
     * player has closed the message.
     */
    async banRefused(): Promise<void> {
        this.allowed = null;
        const standing = await this.readStanding();
        await this.showBan(standing);
    }

    private check(mode: GateMode, refusedAsBanned = false): Promise<OnlineGateOutcome> {
        // A quiet check behind an asking one waits for its answer; an asking
        // one behind a quiet one still gets to ask.
        const pending = this.pending;
        if (pending && (pending.mode !== 'quiet' || mode === 'quiet')) return pending.outcome;
        const outcome = this.decide(mode, refusedAsBanned).finally(() => {
            if (this.pending?.outcome === outcome) this.pending = null;
        });
        this.pending = { mode, outcome };
        return outcome;
    }

    private async decide(mode: GateMode, refusedAsBanned: boolean): Promise<OnlineGateOutcome> {
        if (this.allowedNow()) return 'allowed';
        const userId = this.userId();
        this.allowed = null;
        const read = await this.fetchStanding();
        // A 401 the session could not renew: there is no account behind this
        // page any more, so nothing to ask about (the world ticket refuses
        // `auth` on its own).
        if (read === 'signed-out') return 'allowed';
        if (read === 'unreachable') {
            if (refusedAsBanned) {
                await this.showBan(null);
                return 'banned';
            }
            if (recordedConsent(userId)) return 'allowed';
            return mode === 'quiet' ? 'declined' : this.ask(mode);
        }
        if (read.ban !== null) {
            if (mode !== 'quiet') await this.showBan(read);
            return 'banned';
        }
        if (hasCurrentOnlineConsent(read)) {
            this.noteAllowed(read);
            return 'allowed';
        }
        if (userId !== null) forgetConsent(userId);
        return mode === 'quiet' ? 'declined' : this.ask(mode);
    }

    /** Show the notice; 'allowed' once its Accept has been recorded by api-time. */
    private async ask(mode: Exclude<GateMode, 'quiet'>): Promise<OnlineGateOutcome> {
        const ref = this.dialogs.open<OnlineConsentDialogComponent, OnlineConsentDialogData, OnlineConsentChoice>(
            OnlineConsentDialogComponent,
            {
                // A question the player must answer before going online. Escape,
                // B and the backdrop answer it too: as Stay offline. Not over
                // an open room (`askForOpenRoom`).
                role: 'alertdialog',
                disableClose: mode === 'open-room',
                ariaDescribedBy: 'online-consent-notice',
                data: { accept: () => this.accept() },
            },
            { prompt: true },
        );
        const choice = await firstValueFrom(ref.closed);
        if (choice === 'accepted') return 'allowed';
        return mode === 'open-room' && choice === undefined ? 'unanswered' : 'declined';
    }

    /** The notice's Accept: `POST /pmd/online/consent` at this build's version. */
    private async accept(): Promise<OnlineConsentAcceptResult> {
        const answer = await pmdRoute(pmdOnline.pmdAcceptOnlineConsent, { body: { version: ONLINE_CONSENT_VERSION } }, {
            http: this.http,
            schema: OnlineStandingSchema,
            timeoutMs: BALANCE.onlineStandingTimeoutMs,
            session: this.auth,
        });
        if (answer.ok) {
            if (answer.data.ban !== null) {
                // Accepting lifts no ban: the standing it answered says so.
                void this.showBan(answer.data);
                return 'banned';
            }
            this.noteAllowed(answer.data);
            return 'accepted';
        }
        // This build's notice is older than api-time's: it cannot be the
        // text the player is agreeing to.
        if (answer.status === 409 && codeOf(answer.body) === ONLINE_STANDING_ERRORS.consentRequired) return 'outdated';
        return 'failed';
    }

    private noteAllowed(standing: OnlineStanding): void {
        const userId = this.userId();
        this.allowed = { userId, at: Date.now() };
        if (userId !== null && standing.consent !== null) recordConsent(userId, standing.consent.version);
        this.accepted.next();
    }

    private async readStanding(): Promise<OnlineStanding | null> {
        const read = await this.fetchStanding();
        return typeof read === 'string' ? null : read;
    }

    private async fetchStanding(): Promise<OnlineStanding | 'signed-out' | 'unreachable'> {
        const answer = await pmdRoute(pmdOnline.pmdGetOnlineStanding, {}, {
            http: this.http,
            schema: OnlineStandingSchema,
            timeoutMs: BALANCE.onlineStandingTimeoutMs,
            session: this.auth,
        });
        if (answer.ok) return answer.data;
        return answer.refusal === 'signed-out' ? 'signed-out' : 'unreachable';
    }

    private async showBan(standing: OnlineStanding | null): Promise<void> {
        const ref = this.dialogs.open<OnlineBanDialogComponent, OnlineBanDialogData, void>(OnlineBanDialogComponent, {
            role: 'alertdialog',
            ariaDescribedBy: 'online-ban-body',
            data: { until: standing?.ban?.until ?? null, known: standing?.ban != null, appealUrl: standing?.appealUrl ?? null },
        });
        await firstValueFrom(ref.closed);
    }

    private userId(): number | null {
        return this.auth.user()?.id ?? null;
    }
}

function codeOf(body: unknown): unknown {
    return typeof body === 'object' && body !== null ? (body as { code?: unknown }).code : undefined;
}
