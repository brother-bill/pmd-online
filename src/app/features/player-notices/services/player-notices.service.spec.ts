import type { HttpRequest } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import type { PlayerNotice } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { ACCOUNT_RESTRICTION } from '../../../core/services/online/account-restriction';
import { ONLINE_PLAY_GATE } from '../../../core/services/online/online-play-gate';
import { BALANCE } from '../../../shared/config/balance.config';
import { answerPmdApiAsSent, type PmdApiReply } from '../../../../testing/pmd-api-testing';
import type { PlayerStanding } from '../lib/restriction';
import { PlayerNoticesService, providePlayerNotices } from './player-notices.service';

const NOTE_ID = '11111111-1111-4111-8111-111111111111';
const WARNING_ID = '22222222-2222-4222-8222-222222222222';

function playerNotice(over: Partial<PlayerNotice> = {}): PlayerNotice {
    return {
        id: NOTE_ID,
        level: 'note',
        createdAt: '2026-12-10T10:00:00.000Z',
        summary: 'Thanks for the report.',
        changes: [],
        mustAcknowledge: false,
        acknowledgedAt: null,
        ...over,
    };
}

function standingWith(over: Partial<PlayerStanding> = {}): PlayerStanding {
    return {
        consent: null,
        currentConsentVersion: 1,
        notices: [],
        ban: null,
        appealUrl: 'https://discord.gg/example',
        ...over,
    };
}

const WARNING = playerNotice({
    id: WARNING_ID,
    level: 'warning',
    createdAt: '2026-12-11T10:00:00.000Z',
    summary: 'Your gold was reset.',
    changes: [{ label: 'Gold', before: '9,999,999', after: '12,400' }],
    mustAcknowledge: true,
});

