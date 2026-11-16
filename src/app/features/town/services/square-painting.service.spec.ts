import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DebugToolsService } from '../../../core/services/debug-tools/debug-tools.service';
import { AssetService } from '../../../core/services/asset.service';
import { SQUARE_V5_BASE_KEY, SquarePaintingService, readV5Base } from './square-painting.service';
import { squareV5ContractJson } from '../../../../testing/square-v5-contract.fixture';
import { contractFingerprint } from '../scenes/hub-world/square-v5-atlas';

const CONTRACT_URL = 'https://cdn.test/feature/hub-world/square-v5/square-v5.json';
const ATLAS_URL = 'https://cdn.test/feature/hub-world/square-v5/atlas/square-v5-atlas.json';

/** The URLs a fetch mock was asked for, in order. */
function asked(fetchMock: { mock: { calls: unknown[][] } }): string[] {
    return fetchMock.mock.calls.map(call => String(call[0]));
}

/** A CDN answering the contract (as these exact bytes) and, when given, the atlas index. */
function cdn(contractText: string, atlasIndex?: unknown) {
    return vi.fn(async (url: string) => {
        if (url === CONTRACT_URL) return new Response(contractText, { status: 200 });
        if (url === ATLAS_URL && atlasIndex !== undefined) return new Response(JSON.stringify(atlasIndex), { status: 200 });
        return new Response(null, { status: 404 });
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

function make(): SquarePaintingService {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            { provide: DebugToolsService, useValue: { canUseDevTools: () => gateOpen } },
            { provide: AssetService, useValue: { getAssetUrl: (path: string) => `https://cdn.test/${path}` } },
        ],
    });
    return TestBed.inject(SquarePaintingService);
}

beforeEach(() => {
    gateOpen = false;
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
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(squareV5ContractJson()), { status: 200 })));
        const service = make();
        await service.v5Contract();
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
        expect(asked(fetchMock).filter(url => url === CONTRACT_URL)).toHaveLength(2);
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
        const fetchMock = vi.fn(async () => new Response(JSON.stringify(squareV5ContractJson()), { status: 200 }));
        vi.stubGlobal('fetch', fetchMock);
        const service = make();
        const [a, b] = await Promise.all([service.v5Contract(), service.v5Contract()]);
        expect(a?.objects.map(object => object.id)).toEqual(['storage-body', 'storage-counter', 'stall-back', 'stall-counter', 'house-teal']);
        expect(b).toBe(a);
        // The contract once, and its atlas index beside it in the same breath.
        expect(asked(fetchMock)).toEqual([CONTRACT_URL, ATLAS_URL]);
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
        expect(asked(fetchMock)).toEqual([CONTRACT_URL, ATLAS_URL]);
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
        for (const response of [new Response(null, { status: 404 }), new Response('{not json', { status: 200 }), new Response(JSON.stringify(broken), { status: 200 })]) {
            vi.stubGlobal('fetch', vi.fn(async () => response));
            await expect(make().v5Contract()).resolves.toBeNull();
        }
        expect(warn).toHaveBeenCalledTimes(2);
        warn.mockRestore();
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
