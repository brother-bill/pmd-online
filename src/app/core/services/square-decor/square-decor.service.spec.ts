import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { SquarePaintingService } from '../square-painting/square-painting.service';
import { SquareDecorService } from './square-decor.service';
import {
    SQUARE_CLOUD_SHADOW,
    SQUARE_V3_DECOR_MANIFEST,
} from '../../../shared/config/square-painting.config';

/**
 * The v3 square's decor manifest, once a session (owner 2026-10-20). Until the
 * operator publishes it every request is a 404, and a 404 has to be nothing
 * at all: no decor, no error, no second request.
 */

function make(): SquareDecorService {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [{
            provide: SquarePaintingService,
            useValue: { url: (path: string) => (path.startsWith('data:') ? path : `https://cdn.test/${path}`) },
        }],
    });
    return TestBed.inject(SquareDecorService);
}

function answer(status: number, body?: unknown): Response {
    return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => {
            if (typeof body === 'string') throw new SyntaxError('not JSON');
            return body;
        },
    } as Response;
}

const MANIFEST = {
    cell: 24,
    sprites: [{ id: 'lamp-post', sheet: 'feature/hub-world/decor/lamp-post.png', frame: [24, 60], frames: 4, fps: 6, layer: 'below', anchor: [0.5, 1] }],
    placements: [{ id: 'lamp-post', x: 600, y: 480 }],
};

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('SquareDecorService.manifest', () => {
    it('asks the CDN for square-v3-decor.json and parses it', async () => {
        const fetch = vi.fn(async () => answer(200, MANIFEST));
        vi.stubGlobal('fetch', fetch);
        const manifest = await make().manifest();
        expect(fetch).toHaveBeenCalledWith(`https://cdn.test/${SQUARE_V3_DECOR_MANIFEST}`);
        expect(manifest?.placements).toEqual([{ id: 'lamp-post', x: 600, y: 480 }]);
        expect(manifest?.sprites[0].glow).toBeDefined();
    });

    it('a 404 is no decor: null, nothing logged, and not asked again this session', async () => {
        const fetch = vi.fn(async () => answer(404));
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        vi.stubGlobal('fetch', fetch);
        const service = make();
        await expect(service.manifest()).resolves.toBeNull();
        await expect(service.manifest()).resolves.toBeNull();
        expect(fetch).toHaveBeenCalledOnce();
        expect(warn).not.toHaveBeenCalled();
        expect(error).not.toHaveBeenCalled();
    });

    it('a request that got no answer is not a 404: the next entry asks again', async () => {
        const fetch = vi.fn()
            .mockRejectedValueOnce(new TypeError('offline'))
            .mockResolvedValueOnce(answer(200, MANIFEST));
        vi.stubGlobal('fetch', fetch);
        const service = make();
        await expect(service.manifest()).resolves.toBeNull();
        await expect(service.manifest()).resolves.not.toBeNull();
        expect(fetch).toHaveBeenCalledTimes(2);
    });

    it('a body that is not JSON is no decor, with one warning', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => answer(200, '<html>')));
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        await expect(make().manifest()).resolves.toBeNull();
        expect(warn).toHaveBeenCalledOnce();
    });

    it('a hand-written mistake is reported, and the rest of the file still mounts', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => answer(200, {
            ...MANIFEST, placements: [...MANIFEST.placements, { id: 'tulip', x: 1, y: 1 }],
        })));
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const manifest = await make().manifest();
        expect(manifest?.placements).toHaveLength(1);
        expect(warn.mock.calls[0][0]).toMatch(/no sprite "tulip"/);
    });
});

describe('SquareDecorService: URLs', () => {
    it('a sheet path is on the CDN; a data: URL (the test fixture) stands as it is', () => {
        const service = make();
        expect(service.url('feature/hub-world/decor/lamp-post.png')).toBe('https://cdn.test/feature/hub-world/decor/lamp-post.png');
        expect(service.url('data:image/png;base64,AAAA')).toBe('data:image/png;base64,AAAA');
    });

    it('the cloud shadow until it is known missing, then never again this session', () => {
        const service = make();
        expect(service.cloudShadowUrl()).toBe(`https://cdn.test/${SQUARE_CLOUD_SHADOW}`);
        service.markCloudMissing();
        expect(service.cloudShadowUrl()).toBeNull();
    });
});
