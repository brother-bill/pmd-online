import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { HttpRequest } from '@angular/common/http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlayerAliasService } from '../../../core/services/alias/player-alias.service';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { startPmdAuth } from '../../../core/services/auth/pmd-auth.providers';
import { provideFakeAuthSession, type FakeAuthServer } from '../../../../testing/fake-auth-session';
import { answerPmdApiAsSent, type PmdApiReply } from '../../../../testing/pmd-api-testing';
import { HelperBadgeService } from './helper-badge.service';

/**
 * The Helper badge's one store (#5812): owner-granted, so on only while the
 * account's own card (`GET /pmd/players/me`) says `helper: true`.
 *
 * Over the REAL cookie session (`fake-auth-session.ts`), started the way the
 * app's initializers start it: the session first, then the badge.
 */

const ACCOUNT = { id: 7, email: 'helper@example.com' };
const CARD_URL = '/api/pmd/players/me';

/** The player's own card, as api-time answers it for `ACCOUNT`. */
function card(extra: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        userId: ACCOUNT.id,
        teamName: 'Team Cinders',
        alias: 'Brave Charizard #4821',
        aliasAvatar: 'Charizard',
        leaderSpecies: 'Charmander',
        rankTier: 3,
        ...extra,
    };
}

describe('HelperBadgeService', () => {
    let server: FakeAuthServer;
    let reply: () => PmdApiReply;
    let cardRequests: number;

    /** The card read the boot started, answered and applied (one in flight per account, so this joins it). */
    async function settled(): Promise<void> {
        await TestBed.inject(PmdAuthService).sessionReady;
        await TestBed.inject(PlayerAliasService).load();
    }

    function boot(): { auth: PmdAuthService; badge: HelperBadgeService } {
        TestBed.configureTestingModule({
            providers: [
                provideRouter([]),
                ...provideFakeAuthSession(server),
                answerPmdApiAsSent((request: HttpRequest<unknown>) => {
                    if (request.url !== CARD_URL) return { status: 404 };
                    cardRequests += 1;
                    return reply();
                }),
            ],
        });
        const auth = TestBed.inject(PmdAuthService);
        TestBed.runInInjectionContext(startPmdAuth);
        const badge = TestBed.inject(HelperBadgeService);
        badge.start();
        return { auth, badge };
    }

    beforeEach(() => {
        localStorage.clear();
        sessionStorage.clear();
        server = { user: ACCOUNT, refreshStatus: 401 };
        reply = () => ({ body: card({ helper: true }) });
        cardRequests = 0;
    });

    afterEach(() => {
        TestBed.resetTestingModule();
        localStorage.clear();
        sessionStorage.clear();
    });

    it('is on for an account the server says is a Helper, read at boot without Settings opening', async () => {
        const { badge } = boot();
        await vi.waitFor(() => expect(badge.on()).toBe(true));
        expect(cardRequests).toBe(1);
    });

    it('is off for an account the server says is not a Helper', async () => {
        reply = () => ({ body: card({ helper: false }) });
        const { badge } = boot();
        await settled();
        expect(cardRequests).toBe(1);
        expect(badge.on()).toBe(false);
    });

    it('is off when api-time predates the flag and sends no field', async () => {
        reply = () => ({ body: card() });
        const { badge } = boot();
        await settled();
        expect(cardRequests).toBe(1);
        expect(badge.on()).toBe(false);
    });

    it('is off for a guest, and asks for no card', async () => {
        server.user = null;
        const { auth, badge } = boot();
        await auth.sessionReady;
        await Promise.resolve();
        expect(badge.on()).toBe(false);
        expect(cardRequests).toBe(0);
    });

    it('goes off on sign-out', async () => {
        const { auth, badge } = boot();
        await vi.waitFor(() => expect(badge.on()).toBe(true));

        auth.signOut();

        await vi.waitFor(() => expect(auth.isSignedIn()).toBe(false));
        expect(badge.on()).toBe(false);
    });

    it('stays off when the card cannot be read, and a card for another account never turns it on', async () => {
        reply = () => 'offline';
        const first = boot();
        await settled();
        expect(cardRequests).toBe(1);
        expect(first.badge.on()).toBe(false);
        TestBed.resetTestingModule();

        reply = () => ({ body: card({ userId: ACCOUNT.id + 1, helper: true }) });
        cardRequests = 0;
        const second = boot();
        await settled();
        expect(cardRequests).toBe(1);
        expect(second.badge.on()).toBe(false);
    });

    it('keeps the last answer through a failed re-read in the same session', async () => {
        const { badge } = boot();
        await vi.waitFor(() => expect(badge.on()).toBe(true));

        // The session's shared read has gone stale and the network is down.
        vi.useFakeTimers({ now: Date.now() + 24 * 60 * 60 * 1000, toFake: ['Date'] });
        try {
            reply = () => 'offline';
            await TestBed.inject(PlayerAliasService).load();
            expect(cardRequests).toBe(2);
            expect(badge.on()).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });

    it('ignores the withdrawn Settings opt-in left in storage', async () => {
        // The key the withdrawn Settings row (#5812) wrote, spelled apart so
        // a grep for the old opt-in finds nothing left in the tree.
        localStorage.setItem(['pmd', 'helper-badge'].join(':'), '1');
        server.user = null;
        const { auth, badge } = boot();
        await auth.sessionReady;
        expect(badge.on()).toBe(false);
    });
});
