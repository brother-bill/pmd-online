import { HttpTestingController } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PlayerReportRequestSchema } from '@singularity/pmd-contracts';
import { answerPmdRequest, failPmdRequestOffline, sentPmdApi } from '../../../../../testing/pmd-api-testing';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { PartySessionService } from '../../../multiplayer/services/party-session.service';
import { PlayerReportService } from './player-report.service';

/**
 * Report player (#5820): a FRESH relay card token through a stand-in
 * `PartySessionService`, then the REAL route definition against Angular's
 * testing backend, so what is sent is the contract's route and body.
 */
const URL = '/api/pmd/players/report';

describe('PlayerReportService (#5820)', () => {
    let http: HttpTestingController;
    let service: PlayerReportService;
    let signedIn: ReturnType<typeof signal<boolean>>;
    let user: ReturnType<typeof signal<{ id: number } | null>>;
    let version: ReturnType<typeof signal<number>>;
    let tokens: number;
    let requestWorldCard: ReturnType<typeof vi.fn<(peer: string) => Promise<string | null>>>;

    beforeEach(() => {
        signedIn = signal(true);
        user = signal({ id: 1 });
        version = signal(1);
        tokens = 0;
        requestWorldCard = vi.fn((peer: string) => Promise.resolve(`token-${++tokens}-for-${peer}`));
        TestBed.configureTestingModule({
            providers: [
                { provide: PmdAuthService, useValue: {
                    user, isSignedIn: signedIn, get accountVersion() { return version(); }, renewSession: async () => false,
                } },
                { provide: PartySessionService, useValue: { requestWorldCard } },
            ],
        });
        http = TestBed.inject(HttpTestingController);
        service = TestBed.inject(PlayerReportService);
    });
    afterEach(() => http.verify());

    async function answer(reply: { status?: number; body?: unknown; headers?: Record<string, string> } = { status: 204 }) {
        return answerPmdRequest(await sentPmdApi(http, 'POST', URL), reply);
    }

    it('asks the relay for a fresh token on every report, and posts it with the reason on the cookie session', async () => {
        const report = service.report('alice', 'cheating');
        const sent = await answer();
        await expect(report).resolves.toBe('sent');
        expect(requestWorldCard).toHaveBeenCalledWith('alice');
        expect(sent.request.body).toEqual({ token: 'token-1-for-alice', reason: 'cheating' });
        expect(PlayerReportRequestSchema.safeParse(sent.request.body).success).toBe(true);
        expect(sent.request.withCredentials).toBe(true);
        expect(service.isReported('alice')).toBe(true);
        expect(service.isReported('bob')).toBe(false);

        const again = service.report('bob', 'chat');
        expect((await answer()).request.body).toEqual({ token: 'token-2-for-bob', reason: 'chat' });
        await again;
    });

    it('a guest is told to sign in, and nothing is asked of the relay or api-time', async () => {
        signedIn.set(false);
        await expect(service.report('alice', 'chat')).resolves.toBe('signed-out');
        expect(requestWorldCard).not.toHaveBeenCalled();
        http.expectNone({ method: 'POST', url: URL });
    });

    it('no token (they left, or no world) is player-gone, and api-time is asked nothing', async () => {
        requestWorldCard.mockResolvedValueOnce(null);
        await expect(service.report('alice', 'name')).resolves.toBe('player-gone');
        http.expectNone({ method: 'POST', url: URL });
        expect(service.isReported('alice')).toBe(false);
    });

    it('one report per peer at a time', async () => {
        const first = service.report('alice', 'chat');
        expect(service.report('alice', 'other')).toBe(first);
        await answer();
        await first;
        expect(requestWorldCard).toHaveBeenCalledTimes(1);
    });

    it.each<[string, { status: number; body?: unknown }, string, boolean]>([
        ['409 already-reported', { status: 409, body: { message: 'already-reported' } }, 'already-reported', true],
        ['429 report-limit', { status: 429, body: { message: 'report-limit' } }, 'report-limit', false],
        ['429 throttle', { status: 429, body: { message: 'ThrottlerException: Too Many Requests' } }, 'rate-limited', false],
        ['404 player-gone', { status: 404, body: { message: 'player-gone' } }, 'player-gone', false],
        ['404 from an api-time without the route', { status: 404, body: { message: 'Cannot POST /api/pmd/players/report' } }, 'unavailable', false],
        ['400 self-report', { status: 400, body: { message: 'self-report' } }, 'unavailable', false],
        ['401 the session could not renew', { status: 401 }, 'signed-out', false],
        ['503', { status: 503 }, 'unavailable', false],
    ])('%s', async (_name, reply, outcome, reported) => {
        const report = service.report('alice', 'harassment');
        await answer(reply);
        await expect(report).resolves.toBe(outcome);
        expect(service.isReported('alice')).toBe(reported);
    });

    it('no answer at all is offline', async () => {
        const report = service.report('alice', 'chat');
        failPmdRequestOffline(await sentPmdApi(http, 'POST', URL));
        await expect(report).resolves.toBe('offline');
    });

    it('another account forgets whom the last one reported, and a report the switch overtook counts for nobody', async () => {
        const first = service.report('alice', 'chat');
        await answer();
        await first;
        expect(service.isReported('alice')).toBe(true);
        user.set({ id: 2 });
        version.set(2);
        expect(service.isReported('alice')).toBe(false);

        let release!: (token: string | null) => void;
        requestWorldCard.mockImplementationOnce(() => new Promise(resolve => (release = resolve)));
        const overtaken = service.report('bob', 'chat');
        user.set({ id: 3 });
        version.set(3);
        release('token-x');
        await expect(overtaken).resolves.toBe('unavailable');
        http.expectNone({ method: 'POST', url: URL });
        expect(service.isReported('bob')).toBe(false);
    });
});
