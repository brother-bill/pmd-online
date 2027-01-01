import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ConnectionHealthService } from '@singularity/ngx-ui';
import { DEV_TOOLS } from '../../../core/services/dev-state/dev-tools';
import { AssetService } from '../../../core/services/asset.service';
import { SQUARE_V5_BASE_KEY, SquarePaintingService, readV5Base } from './square-painting.service';
import { squareV5ContractJson } from '../../../../testing/square-v5-contract.fixture';
import { contractFingerprint } from '../scenes/hub-world/square-v5-atlas';
import { squareV5ManifestPath } from '../scenes/hub-world/square-v5-manifest';
import { BALANCE } from '../../../shared/config/balance.config';

const PREFIX = 'https://cdn.test/feature/hub-world/square-v5';
const CONTRACT_URL = `${PREFIX}/square-v5.json`;
const ATLAS_URL = `${PREFIX}/atlas/square-v5-atlas.json`;
const MANIFEST_URL = `${PREFIX}/manifest.json`;
/** The manifest as asked for, with its minute's query (`BALANCE.squareV5ManifestFreshMs`). */
const MANIFEST_ASKED = /^https:\/\/cdn\.test\/feature\/hub-world\/square-v5\/manifest\.json\?v=\d+$/;

/** The URLs a fetch mock was asked for, in order, the manifest's query cut off. */
function asked(fetchMock: { mock: { calls: unknown[][] } }): string[] {
    return fetchMock.mock.calls.map(call => String(call[0]).replace(/\?v=\d+$/, ''));
}

/** A CDN with no manifest, answering the contract (as these exact bytes) and, when given, the atlas index. */
function cdn(contractText: string, atlasIndex?: unknown) {
    return vi.fn(async (url: string) => {
        if (url === CONTRACT_URL) return new Response(contractText, { status: 200 });
        if (url === ATLAS_URL && atlasIndex !== undefined) return new Response(JSON.stringify(atlasIndex), { status: 200 });
        return new Response(null, { status: 404 });
    });
}

/** A CDN answering this body for the contract and a 404 for everything else, the manifest included. */
function contractOnly(body: string) {
    return vi.fn(async (url: string) => (url === CONTRACT_URL ? new Response(body, { status: 200 }) : new Response(null, { status: 404 })));
}

/** A CDN publishing hashed names (`square-v5-manifest.ts`): `files` maps each path under the prefix to its body. */
function hashedCdn(files: Record<string, string>) {
    return vi.fn(async (url: string) => {
        const path = url.startsWith(`${PREFIX}/`) ? url.slice(PREFIX.length + 1).replace(/\?v=\d+$/, '') : '';
        const body = files[path];
        return body === undefined ? new Response(null, { status: 404 }) : new Response(body, { status: 200 });
    });
}

function atlasIndexFor(contractText: string, overrides: Record<string, unknown> = {}) {
    return {
        frames: { 'objects/storage-body.png': { frame: { x: 2, y: 2, w: 10, h: 8 } }, 'plants/bad.png': { frame: { x: -1, y: 0, w: 3, h: 3 } } },
        meta: { image: 'square-v5-atlas-0123abcd.png', contract: contractFingerprint(contractText), ...overrides },
    };
}

/**
 * Square v5 is every player's square (owner 2026-10-23): wanted on every
 * entry unless this session learned it is missing, read from its CDN prefix
 * (or, for an admin under `?dev`, a local export folder), its contract
 * fetched once a session. The scene's half — v5 when it arrives, the shipped
 * square when it does not — is `hub-square-painting.spec.ts`.
 */

let gateOpen = false;
const health = { record: vi.fn() };

function make(): SquarePaintingService {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            { provide: DEV_TOOLS, useValue: { canUseDevTools: () => gateOpen } },
            { provide: ConnectionHealthService, useValue: health },
            { provide: AssetService, useValue: { getAssetUrl: (path: string) => `https://cdn.test/${path}` } },
        ],
    });
    return TestBed.inject(SquarePaintingService);
}

