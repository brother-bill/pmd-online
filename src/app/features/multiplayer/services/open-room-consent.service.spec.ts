import { signal } from '@angular/core';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { Scene } from 'phaser';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ONLINE_CONSENT_VERSION, ONLINE_STANDING_ERRORS, type OnlineStanding } from '@singularity/pmd-contracts';
import { answerPmdApi, type PmdApiAnswer } from '../../../../testing/pmd-api-testing';
import { SAMPLE_TURN } from '../../../../testing/turn-credentials.fixture';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { SceneService } from '../../../core/services/scene/scene.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { Scenes } from '../../../shared/enums/scenes';
import { DungeonRunService } from '../../dungeon/services/dungeon-run.service';
import type { OnlineConsentDialogData } from '../../online-consent/ui/dialog/online-consent-dialog/online-consent-dialog.component';
import { OnlineConsentService } from '../../online-consent/services/online-consent.service';
import { RestaurantSessionService } from '../../restaurant/services/restaurant-session.service';
import { MpEventLogService } from './mp-event-log.service';
import { OpenRoomConsentService } from './open-room-consent.service';
import { PartySessionService } from './party-session.service';
import { TableSessionService } from './table-session.service';
import { TurnCredentialsService } from './turn-credentials.service';

/**
 * The way a signed-in player holds an open party room without having
 * accepted the online-play notice: they opened it as a guest, whom the gate
 * never asks, and signed in under it. The real `TurnCredentialsService` and
 * `OnlineConsentService` run over the testing backend; the party session, the
 * account and the dialogs are stand-ins.
 */

const TURN = '/api/pmd/turn-credentials';
const STANDING = '/api/pmd/online/standing';
const CONSENT = '/api/pmd/online/consent';
const REFUSED: PmdApiAnswer = { status: 403, body: { code: ONLINE_STANDING_ERRORS.consentRequired, message: 'x' } };
const BANNED: PmdApiAnswer = { status: 403, body: { code: ONLINE_STANDING_ERRORS.banned, message: 'x' } };
const GUEST_SET = { ...SAMPLE_TURN, ttlSeconds: 900 };
/** Two quiet looks: when the notice goes up. */
const QUIET_MS = BALANCE.openRoomConsentCheckMs * 2;

function standing(overrides: Partial<OnlineStanding> = {}): OnlineStanding {
    return {
        consent: { version: ONLINE_CONSENT_VERSION, acceptedAt: '2026-12-01T00:00:00.000Z' },
        currentConsentVersion: ONLINE_CONSENT_VERSION,
        notices: [],
        ban: null,
        appealUrl: null,
        ...overrides,
    };
}

