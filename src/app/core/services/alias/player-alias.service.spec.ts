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
    const auth = { isSignedIn: () => user() !== null, user, accountVersion: 0, renewSession: async () => false, accountId: () => user()?.id ?? null };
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

    describe('names other players are not shown (MyPlayerCardSchema.unfitNames)', () => {
        const unfitNames = [{ kind: 'team', name: 'Team Example' }, { kind: 'display', name: 'Example' }];
        const loaded = async (body: object) => {
            const built = build(true);
            const read = built.service.load();
            answerPmdApi(built.http, 'GET', CARD_URL, { body });
            await read;
            return built;
        };

        it('says which, and gives others the default team name in place of that one alone', async () => {
            const { service } = await loaded({ ...CARD, unfitNames });
            expect(service.unfitName('team')).toBe('Team Example');
            expect(service.unfitName('display')).toBe('Example');
            expect(service.teamNameForOthers('Team Example')).toBe('Rescue Team');
            // Renamed since the card was read: the new name goes out as it is.
            expect(service.teamNameForOthers('Team Cinders')).toBe('Team Cinders');
        });

        it('has none before the card, from a card without any, and off another account\'s card', async () => {
            expect(build(true).service.unfitName('team')).toBeNull();
            expect((await loaded(CARD)).service.unfitName('team')).toBeNull();
            const { service, user } = await loaded({ ...CARD, unfitNames });
            user.set({ id: CARD.userId + 1 });
            expect(service.unfitName('team')).toBeNull();
            expect(service.teamNameForOthers('Team Example')).toBe('Team Example');
        });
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

    describe('lastKnownBadgeIds: what the card owns, offline too (doc 87 §10.2)', () => {
        const badged = (badges?: string[]) => ({ ...CARD, ...(badges ? { badges } : {}) });

        it("keeps the card's badge ids on the device for the next page, until a newer card replaces them", async () => {
            const first = build(true);
            expect(first.service.lastKnownBadgeIds()).toEqual([]);
            const loaded = first.service.load();
            answerPmdApi(first.http, 'GET', CARD_URL, { body: badged(['trial-master', 'a-later-badge']) });
            await loaded;
            expect(first.service.lastKnownBadgeIds()).toEqual(['trial-master', 'a-later-badge']);

            // A new page, and the server cannot be reached.
            const second = build(true);
            expect(second.service.lastKnownBadgeIds()).toEqual(['trial-master', 'a-later-badge']);
            const failed = second.service.load();
            answerPmdApi(second.http, 'GET', CARD_URL, { status: 503, body: null });
            await failed;
            expect(second.service.lastKnownBadgeIds()).toEqual(['trial-master', 'a-later-badge']);

            const third = build(true);
            const again = third.service.load();
            answerPmdApi(third.http, 'GET', CARD_URL, { body: badged() });
            await again;
            expect(third.service.lastKnownBadgeIds()).toEqual([]);
            expect(build(true).service.lastKnownBadgeIds()).toEqual([]);
        });

        it('answers nothing for another account, or signed out', async () => {
            const { service, http, user } = build(true);
            const loaded = service.load();
            answerPmdApi(http, 'GET', CARD_URL, { body: badged(['trial-master']) });
            await loaded;
            user.set({ id: CARD.userId + 1 });
            expect(service.lastKnownBadgeIds()).toEqual([]);
            user.set(null);
            expect(service.lastKnownBadgeIds()).toEqual([]);
        });

        it('reads a kept row nobody can parse as none', () => {
            for (const row of ['{', 'null', '[]', '{"user":7}', '{"user":7,"badges":"trial-master"}']) {
                localStorage.setItem('pmd.card.badges', row);
                expect(build(true).service.lastKnownBadgeIds(), row).toEqual([]);
            }
        });
    });

    describe('setName: PUT /pmd/players/me/name (Settings → Account → Display name)', () => {
        const NAME_URL = '/api/pmd/players/me/name';
        const answer = (alias: string, nextChangeAt: string | null = '2026-12-20T10:00:00.000Z') => ({
            card: { ...CARD, alias },
            name: alias === CARD.alias ? null : alias,
            pseudonym: CARD.alias,
            nextChangeAt,
        });

        it('sends the raw name and stores the card it answers, so the account line moves', async () => {
            const { service, http } = build(true);
            const loaded = service.load();
            answerPmdApi(http, 'GET', CARD_URL, { body: CARD });
            await loaded;

            const saving = service.setName('Blaze');
            const request = answerPmdApi(http, 'PUT', NAME_URL, { body: answer('Blaze') });

            await expect(saving).resolves.toEqual({
                ok: true,
                alias: { name: 'Blaze', avatar: 'Charizard' },
                chosen: 'Blaze',
                nextChangeAt: '2026-12-20T10:00:00.000Z',
            });
            expect(request.request.body).toEqual({ name: 'Blaze' });
            expect(request.request.withCredentials).toBe(true);
            expect(service.alias()).toEqual({ name: 'Blaze', avatar: 'Charizard' });
            // The shared read's cached card is dropped: the next load asks again.
            const again = service.load();
            answerPmdApi(http, 'GET', CARD_URL, { body: { ...CARD, alias: 'Blaze' } });
            await again;
        });

        it('sends null for the pseudonym again', async () => {
            const { service, http } = build(true);
            const saving = service.setName(null);
            const request = answerPmdApi(http, 'PUT', NAME_URL, { body: answer(CARD.alias, null) });
            await expect(saving).resolves.toMatchObject({ ok: true, chosen: null, nextChangeAt: null });
            expect(request.request.body).toEqual({ name: null });
            expect(service.alias()?.name).toBe(CARD.alias);
        });

        it("reads the 429 name-cooldown and its nextChangeAt, and leaves the card as it was", async () => {
            const { service, http } = build(true);
            const loaded = service.load();
            answerPmdApi(http, 'GET', CARD_URL, { body: CARD });
            await loaded;

            const saving = service.setName('Blaze');
            answerPmdApi(http, 'PUT', NAME_URL, {
                status: 429,
                body: { code: 'name-cooldown', message: 'name-cooldown', nextChangeAt: '2026-12-18T09:30:00.000Z' },
            });
            await expect(saving).resolves.toEqual({ ok: false, reason: 'cooldown', nextChangeAt: '2026-12-18T09:30:00.000Z' });
            expect(service.alias()?.name).toBe(CARD.alias);
        });

        it('tells the route rate limit (a 429 with no name-cooldown) apart from the cooldown', async () => {
            const { service, http } = build(true);
            const saving = service.setName('Blaze');
            answerPmdApi(http, 'PUT', NAME_URL, { status: 429, body: { message: 'ThrottlerException: Too Many Requests' } });
            await expect(saving).resolves.toEqual({ ok: false, reason: 'rate-limited' });
        });

        it("reads the 400 name-invalid's reason, and an unknown reason as none", async () => {
            const { service, http } = build(true);
            const saving = service.setName('Blaze');
            answerPmdApi(http, 'PUT', NAME_URL, { status: 400, body: { code: 'name-invalid', message: 'name-invalid', reason: 'filtered' } });
            await expect(saving).resolves.toEqual({ ok: false, reason: 'invalid', problem: 'filtered' });

            const later = service.setName('Blaze');
            answerPmdApi(http, 'PUT', NAME_URL, { status: 400, body: { code: 'name-invalid', message: 'name-invalid', reason: 'new-rule' } });
            await expect(later).resolves.toEqual({ ok: false, reason: 'invalid', problem: null });
        });

        it('answers a 5xx or a body it cannot read as failed', async () => {
            const { service, http } = build(true);
            const down = service.setName('Blaze');
            answerPmdApi(http, 'PUT', NAME_URL, { status: 503, body: null });
            await expect(down).resolves.toEqual({ ok: false, reason: 'failed' });

            const odd = service.setName('Blaze');
            answerPmdApi(http, 'PUT', NAME_URL, { body: { card: { userId: 'seven' } } });
            await expect(odd).resolves.toEqual({ ok: false, reason: 'failed' });
        });

        it('sends nothing signed out', async () => {
            const { service, http } = build(false);
            await expect(service.setName('Blaze')).resolves.toEqual({ ok: false, reason: 'signed-out' });
            http.expectNone(NAME_URL);
        });

        it('never lets a card read begun before the change land over the new name', async () => {
            const { service, http } = build(true);
            const reading = service.load();
            const read = http.expectOne({ method: 'GET', url: CARD_URL });

            const saving = service.setName('Blaze');
            answerPmdApi(http, 'PUT', NAME_URL, { body: answer('Blaze') });
            await saving;
            read.flush(CARD);
            await reading;

            expect(service.alias()?.name).toBe('Blaze');
        });

        it("keeps another account's answer off the card when the account changed meanwhile", async () => {
            const { service, http, user, auth } = build(true);
            const saving = service.setName('Blaze');
            const request = http.expectOne({ method: 'PUT', url: NAME_URL });
            user.set({ id: CARD.userId + 1 });
            auth.accountVersion += 1;
            request.flush(answer('Blaze'));
            await expect(saving).resolves.toMatchObject({ ok: true });
            expect(service.alias()).toBeNull();
        });
    });

    describe('nameChanged$: the byline others see moved (Zosma renews its session on it)', () => {
        const NAME_URL = '/api/pmd/players/me/name';
        const answer = (alias: string) => ({
            card: { ...CARD, alias },
            name: alias === CARD.alias ? null : alias,
            pseudonym: CARD.alias,
            nextChangeAt: null,
        });

        function listen(service: PlayerAliasService): { name: string; avatar: string }[] {
            const heard: { name: string; avatar: string }[] = [];
            service.nameChanged$.subscribe(alias => heard.push(alias));
            return heard;
        }

        it('says so for a new name and for the pseudonym again, after the card moved', async () => {
            const { service, http } = build(true);
            const loaded = service.load();
            answerPmdApi(http, 'GET', CARD_URL, { body: CARD });
            await loaded;
            const heard = listen(service);
            let cardWhenHeard: string | undefined;
            service.nameChanged$.subscribe(() => (cardWhenHeard = service.alias()?.name));

            const saving = service.setName('Blaze');
            answerPmdApi(http, 'PUT', NAME_URL, { body: answer('Blaze') });
            await saving;
            expect(heard).toEqual([{ name: 'Blaze', avatar: 'Charizard' }]);
            expect(cardWhenHeard).toBe('Blaze');

            const back = service.setName(null);
            answerPmdApi(http, 'PUT', NAME_URL, { body: answer(CARD.alias) });
            await back;
            expect(heard.map(alias => alias.name)).toEqual(['Blaze', CARD.alias]);
        });

        it('says so when no card was read before (the byline others had is unknown)', async () => {
            const { service, http } = build(true);
            const heard = listen(service);
            const saving = service.setName('Blaze');
            answerPmdApi(http, 'PUT', NAME_URL, { body: answer('Blaze') });
            await saving;
            expect(heard.map(alias => alias.name)).toEqual(['Blaze']);
        });

        it('stays quiet when the answer is the byline already held (the name it already had)', async () => {
            const { service, http } = build(true);
            const loaded = service.load();
            answerPmdApi(http, 'GET', CARD_URL, { body: { ...CARD, alias: 'Blaze' } });
            await loaded;
            const heard = listen(service);
            const saving = service.setName('Blaze');
            answerPmdApi(http, 'PUT', NAME_URL, { body: answer('Blaze') });
            await saving;
            expect(heard).toEqual([]);
        });

        it('stays quiet on a refusal, a failure, and an answer for an account no longer signed in', async () => {
            const { service, http, user, auth } = build(true);
            const heard = listen(service);
            const cooldown = service.setName('Blaze');
            answerPmdApi(http, 'PUT', NAME_URL, {
                status: 429,
                body: { code: 'name-cooldown', message: 'name-cooldown', nextChangeAt: '2026-12-21T09:30:00.000Z' },
            });
            await cooldown;
            const down = service.setName('Blaze');
            answerPmdApi(http, 'PUT', NAME_URL, { status: 503, body: null });
            await down;

            const moved = service.setName('Blaze');
            const request = http.expectOne({ method: 'PUT', url: NAME_URL });
            user.set({ id: CARD.userId + 1 });
            auth.accountVersion += 1;
            request.flush(answer('Blaze'));
            await moved;
            expect(heard).toEqual([]);
        });
    });
});