beforeEach(() => {
    gateOpen = false;
    health.record.mockClear();
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('v5 for everyone', () => {
    it('is wanted on every entry, for a player with no gate and nothing stored', () => {
        const service = make();
        expect(service.wanted()).toBe(true);
        expect(service.availability()).toBe('unknown');
    });

    it('the retired Developer picker\'s stored choice and bases are cleared, and choose nothing', () => {
        localStorage.setItem('pmd:square-v2', '1');
        localStorage.setItem('pmd:square-v3-base', 'http://localhost:8790');
        localStorage.setItem('pmd:square-v4-base', 'http://localhost:8792');
        const service = make();
        expect(service.wanted()).toBe(true);
        expect(localStorage.getItem('pmd:square-v2')).toBeNull();
        expect(localStorage.getItem('pmd:square-v3-base')).toBeNull();
        expect(localStorage.getItem('pmd:square-v4-base')).toBeNull();
    });

    it('an entry that could not load it marks it missing: not wanted again this session', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })));
        const service = make();
        await expect(service.v5Contract()).resolves.toBeNull();
        service.markAvailability(false);
        expect(service.availability()).toBe('missing');
        expect(service.wanted()).toBe(false);
    });

    it('one that loaded it marks it available', async () => {
        vi.stubGlobal('fetch', contractOnly(JSON.stringify(squareV5ContractJson())));
        const service = make();
        await expect(service.v5Contract()).resolves.not.toBeNull();
        service.markAvailability(true);
        expect(service.availability()).toBe('available');
        expect(service.wanted()).toBe(true);
    });

    it('no answer at all proves nothing: not marked missing, and the next entry asks again', async () => {
        const fetchMock = vi.fn(async () => {
            throw new TypeError('Failed to fetch');
        });
        vi.stubGlobal('fetch', fetchMock);
        const service = make();
        await expect(service.v5Contract()).resolves.toBeNull();
        service.markAvailability(false);
        expect(service.availability()).toBe('unknown');
        expect(service.wanted()).toBe(true);
        await expect(service.v5Contract()).resolves.toBeNull();
        expect(asked(fetchMock).filter(url => url === MANIFEST_URL)).toHaveLength(2);
    });

    it('no answer for the contract after the manifest proves nothing either', async () => {
        const fetchMock = vi.fn(async (url: string) => {
            if (MANIFEST_ASKED.test(url)) return new Response(null, { status: 404 });
            throw new TypeError('Failed to fetch');
        });
        vi.stubGlobal('fetch', fetchMock);
        const service = make();
        await expect(service.v5Contract()).resolves.toBeNull();
        service.markAvailability(false);
        expect(service.availability()).toBe('unknown');
    });
});

describe('its files and its contract', () => {
    it('a file comes from the CDN prefix; a local folder only behind the gate', () => {
        localStorage.setItem(SQUARE_V5_BASE_KEY, 'http://localhost:8793');
        const player = make();
        expect(player.v5Base()).toBeNull();
        expect(player.v5Url('objects/storage-body.png')).toBe('https://cdn.test/feature/hub-world/square-v5/objects/storage-body.png');
        gateOpen = true;
        const admin = make();
        expect(admin.v5Base()).toBe('http://localhost:8793');
        expect(admin.v5Url('/square-v5.json')).toBe('http://localhost:8793/square-v5.json');
        expect(admin.v5Url('data:image/png;base64,AA')).toBe('data:image/png;base64,AA');
    });

    it('?square-v5-base= is remembered; an empty one clears it; junk is not a base', () => {
        expect(readV5Base('?square-v5-base=http://localhost:8793/')).toBe('http://localhost:8793');
        expect(localStorage.getItem(SQUARE_V5_BASE_KEY)).toBe('http://localhost:8793');
        expect(readV5Base('')).toBe('http://localhost:8793');
        expect(readV5Base('?square-v5-base=')).toBeNull();
        expect(localStorage.getItem(SQUARE_V5_BASE_KEY)).toBeNull();
        expect(readV5Base('?square-v5-base=javascript:alert(1)')).toBeNull();
    });

    it('the contract is fetched once, read as v5, and shared by every entry of the session', async () => {
        const fetchMock = contractOnly(JSON.stringify(squareV5ContractJson()));
        vi.stubGlobal('fetch', fetchMock);
        const service = make();
        const [a, b] = await Promise.all([service.v5Contract(), service.v5Contract()]);
        expect(a?.objects.map(object => object.id)).toEqual(['storage-body', 'storage-counter', 'house-teal']);
        expect(b).toBe(a);
        // The manifest (none here: the fixed names), then the contract once and
        // its atlas index beside it in the same breath.
        expect(asked(fetchMock)).toEqual([MANIFEST_URL, CONTRACT_URL, ATLAS_URL]);
        expect(String(fetchMock.mock.calls[0][0])).toMatch(MANIFEST_ASKED);
    });

    it('its atlas is asked for alongside the contract, and used only if cut from those exact bytes', async () => {
        const text = JSON.stringify(squareV5ContractJson());
        const fetchMock = cdn(text, atlasIndexFor(text));
        vi.stubGlobal('fetch', fetchMock);
        const service = make();
        const [atlas] = await Promise.all([service.v5Atlas(), service.v5Contract()]);
        expect(atlas).toEqual({
            image: 'atlas/square-v5-atlas-0123abcd.png',
            frames: { 'objects/storage-body.png': { frame: { x: 2, y: 2, w: 10, h: 8 } } },
        });
        await service.v5Atlas();
        expect(asked(fetchMock)).toEqual([MANIFEST_URL, CONTRACT_URL, ATLAS_URL]);
    });

    it('an atlas cut from another contract, one naming a stray image, or none: null, and every sheet loads on its own', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const text = JSON.stringify(squareV5ContractJson());
        for (const index of [atlasIndexFor(text, { contract: '00000000' }), atlasIndexFor(text, { image: '../base.png' }), undefined]) {
            vi.stubGlobal('fetch', cdn(text, index));
            const service = make();
            await expect(service.v5Contract()).resolves.not.toBeNull();
            await expect(service.v5Atlas()).resolves.toBeNull();
        }
        expect(warn).toHaveBeenCalledTimes(2);
        warn.mockRestore();
    });

    it('no contract, no atlas: an index alone is never used', async () => {
        vi.stubGlobal('fetch', vi.fn(async (url: string) =>
            url === ATLAS_URL ? new Response(JSON.stringify(atlasIndexFor('{}')), { status: 200 }) : new Response(null, { status: 404 })));
        const service = make();
        await expect(service.v5Atlas()).resolves.toBeNull();
    });

    it('a 404, junk, or a contract missing a station: null, and the square falls back', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const broken = squareV5ContractJson();
        delete (broken['stations'] as Record<string, unknown>)['gate'];
        for (const body of [null, '{not json', JSON.stringify(broken)]) {
            vi.stubGlobal('fetch', body === null ? vi.fn(async () => new Response(null, { status: 404 })) : contractOnly(body));
            await expect(make().v5Contract()).resolves.toBeNull();
        }
        expect(warn).toHaveBeenCalledTimes(2);
        warn.mockRestore();
    });
});

