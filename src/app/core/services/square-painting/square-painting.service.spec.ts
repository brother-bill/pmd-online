import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DebugToolsService } from '../debug-tools/debug-tools.service';
import { AssetService } from '../asset.service';
import {
    SQUARE_ART_BASE_KEY,
    SQUARE_V4_BASE_KEY,
    SQUARE_V5_BASE_KEY,
    SquarePaintingService,
    readArtBase,
    readV4Base,
    readV5Base,
} from './square-painting.service';
import { squareV4ContractJson } from '../../../../testing/square-v4-contract.fixture';
import { squareV5ContractJson } from '../../../../testing/square-v5-contract.fixture';
import {
    SQUARE_V3_PAINTING,
    SQUARE_V3_PAINTING_ABOVE,
} from '../../../shared/config/square-painting.config';

/**
 * Settings → Developer → "Square v3 preview" (owner, 2026-10-20 / 2026-10-21):
 * off by default, shown only behind the developer-settings gate (`?dev` and
 * an admin — `debug-tools.service.spec.ts` holds that rule), remembered per
 * browser, shown as unavailable once v3 is known to be missing, and able to
 * take v3's art from a local base before it is on the CDN.
 */

let gateOpen = false;

function make(): SquarePaintingService {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            { provide: DebugToolsService, useValue: { canUseDevSettings: () => gateOpen } },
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

describe('who sees the row', () => {
    it('nobody without the gate — and a stored "on" behind it is ignored, not cleared', () => {
        localStorage.setItem('pmd:square-v2', '1');
        const service = make();
        expect(service.visible()).toBe(false);
        expect(service.enabled()).toBe(true);
        expect(service.wanted()).toBeNull();
        expect(localStorage.getItem('pmd:square-v2')).toBe('1');
    });

    it('an admin under ?dev sees it, off by default', () => {
        gateOpen = true;
        const service = make();
        expect(service.visible()).toBe(true);
        expect(service.enabled()).toBe(false);
        expect(service.wanted()).toBeNull();
    });

    it('asks the gate on every call, so an admin answer landing later opens it', () => {
        const service = make();
        service.setChoice('v3');
        expect(service.wanted()).toBeNull();
        gateOpen = true;
        expect(service.visible()).toBe(true);
        expect(service.wanted()).toBe('v3');
    });
});

describe('the choice, per browser', () => {
    it('on is written to localStorage and read back by the next boot', () => {
        gateOpen = true;
        make().setChoice('v3');
        expect(localStorage.getItem('pmd:square-v2')).toBe('1');
        const next = make();
        expect(next.enabled()).toBe(true);
        expect(next.wanted()).toBe('v3');
    });

    it('off removes the key: an untouched browser and a turned-off one are the same', () => {
        gateOpen = true;
        const service = make();
        service.setChoice('v3');
        service.setChoice('off');
        expect(localStorage.getItem('pmd:square-v2')).toBeNull();
        expect(make().enabled()).toBe(false);
    });

    it('anything but "1" or "v4" in storage is off', () => {
        localStorage.setItem('pmd:square-v2', 'true');
        expect(make().enabled()).toBe(false);
        expect(make().choice()).toBe('off');
    });

    it('v4 is stored as "v4"; the v2 row\'s "1" still reads as v3', () => {
        gateOpen = true;
        make().setChoice('v4');
        expect(localStorage.getItem('pmd:square-v2')).toBe('v4');
        expect(make().choice()).toBe('v4');
        expect(make().wanted()).toBe('v4');
        localStorage.setItem('pmd:square-v2', '1');
        expect(make().choice()).toBe('v3');
    });
});

describe('the fallback when v3 is not on the CDN', () => {
    it('a square entry that could not load it marks it missing: unavailable, and not wanted again', () => {
        gateOpen = true;
        const service = make();
        service.setChoice('v3');
        service.markAvailability(false);
        expect(service.unavailable()).toBe(true);
        expect(service.wanted()).toBeNull();
        // The stored choice survives, for the session the pair does exist.
        expect(service.enabled()).toBe(true);
    });

    it('v3 chosen: a HEAD 404 on either layer is missing, before the square is entered', async () => {
        gateOpen = true;
        const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
            expect(init?.method).toBe('HEAD');
            return new Response(null, { status: String(input).endsWith('above.png') ? 404 : 200 });
        });
        vi.stubGlobal('fetch', fetchMock);
        const service = make();
        service.setChoice('v3');
        await service.probe();
        expect(fetchMock.mock.calls.map(([input]) => String(input)).sort()).toEqual(
            [`https://cdn.test/${SQUARE_V3_PAINTING}`, `https://cdn.test/${SQUARE_V3_PAINTING_ABOVE}`].sort(),
        );
        expect(service.availability()).toBe('missing');
        expect(service.unavailable()).toBe(true);
    });

    it('both layers there: available, and the probe is not repeated', async () => {
        const fetchMock = vi.fn(async () => new Response(null, { status: 200 }));
        vi.stubGlobal('fetch', fetchMock);
        const service = make();
        // Nothing chosen: nothing to ask about.
        await service.probe();
        expect(fetchMock).not.toHaveBeenCalled();
        service.setChoice('v3');
        await Promise.all([service.probe(), service.probe()]);
        await service.probe();
        expect(service.availability()).toBe('available');
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('no answer at all proves nothing: still unknown, and the square decides', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => {
            throw new TypeError('Failed to fetch');
        }));
        const service = make();
        service.setChoice('v3');
        await service.probe();
        expect(service.availability()).toBe('unknown');
        expect(service.unavailable()).toBe(false);
    });
});