describe('OpenRoomConsentService', () => {
    const user = signal<{ id: number } | null>(null);
    const shareCode = signal<string | null>(null);
    const runActive = signal(false);
    const dialogsOpen = signal(false);
    let sessionStarted: Subject<void>;
    let notices: { data: OnlineConsentDialogData; close: (result?: unknown) => void }[];
    let leaveParty: ReturnType<typeof vi.fn>;
    let roomSets: string[];
    let http: HttpTestingController;
    let turn: TurnCredentialsService;

    const answer = async (method: 'GET' | 'POST', url: string, body: PmdApiAnswer): Promise<void> => {
        await tick();
        answerPmdApi(http, method, url, body);
        await tick();
    };
    const tick = async (ms = 0): Promise<void> => {
        TestBed.tick();
        await vi.advanceTimersByTimeAsync(ms);
        TestBed.tick();
    };
    const enterScene = (key: string): void =>
        TestBed.inject(SceneService).setCurrentScene({ scene: { key } } as unknown as Scene);

    beforeEach(() => {
        vi.useFakeTimers({ now: 5_000_000 });
        user.set(null);
        shareCode.set(null);
        runActive.set(false);
        dialogsOpen.set(false);
        sessionStarted = new Subject();
        notices = [];
        roomSets = [];
        leaveParty = vi.fn(async () => shareCode.set(null));
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: PmdAuthService,
                    useValue: {
                        isSignedIn: () => user() !== null,
                        user,
                        renewSession: async () => false,
                        sessionStarted$: sessionStarted,
                    },
                },
                { provide: MpEventLogService, useValue: { turnCredentials: () => undefined } },
                {
                    provide: PartySessionService,
                    useValue: {
                        shareCode,
                        leaveParty,
                        worldSelfId: () => null,
                        worldRoster: () => [],
                        localPresence: () => ({ location: 'hub' }),
                    },
                },
                {
                    provide: DialogService,
                    useValue: {
                        hasOpenDialogs: () => dialogsOpen(),
                        open: (_component: unknown, config: { data: OnlineConsentDialogData }) => {
                            const closed = new Subject<unknown>();
                            const close = (result?: unknown): void => {
                                closed.next(result);
                                closed.complete();
                            };
                            notices.push({ data: config.data, close });
                            return { closed, close };
                        },
                    },
                },
                { provide: DungeonRunService, useValue: { isActive: () => runActive(), sparring: () => null } },
                { provide: TableSessionService, useValue: { isOpen: () => false } },
                { provide: RestaurantSessionService, useValue: { active: false } },
            ],
        });
        http = TestBed.inject(HttpTestingController);
        turn = TestBed.inject(TurnCredentialsService);
        enterScene(Scenes.HubWorld);
        TestBed.inject(OpenRoomConsentService).start();
    });

    afterEach(() => {
        http.verify();
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    /** A guest's room, open and holding the guest's set. */
    async function guestParty(): Promise<void> {
        const joined = turn.current();
        await answer('GET', TURN, { body: GUEST_SET });
        await joined;
        shareCode.set('PARTY1');
        turn.watch(set => roomSets.push(set.username));
    }

    /** They sign in under it, to an account that never accepted. */
    async function signIn(): Promise<void> {
        user.set({ id: 7 });
        sessionStarted.next();
        await answer('GET', TURN, REFUSED);
    }

    async function noticeUp(): Promise<void> {
        await tick(QUIET_MS);
        await answer('GET', STANDING, { body: standing({ consent: null }) });
        expect(notices).toHaveLength(1);
    }

    it('shows the notice to a guest who signed in under an open party, and fetches TURN once accepted', async () => {
        await guestParty();
        await signIn();
        await noticeUp();

        const accepted = notices[0].data.accept();
        await answer('POST', CONSENT, { body: standing() });
        await expect(accepted).resolves.toBe('accepted');
        // At once, with the notice still closing.
        await answer('GET', TURN, { body: { ...SAMPLE_TURN, username: 'account-set' } });
        expect(roomSets).toEqual(['account-set']);
        notices[0].close('accepted');
        await tick(QUIET_MS * 5);
        expect(leaveParty).not.toHaveBeenCalled();
        expect(notices).toHaveLength(1);
    });

    it('says nothing when the account has accepted: the room only gets the account\'s set', async () => {
        await guestParty();
        user.set({ id: 7 });
        sessionStarted.next();
        await answer('GET', TURN, { body: { ...SAMPLE_TURN, username: 'account-set' } });
        await tick(QUIET_MS * 5);
        expect(roomSets).toEqual(['account-set']);
        expect(notices).toHaveLength(0);
    });

    it('waits for a quiet moment: not in a dungeon, the Stadium or before the game, and not over a dialog', async () => {
        await guestParty();
        runActive.set(true);
        await signIn();
        await tick(QUIET_MS * 3);
        runActive.set(false);
        dialogsOpen.set(true);
        await tick(QUIET_MS * 3);
        dialogsOpen.set(false);
        for (const scene of [Scenes.Dungeon, Scenes.Club, Scenes.MainMenu]) {
            enterScene(scene);
            await tick(QUIET_MS * 3);
        }
        http.expectNone(STANDING);
        enterScene(Scenes.HubWorld);
        await noticeUp();
        notices[0].close('declined');
        await tick();
    });

    it('leaves the party on Stay offline, and asks for nothing more', async () => {
        await guestParty();
        await signIn();
        await noticeUp();
        notices[0].close('declined');
        await tick();
        expect(leaveParty).toHaveBeenCalledTimes(1);
        await tick(BALANCE.turnCredentialsRetryMs * 10);
        expect(notices).toHaveLength(1);
    });

    it('leaves the party when the standing turns out to hold a ban, and shows the ban', async () => {
        await guestParty();
        await signIn();
        await tick(QUIET_MS);
        const ban = { since: '2026-12-01T00:00:00.000Z', until: null };
        await answer('GET', STANDING, { body: standing({ consent: null, ban }) });
        expect(notices).toHaveLength(1);
        notices[0].close();
        await tick();
        expect(leaveParty).toHaveBeenCalledTimes(1);
    });

    it('keeps the party when a handoff took the notice away, and shows it again', async () => {
        await guestParty();
        await signIn();
        await noticeUp();
        notices[0].close(undefined);
        await tick();
        expect(leaveParty).not.toHaveBeenCalled();
        await tick(QUIET_MS);
        await answer('GET', STANDING, { body: standing({ consent: null }) });
        expect(notices).toHaveLength(2);
        notices[1].close('declined');
        await tick();
    });

    it('does not loop when api-time says accepted and still refuses', async () => {
        await guestParty();
        await signIn();
        await tick(QUIET_MS);
        await answer('GET', STANDING, { body: standing() });
        await answer('GET', TURN, REFUSED);
        await tick(BALANCE.turnCredentialsRetryMs * 10);
        expect(notices).toHaveLength(0);
        expect(leaveParty).not.toHaveBeenCalled();
    });

    describe('a ban that begins while the party is open', () => {
        const ban = { since: '2026-12-25T00:00:00.000Z', until: null };

        /** An account's room, whose next refresh is refused for the ban. */
        async function bannedParty(): Promise<void> {
            user.set({ id: 7 });
            const joined = turn.current();
            await answer('GET', TURN, { body: SAMPLE_TURN });
            await joined;
            shareCode.set('PARTY1');
            turn.watch(set => roomSets.push(set.username));
            await tick(SAMPLE_TURN.ttlSeconds * 1000 * BALANCE.turnCredentialsRefreshFraction);
            await answer('GET', TURN, BANNED);
        }

        it('shows the ban at a quiet moment, leaves the party when it is closed, and asks nothing more', async () => {
            runActive.set(true);
            await bannedParty();
            await tick(BALANCE.turnCredentialsRetryMs * 10);
            expect(notices).toHaveLength(0);
            runActive.set(false);
            await tick(QUIET_MS);
            await answer('GET', STANDING, { body: standing({ ban }) });
            expect(notices).toHaveLength(1);
            expect(notices[0].data).toEqual({ until: null, known: true, appealUrl: null });
            expect(leaveParty).not.toHaveBeenCalled();
            notices[0].close();
            await tick();
            expect(leaveParty).toHaveBeenCalledTimes(1);
            await tick(BALANCE.turnCredentialsRetryMs * 10);
            expect(notices).toHaveLength(1);
        });

        it('leaves the party when the standing cannot be read', async () => {
            await bannedParty();
            await tick(QUIET_MS);
            await answer('GET', STANDING, { status: 503, body: {} });
            expect(notices).toHaveLength(1);
            notices[0].close();
            await tick();
            expect(leaveParty).toHaveBeenCalledTimes(1);
        });

        it('keeps the party when the ban ended first, and fetches its set', async () => {
            await bannedParty();
            await tick(QUIET_MS);
            await answer('GET', STANDING, { body: standing() });
            await answer('GET', TURN, { body: { ...SAMPLE_TURN, username: 'after-the-ban' } });
            expect(roomSets).toEqual(['after-the-ban']);
            expect(notices).toHaveLength(0);
            expect(leaveParty).not.toHaveBeenCalled();
        });

        it('is met in a party whose notice was already answered', async () => {
            await guestParty();
            await signIn();
            await noticeUp();
            const accepted = notices[0].data.accept();
            await answer('POST', CONSENT, { body: standing() });
            await accepted;
            await answer('GET', TURN, BANNED);
            notices[0].close('accepted');
            await tick(QUIET_MS);
            await answer('GET', STANDING, { body: standing({ ban }) });
            expect(notices).toHaveLength(2);
            notices[1].close();
            await tick();
            expect(leaveParty).toHaveBeenCalledTimes(1);
        });
    });

    it('fetches after an acceptance made at another gate', async () => {
        await guestParty();
        runActive.set(true);
        await signIn();
        const gate = TestBed.inject(OnlineConsentService).gate();
        await answer('GET', STANDING, { body: standing() });
        await expect(gate).resolves.toBe(true);
        await answer('GET', TURN, { body: { ...SAMPLE_TURN, username: 'account-set' } });
        expect(roomSets).toEqual(['account-set']);
    });

    it('asks as a guest again when the refused player signs out', async () => {
        await guestParty();
        runActive.set(true);
        await signIn();
        user.set(null);
        await answer('GET', TURN, { body: { ...GUEST_SET, username: 'guest-again' } });
        expect(roomSets).toEqual(['guest-again']);
    });
});
