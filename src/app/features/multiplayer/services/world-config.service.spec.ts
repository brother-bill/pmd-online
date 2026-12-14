import { afterEach, describe, expect, it } from 'vitest';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../../environments/environment';
import { answerPmdRequest, sentPmdApi } from '../../../../testing/pmd-api-testing';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { OnlineConsentService } from '../../online-consent/services/online-consent.service';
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
 *
 * api-time's online-standing refusals are answered, not counted as lost: a
 * 409 `save_out_of_sync` pushes again and asks once more, a 403
 * `online_consent_required` shows the notice (`OnlineConsentService`) and
 * asks once more when it is accepted, and a 403 `online_banned` ends the room
 * `banned` with the ban shown.
 */

const TICKET = '/api/pmd/world/ticket';

const PUSHED = { slot: 1, revision: 4, blobHash: 'a'.repeat(64) } as const;
const LOCAL = { slot: 1, revision: 0, blobHash: 'b'.repeat(64) } as const;
const REPUSHED = { slot: 1, revision: 5, blobHash: 'c'.repeat(64) } as const;

/** The online-play gate as the ticket meets it: what `consentRefused` answers, and who asked. */
function fakeConsent(accepts = true) {
    return {
        consentRefused: vi.fn(async () => accepts),
        banRefused: vi.fn(async () => undefined),
    };
}

function build(
    signedIn: boolean,
    pushed: typeof PUSHED | null = PUSHED,
    consent = fakeConsent(),
): {
    config: WorldConfigService;
    tickets: WorldTicketService;
    http: HttpTestingController;
    pushes: () => number;
    consent: ReturnType<typeof fakeConsent>;
} {
    TestBed.resetTestingModule();
    // Each push lands a new revision: the first is PUSHED, any after it REPUSHED.
    let pushes = 0;
    TestBed.configureTestingModule({
        providers: [
            { provide: PmdAuthService, useValue: { isSignedIn: () => signedIn, renewSession: async () => false } },
            {
                provide: SyncService,
                useValue: {
                    worldTicketSave: async () => (pushed === null ? null : pushes++ === 0 ? pushed : REPUSHED),
                    localWorldTicketSave: async () => LOCAL,
                },
            },
            { provide: OnlineConsentService, useValue: consent },
        ],
    });
    return {
        config: TestBed.inject(WorldConfigService),
        tickets: TestBed.inject(WorldTicketService),
        http: TestBed.inject(HttpTestingController),
        pushes: () => pushes,
        consent,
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
    });

    it('on 409 save_out_of_sync pushes the save again and asks once more, with what the new push stored', async () => {
        const built = build(true);
        http = built.http;
        const ticket = built.tickets.ticket();
        const first = await answer(http, { status: 409, body: { code: 'save_out_of_sync' } });
        expect(first.body).toEqual(PUSHED);
        const second = await mint(http);
        expect(second.body).toEqual(REPUSHED);
        await expect(ticket).resolves.toBe('signed.ticket.here');
        expect(built.pushes()).toBe(2);
    });

    it('a second 409 in a row is one failed attempt, not a loop', async () => {
        const built = build(true);
        http = built.http;
        const ticket = built.tickets.ticket();
        await answer(http, { status: 409, body: { code: 'save_out_of_sync' } });
        await answer(http, { status: 409, body: { code: 'save_out_of_sync' } });
        await expect(ticket).rejects.toBeInstanceOf(WorldTicketError);
        expect(built.pushes()).toBe(2);
    });

    it('on 403 online_consent_required shows the notice, and asks once more when it is accepted', async () => {
        const built = build(true);
        http = built.http;
        const ticket = built.tickets.ticket();
        await answer(http, { status: 403, body: { code: 'online_consent_required' } });
        await mint(http);
        await expect(ticket).resolves.toBe('signed.ticket.here');
        expect(built.consent.consentRefused).toHaveBeenCalledTimes(1);
    });

    it('ends the room declined when the notice is declined, and asks api-time nothing more', async () => {
        const built = build(true, PUSHED, fakeConsent(false));
        http = built.http;
        const ticket = built.tickets.ticket();
        await answer(http, { status: 403, body: { code: 'online_consent_required' } });
        await expect(ticket).rejects.toMatchObject({ reason: 'declined' });
        expect(built.consent.consentRefused).toHaveBeenCalledTimes(1);
    });

    it('accepted and refused for consent again is one failed attempt: it never asks twice in one ticket', async () => {
        const built = build(true);
        http = built.http;
        const ticket = built.tickets.ticket();
        await answer(http, { status: 403, body: { code: 'online_consent_required' } });
        await answer(http, { status: 403, body: { code: 'online_consent_required' } });
        await expect(ticket).rejects.toBeInstanceOf(WorldTicketError);
        expect(built.consent.consentRefused).toHaveBeenCalledTimes(1);
    });

    it('on 403 online_banned ends the room banned and shows the ban', async () => {
        const built = build(true);
        http = built.http;
        const ticket = built.tickets.ticket();
        await answer(http, { status: 403, body: { code: 'online_banned' } });
        await expect(ticket).rejects.toMatchObject({ reason: 'banned' });
        expect(built.consent.banRefused).toHaveBeenCalledTimes(1);
        expect(built.consent.consentRefused).not.toHaveBeenCalled();
    });
});
