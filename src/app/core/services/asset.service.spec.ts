import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { ASSET_BASE_OVERRIDE_KEY, AssetService, resolveAssetBase, type AssetBaseStorage } from './asset.service';

/**
 * The asset-base override (design doc 30 §3.4): `?assets=http://localhost:8788`
 * points the game at `pipeline/bin/serve-staging.sh` so the owner can judge
 * a sheet BEFORE it is uploaded.
 *
 * The load-bearing spec here is the last block. The override persists to
 * localStorage on purpose — a reload, and the scene transitions that follow
 * one, have to keep pointing at the staging server — which means a key can
 * outlive the session that set it, on an origin a real player later visits.
 * If the gate were checked after the storage read (or not at all in a prod
 * build), that stale key would silently point a player's client at a
 * localhost that is not running and the game would load no art at all.
 */

const CDN = 'https://assets.tahatime.com';

function fakeStorage(initial: Record<string, string> = {}): AssetBaseStorage & {
    entries: Record<string, string>;
} {
    const entries = { ...initial };
    return {
        entries,
        getItem: (key: string) => entries[key] ?? null,
        setItem: (key: string, value: string) => {
            entries[key] = value;
        },
        removeItem: (key: string) => {
            delete entries[key];
        },
    };
}

describe('resolveAssetBase', () => {
    it('uses the environment base when nothing overrides it', () => {
        const storage = fakeStorage();
        expect(resolveAssetBase({ search: '', storage, devMode: true, fallback: CDN })).toEqual({
            base: CDN,
            override: null,
        });
    });

    it('applies ?assets= in dev and persists it for the next load', () => {
        const storage = fakeStorage();
        const resolved = resolveAssetBase({
            search: '?assets=http://localhost:8788',
            storage,
            devMode: true,
            fallback: CDN,
        });
        expect(resolved).toEqual({
            base: 'http://localhost:8788',
            override: 'http://localhost:8788',
        });
        expect(storage.entries[ASSET_BASE_OVERRIDE_KEY]).toBe('http://localhost:8788');
    });

    it('reuses the stored override when the URL carries no assets param', () => {
        const storage = fakeStorage({ [ASSET_BASE_OVERRIDE_KEY]: 'http://localhost:8788/' });
        // The trailing slash is normalised away — getAssetUrl joins one back on.
        expect(
            resolveAssetBase({ search: '?debug', storage, devMode: false, fallback: CDN }).base,
        ).toBe('http://localhost:8788');
    });

    it('clears the override on a bare ?assets=', () => {
        const storage = fakeStorage({ [ASSET_BASE_OVERRIDE_KEY]: 'http://localhost:8788' });
        const resolved = resolveAssetBase({
            search: '?assets=',
            storage,
            devMode: true,
            fallback: CDN,
        });
        expect(resolved).toEqual({ base: CDN, override: null });
        expect(storage.entries[ASSET_BASE_OVERRIDE_KEY]).toBeUndefined();
    });

    it('applies in a production build when ?debug is present', () => {
        const storage = fakeStorage();
        expect(
            resolveAssetBase({
                search: '?debug&assets=http://localhost:8788',
                storage,
                devMode: false,
                fallback: CDN,
            }).override,
        ).toBe('http://localhost:8788');
    });

    describe('production build without ?debug', () => {
        it('ignores ?assets= entirely — and does not persist it', () => {
            const storage = fakeStorage();
            const resolved = resolveAssetBase({
                search: '?assets=http://localhost:8788',
                storage,
                devMode: false,
                fallback: CDN,
            });
            expect(resolved).toEqual({ base: CDN, override: null });
            expect(storage.entries[ASSET_BASE_OVERRIDE_KEY]).toBeUndefined();
        });

        it('ignores an override a previous dev session left in localStorage', () => {
            const storage = fakeStorage({ [ASSET_BASE_OVERRIDE_KEY]: 'http://localhost:8788' });
            expect(
                resolveAssetBase({ search: '', storage, devMode: false, fallback: CDN }),
            ).toEqual({ base: CDN, override: null });
            // Left in place, not deleted: the next ?debug session still has it.
            expect(storage.entries[ASSET_BASE_OVERRIDE_KEY]).toBe('http://localhost:8788');
        });
    });

    it('survives storage being unavailable (private mode throws on access)', () => {
        const hostile: AssetBaseStorage = {
            getItem: () => {
                throw new Error('denied');
            },
            setItem: () => {
                throw new Error('denied');
            },
            removeItem: () => {
                throw new Error('denied');
            },
        };
        expect(
            resolveAssetBase({ search: '', storage: hostile, devMode: true, fallback: CDN }).base,
        ).toBe(CDN);
        // Still applies for THIS session, it just cannot be remembered.
        expect(
            resolveAssetBase({
                search: '?assets=http://localhost:8788',
                storage: hostile,
                devMode: true,
                fallback: CDN,
            }).base,
        ).toBe('http://localhost:8788');
    });
});

/**
 * `getAssetUrl`, the one joiner. The base is set through the stored override
 * (a dev-mode run reads it), so each case names its own base.
 */
describe('getAssetUrl', () => {
    function serviceOn(base: string): AssetService {
        localStorage.setItem(ASSET_BASE_OVERRIDE_KEY, base);
        TestBed.resetTestingModule();
        return TestBed.inject(AssetService);
    }

    it('joins a key onto a CDN base, and passes an already-resolved URL through', () => {
        const assets = serviceOn(CDN);
        expect(assets.getAssetUrl('sprites/0004/AnimData.xml')).toBe(`${CDN}/sprites/0004/AnimData.xml`);
        expect(assets.getAssetUrl('/sprites/0004/AnimData.xml')).toBe(`${CDN}/sprites/0004/AnimData.xml`);
        const resolved = assets.getAssetUrl('feature/hub-world/square-v5/base.png');
        expect(assets.getAssetUrl(resolved)).toBe(resolved);
    });

    it('on a same-origin base (dev, community), joins once: a resolved path is not joined again', () => {
        const assets = serviceOn('/assets-local');
        const resolved = assets.getAssetUrl('feature/hub-world/square-v5/base.png');
        expect(resolved).toBe('/assets-local/feature/hub-world/square-v5/base.png');
        expect(assets.getAssetUrl(resolved)).toBe(resolved);
        // A key that merely starts with the same letters is still a key.
        expect(assets.getAssetUrl('assets-localish/x.png')).toBe('/assets-local/assets-localish/x.png');
    });
});
