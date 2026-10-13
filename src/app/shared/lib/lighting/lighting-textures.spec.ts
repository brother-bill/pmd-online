import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import {
    acquireDuskTexture, acquireGlowTexture, acquireWindowTexture, LightingTextureCache, lightingCache, TEXTURE_FILTER,
} from './lighting-textures';
import type { DerivedResource } from './lighting.types';
import { canvasFixture, managerFixture, textureFixture } from './lighting-test-fixtures';

const resource = (bytes: number): DerivedResource => ({ bytes, destroy: vi.fn() });
describe('derived texture budget', () => {
    it('deduplicates concurrent bakes, pins both users, evicts unused entries on acquisition', async () => {
        const cache = new LightingTextureCache(16), value = resource(16), bake = vi.fn(() => value);
        const one = cache.acquire('a', 16, bake), two = cache.acquire('a', 16, bake);
        expect(await one.ready).toBe(value); expect(await two.ready).toBe(value); expect(bake).toHaveBeenCalledTimes(1);
        one.release(); one.release();
        expect(await cache.acquire('b', 8, () => resource(8)).ready).toBeNull();
        expect(value.destroy).not.toHaveBeenCalled();
        two.release();
        expect(await cache.acquire('b', 8, () => resource(8)).ready).not.toBeNull();
        expect(value.destroy).toHaveBeenCalledTimes(1); expect(cache.bytes).toBe(8);
        cache.destroy(); cache.destroy();
    });
    it('keeps refcounts and budgets separate across texture managers', async () => {
        const a = {}, b = {}, budget = BALANCE.lighting.derivedBudgetBytes;
        const first = lightingCache(a).acquire('same', budget, () => resource(budget));
        const second = lightingCache(b).acquire('same', budget, () => resource(budget));
        const one = await first.ready, two = await second.ready;
        first.release(); lightingCache(a).destroy();
        expect(one?.destroy).toHaveBeenCalledTimes(1); expect(two?.destroy).not.toHaveBeenCalled();
        expect(lightingCache(b).bytes).toBe(budget);
        second.release(); lightingCache(b).destroy();
    });
    it('cancels before baking and destroys a stale async result without dropping its pending reservation', async () => {
        const cache = new LightingTextureCache(8), skipped = vi.fn(() => resource(8));
        const cancelled = cache.acquire('cancel', 8, skipped);
        cancelled.release(); await cancelled.ready; expect(skipped).not.toHaveBeenCalled(); expect(cache.bytes).toBe(0);
        let finish!: (value: DerivedResource) => void;
        const pending = cache.acquire('late', 8, () => new Promise<DerivedResource>(resolve => { finish = resolve; }));
        await Promise.resolve(); pending.release();
        expect(cache.bytes).toBe(8);
        expect(await cache.acquire('other', 8, () => resource(8)).ready).toBeNull();
        const value = resource(8); finish(value);
        expect(await pending.ready).toBeNull(); expect(value.destroy).toHaveBeenCalledTimes(1); expect(cache.bytes).toBe(0);
    });
    it('handles failure, over-budget allocation and destruction while baking', async () => {
        const cache = new LightingTextureCache(8);
        expect(await cache.acquire('fail', 8, () => { throw new Error('CORS'); }).ready).toBeNull();
        expect(cache.bytes).toBe(0);
        const oversized = resource(9);
        expect(await cache.acquire('bad estimate', 8, () => oversized).ready).toBeNull();
        expect(oversized.destroy).toHaveBeenCalledOnce();
        let finish!: (value: DerivedResource) => void;
        const pending = cache.acquire('late', 8, () => new Promise<DerivedResource>(resolve => { finish = resolve; }));
        await Promise.resolve(); cache.destroy();
        const late = resource(8); finish(late); expect(await pending.ready).toBeNull(); expect(late.destroy).toHaveBeenCalledOnce();
    });
});
describe('texture filter', () => {
    // The module imports Phaser for types only, so its filter numbers are
    // spelled out — and were once spelled backwards (`setFilter(0)` as
    // NEAREST). Read them from Phaser's own source, not from a mock.
    it('spells LINEAR and NEAREST the way Phaser numbers them', () => {
        const appRoot = ['.', 'apps/pmd-online'].map(path => join(process.cwd(), path))
            .find(root => existsSync(join(root, 'src/app/shared/lib/lighting')))!;
        const phaser = createRequire(join(appRoot, 'package.json')).resolve('phaser/package.json');
        const source = readFileSync(join(phaser, '..', 'src/textures/const.js'), 'utf8');
        expect(Number(/\bLINEAR:\s*(\d+)/.exec(source)?.[1])).toBe(TEXTURE_FILTER.linear);
        expect(Number(/\bNEAREST:\s*(\d+)/.exec(source)?.[1])).toBe(TEXTURE_FILTER.nearest);
    });
});
describe('lighting canvas baking', () => {
    it('bakes one copy per source, preserves atlas trim/pivot/rotation and explicit BASE', async () => {
        const manager = managerFixture(), canvas = canvasFixture(), source = textureFixture();
        const frame = source.add('walk', 0, 1, 2, 3, 4)!;
        frame.customPivot = true; frame.pivotX = 0.3; frame.pivotY = 0.8; frame.rotated = true;
        frame.customData = { semantic: 'walk' }; frame.x = 2;
        source.firstFrame = 'walk';
        const lease = acquireDuskTexture(manager, source, canvas.make), other = acquireDuskTexture(manager, source, canvas.make);
        const baked = await lease.ready;
        expect(await other.ready).toBe(baked); expect(canvas.read).toHaveBeenCalledTimes(1);
        expect(baked?.bytes).toBe(8 * 8 * 8);
        expect(baked?.texture.firstFrame).toBe('__BASE');
        expect(baked?.texture.get('walk')).toMatchObject({ cutX: 1, cutY: 2, cutWidth: 3, cutHeight: 4,
            x: 2, customPivot: true, pivotX: 0.3, pivotY: 0.8, rotated: true, customData: { semantic: 'walk' } });
        expect(baked?.texture.get('walk').source).toBe(baked?.texture.source[0]);
        // The twin is drawn over pixel art frame for frame: NEAREST, or its
        // soft edge is added over the day draw as a pale fringe.
        expect(baked?.texture.setFilter).toHaveBeenCalledWith(TEXTURE_FILTER.nearest);
        lease.release(); other.release(); lightingCache(manager).destroy();
        expect(canvas.canvases[0].width).toBe(0);
    });
    it('crops window textures and shares radial textures for bloom and pools', async () => {
        const manager = managerFixture(), canvas = canvasFixture(), source = textureFixture();
        const window = acquireWindowTexture(manager, source, [{ x: 3, y: 3, opening: { x: 2, y: 2, width: 3, height: 4 } }], 0, canvas.make);
        const baked = await window.ready;
        expect(baked).toMatchObject({ x: 2, y: 2, bytes: 3 * 4 * 8 });
        expect(canvas.canvases[0].width).toBe(0); // temporary readback released
        expect(baked?.texture.setFilter).toHaveBeenCalledWith(TEXTURE_FILTER.nearest);
        const bloom = acquireGlowTexture(manager, canvas.make), pool = acquireGlowTexture(manager, canvas.make);
        expect(await bloom.ready).toBe(await pool.ready);
        expect((await bloom.ready)?.texture.setFilter).toHaveBeenCalledWith(TEXTURE_FILTER.linear);
        expect(canvas.read).toHaveBeenCalledTimes(1); // radial bake needs no readback
        window.release(); bloom.release(); pool.release(); lightingCache(manager).destroy();
    });
    it('frees temporary canvases and falls back on readback failure', async () => {
        const manager = managerFixture(), canvas = canvasFixture();
        const lease = acquireDuskTexture(manager, textureFixture(), (w, h) => {
            const result = canvas.make(w, h);
            result.getContext = () => { throw new Error('tainted canvas'); };
            return result;
        });
        expect(await lease.ready).toBeNull(); expect(canvas.canvases[0].width).toBe(0);
        expect(manager.create).not.toHaveBeenCalled(); expect(lightingCache(manager).bytes).toBe(0);
    });
});
