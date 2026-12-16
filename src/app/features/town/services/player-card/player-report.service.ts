import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { PLAYER_REPORT_ERROR_CODES, pmdHome, type PlayerReportReason } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { pmdRoute } from '../../../../shared/lib/http/pmd-route';
import type { PmdRequestRefused } from '../../../../shared/lib/http/pmd-request';
import { PartySessionService } from '../../../multiplayer/services/party-session.service';

/**
 * The player card's Report player (#5820; owner, 2026-12-06): one player
 * reports another to the operator, who reads it in the admin player
 * inspector. A record for a person to read, never a sanction, and the
 * reported player is never told.
 *
 * A world stranger carries no account id here, so a report names them by
 * the relay's card token, as the card itself was opened with. The token
 * lives a minute at most, less than a player may spend choosing a reason,
 * so a FRESH one is asked for when the report is sent
 * (`PartySessionService.requestWorldCard`), never the one the card loaded
 * with. Then `POST /pmd/players/report` (`pmdReportPlayer`) on the cookie
 * session.
 *
 * Signed-in only: a guest has no account to report from, and is told so
 * without a request. The relay's own `report` frame (a chat line's hash in
 * its log, `ChatService.reportLine`) is a separate thing.
 */

/**
 * How a report went, each a `story.player-card.report.outcome.*` line:
 *
 *  - `sent`: stored for the operator (204).
 *  - `already-reported`: this player was reported from this account in the
 *    last day (409). Counted as reported, as `sent` is.
 *  - `report-limit`: this account's daily cap (429 `report-limit`).
 *  - `rate-limited`: any other 429 (the route's throttle).
 *  - `player-gone`: no token from the relay (they left our room, or there is
 *    no world), or api-time's 404 `player-gone`.
 *  - `signed-out`: no account session, or one api-time refused.
 *  - `offline`: no answer at all.
 *  - `unavailable`: anything else (a 5xx, a timeout, a refusal this build
 *    does not know, an api-time older than the route).
 */
export type PlayerReportOutcome =
    | 'sent'
    | 'already-reported'
    | 'report-limit'
    | 'rate-limited'
    | 'player-gone'
    | 'signed-out'
    | 'offline'
    | 'unavailable';

/** Which account session the reported set belongs to. */
interface Owner { version: number; userId: number | null; signedIn: boolean }

@Injectable({ providedIn: 'root' })
export class PlayerReportService {
    private readonly auth = inject(PmdAuthService);
    private readonly http = inject(HttpClient);
    private readonly party = inject(PartySessionService);

    private owner: Owner = this.readOwner();
    /** World peers reported (or found already reported) from this account, this session. */
    private readonly _reported = signal<ReadonlySet<string>>(new Set());
    /** One report at a time per peer. */
    private readonly sends = new Map<string, Promise<PlayerReportOutcome>>();

    /**
     * Has world peer `worldPeerId` been reported from this account this
     * session? Reactive (a card's computed reads it), so it writes nothing:
     * another account's set simply reads as empty.
     */
    isReported(worldPeerId: string): boolean {
        return this.current(this.owner) && this._reported().has(worldPeerId);
    }

    /**
     * Report world peer `worldPeerId` for `reason`, with `note` for the
     * operator when given (a story's hash, doc 90 §9). A second call for the
     * same peer while one is out gets that one's answer. Never rejects.
     */
    report(worldPeerId: string, reason: PlayerReportReason, note?: string): Promise<PlayerReportOutcome> {
        const owner = this.syncOwner();
        if (!owner.signedIn) return Promise.resolve('signed-out');
        const pending = this.sends.get(worldPeerId);
        if (pending) return pending;
        const send = this.send(owner, worldPeerId, reason, note).finally(() => {
            if (this.sends.get(worldPeerId) === send) this.sends.delete(worldPeerId);
        });
        this.sends.set(worldPeerId, send);
        return send;
    }

    private async send(owner: Owner, worldPeerId: string, reason: PlayerReportReason, note?: string): Promise<PlayerReportOutcome> {
        const token = await this.party.requestWorldCard(worldPeerId);
        if (!this.current(owner)) return this.ownerMoved();
        if (token === null) return 'player-gone';
        const answer = await pmdRoute(pmdHome.pmdReportPlayer, { body: { token, reason, ...(note ? { note } : {}) } }, {
            http: this.http,
            timeoutMs: BALANCE.playerCard.requestTimeoutMs,
            session: this.auth,
        });
        if (!this.current(owner)) return this.ownerMoved();
        const outcome = answer.ok ? 'sent' : refusalOutcome(answer);
        if (outcome === 'sent' || outcome === 'already-reported') {
            this._reported.update(set => new Set(set).add(worldPeerId));
        }
        return outcome;
    }

    /** The account changed under a report: whatever it got belongs to nobody here. */
    private ownerMoved(): PlayerReportOutcome {
        return this.auth.isSignedIn() ? 'unavailable' : 'signed-out';
    }

    private readOwner(): Owner {
        return { version: this.auth.accountVersion, userId: this.auth.user()?.id ?? null, signedIn: this.auth.isSignedIn() };
    }

    private current(owner: Owner): boolean {
        const now = this.readOwner();
        return owner.version === now.version && owner.userId === now.userId && owner.signedIn === now.signedIn;
    }

    /** A new account session forgets whom the last one reported. */
    private syncOwner(): Owner {
        if (!this.current(this.owner)) {
            this.owner = this.readOwner();
            this._reported.set(new Set());
            this.sends.clear();
        }
        return this.owner;
    }
}

function refusalOutcome(answer: PmdRequestRefused): PlayerReportOutcome {
    if (answer.status === null) return answer.refusal === 'timeout' ? 'unavailable' : 'offline';
    if (answer.refusal === 'signed-out') return 'signed-out';
    const code = errorCode(answer.body);
    if (answer.status === 429) return code === PLAYER_REPORT_ERROR_CODES.reportLimit ? 'report-limit' : 'rate-limited';
    if (code === PLAYER_REPORT_ERROR_CODES.alreadyReported) return 'already-reported';
    if (code === PLAYER_REPORT_ERROR_CODES.playerGone) return 'player-gone';
    return 'unavailable';
}

/** api-time's refusal code: its body's `message` (or `code`). */
function errorCode(body: unknown): unknown {
    if (!body || typeof body !== 'object') return null;
    if ('message' in body) return body.message;
    return 'code' in body ? body.code : null;
}
