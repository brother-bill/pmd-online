import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { pmdWorld } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { WorldTicketRefusal } from '../lib/world-room';
import { WorldConfigService } from './world-config.service';
import { pmdRoute } from '../../../shared/lib/http/pmd-route';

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
 */
@Injectable({ providedIn: 'root' })
export class WorldTicketService {
    private readonly auth = inject(PmdAuthService);
    private readonly config = inject(WorldConfigService);
    /** `POST /pmd/world/ticket`, through its route definition (`pmdRoute`). */
    private readonly http = inject(HttpClient);

    async ticket(): Promise<string> {
        // A test relay's ticket is the suite's stub, which needs no session
        // (`WorldConfigService.ticketsWithoutSession`).
        if (!this.auth.isSignedIn() && !this.config.ticketsWithoutSession()) throw new WorldTicketRefusal('auth');
        const answer = await pmdRoute(pmdWorld.pmdMintWorldTicket, {}, {
            http: this.http,
            timeoutMs: TICKET_TIMEOUT_MS,
            session: this.auth,
        });
        if (!answer.ok && answer.status === 403 && codeOf(answer.body) === 'world_closed') {
            throw new WorldTicketRefusal('closed');
        }
        const ticket = answer.ok ? ticketOf(answer.data) : null;
        if (ticket === null) throw new WorldTicketError('unavailable');
        return ticket;
    }
}

function codeOf(body: unknown): unknown {
    return typeof body === 'object' && body !== null ? (body as { code?: unknown }).code : undefined;
}

function ticketOf(body: unknown): string | null {
    const ticket = typeof body === 'object' && body !== null ? (body as { ticket?: unknown }).ticket : null;
    return typeof ticket === 'string' && ticket.length > 0 ? ticket : null;
}