describe('PlayerNoticesService (the online standing)', () => {
    let standing: PlayerStanding;
    let reply: (request: HttpRequest<unknown>) => PmdApiReply;
    let requests: string[];
    const signedIn = signal(true);
    const user = signal<{ id: number } | null>({ id: 7 });
    let sessionStarted: Subject<void>;

    function service(): PlayerNoticesService {
        TestBed.configureTestingModule({
            providers: [
                providePlayerNotices(),
                answerPmdApiAsSent(request => {
                    requests.push(`${request.method} ${request.url}`);
                    return reply(request);
                }),
                {
                    provide: PmdAuthService,
                    useValue: {
                        isSignedIn: signedIn,
                        user,
                        sessionStarted$: sessionStarted,
                        renewSession: async () => false,
                    },
                },
            ],
        });
        return TestBed.inject(PlayerNoticesService);
    }

    async function read(notices: PlayerNoticesService): Promise<void> {
        await notices.refresh();
    }

    beforeEach(() => {
        standing = standingWith();
        requests = [];
        signedIn.set(true);
        user.set({ id: 7 });
        sessionStarted = new Subject<void>();
        reply = request => {
            if (request.method === 'POST') {
                const id = request.url.split('/').at(-2);
                standing = {
                    ...standing,
                    notices: standing.notices.map(n => (n.id === id ? { ...n, acknowledgedAt: '2026-12-12T10:00:00.000Z' } : n)),
                };
            }
            return { body: standing };
        };
    });

    it('reads the standing, and keeps the notices in the server order (unacknowledged, newest first)', async () => {
        standing = standingWith({ notices: [playerNotice(), WARNING] });
        const notices = service();
        await read(notices);

        expect(requests).toEqual(['GET /api/pmd/online/standing']);
        expect(notices.pending().map(n => n.id)).toEqual([WARNING_ID, NOTE_ID]);
    });

    it('is the online-play gate', () => {
        const notices = service();
        expect(TestBed.inject(ONLINE_PLAY_GATE)).toBe(notices);
    });

    it('keeps online play open with no notice to acknowledge, or only dismissible ones', async () => {
        const notices = service();
        expect(notices.blocked()).toBe(false);
        standing = standingWith({ notices: [playerNotice()] });
        await read(notices);
        expect(notices.blocked()).toBe(false);
    });

    it('closes online play while a must-acknowledge notice is pending, and opens it once acknowledged', async () => {
        standing = standingWith({ notices: [WARNING] });
        const notices = service();
        await read(notices);
        expect(notices.blocked()).toBe(true);

        expect(await notices.acknowledge(WARNING_ID)).toBe(true);
        expect(requests).toContain(`POST /api/pmd/online/notices/${WARNING_ID}/ack`);
        expect(notices.pending()).toEqual([]);
        expect(notices.blocked()).toBe(false);
    });

    it('closes online play while a ban is in force', async () => {
        standing = standingWith({ ban: { since: '2026-12-01T00:00:00.000Z', until: null } });
        const notices = service();
        await read(notices);
        expect(notices.blocked()).toBe(true);
    });

    it('a failed acknowledgment changes nothing and says so', async () => {
        standing = standingWith({ notices: [WARNING] });
        const notices = service();
        await read(notices);
        reply = () => 'offline';

        expect(await notices.acknowledge(WARNING_ID)).toBe(false);
        expect(notices.blocked()).toBe(true);
    });

    it('keeps the last standing when a read fails', async () => {
        standing = standingWith({ notices: [WARNING] });
        const notices = service();
        await read(notices);
        reply = () => ({ status: 503, body: { code: 'down' } });
        await read(notices);
        expect(notices.pending()).toHaveLength(1);
    });

    it('drops an answer for an account that is no longer signed in', async () => {
        standing = standingWith({ notices: [WARNING] });
        const notices = service();
        const pending = read(notices);
        user.set({ id: 8 });
        await pending;
        expect(notices.standing()).toBeNull();
    });

    it('a guest has no standing and asks nothing', async () => {
        signedIn.set(false);
        const notices = service();
        await read(notices);
        expect(requests).toEqual([]);
        expect(notices.blocked()).toBe(false);
    });

    it('explain asks the host only while online play is closed, and brings a put-off notice back', async () => {
        const notices = service();
        notices.explain();
        expect(notices.explainAsked()).toBe(0);

        standing = standingWith({ notices: [WARNING] });
        await read(notices);
        notices.putOffNotice(WARNING_ID);
        expect(notices.putOff().has(WARNING_ID)).toBe(true);

        notices.explain();
        expect(notices.explainAsked()).toBe(1);
        expect(notices.putOff().has(WARNING_ID)).toBe(false);
    });

    it('a fresh read asks again about what was put off', async () => {
        standing = standingWith({ notices: [WARNING] });
        const notices = service();
        await read(notices);
        notices.putOffNotice(WARNING_ID);
        await read(notices);
        expect(notices.putOff().size).toBe(0);
    });

    describe('once started', () => {
        beforeEach(() => {
            vi.useFakeTimers();
        });

        afterEach(() => {
            TestBed.resetTestingModule();
            vi.useRealTimers();
        });

        it('reads at once, then every poll interval while signed in, and forgets on sign-out', async () => {
            standing = standingWith({ notices: [WARNING] });
            const notices = service();
            notices.start();
            TestBed.tick();
            await vi.advanceTimersByTimeAsync(0);
            expect(requests).toHaveLength(1);
            expect(notices.blocked()).toBe(true);

            await vi.advanceTimersByTimeAsync(BALANCE.playerNotices.pollIntervalMs);
            expect(requests).toHaveLength(2);

            signedIn.set(false);
            TestBed.tick();
            expect(notices.standing()).toBeNull();
            await vi.advanceTimersByTimeAsync(3 * BALANCE.playerNotices.pollIntervalMs);
            expect(requests).toHaveLength(2);
        });

        it('reads again, from nothing, at every new account session', async () => {
            const notices = service();
            notices.start();
            TestBed.tick();
            await vi.advanceTimersByTimeAsync(0);
            expect(requests).toHaveLength(1);

            standing = standingWith({ notices: [WARNING] });
            user.set({ id: 9 });
            sessionStarted.next();
            await vi.advanceTimersByTimeAsync(0);
            expect(requests).toHaveLength(2);
            expect(notices.pending().map(n => n.id)).toEqual([WARNING_ID]);
        });
    });

    describe('a restriction', () => {
        const READ = { ...WARNING, acknowledgedAt: '2026-12-12T10:00:00.000Z' };

        it('is the account-restriction seam, and leaves online play open once its notice is read', async () => {
            const notices = service();
            const restriction = TestBed.inject(ACCOUNT_RESTRICTION);
            await read(notices);
            expect(restriction.restricted()).toBe(false);

            standing = standingWith({ notices: [READ], restriction: { since: null, noticeId: WARNING_ID } });
            await read(notices);
            expect(restriction.restricted()).toBe(true);
            expect(notices.blocked()).toBe(false);

            standing = standingWith({ notices: [READ] });
            await read(notices);
            expect(restriction.restricted()).toBe(false);
        });

        it('stands through a failed read, and is never a signed-out player’s', async () => {
            standing = standingWith({ restriction: { since: null, noticeId: null } });
            const notices = service();
            await read(notices);
            reply = () => ({ status: 503, body: null }) as PmdApiReply;
            await read(notices);
            expect(notices.restricted()).toBe(true);
            signedIn.set(false);
            expect(notices.restricted()).toBe(false);
        });

        it('is explained only while in force, bringing back a notice that was put off', async () => {
            const notices = service();
            const restriction = TestBed.inject(ACCOUNT_RESTRICTION);
            await read(notices);
            restriction.explain();
            expect(notices.restrictionAsked()).toBe(0);

            standing = standingWith({ notices: [WARNING], restriction: { since: null, noticeId: WARNING_ID } });
            await read(notices);
            notices.putOffNotice(WARNING_ID);
            restriction.explain();
            expect(notices.restrictionAsked()).toBe(1);
            expect(notices.putOff().has(WARNING_ID)).toBe(false);
        });
    });
});
