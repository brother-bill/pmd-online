import { TestBed } from '@angular/core/testing';
import { BALANCE } from '../../../shared/config/balance.config';
import { WorldConfigService } from './world-config.service';
import { WorldDirectoryService, worldDirectoryUrl } from './world-directory.service';

/** `GET /worlds` lives on the relay's own host, over http(s) (doc 50 §14). */
describe('worldDirectoryUrl', () => {
    it('turns the socket URL into its directory', () => {
        expect(worldDirectoryUrl('wss://world.pmd-online.com')).toBe('https://world.pmd-online.com/worlds');
        expect(worldDirectoryUrl('wss://world.pmd-online.com/')).toBe('https://world.pmd-online.com/worlds');
        expect(worldDirectoryUrl('ws://localhost:8080')).toBe('http://localhost:8080/worlds');
    });

    it('has no directory when no world is configured', () => {
        expect(worldDirectoryUrl('')).toBeNull();
        expect(worldDirectoryUrl('not a url')).toBeNull();
    });
});

/**
 * `GET /worlds` through one slow answer (owner 2026-12-02): a failed try is
 * tried again once after `directoryRetryMs`, the last good directory is kept
 * (stale) for `directoryStaleMs`, and `lastLoad` names why a load failed.
 */
describe('WorldDirectoryService', () => {
    const URL_ = 'https://world.test/worlds';
    const ZOSMA = { id: 'zosma', name: 'Zosma', population: 23, capacity: 50, open: true };
    const { directoryRetryMs, directoryStaleMs, directoryTimeoutMs } = BALANCE.worldAvailability;

    type Answer = 'ok' | 'hang' | 'network' | 'parse' | 'not-json' | number;
    let answers: Answer[];
    let fetchMock: ReturnType<typeof vi.fn>;

    const respond = (answer: Answer, signal: AbortSignal | undefined): Promise<Response> => {
        if (answer === 'hang') {
            return new Promise((_resolve, reject) => {
                signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
            });
        }
        if (answer === 'network') return Promise.reject(new TypeError('Failed to fetch'));
        if (typeof answer === 'number') return Promise.resolve(new Response('nope', { status: answer }));
        if (answer === 'not-json') return Promise.resolve(new Response('<html>', { status: 200 }));
        const body = answer === 'parse' ? [{ id: 'zosma' }] : [ZOSMA];
        return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
    };

    function setup(...given: Answer[]) {
        answers = given;
        fetchMock = vi.fn((url: string, init?: RequestInit) => {
            expect(url).toBe(URL_);
            return respond(answers.shift() ?? 'ok', init?.signal ?? undefined);
        });
        vi.stubGlobal('fetch', fetchMock);
        TestBed.configureTestingModule({
            providers: [{ provide: WorldConfigService, useValue: { url: () => 'wss://world.test' } }],
        });
        return TestBed.inject(WorldDirectoryService);
    }

    /** Run a load to the end, through every timer it sets. */
    async function load(service: WorldDirectoryService) {
        const pending = service.load();
        await vi.advanceTimersByTimeAsync(directoryTimeoutMs * 2 + directoryRetryMs + 10);
        return pending;
    }

    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
        TestBed.resetTestingModule();
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    it('answers with the directory on the first try', async () => {
        const service = setup('ok');
        expect(await load(service)).toEqual([ZOSMA]);
        expect(service.worlds()).toEqual([ZOSMA]);
        expect(service.stale()).toBe(false);
        expect(service.lastLoad()).toMatchObject({ failure: null, attempts: 1 });
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('tries once more after a second before giving up, and a retry that answers is a plain answer', async () => {
        const service = setup(503, 'ok');
        const pending = service.load();
        await vi.advanceTimersByTimeAsync(0);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(directoryRetryMs - 1);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1);
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(await pending).toEqual([ZOSMA]);
        expect(service.lastLoad()).toMatchObject({ failure: null, attempts: 2 });
    });

    it.each([
        ['directory-timeout', 'hang'],
        ['directory-http-503', 503],
        ['directory-http-404', 404],
        ['directory-parse', 'parse'],
        ['directory-parse', 'not-json'],
        ['directory-network', 'network'],
    ] as const)('names %s when both tries fail that way', async (cause, answer) => {
        const service = setup(answer, answer);
        expect(await load(service)).toBeNull();
        expect(service.worlds()).toBeNull();
        expect(service.lastLoad()).toMatchObject({ failure: cause, attempts: 2 });
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('times a hung try out after directoryTimeoutMs, and says how long the last try took', async () => {
        const service = setup('hang', 'hang');
        void service.load();
        await vi.advanceTimersByTimeAsync(directoryTimeoutMs * 2 + directoryRetryMs);
        expect(service.lastLoad()).toMatchObject({ failure: 'directory-timeout', durationMs: directoryTimeoutMs });
    });

    it('keeps the last good directory, marked stale, through a failed load inside the window', async () => {
        const service = setup('ok', 'hang', 'hang');
        await load(service);
        expect(await load(service)).toEqual([ZOSMA]);
        expect(service.worlds()).toEqual([ZOSMA]);
        expect(service.stale()).toBe(true);
        expect(service.lastLoad()?.failure).toBe('directory-timeout');
    });

    it('asks again by itself when the stale window closes, and drops to null if that fails too', async () => {
        const service = setup('ok', 503, 503, 503, 503);
        await load(service);
        const loadedAt = Date.now();
        await load(service);
        expect(service.stale()).toBe(true);
        expect(fetchMock).toHaveBeenCalledTimes(3);
        await vi.advanceTimersByTimeAsync(loadedAt + directoryStaleMs - Date.now() + directoryRetryMs + 10);
        expect(fetchMock).toHaveBeenCalledTimes(5);
        expect(service.worlds()).toBeNull();
        expect(service.stale()).toBe(false);
    });

    it('drops to null at once when the last good directory is older than the window', async () => {
        const service = setup('ok', 503, 503);
        await load(service);
        // Stand still past the window without a load (the timer is not involved: nothing was stale).
        vi.setSystemTime(Date.now() + directoryStaleMs + 1);
        expect(await load(service)).toBeNull();
        expect(service.stale()).toBe(false);
    });

    it('clears stale when a later load answers', async () => {
        const service = setup('ok', 503, 503, 'ok');
        await load(service);
        await load(service);
        expect(service.stale()).toBe(true);
        await load(service);
        expect(service.stale()).toBe(false);
        expect(service.lastLoad()?.failure).toBeNull();
    });
});
