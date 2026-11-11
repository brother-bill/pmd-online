import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../../environments/environment';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { WorldTicketRefusal } from '../../../shared/lib/multiplayer/world-room';
import { WorldConfigService } from './world-config.service';
import { WorldTicketService } from './world-ticket.service';

/**
 * The two-player Zosma e2e's seam (`__pmdTestApi.useWorldRelay`): a local
 * relay's address, and tickets asked for with no account session. What is
 * pinned here is that without the override nothing changes — the address is
 * `environment.worldUrl` and a signed-out player is refused `auth` before any
 * request — and that with it, the request goes out session-less for the
 * suite's stub to answer. Either way it goes with credentials (the cookie
 * session) and never with an Authorization header.
 */

function build(signedIn: boolean): {
    config: WorldConfigService;
    tickets: WorldTicketService;
    fetch: ReturnType<typeof vi.fn>;
} {
    const fetchMock = vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ ticket: 'signed.ticket.here', expiresIn: 60 }),
    }));
    vi.stubGlobal('fetch', fetchMock);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [{ provide: PmdAuthService, useValue: { isSignedIn: () => signedIn, renewSession: async () => false } }],
    });
    return {
        config: TestBed.inject(WorldConfigService),
        tickets: TestBed.inject(WorldTicketService),
        fetch: fetchMock,
    };
}

describe('WorldConfigService', () => {
    const worldUrl = environment.worldUrl;
    afterEach(() => {
        environment.worldUrl = worldUrl;
        vi.unstubAllGlobals();
    });

    it('is the environment until a test relay is set', () => {
        const { config } = build(false);
        expect(config.url()).toBe('');
        expect(config.configured()).toBe(false);
        expect(config.ticketsWithoutSession()).toBe(false);
        // Read live, so a spec that sets the environment first is seen.
        environment.worldUrl = 'wss://world.test';
        expect(config.url()).toBe('wss://world.test');
        expect(config.configured()).toBe(true);
    });

    it('a test relay replaces the address and needs no session', () => {
        const { config } = build(false);
        config.useTestRelay('ws://localhost:44647');
        expect(config.url()).toBe('ws://localhost:44647');
        expect(config.configured()).toBe(true);
        expect(config.ticketsWithoutSession()).toBe(true);
    });
});

describe('WorldTicketService', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('refuses a signed-out player with auth, and asks api-time nothing', async () => {
        const { tickets, fetch } = build(false);
        await expect(tickets.ticket()).rejects.toBeInstanceOf(WorldTicketRefusal);
        expect(fetch).not.toHaveBeenCalled();
    });

    it('asks with the cookie session when there is one, and no Authorization header', async () => {
        const { tickets, fetch } = build(true);
        await expect(tickets.ticket()).resolves.toBe('signed.ticket.here');
        expect(fetch).toHaveBeenCalledWith(
            '/api/pmd/world/ticket',
            expect.objectContaining({ method: 'POST', credentials: 'include' }),
        );
        const init = fetch.mock.calls[0][1] as RequestInit;
        expect(new Headers(init.headers).has('Authorization')).toBe(false);
    });

    it('asks a test relay with credentials too, and no Authorization header', async () => {
        const { config, tickets, fetch } = build(false);
        config.useTestRelay('ws://localhost:44647');
        await expect(tickets.ticket()).resolves.toBe('signed.ticket.here');
        expect(fetch).toHaveBeenCalledWith(
            '/api/pmd/world/ticket',
            expect.objectContaining({ method: 'POST', credentials: 'include' }),
        );
        const init = fetch.mock.calls[0][1] as RequestInit;
        expect(new Headers(init.headers).has('Authorization')).toBe(false);
    });
});
