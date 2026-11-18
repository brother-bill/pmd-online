import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GRAPHICS } from '../../../shared/config/graphics.config';
import { type ModelRow } from '../../../shared/config/model-registry';
import { AssetService } from '../asset.service';
import { BuildVersionService } from '../build-version/build-version.service';
import { ModelPrefetchService } from './model-prefetch.service';

/**
 * The models' CDN side before three.js (#3531): the tier manifest once a
 * session, and a view's models fetched ahead at its preset's tier.
 */

const CDN = 'https://cdn.test/';
const REGISTRY: Record<string, ModelRow> = {
    house: { path: 'models/house.glb', scale: 1, yOffset: 0, status: 'shipped', tiered: true },
    well: { path: 'models/well.glb', scale: 1, yOffset: 0, status: 'shipped', tiered: true },
    bench: { path: 'models/bench.glb', scale: 1, yOffset: 0, status: 'shipped' },
    sign: { path: 'models/sign.glb', scale: 1, yOffset: 0, status: 'placeholder', tiered: true },
};
const MANIFEST = { version: 1, models: { house: { phone: 100, desktop: 400, high: 900 }, well: { desktop: 300 } } };

let fetch: ReturnType<typeof vi.fn>;

function service(): ModelPrefetchService {
    TestBed.configureTestingModule({ providers: [{ provide: AssetService, useValue: { getAssetUrl: (path: string) => CDN + path } }] });
    return TestBed.inject(ModelPrefetchService);
}

function answering(files: Record<string, unknown>) {
    return vi.fn(async (url: string) => {
        const path = url.slice(CDN.length);
        if (!(path in files)) return { ok: false, status: 404 } as Response;
        const body = files[path];
        return { ok: true, status: 200, json: async () => body, arrayBuffer: async () => body as ArrayBuffer } as Response;
    });
}

beforeEach(() => {
    fetch = answering({ 'models/manifest.json': MANIFEST, 'models/house.desktop.glb': new ArrayBuffer(4), 'models/well.desktop.glb': new ArrayBuffer(3) });
    vi.stubGlobal('fetch', fetch);
});

afterEach(() => {
    vi.unstubAllGlobals();
    TestBed.resetTestingModule();
});

describe('ModelPrefetchService', () => {
    it('asks for nothing, not even the manifest, when no model is a shipped tiered one', async () => {
        const prefetch = service();
        await prefetch.prefetch(['bench', 'sign', 'unknown'], 'desktop', REGISTRY);
        expect(fetch).not.toHaveBeenCalled();
    });

    it('fetches each listed model\'s file at the tier, or the tier below it, and hands each over once', async () => {
        const prefetch = service();
        await prefetch.prefetch(['house', 'well', 'bench'], 'high', REGISTRY);
        // The manifest, then the house at high (listed) and the well at desktop (its top tier); the untiered bench is the view's.
        expect(fetch.mock.calls.map(call => call[0])).toEqual([
            `${CDN}models/manifest.json`, `${CDN}models/house.high.glb`, `${CDN}models/well.desktop.glb`,
        ]);
        await expect(prefetch.take(`${CDN}models/well.desktop.glb`)).resolves.toBeInstanceOf(ArrayBuffer);
        expect(prefetch.take(`${CDN}models/well.desktop.glb`)).toBeNull();
        // The house's high file 404'd: handed over as nothing, so the view fetches for itself.
        await expect(prefetch.take(`${CDN}models/house.high.glb`)).resolves.toBeNull();
    });

    it('reads the manifest once a session, and a missing one stops the prefetch quietly', async () => {
        const prefetch = service();
        await prefetch.prefetch(['house'], 'desktop', REGISTRY);
        await prefetch.prefetch(['house'], 'desktop', REGISTRY);
        expect(fetch.mock.calls.filter(call => String(call[0]).endsWith('manifest.json'))).toHaveLength(1);
        // Asked twice for the same file: fetched once.
        expect(fetch.mock.calls.filter(call => String(call[0]).endsWith('house.desktop.glb'))).toHaveLength(1);

        TestBed.resetTestingModule();
        vi.stubGlobal('fetch', answering({}));
        const none = service();
        await none.prefetch(['house'], 'desktop', REGISTRY);
        await expect(none.manifest()).resolves.toBeNull();
        expect(none.take(`${CDN}models/house.desktop.glb`)).toBeNull();
    });

    it('holds no more than its byte budget at once', async () => {
        const big = { version: 1, models: { house: { desktop: GRAPHICS.prefetchMaxBytes - 10 }, well: { desktop: 300 } } };
        vi.stubGlobal('fetch', answering({ 'models/manifest.json': big, 'models/house.desktop.glb': new ArrayBuffer(1) }));
        const prefetch = service();
        await prefetch.prefetch(['house', 'well'], 'desktop', REGISTRY);
        expect(prefetch.take(`${CDN}models/well.desktop.glb`)).toBeNull();
        // Handing the house over frees its share for the next prefetch.
        expect(prefetch.take(`${CDN}models/house.desktop.glb`)).not.toBeNull();
        await prefetch.prefetch(['well'], 'desktop', REGISTRY);
        expect(prefetch.take(`${CDN}models/well.desktop.glb`)).not.toBeNull();
    });

    it('asks for the manifest under the build\'s stamp, so an upload is never read stale', async () => {
        const prefetch = service();
        vi.spyOn(TestBed.inject(BuildVersionService), 'version').mockReturnValue('2026.11.18+abc1234');
        await prefetch.manifest();
        expect(fetch.mock.calls.map(call => call[0])).toEqual([`${CDN}models/manifest.json?v=2026.11.18%2Babc1234`]);
    });
});