describe('hashed names from the manifest (#7222)', () => {
    const text = JSON.stringify(squareV5ContractJson());
    const hash = contractFingerprint(text);
    const contractName = `square-v5.${hash}.json`;
    const atlasName = 'atlas/square-v5-atlas.89abcdef.json';

    it('reads the contract and atlas index the manifest names, asked for with this minute\'s query', async () => {
        vi.spyOn(Date, 'now').mockReturnValue(BALANCE.squareV5ManifestFreshMs * 1234 + 5);
        const fetchMock = hashedCdn({
            'manifest.json': JSON.stringify({ contract: contractName, atlas: atlasName }),
            [contractName]: text,
            [atlasName]: JSON.stringify(atlasIndexFor(text)),
            // The frozen fixed names hold an older square, never read again.
            'square-v5.json': '{"old":true}',
        });
        vi.stubGlobal('fetch', fetchMock);
        const service = make();
        const [contract, atlas] = await Promise.all([service.v5Contract(), service.v5Atlas()]);
        expect(contract?.objects.map(object => object.id)).toEqual(['storage-body', 'storage-counter', 'house-teal']);
        expect(atlas?.image).toBe('atlas/square-v5-atlas-0123abcd.png');
        expect(fetchMock.mock.calls.map(call => String(call[0]))).toEqual([
            `${MANIFEST_URL}?v=1234`,
            `${PREFIX}/${contractName}`,
            `${PREFIX}/${atlasName}`,
        ]);
        vi.restoreAllMocks();
    });

    it('the query moves on each window, so neither the edge nor the browser keeps a manifest longer', () => {
        const fresh = BALANCE.squareV5ManifestFreshMs;
        expect(squareV5ManifestPath(fresh * 7, fresh)).toBe('manifest.json?v=7');
        expect(squareV5ManifestPath(fresh * 8 - 1, fresh)).toBe('manifest.json?v=7');
        expect(squareV5ManifestPath(fresh * 8, fresh)).toBe('manifest.json?v=8');
    });

    it('a manifest with no atlas reads the contract alone', async () => {
        const fetchMock = hashedCdn({ 'manifest.json': JSON.stringify({ contract: contractName, atlas: null }), [contractName]: text });
        vi.stubGlobal('fetch', fetchMock);
        const service = make();
        await expect(service.v5Contract()).resolves.not.toBeNull();
        await expect(service.v5Atlas()).resolves.toBeNull();
        expect(asked(fetchMock)).toEqual([MANIFEST_URL, `${PREFIX}/${contractName}`]);
    });

    it('a manifest that is junk, or names a file outside the folder, falls back to the fixed names', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        for (const manifest of ['{nope', JSON.stringify({ contract: '../../sprites/x.json' }), JSON.stringify({ contract: contractName, atlas: 'https://evil.test/a.json' })]) {
            const fetchMock = hashedCdn({ 'manifest.json': manifest, 'square-v5.json': text });
            vi.stubGlobal('fetch', fetchMock);
            await expect(make().v5Contract()).resolves.not.toBeNull();
            expect(asked(fetchMock).slice(0, 2)).toEqual([MANIFEST_URL, CONTRACT_URL]);
        }
        expect(warn).toHaveBeenCalledTimes(3);
        warn.mockRestore();
    });

    it('a hashed contract whose bytes are not its name is said, and still used', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        vi.stubGlobal('fetch', hashedCdn({ 'manifest.json': JSON.stringify({ contract: 'square-v5.00000000.json' }), 'square-v5.00000000.json': text }));
        await expect(make().v5Contract()).resolves.not.toBeNull();
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('not the 00000000 its name promises'));
        warn.mockRestore();
    });

    it('a local export folder is read by the fixed names, with no manifest asked for', async () => {
        const fetchMock = vi.fn(async (url: string) =>
            url === 'http://localhost:8793/square-v5.json' ? new Response(text, { status: 200 }) : new Response(null, { status: 404 }));
        vi.stubGlobal('fetch', fetchMock);
        const service = make();
        service.useTestSquare('v5', 'http://localhost:8793');
        await expect(service.v5Contract()).resolves.not.toBeNull();
        expect(asked(fetchMock)).toEqual(['http://localhost:8793/square-v5.json', 'http://localhost:8793/atlas/square-v5-atlas.json']);
    });
});