describe('the local art base (?square-v3-base=)', () => {
    it('a URL param is remembered; an empty one clears it; junk is not a base', () => {
        expect(readArtBase('?dev&square-v3-base=http://localhost:8790/')).toBe('http://localhost:8790');
        expect(localStorage.getItem(SQUARE_ART_BASE_KEY)).toBe('http://localhost:8790');
        expect(readArtBase('?dev')).toBe('http://localhost:8790');
        expect(readArtBase('?square-v3-base=')).toBeNull();
        expect(localStorage.getItem(SQUARE_ART_BASE_KEY)).toBeNull();
        expect(readArtBase('?square-v3-base=javascript:alert(1)')).toBeNull();
        localStorage.setItem(SQUARE_ART_BASE_KEY, 'file:///etc');
        expect(readArtBase('')).toBeNull();
    });

    it('moves only the preview files, and only behind the gate', () => {
        localStorage.setItem(SQUARE_ART_BASE_KEY, 'http://localhost:8790');
        const service = make();
        expect(service.artBase()).toBeNull();
        expect(service.url(SQUARE_V3_PAINTING)).toBe(`https://cdn.test/${SQUARE_V3_PAINTING}`);
        gateOpen = true;
        expect(service.artBase()).toBe('http://localhost:8790');
        expect(service.url(SQUARE_V3_PAINTING)).toBe(`http://localhost:8790/${SQUARE_V3_PAINTING}`);
        expect(service.url('data:image/png;base64,AA')).toBe('data:image/png;base64,AA');
    });

    it('the probe asks the local base when there is one', async () => {
        localStorage.setItem(SQUARE_ART_BASE_KEY, 'http://localhost:8790');
        gateOpen = true;
        const fetchMock = vi.fn(async (_input: RequestInfo | URL) => new Response(null, { status: 200 }));
        vi.stubGlobal('fetch', fetchMock);
        const service = make();
        service.setChoice('v3');
        await service.probe();
        expect(fetchMock.mock.calls.map(([input]) => String(input)).sort()).toEqual(
            [`http://localhost:8790/${SQUARE_V3_PAINTING}`, `http://localhost:8790/${SQUARE_V3_PAINTING_ABOVE}`].sort(),
        );
    });
});

