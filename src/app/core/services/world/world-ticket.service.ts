import { Injectable, inject } from '@angular/core';
import { environment } from '../../../../environments/environment';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { WorldTicketRefusal } from '../../../shared/lib/multiplayer/world-room';
import { WorldConfigService } from './world-config.service';

const TICKET_TIMEOUT_MS = 8_000;

/** api-time could not be asked, or did not answer with a ticket: one failed attempt. */
export class WorldTicketError extends Error {
    constructor(readonly code: 'unavailable') {
        super(`world ticket: ${code}`);
    }
}

/**
 * api-time's 60-second world ticket (doc 50 §8, the `/auth/sse-token`
 * pattern): `POST /pmd/world/ticket` with the player's bearer, answered with
 * `{ ticket, expiresIn }`. `WorldRoom` asks for one only when it has no
 * `resume` token, so an api-time outage strands nobody already in a world.
 *
 * Rejects rather than returning null, because that is what `WorldRoom`'s
 * `getTicket` is: a rejection is a failed attempt, and five of them are
 * "Lost connection to Zosma". Two rejections are answers instead, and end
 * the room at once (`WorldTicketRefusal`): no session is `auth` ("Sign in to
 * join Zosma"), and api-time's `world_closed` beta gate is `closed`, which
 * hides the Zosma row (doc 50 §7.3).
 */
@Injectable({ providedIn: 'root' })
export class WorldTicketService {
    private readonly auth = inject(PmdAuthService);
    private readonly config = inject(WorldConfigService);

    async ticket(): Promise<string> {
        const token = await this.auth.getValidAccessToken();
        // A test relay's ticket is the suite's stub, which needs no bearer
        // (`WorldConfigService.ticketsWithoutSession`).
        if (!token && !this.config.ticketsWithoutSession()) throw new WorldTicketRefusal('auth');
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), TICKET_TIMEOUT_MS);
        try {
            const res = await fetch(`${environment.apiBaseUrl.replace(/\/+$/, '')}/pmd/world/ticket`, {
                method: 'POST',
                headers: token ? { Authorization: `Bearer ${token}` } : {},
                signal: controller.signal,
            });
            const body: unknown = await res.json().catch(() => null);
            if (res.status === 403 && codeOf(body) === 'world_closed') {
                throw new WorldTicketRefusal('closed');
            }
            const ticket = res.ok ? ticketOf(body) : null;
            if (ticket === null) throw new WorldTicketError('unavailable');
            return ticket;
        } catch (error) {
            if (error instanceof WorldTicketRefusal || error instanceof WorldTicketError) throw error;
            throw new WorldTicketError('unavailable');
        } finally {
            clearTimeout(timer);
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
