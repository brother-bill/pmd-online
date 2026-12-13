import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { ONLINE_STANDING_ERRORS, pmdWorld } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { WorldTicketRefusal } from '../lib/world-room';
import { WorldConfigService } from './world-config.service';
import { pmdRoute } from '../../../shared/lib/http/pmd-route';
import { OnlineConsentService } from '../../online-consent/services/online-consent.service';

const TICKET_TIMEOUT_MS = 8_000;

/** api-time could not be asked, or did not answer with a ticket: one failed attempt. */
export class WorldTicketError extends Error {
    constructor(readonly code: 'unavailable') {
        super(`world ticket: ${code}`);
    }
}

/**
 * api-time's 60-second world ticket (doc 50 §8, the `/auth/sse-token`
 * pattern): `POST /pmd/world/ticket` with the player's session cookies
 * (`pmdMintWorldTicket`), answered with
 * `{ ticket, expiresIn }`. `WorldRoom` asks for one only when it has no
 * `resume` token, so an api-time outage strands nobody already in a world.
 *
 * Rejects rather than returning null, because that is what `WorldRoom`'s
 * `getTicket` is: a rejection is a failed attempt, and five of them are
 * "Lost connection to Zosma". Two rejections are answers instead, and end
 * the room at once (`WorldTicketRefusal`): no session is `auth` ("Sign in to
 * join Zosma"), and api-time's `world_closed` beta gate is `closed`, which
 * hides the Zosma row (doc 50 §7.3). A 503 `world_not_configured` (no
 * ticket key on api-time) is no answer: one failed attempt, like any 5xx.
 *
 * The body names the save the player will play (`WorldTicketRequestSchema`:
 * slot, revision, `blobHash`), and api-time mints only for the save it
 * holds, so the save is pushed first (`SyncService.worldTicketSave`). A push
 * that does not land is one failed attempt, asking nothing. A 409
 * `save_out_of_sync` (the save moved between the push and the mint) pushes
 * again and asks once more; a second one is a failed attempt.
 *
 * The online standing (`OnlineConsentService`): the Zosma row's Join gates
 * before it opens the room, so these are for a room nobody pressed Join for
 * (a reload's rejoin, an availability retry) or a notice bumped since. A 403
 * `online_consent_required` shows the notice and asks once more when the
 * player accepts it, and ends the room `declined` when they do not. A 403
 * `online_banned` ends it `banned`, and the ban is shown with its appeal
 * link.
 */
@Injectable({ providedIn: 'root' })
export class WorldTicketService {
    private readonly auth = inject(PmdAuthService);
    private readonly config = inject(WorldConfigService);
    private readonly sync = inject(SyncService);
    private readonly consent = inject(OnlineConsentService);
    private readonly crashReports = inject(CrashReportService);
    /** `POST /pmd/world/ticket`, through its route definition (`pmdRoute`). */
    private readonly http = inject(HttpClient);

    async ticket(): Promise<string> {
        // A test relay's ticket is the suite's stub, which needs no session
        // (`WorldConfigService.ticketsWithoutSession`).
        const testRelay = this.config.ticketsWithoutSession();
        if (!this.auth.isSignedIn() && !testRelay) throw new WorldTicketRefusal('auth');
        let resynced = false;
        let consented = false;
        for (;;) {
            // The suite's stub checks no save, and its signed-in player has no
            // api-time to push to: the save as this device holds it.
            const save = testRelay ? await this.sync.localWorldTicketSave() : await this.sync.worldTicketSave();
            if (save === null) throw new WorldTicketError('unavailable');
            const answer = await pmdRoute(pmdWorld.pmdMintWorldTicket, { body: save }, {
                http: this.http,
                timeoutMs: TICKET_TIMEOUT_MS,
                session: this.auth,
            });
            if (answer.ok) {
                const ticket = ticketOf(answer.data);
                if (ticket === null) throw new WorldTicketError('unavailable');
                return ticket;
            }
            const code = codeOf(answer.body);
            if (answer.status === 403 && code === 'world_closed') throw new WorldTicketRefusal('closed');
            if (answer.status === 403 && code === ONLINE_STANDING_ERRORS.banned) {
                this.consent.banRefused().catch(this.crashReports.reportRejection('WorldTicketService.banRefused'));
                throw new WorldTicketRefusal('banned');
            }
            if (answer.status === 403 && code === ONLINE_STANDING_ERRORS.consentRequired) {
                // Accepted once and refused again: api-time and this page
                // disagree, and asking again would loop. One failed attempt.
                if (consented) throw new WorldTicketError('unavailable');
                if (!(await this.consent.consentRefused())) throw new WorldTicketRefusal('declined');
                consented = true;
                continue;
            }
            if (answer.status === 409 && code === ONLINE_STANDING_ERRORS.saveOutOfSync && !resynced) {
                resynced = true;
                continue;
            }
            throw new WorldTicketError('unavailable');
        }
    }
}

function codeOf(body: unknown): unknown {
    return typeof body === 'object' && body !== null ? (body as { code?: unknown }).code : undefined;
}

function ticketOf(body: unknown): string | null {
    const ticket = typeof body === 'object' && body !== null ? (body as { ticket?: unknown }).ticket : null;
    return typeof ticket === 'string' && ticket.length > 0 ? ticket : null;
}