describe('v4: its contract and its folder', () => {
    it('a v4 file comes from the CDN prefix, or the local folder behind the gate', () => {
        const service = make();
        expect(service.v4Url('anims/water.png')).toBe('https://cdn.test/feature/hub-world/square-v4/anims/water.png');
        localStorage.setItem(SQUARE_V4_BASE_KEY, 'http://localhost:8792');
        gateOpen = true;
        const local = make();
        expect(local.v4Base()).toBe('http://localhost:8792');
        expect(local.v4Url('/square-v4.json')).toBe('http://localhost:8792/square-v4.json');
        expect(readV4Base('?square-v4-base=')).toBeNull();
        expect(localStorage.getItem(SQUARE_V4_BASE_KEY)).toBeNull();
    });

    it('the contract is fetched once, read, and shared by every entry of the session', async () => {
        gateOpen = true;
        const fetchMock = vi.fn(async () => new Response(JSON.stringify(squareV4ContractJson()), { status: 200 }));
        vi.stubGlobal('fetch', fetchMock);
        const service = make();
        const [a, b] = await Promise.all([service.v4Contract(), service.v4Contract()]);
        expect(a).not.toBeNull();
        expect(b).toBe(a);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toBe('https://cdn.test/feature/hub-world/square-v4/square-v4.json');
    });

    it('a 404, junk, or a contract missing a station: null, and the square falls back', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const broken = squareV4ContractJson();
        delete (broken['stations'] as Record<string, unknown>)['gate'];
        for (const response of [new Response(null, { status: 404 }), new Response('{not json', { status: 200 }), new Response(JSON.stringify(broken), { status: 200 })]) {
            vi.stubGlobal('fetch', vi.fn(async () => response));
            await expect(make().v4Contract()).resolves.toBeNull();
        }
        expect(warn).toHaveBeenCalledTimes(2);
        warn.mockRestore();
    });

    it('no answer proves nothing: the next entry asks again', async () => {
        const fetchMock = vi.fn(async () => {
            throw new TypeError('Failed to fetch');
        });
        vi.stubGlobal('fetch', fetchMock);
        const service = make();
        await expect(service.v4Contract()).resolves.toBeNull();
        await expect(service.v4Contract()).resolves.toBeNull();
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('the probe HEADs the contract alone, and v4 missing does not make v3 missing', async () => {
        gateOpen = true;
        const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
            expect(init?.method).toBe('HEAD');
            return new Response(null, { status: 404 });
        });
        vi.stubGlobal('fetch', fetchMock);
        const service = make();
        service.setChoice('v4');
        await service.probe();
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(service.unavailable()).toBe(true);
        expect(service.wanted()).toBeNull();
        service.setChoice('v3');
        expect(service.availability()).toBe('unknown');
        expect(service.wanted()).toBe('v3');
    });

    it('the e2e hook opens the gate for the session, in memory only, and off closes it again', () => {
        const service = make();
        service.useTestPreview('v4', 'http://e2e.test/v4/');
        expect(service.visible()).toBe(true);
        expect(service.wanted()).toBe('v4');
        expect(service.v4Url('base.png')).toBe('http://e2e.test/v4/base.png');
        expect(localStorage.getItem('pmd:square-v2')).toBeNull();
        service.useTestPreview('off');
        expect(service.visible()).toBe(false);
        expect(service.wanted()).toBeNull();
    });
});

describe('v5: a choice of its own, beside v4 (owner 2026-10-23)', () => {
    it('is stored as "v5", and v4 stays a choice', () => {
        gateOpen = true;
        make().setChoice('v5');
        expect(localStorage.getItem('pmd:square-v2')).toBe('v5');
        expect(make().choice()).toBe('v5');
        expect(make().wanted()).toBe('v5');
        make().setChoice('v4');
        expect(make().choice()).toBe('v4');
        make().setChoice('off');
    });

    it('a v5 file comes from its own CDN prefix, or its own local folder behind the gate', () => {
        const service = make();
        expect(service.v5Url('objects/storage-body.png')).toBe('https://cdn.test/feature/hub-world/square-v5/objects/storage-body.png');
        localStorage.setItem(SQUARE_V5_BASE_KEY, 'http://localhost:8793');
        gateOpen = true;
        const local = make();
        expect(local.v5Base()).toBe('http://localhost:8793');
        expect(local.v5Url('square-v5.json')).toBe('http://localhost:8793/square-v5.json');
        expect(local.v4Base()).toBeNull();
        expect(readV5Base('?square-v5-base=')).toBeNull();
        expect(localStorage.getItem(SQUARE_V5_BASE_KEY)).toBeNull();
    });

    it('its contract is fetched once from its own file and read as v5', async () => {
        gateOpen = true;
        const fetchMock = vi.fn(async () => new Response(JSON.stringify(squareV5ContractJson()), { status: 200 }));
        vi.stubGlobal('fetch', fetchMock);
        const service = make();
        const [a, b] = await Promise.all([service.v5Contract(), service.v5Contract()]);
        expect(a?.objects.map(object => object.id)).toEqual(['storage-body', 'storage-counter', 'house-teal']);
        expect(b).toBe(a);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toBe('https://cdn.test/feature/hub-world/square-v5/square-v5.json');
    });

    it('the e2e hook points v5 at its folder and leaves v4\'s alone', () => {
        const service = make();
        service.useTestPreview('v5', 'http://e2e.test/v5/');
        expect(service.wanted()).toBe('v5');
        expect(service.v5Url('base.png')).toBe('http://e2e.test/v5/base.png');
        expect(service.v4Url('base.png')).toBe('https://cdn.test/feature/hub-world/square-v4/base.png');
        service.useTestPreview('off');
        expect(service.wanted()).toBeNull();
    });
});
