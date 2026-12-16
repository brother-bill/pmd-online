import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateLoader, type TranslationObject } from '@ngx-translate/core';
import { STORY_SUGGESTION_ERRORS } from '@singularity/pmd-contracts';
import { of, throwError, type Observable } from 'rxjs';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { ONLINE_FEATURES } from '../../../shared/lib/http/online-features';
import type { LedgerEntry, SceneLedgerScripts } from '../lib/scene-ledger';
import { SCENE_LEDGER_SCRIPTS } from './scene-ledger.service';
import {
    StorySuggestionService,
    type StorySuggestionDraft,
    type StorySuggestionOutcome,
    type StorySuggestionWithdrawOutcome,
} from './story-suggestion.service';

/**
 * The game's half of Suggest edit (#6273) over a stubbed `fetch` and a stub
 * `TranslateLoader`: what is sent, what is not, and what each answer means.
 */
const URL = '/api/pmd/story/suggestions';
const RAW = 'Hello {{name}}, <b>look</b> here!';

const PACKS: Record<string, TranslationObject> = {
    en: { story: { t: { raw: RAW, plain: 'Hi.' } } },
    // No `story.t.raw` here: a translation the locale does not have yet.
    es: { story: { t: { plain: 'Hola.' } } },
    ja: { story: { t: { raw: '{{name}}さん、<b>見て</b>！', plain: 'やあ。' } } },
};

const SCENE: LedgerEntry[] = [
    { kind: 'line', who: 'narrator', key: 'story.t.plain' },
    {
        kind: 'branch',
        when: { flag: 'f' },
        then: [{ kind: 'line', who: 'hero', key: 'story.t.raw' }],
        otherwise: [{ kind: 'line', who: 'partner', key: 'story.t.other' }],
    },
];

