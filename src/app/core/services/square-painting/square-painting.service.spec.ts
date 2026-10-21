import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DebugToolsService } from '../debug-tools/debug-tools.service';
import { AssetService } from '../asset.service';
import { SQUARE_ART_BASE_KEY, SquarePaintingService, readArtBase } from './square-painting.service';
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
        expect(service.wanted()).toBe(false);
        expect(localStorage.getItem('pmd:square-v2')).toBe('1');
    });

    it('an admin under ?dev sees it, off by default', () => {
        gateOpen = true;
        const service = make();
        expect(service.visible()).toBe(true);
        expect(service.enabled()).toBe(false);
        expect(service.wanted()).toBe(false);
    });

    it('asks the gate on every call, so an admin answer landing later opens it', () => {
        const service = make();
        service.setEnabled(true);
        expect(service.wanted()).toBe(false);
        gateOpen = true;
        expect(service.visible()).toBe(true);
        expect(service.wanted()).toBe(true);
    });
});

describe('the choice, per browser', () => {
    it('on is written to localStorage and read back by the next boot', () => {
        gateOpen = true;
        make().setEnabled(true);
        expect(localStorage.getItem('pmd:square-v2')).toBe('1');
        const next = make();
        expect(next.enabled()).toBe(true);
        expect(next.wanted()).toBe(true);
    });

    it('off removes the key: an untouched browser and a turned-off one are the same', () => {
        gateOpen = true;
        const service = make();
        service.setEnabled(true);
        service.setEnabled(false);
        expect(localStorage.getItem('pmd:square-v2')).toBeNull();
        expect(make().enabled()).toBe(false);
    });

    it('anything but "1" in storage is off', () => {
        localStorage.setItem('pmd:square-v2', 'true');
        expect(make().enabled()).toBe(false);
    });
});

describe('the fallback when v3 is not on the CDN', () => {
    it('a square entry that could not load it marks it missing: unavailable, and not wanted again', () => {
        gateOpen = true;
        const service = make();
        service.setEnabled(true);
        service.markAvailability(false);
        expect(service.unavailable()).toBe(true);
        expect(service.wanted()).toBe(false);
        // The stored choice survives, for the session the pair does exist.
        expect(service.enabled()).toBe(true);
    });

    it('a HEAD 404 on either layer is missing, before anybody turns it on', async () => {
        gateOpen = true;
        const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
            expect(init?.method).toBe('HEAD');
            return new Response(null, { status: String(input).endsWith('above.png') ? 404 : 200 });
        });
        vi.stubGlobal('fetch', fetchMock);
        const service = make();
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
        await make().probe();
        expect(fetchMock.mock.calls.map(([input]) => String(input)).sort()).toEqual(
            [`http://localhost:8790/${SQUARE_V3_PAINTING}`, `http://localhost:8790/${SQUARE_V3_PAINTING_ABOVE}`].sort(),
        );
    });
});