describe('a CDN that takes the request and never answers (in-game reports 2026-12-29)', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        // The browser's own timer, on the fake clock.
        vi.spyOn(AbortSignal, 'timeout').mockImplementation(ms => {
            const controller = new AbortController();
            setTimeout(() => controller.abort(new DOMException('signal timed out', 'TimeoutError')), ms);
            return controller.signal;
        });
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    /** A fetch whose `hangs` URLs settle only by their signal. */
    function hanging(hangs: (url: string) => boolean, answer: (url: string) => Response) {
        return vi.fn((url: string, init?: RequestInit) => hangs(url)
            ? new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal!.reason as Error)))
            : Promise.resolve(answer(url)));
    }
    const notThere = () => new Response(null, { status: 404 });

    it.each<[string, (url: string) => boolean]>([
        ['the manifest', url => url.includes('/manifest.json')],
        ['the contract', url => url === CONTRACT_URL],
    ])('gives up on %s, so the square stands on the shipped painting, and the next entry asks again', async (_what, hangs) => {
        vi.stubGlobal('fetch', hanging(hangs, notThere));
        const service = make();
        let answer: unknown = 'waiting';
        void service.v5Contract().then(contract => { answer = contract; });
        await vi.advanceTimersByTimeAsync(BALANCE.squareV5AnswerLimitMs);
        expect(answer).toBeNull();
        service.markAvailability(false);
        expect(service.wanted()).toBe(true);
    });

    it('gives up on a body that stops half way the same', async () => {
        vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => url === CONTRACT_URL
            ? { ok: true, text: () => new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal!.reason as Error))) }
            : notThere()));
        const service = make();
        let answer: unknown = 'waiting';
        void service.v5Contract().then(contract => { answer = contract; });
        await vi.advanceTimersByTimeAsync(BALANCE.squareV5AnswerLimitMs);
        expect(answer).toBeNull();
        service.markAvailability(false);
        expect(service.wanted()).toBe(true);
    });
});

describe('art that nobody answers for', () => {
    it('is reported as a timeout, and the next entry still asks for v5', () => {
        const service = make();
        service.reportUnanswered();
        expect(health.record).toHaveBeenCalledExactlyOnceWith('timeout', BALANCE.squareV5QuietLimitMs);
        expect(service.availability()).toBe('unknown');
        expect(service.wanted()).toBe(true);
    });

    it('leaves the plain map time to load before the card asks', () => {
        expect(BALANCE.squareV5AnswerLimitMs + BALANCE.squareV5QuietLimitMs).toBeLessThan(BALANCE.sceneLoading.timeLimitMs);
    });
});

describe('the e2e hook', () => {
    it('pins v5 to a folder for the session, in memory only, and null lifts the pin', () => {
        const service = make();
        service.useTestSquare('v5', 'http://e2e.test/v5/');
        expect(service.wanted()).toBe(true);
        expect(service.v5Url('base.png')).toBe('http://e2e.test/v5/base.png');
        expect(localStorage.getItem(SQUARE_V5_BASE_KEY)).toBeNull();
        service.useTestSquare(null);
        expect(service.v5Url('base.png')).toBe('https://cdn.test/feature/hub-world/square-v5/base.png');
    });

    it('pins the shipped square, and forgets what the session learned about v5', () => {
        const service = make();
        service.useTestSquare('shipped');
        expect(service.wanted()).toBe(false);
        service.useTestSquare(null);
        expect(service.wanted()).toBe(true);
        expect(service.availability()).toBe('unknown');
    });
});