describe('StorySuggestionService (#6273)', () => {
    let signedIn: ReturnType<typeof signal<boolean>>;
    let renewSession: ReturnType<typeof vi.fn<() => Promise<boolean>>>;
    let fetchMock: ReturnType<typeof vi.fn<(url: string, init: RequestInit) => Promise<Response>>>;
    let loads: string[];
    let failing: Set<string>;

    function setup(online = true): StorySuggestionService {
        const loader: TranslateLoader = {
            getTranslation(lang: string): Observable<TranslationObject> {
                loads.push(lang);
                return failing.has(lang) ? throwError(() => new Error('offline')) : of(PACKS[lang]);
            },
        };
        TestBed.configureTestingModule({
            providers: [
                { provide: ONLINE_FEATURES, useValue: online },
                { provide: TranslateLoader, useValue: loader },
                { provide: PmdAuthService, useValue: { isSignedIn: signedIn, renewSession } },
                {
                    provide: SCENE_LEDGER_SCRIPTS,
                    useValue: async (): Promise<SceneLedgerScripts> => new Map([['act1.scene', SCENE]]),
                },
            ],
        });
        return TestBed.inject(StorySuggestionService);
    }

    const answer = (status: number, body: unknown = {}) =>
        ({ ok: status >= 200 && status < 300, status, json: async () => body }) as Response;

    const draft = (over: Partial<StorySuggestionDraft> = {}): StorySuggestionDraft => ({
        key: 'story.t.plain',
        locale: 'en',
        current: 'Hi.',
        text: 'Hi there.',
        ...over,
    });

    beforeEach(() => {
        signedIn = signal(true);
        renewSession = vi.fn(async () => false);
        fetchMock = vi.fn(async () => answer(201, { id: 's1' }));
        vi.stubGlobal('fetch', fetchMock);
        loads = [];
        failing = new Set();
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    describe('linesFor', () => {
        it('flattens the beat’s script, both sides of the branch', async () => {
            const lines = await setup().linesFor('act1.scene');
            expect(lines.map(line => line.key)).toEqual(['story.t.plain', 'story.t.raw', 'story.t.other']);
        });

        it('is empty for a beat with no script', async () => {
            expect(await setup().linesFor('act9.nowhere')).toEqual([]);
        });
    });

    describe('texts', () => {
        it('gives the pack string verbatim, holes and marks kept, and null where a locale has none', async () => {
            const texts = await setup().texts('story.t.raw');
            expect(texts).toEqual({ en: RAW, es: null, ja: '{{name}}さん、<b>見て</b>！' });
        });

        it('loads each pack once per session', async () => {
            const service = setup();
            await service.texts('story.t.raw');
            await service.texts('story.t.plain');
            expect(loads.sort()).toEqual(['en', 'es', 'ja']);
        });

        it('rejects when a pack cannot be loaded, and asks for it again next time', async () => {
            const service = setup();
            failing.add('es');
            await expect(service.texts('story.t.plain')).rejects.toThrow('offline');
            failing.clear();
            await expect(service.texts('story.t.plain')).resolves.toEqual({ en: 'Hi.', es: 'Hola.', ja: 'やあ。' });
            expect(loads.filter(lang => lang === 'es')).toHaveLength(2);
            expect(loads.filter(lang => lang === 'en')).toHaveLength(1);
        });
    });

    describe('submit', () => {
        it('posts the draft with the session cookie and no Authorization header', async () => {
            const service = setup();
            await expect(service.submit(draft({ note: '  Shorter.  ' }))).resolves.toBe('sent');

            expect(fetchMock).toHaveBeenCalledOnce();
            const [url, init] = fetchMock.mock.calls[0];
            expect(url).toBe(URL);
            expect(init.method).toBe('POST');
            expect(init.credentials).toBe('include');
            expect(new Headers(init.headers).has('Authorization')).toBe(false);
            expect(JSON.parse(init.body as string)).toEqual({
                key: 'story.t.plain',
                locale: 'en',
                current: 'Hi.',
                text: 'Hi there.',
                note: 'Shorter.',
            });
        });

        it('sends `current` as the raw pack string, and null for a missing translation', async () => {
            const service = setup();
            const texts = await service.texts('story.t.raw');

            await service.submit(draft({ key: 'story.t.raw', current: texts.en, text: 'Hey {{name}}, <b>look</b>!' }));
            await service.submit(draft({ key: 'story.t.raw', locale: 'es', current: texts.es, text: '¡Hola {{name}}!' }));

            const bodies = fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body as string) as { current: string | null });
            expect(bodies[0].current).toBe(RAW);
            expect(bodies[1].current).toBeNull();
        });

        it.each<[string, Partial<StorySuggestionDraft>, StorySuggestionOutcome]>([
            ['an empty line', { text: '' }, 'empty'],
            ['a line of only whitespace', { text: '   \n' }, 'empty'],
            ['the line as it already reads', { text: 'Hi.' }, 'unchanged'],
            ['a tag the line does not have', { text: 'Hi <i>there</i>.' }, 'markup'],
            ['a line over the limit', { text: 'x'.repeat(4001) }, 'invalid'],
            ['a note over the limit', { note: 'n'.repeat(501) }, 'invalid'],
            ['a malformed key', { key: 'not a key' }, 'invalid'],
        ])('refuses %s before sending anything', async (_what, over, outcome) => {
            await expect(setup().submit(draft(over))).resolves.toBe(outcome);
            expect(fetchMock).not.toHaveBeenCalled();
        });

        it('keeps a tag the line already carries', async () => {
            await expect(setup().submit(draft({ key: 'story.t.raw', current: RAW, text: 'Hey, <b>look</b>!' }))).resolves.toBe('sent');
        });

        it('sends nothing for a signed-out player', async () => {
            signedIn.set(false);
            await expect(setup().submit(draft())).resolves.toBe('signed-out');
            expect(fetchMock).not.toHaveBeenCalled();
        });

        it('sends nothing in a build with no server', async () => {
            await expect(setup(false).submit(draft())).resolves.toBe('unavailable-build');
            expect(fetchMock).not.toHaveBeenCalled();
        });

        it.each<[number, StorySuggestionOutcome]>([
            [201, 'sent'],
            [401, 'signed-out'],
            [403, 'cap-reached'],
            [404, 'line-gone'],
            [409, 'line-changed'],
            [429, 'throttled'],
            [503, 'unavailable'],
            [500, 'failed'],
            [502, 'failed'],
        ])('reads a %i as %s', async (status, outcome) => {
            fetchMock.mockResolvedValue(answer(status, { message: 'whatever' }));
            await expect(setup().submit(draft())).resolves.toBe(outcome);
        });

        it('renews the session once on a 401 and sends again', async () => {
            renewSession.mockResolvedValue(true);
            fetchMock.mockResolvedValueOnce(answer(401)).mockResolvedValueOnce(answer(201));
            await expect(setup().submit(draft())).resolves.toBe('sent');
            expect(fetchMock).toHaveBeenCalledTimes(2);
        });

        it.each<[unknown, StorySuggestionOutcome]>([
            [{ message: 'Validation failed', issues: [{ path: ['text'], message: STORY_SUGGESTION_ERRORS.unchanged }] }, 'unchanged'],
            [{ message: 'Validation failed', issues: [{ path: ['text'], message: STORY_SUGGESTION_ERRORS.empty }] }, 'empty'],
            [{ message: 'Validation failed', issues: [{ path: ['text'], message: STORY_SUGGESTION_ERRORS.markup }] }, 'markup'],
            [{ message: 'Validation failed' }, 'invalid'],
            [null, 'invalid'],
        ])('reads a 400 by its refusal code (%j → %s)', async (body, outcome) => {
            fetchMock.mockResolvedValue(answer(400, body));
            await expect(setup().submit(draft())).resolves.toBe(outcome);
        });

        it('reads a network failure as failed', async () => {
            fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
            await expect(setup().submit(draft())).resolves.toBe('failed');
        });

        it('gives up with failed when no answer comes in time (the bug report send bound)', async () => {
            const controller = new AbortController();
            const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(controller.signal);
            fetchMock.mockImplementation(
                (_url, init) =>
                    new Promise<Response>((_resolve, reject) => {
                        init.signal?.addEventListener('abort', () => reject(init.signal?.reason));
                    }),
            );
            const sent = setup().submit(draft());
            expect(timeout).toHaveBeenCalledWith(BALANCE.bugReport.sendTimeoutMs);
            controller.abort(new DOMException('signal timed out', 'TimeoutError'));
            await expect(sent).resolves.toBe('failed');
        });
    });

    describe('mine (PS-13, #6273 part 4)', () => {
        const MINE = '/api/pmd/story/suggestions/mine';
        const row = (over: Record<string, unknown> = {}) => ({
            id: '6f9a3c1e-0000-4000-8000-000000000001',
            key: 'story.t.plain',
            locale: 'en',
            current: 'Hi.',
            text: 'Hi there.',
            note: null,
            status: 'pending',
            createdAt: '2026-12-15T10:00:00.000Z',
            updatedAt: '2026-12-15T10:00:00.000Z',
            outdated: false,
            outdatedReason: null,
            ...over,
        });
        const page = (items: unknown[], nextCursor: string | null = null) => ({ items, nextCursor, hasMore: nextCursor !== null });

        it('asks nothing for a guest', async () => {
            signedIn.set(false);
            await expect(setup().mine()).resolves.toEqual({ kind: 'guest' });
            expect(fetchMock).not.toHaveBeenCalled();
        });

        it('asks nothing in a build with no server', async () => {
            await expect(setup(false).mine()).resolves.toEqual({ kind: 'unavailable-build' });
            expect(fetchMock).not.toHaveBeenCalled();
        });

        it('reads the player’s own list with the session cookie, parsed by the contract', async () => {
            const outdated = row({ id: 'b', key: 'story.t.raw', current: 'Old.', outdated: true, outdatedReason: 'line_changed' });
            fetchMock.mockResolvedValue(answer(200, { ...page([row(), outdated]), extra: 'dropped' }));
            const mine = await setup().mine();

            expect(mine).toEqual({ kind: 'mine', items: [row(), outdated] });
            const [url, init] = fetchMock.mock.calls[0];
            expect(url).toBe(`${MINE}?limit=${BALANCE.storySuggestionsMine.pageSize}`);
            expect(init.method ?? 'GET').toBe('GET');
            expect(init.credentials).toBe('include');
            expect(new Headers(init.headers).has('Authorization')).toBe(false);
        });

        it('follows the cursor to the end of the list', async () => {
            fetchMock
                .mockResolvedValueOnce(answer(200, page([row({ id: 'a' })], 'c1')))
                .mockResolvedValueOnce(answer(200, page([row({ id: 'b' })], 'c2')))
                .mockResolvedValueOnce(answer(200, page([row({ id: 'c' })])));
            const mine = await setup().mine();

            expect(mine.kind === 'mine' && mine.items.map(item => item.id)).toEqual(['a', 'b', 'c']);
            expect(fetchMock.mock.calls.map(([url]) => new URLSearchParams(url.split('?')[1]).get('cursor'))).toEqual([null, 'c1', 'c2']);
        });

        it('stops after the page bound however long the list is', async () => {
            fetchMock.mockImplementation(async () => answer(200, page([row()], 'more')));
            await setup().mine();
            expect(fetchMock).toHaveBeenCalledTimes(BALANCE.storySuggestionsMine.maxPages);
        });

        it('reads a 401 the session could not be renewed for as a guest', async () => {
            fetchMock.mockResolvedValue(answer(401));
            await expect(setup().mine()).resolves.toEqual({ kind: 'guest' });
        });

        it.each<[string, () => void]>([
            ['a 500', () => fetchMock.mockResolvedValue(answer(500))],
            ['a network failure', () => fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))],
            ['a body the contract refuses', () => fetchMock.mockResolvedValue(answer(200, page([row({ status: 'approved', outdated: true })])))],
            ['a body that is not a page', () => fetchMock.mockResolvedValue(answer(200, { items: 'nope' }))],
        ])('reads %s as failed', async (_what, arrange) => {
            arrange();
            await expect(setup().mine()).resolves.toEqual({ kind: 'failed' });
        });
    });

    describe('withdraw (PS-13)', () => {
        const ID = '6f9a3c1e-0000-4000-8000-000000000001';

        it('deletes the suggestion by its id with the session cookie', async () => {
            fetchMock.mockResolvedValue(answer(204));
            await expect(setup().withdraw(ID)).resolves.toBe('withdrawn');
            const [url, init] = fetchMock.mock.calls[0];
            expect(url).toBe(`/api/pmd/story/suggestions/${ID}`);
            expect(init.method).toBe('DELETE');
            expect(init.credentials).toBe('include');
        });

        it('asks nothing for a guest or in a build with no server', async () => {
            await expect(setup(false).withdraw(ID)).resolves.toBe('unavailable-build');
            TestBed.resetTestingModule();
            signedIn.set(false);
            await expect(setup().withdraw(ID)).resolves.toBe('signed-out');
            expect(fetchMock).not.toHaveBeenCalled();
        });

        it.each<[number, StorySuggestionWithdrawOutcome]>([
            [401, 'signed-out'],
            [404, 'not-found'],
            [409, 'reviewed'],
            [429, 'throttled'],
            [500, 'failed'],
        ])('reads a %i as %s', async (status, outcome) => {
            fetchMock.mockResolvedValue(answer(status, { message: 'whatever' }));
            await expect(setup().withdraw(ID)).resolves.toBe(outcome);
        });

        it('reads a network failure as failed', async () => {
            fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
            await expect(setup().withdraw(ID)).resolves.toBe('failed');
        });
    });
});
