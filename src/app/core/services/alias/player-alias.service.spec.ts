import { afterEach, describe, expect, it } from 'vitest';
import { signal, type WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { answerPmdApi } from '../../../../testing/pmd-api-testing';
import { PlayerAliasService } from './player-alias.service';
import { PmdAuthService } from '../auth/pmd-auth.service';

/**
 * The signed-in player's own pseudonym (owner, 2026-09-22).
 *
 * Three properties, and each of them is a way the account line goes wrong:
 * asking while signed out (there is nothing to ask for), asking twice for one
 * answer (the dialog's effect re-runs on every signal it touches), and
 * keeping the previous account's name after a sign-out.
 */

const CARD = {
    userId: 7,
    teamName: 'Team Cinders',
    alias: 'Brave Charizard #4821',
    aliasAvatar: 'Charizard',
    leaderSpecies: 'Charmander',
    rankTier: 3,
};

const CARD_URL = '/api/pmd/players/me';

/**
 * The real service over the real shared read (`PmdReadService`), answered by
 * HttpTestingController: what reaches the wire is what the account line asked.
 */
function build(signedIn: boolean): {
    service: PlayerAliasService;
    http: HttpTestingController;
    user: WritableSignal<{ id: number } | null>;
    auth: { accountVersion: number };
} {
    TestBed.resetTestingModule();
    const user = signal<{ id: number } | null>(signedIn ? { id: CARD.userId } : null);
    const auth = { isSignedIn: () => user() !== null, user, accountVersion: 0, renewSession: async () => false };
    TestBed.configureTestingModule({
        providers: [PlayerAliasService, { provide: PmdAuthService, useValue: auth }],
    });
    return { service: TestBed.inject(PlayerAliasService), http: TestBed.inject(HttpTestingController), user, auth };
}

describe('PlayerAliasService', () => {
    afterEach(() => {
        TestBed.inject(HttpTestingController).verify();
    });

    it('reads the player card and exposes the pseudonym and its portrait', async () => {
        const { service, http } = build(true);

        const loaded = service.load();
        const request = answerPmdApi(http, 'GET', CARD_URL, { body: CARD });

        await expect(loaded).resolves.toEqual({
            name: 'Brave Charizard #4821',
            avatar: 'Charizard',
        });
        expect(request.request.withCredentials).toBe(true);
        expect(service.alias()).toEqual({ name: 'Brave Charizard #4821', avatar: 'Charizard' });
    });

    it('exposes my Helper flag (MyPlayerCard.helper) as the Helper badge (#6137)', async () => {
        const { service, http } = build(true);
        expect(service.badges()).toEqual([]);

        const loaded = service.load();
        answerPmdApi(http, 'GET', CARD_URL, { body: { ...CARD, helper: true } });
        await loaded;
        // The card's own list arrives with the pmd-shared pin that carries
        // badges; playerBadgesOf merges it with this flag (its spec).
        expect(service.badges().map(badge => badge.id)).toEqual(['helper']);

        // Once the card is here, loadOnce asks for nothing more.
        await service.loadOnce();
        http.expectNone(CARD_URL);
    });

    it('reads a card from an api-time without badges or Helper as no badges', async () => {
        const { service, http } = build(true);
        const loaded = service.loadOnce();
        answerPmdApi(http, 'GET', CARD_URL, { body: CARD });
        await loaded;
        expect(service.alias()).not.toBeNull();
        expect(service.badges()).toEqual([]);
    });

    it('asks for nothing at all when there is no account', async () => {
        const { service, http } = build(false);

        await expect(service.load()).resolves.toBeNull();
        http.expectNone(CARD_URL);
        expect(service.alias()).toBeNull();
    });

    it('shares one in-flight request between concurrent callers', async () => {
        const { service, http } = build(true);

        const loads = Promise.all([service.load(), service.load(), service.load()]);
        // `expectOne`: a second request for the card fails here.
        answerPmdApi(http, 'GET', CARD_URL, { body: CARD });

        await loads;
    });

    it('stays null when the card does not match the contract', async () => {
        const { service, http } = build(true);

        const loaded = service.load();
        answerPmdApi(http, 'GET', CARD_URL, { body: { userId: 'seven' } });

        await expect(loaded).resolves.toBeNull();
        expect(service.alias()).toBeNull();
    });

    it('forgets the name when the account signs out', async () => {
        const { service, http } = build(true);
        const loaded = service.load();
        answerPmdApi(http, 'GET', CARD_URL, { body: CARD });
        await loaded;
        expect(service.alias()).not.toBeNull();

        service.reset();

        // Otherwise the next player to sign in on this device reads the
        // previous one's pseudonym above their own email.
        expect(service.alias()).toBeNull();
    });

    describe('the owner-granted Helper flag (MyPlayerCardSchema)', () => {
        it('reads helper: true on my own card', async () => {
            const { service, http } = build(true);
            const loaded = service.load();
            answerPmdApi(http, 'GET', CARD_URL, { body: { ...CARD, helper: true } });
            await loaded;
            expect(service.helper()).toBe(true);
        });

        it('reads false for helper: false and for an api-time that sends no field', async () => {
            const { service, http } = build(true);
            const loaded = service.load();
            answerPmdApi(http, 'GET', CARD_URL, { body: { ...CARD, helper: false } });
            await loaded;
            expect(service.helper()).toBe(false);

            const again = build(true);
            const reloaded = again.service.load();
            answerPmdApi(again.http, 'GET', CARD_URL, { body: CARD });
            await reloaded;
            expect(again.service.alias()).not.toBeNull();
            expect(again.service.helper()).toBe(false);
        });

        it('never speaks for another account than the one signed in', async () => {
            const { service, http, user } = build(true);
            const loaded = service.load();
            answerPmdApi(http, 'GET', CARD_URL, { body: { ...CARD, helper: true } });
            await loaded;
            expect(service.helper()).toBe(true);

            user.set({ id: CARD.userId + 1 });
            expect(service.helper()).toBe(false);
        });

        it("shows no badges off another account's card, and loadOnce asks again for the new one (#6137)", async () => {
            const { service, http, user, auth } = build(true);
            const loaded = service.load();
            answerPmdApi(http, 'GET', CARD_URL, { body: { ...CARD, helper: true } });
            await loaded;
            expect(service.badges().map(badge => badge.id)).toEqual(['helper']);

            user.set({ id: CARD.userId + 1 });
            auth.accountVersion += 1;
            expect(service.badges()).toEqual([]);
            const again = service.loadOnce();
            answerPmdApi(http, 'GET', CARD_URL, { body: { ...CARD, userId: CARD.userId + 1 } });
            await again;
            expect(service.badges()).toEqual([]);
        });

        it('asks again for a new account rather than joining the read begun for the last one', async () => {
            const { service, http, user, auth } = build(true);
            const first = service.load();
            user.set({ id: CARD.userId + 1 });
            auth.accountVersion += 1;
            const second = service.load();
            expect(second).not.toBe(first);

            const requests = http.match({ method: 'GET', url: CARD_URL });
            expect(requests).toHaveLength(2);
            for (const request of requests) request.flush({ ...CARD, userId: CARD.userId + 1, helper: true });
            await Promise.all([first, second]);
            expect(service.helper()).toBe(true);
        });
    });
});
