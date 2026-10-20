import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DebugToolsService } from '../debug-tools/debug-tools.service';
import { AssetService } from '../asset.service';
import { SquarePaintingService } from './square-painting.service';
import {
    SQUARE_V2_PAINTING,
    SQUARE_V2_PAINTING_ABOVE,
} from '../../../shared/config/square-painting.config';

/**
 * Settings → Developer → "Native-density square" (owner, 2026-10-20): off by
 * default, shown only behind the developer-settings gate (`?dev` and an
 * admin — `debug-tools.service.spec.ts` holds that rule), remembered per
 * browser, and shown as unavailable once the repaint is known to be missing.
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

describe('the fallback when the repaint is not on the CDN', () => {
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
            [`https://cdn.test/${SQUARE_V2_PAINTING}`, `https://cdn.test/${SQUARE_V2_PAINTING_ABOVE}`].sort(),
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
