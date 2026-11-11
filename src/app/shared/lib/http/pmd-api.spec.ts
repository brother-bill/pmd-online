import { environment } from '../../../../environments/environment';
import { pmdApiFetch, pmdApiUrl } from './pmd-api';

describe('pmdApiUrl', () => {
    const base = environment.apiBaseUrl;
    afterEach(() => {
        environment.apiBaseUrl = base;
    });

    it('puts the path on the configured base', () => {
        environment.apiBaseUrl = '/api';
        expect(pmdApiUrl('/pmd/save?fork=true')).toBe('/api/pmd/save?fork=true');
    });

    it('drops trailing slashes from the base, so no path gets a double one', () => {
        environment.apiBaseUrl = 'https://api.example.test//';
        expect(pmdApiUrl('/pmd/daily')).toBe('https://api.example.test/pmd/daily');
    });
});

/**
 * The cookie session on the game's fetch calls (owner, 2026-11-10, LIB-05):
 * every api-time request goes with the session cookies and none carries an
 * Authorization header, because the app holds no token to put in one.
 */
describe('pmdApiFetch', () => {
    const answer = (status: number) => ({ ok: status < 400, status, json: async () => ({}) }) as Response;
    let fetchMock: ReturnType<typeof vi.fn>;
    beforeEach(() => {
        fetchMock = vi.fn(async () => answer(200));
        vi.stubGlobal('fetch', fetchMock);
    });
    afterEach(() => vi.unstubAllGlobals());

    const initOf = (call: number) => fetchMock.mock.calls[call][1] as RequestInit;

    it('sends credentials, whatever the caller asked, and no Authorization header', async () => {
        await pmdApiFetch('/pmd/save', { method: 'PUT', credentials: 'omit', headers: { 'Content-Type': 'application/json' }, body: '{}' });
        expect(fetchMock).toHaveBeenCalledWith('/api/pmd/save', expect.objectContaining({
            method: 'PUT', credentials: 'include', body: '{}',
        }));
        const headers = new Headers(initOf(0).headers);
        expect(headers.get('Content-Type')).toBe('application/json');
        expect(headers.has('Authorization')).toBe(false);
    });

    it('on a 401, renews the session once and retries once', async () => {
        fetchMock.mockResolvedValueOnce(answer(401)).mockResolvedValueOnce(answer(200));
        const renewSession = vi.fn(async () => true);
        const res = await pmdApiFetch('/pmd/gifts', { method: 'POST', body: '{"a":1}' }, { renewSession });
        expect(res.status).toBe(200);
        expect(renewSession).toHaveBeenCalledOnce();
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(initOf(1)).toEqual(expect.objectContaining({ method: 'POST', body: '{"a":1}', credentials: 'include' }));
        expect(new Headers(initOf(1).headers).has('Authorization')).toBe(false);
    });

    it('hands back the 401 when the session could not be renewed, and does not retry', async () => {
        fetchMock.mockResolvedValue(answer(401));
        const renewSession = vi.fn(async () => false);
        const res = await pmdApiFetch('/pmd/gifts', {}, { renewSession });
        expect(res.status).toBe(401);
        expect(fetchMock).toHaveBeenCalledOnce();
    });

    it('a second 401 after the renewal is the answer: one retry, never a loop', async () => {
        fetchMock.mockResolvedValue(answer(401));
        const renewSession = vi.fn(async () => true);
        const res = await pmdApiFetch('/pmd/gifts', {}, { renewSession });
        expect(res.status).toBe(401);
        expect(renewSession).toHaveBeenCalledOnce();
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('renews nothing for any other status, or without a session', async () => {
        const renewSession = vi.fn(async () => true);
        fetchMock.mockResolvedValueOnce(answer(403));
        expect((await pmdApiFetch('/pmd/x', {}, { renewSession })).status).toBe(403);
        fetchMock.mockResolvedValueOnce(answer(401));
        expect((await pmdApiFetch('/pmd/population')).status).toBe(401);
        expect(renewSession).not.toHaveBeenCalled();
    });
});
