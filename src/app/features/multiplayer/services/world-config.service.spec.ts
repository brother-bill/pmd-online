import { afterEach, describe, expect, it } from 'vitest';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../../environments/environment';
import { answerPmdRequest, sentPmdApi } from '../../../../testing/pmd-api-testing';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { WorldTicketRefusal } from '../lib/world-room';
import { WorldConfigService } from './world-config.service';
import { WorldTicketError, WorldTicketService } from './world-ticket.service';

/**
 * The two-player Zosma e2e's seam (`__pmdTestApi.useWorldRelay`): a local
 * relay's address, and tickets asked for with no account session. What is
 * pinned here is that without the override nothing changes — the address is
 * `environment.worldUrl` and a signed-out player is refused `auth` before any
 * request — and that with it, the request goes out session-less for the
 * suite's stub to answer. Either way it goes with credentials (the cookie
 * session) and never with an Authorization header.
 *
 * The body names a save (`WorldTicketRequestSchema`): the one a push just
 * stored for a real ticket (`SyncService.worldTicketSave`), the device's own
 * for a test relay's (`localWorldTicketSave`), which pushes nothing.
 */

const TICKET = '/api/pmd/world/ticket';

const PUSHED = { slot: 1, revision: 4, blobHash: 'a'.repeat(64) } as const;
const LOCAL = { slot: 1, revision: 0, blobHash: 'b'.repeat(64) } as const;

function build(signedIn: boolean, pushed: typeof PUSHED | null = PUSHED): {
    config: WorldConfigService;
    tickets: WorldTicketService;
    http: HttpTestingController;
} {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            { provide: PmdAuthService, useValue: { isSignedIn: () => signedIn, renewSession: async () => false } },
            {
                provide: SyncService,
                useValue: { worldTicketSave: async () => pushed, localWorldTicketSave: async () => LOCAL },
            },
        ],
    });
    return {
        config: TestBed.inject(WorldConfigService),
        tickets: TestBed.inject(WorldTicketService),
        http: TestBed.inject(HttpTestingController),
    };
}

/**
 * Answer the one `POST /api/pmd/world/ticket` once it is sent (the save is
 * named first, so it leaves a tick later), for a look at what was sent.
 */
async function answer(http: HttpTestingController, reply: Parameters<typeof answerPmdRequest>[1]) {
    return answerPmdRequest(await sentPmdApi(http, 'POST', TICKET), reply).request;
}

/** api-time mints one. */
function mint(http: HttpTestingController) {
    return answer(http, { body: { ticket: 'signed.ticket.here', expiresIn: 60 } });
}

describe('WorldConfigService', () => {
    const worldUrl = environment.worldUrl;
    afterEach(() => {
        environment.worldUrl = worldUrl;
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
    let http: HttpTestingController | undefined;
    afterEach(() => {
        http?.verify();
        http = undefined;
    });

    it('refuses a signed-out player with auth, and asks api-time nothing', async () => {
        const built = build(false);
        http = built.http;
        await expect(built.tickets.ticket()).rejects.toBeInstanceOf(WorldTicketRefusal);
        http.expectNone(TICKET);
    });

    it('asks with the cookie session when there is one, and no Authorization header', async () => {
        const built = build(true);
        http = built.http;
        const ticket = built.tickets.ticket();
        const request = await mint(http);
        await expect(ticket).resolves.toBe('signed.ticket.here');
        expect(request.method).toBe('POST');
        expect(request.withCredentials).toBe(true);
        expect(request.headers.has('Authorization')).toBe(false);
        expect(request.body).toEqual(PUSHED);
    });

    it('asks api-time nothing when the save could not be pushed: one failed attempt', async () => {
        const built = build(true, null);
        http = built.http;
        await expect(built.tickets.ticket()).rejects.toBeInstanceOf(WorldTicketError);
        http.expectNone(TICKET);
    });

    it('asks a test relay with credentials too, and no Authorization header', async () => {
        const built = build(false);
        http = built.http;
        built.config.useTestRelay('ws://localhost:44647');
        const ticket = built.tickets.ticket();
        const request = await mint(http);
        await expect(ticket).resolves.toBe('signed.ticket.here');
        expect(request.method).toBe('POST');
        expect(request.withCredentials).toBe(true);
        expect(request.headers.has('Authorization')).toBe(false);
        expect(request.body).toEqual(LOCAL);
    });

    it('ends the room on 403 world_closed, and is one failed attempt on 503 world_not_configured', async () => {
        const built = build(true);
        http = built.http;
        const closed = built.tickets.ticket();
        await answer(http, { status: 403, body: { code: 'world_closed' } });
        await expect(closed).rejects.toMatchObject({ reason: 'closed' });
        const unconfigured = built.tickets.ticket();
        await answer(http, { status: 503, body: { code: 'world_not_configured' } });
        await expect(unconfigured).rejects.toBeInstanceOf(WorldTicketError);
        const outOfSync = built.tickets.ticket();
        await answer(http, { status: 409, body: { code: 'save_out_of_sync' } });
        await expect(outOfSync).rejects.toBeInstanceOf(WorldTicketError);
    });
});
