import { afterEach, describe, expect, it, vi } from 'vitest';
import { canvasFixture, LightingSpriteFixture, sceneFixture } from './lighting-test-fixtures';
import { lightingAtMinute } from './lighting-clock';
import { composeLightingTint, lightingCrossfadeMode, registerOutdoorPokemon, TownLighting } from './town-lighting';
import { lightingCache } from './lighting-textures';
import { BALANCE } from '../../config/balance.config';
import { newYorkTime } from '../../../../testing/civil-time';

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock({
    Scenes: { Events: { POST_UPDATE: 'postupdate', SLEEP: 'sleep', PAUSE: 'pause', WAKE: 'wake', RESUME: 'resume', SHUTDOWN: 'shutdown', DESTROY: 'destroy' } },
    Core: { Events: { FOCUS: 'focus', VISIBLE: 'visible', DESTROY: 'destroy' } },
    GameObjects: { Events: { DESTROY: 'destroy' } },
    BlendModes: { NORMAL: 0, ADD: 1 },
}));
afterEach(() => vi.restoreAllMocks());
async function settled(): Promise<void> { for (let i = 0; i < 8; i++) await Promise.resolve(); }
function fakeCanvas(): ReturnType<typeof canvasFixture> {
    const canvas = canvasFixture();
    const original = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag, options) => tag === 'canvas'
        ? canvas.make(8, 8) : original(tag, options));
    return canvas;
}
describe('scene-owned outdoor lighting', () => {
    it('crossfades RGB while preserving source and destination alpha, including translucent art', () => {
        const { scene } = sceneFixture();
        const mode = lightingCrossfadeMode(scene);
        expect(lightingCrossfadeMode(scene)).toBe(mode);
        const factors = scene.game.renderer.blendModes[mode!].func as number[];
        expect(factors).toEqual([1, 1, 0, 1]);
        for (const alpha of [0, 0.4, 1]) for (const mix of [0, 0.5, 1]) {
            const day = 0.8, dusk = 0.3, background = 0.2, backgroundAlpha = 0.5;
            const dayRgb = day * (1 - mix) * alpha + background * (1 - alpha);
            const duskRgb = dusk * mix * alpha;
            expect(duskRgb * factors[0] + dayRgb * factors[1])
                .toBeCloseTo((day * (1 - mix) + dusk * mix) * alpha + background * (1 - alpha));
            const dayAlpha = alpha + backgroundAlpha * (1 - alpha);
            expect(alpha * mix * factors[2] + dayAlpha * factors[3]).toBe(dayAlpha);
        }
    });
    it('composes semantic corner tints without compounding, preserves alpha/variant and restores on teardown', () => {
        const { scene } = sceneFixture(), sprite = new LightingSpriteFixture();
        sprite.setTint(0x999999, 0xabcdef, 0x123456, 0xffccaa).setTintMode(1).setAlpha(0.85);
        const texture = sprite.texture;
        const controller = new TownLighting(scene);
        const registration = registerOutdoorPokemon(scene, sprite.asSprite());
        controller.update(lightingAtMinute(1260));
        const first = sprite.tintTopLeft;
        for (let i = 0; i < 50; i++) controller.update(lightingAtMinute(1260));
        expect(sprite.tintTopLeft).toBe(first); expect(first).not.toBe(0x999999);
        expect(sprite.alpha).toBe(0.85); expect(sprite.texture).toBe(texture); expect(sprite.parentContainer).toBeNull();
        registration.setBaseTint(0x88bbcc);
        controller.update(lightingAtMinute(600)); expect(sprite.tintTopLeft).toBe(0x88bbcc);
        controller.update(lightingAtMinute(1260));
        controller.destroy(); controller.destroy(); registration.destroy();
        expect(sprite.tintTopLeft).toBe(0x88bbcc); expect(sprite.tintMode).toBe(1); expect(sprite.alpha).toBe(0.85);
        expect(sprite.destroy).not.toHaveBeenCalled();
        expect(composeLightingTint(0x123456, 0xffffff)).toBe(0x123456);
    });
    it('is inert in indoor scenes, after teardown and for repeated registration teardown', () => {
        const { scene } = sceneFixture(), sprite = new LightingSpriteFixture();
        registerOutdoorPokemon(scene, sprite.asSprite()).setBaseTint(0x000000);
        expect(sprite.tintTopLeft).toBe(0xffffff);
        const controller = new TownLighting(scene);
        const registration = controller.register({ kind: 'actor', sprite: sprite.asSprite() });
        registration.destroy(); registration.destroy(); controller.destroy();
        registerOutdoorPokemon(scene, sprite.asSprite()).destroy();
        expect(sprite.destroy).not.toHaveBeenCalled();
    });
    it('synchronises animation, transform, alpha and y-sort without readback during frame updates', async () => {
        const canvas = fakeCanvas(), { scene, draws } = sceneFixture(), sprite = new LightingSpriteFixture();
        sprite.texture.add('wave', 0, 0, 0, 4, 4);
        const controller = new TownLighting(scene);
        controller.register({ kind: 'surface', sprite: sprite.asSprite() });
        await settled(); expect(draws).toHaveLength(1); expect(canvas.read).toHaveBeenCalledTimes(1);
        sprite.setFrame('wave').setPosition(44, 55).setScale(2, 3).setOrigin(0.2, 0.8).setFlip(true, false).setRotation(0.5).setDepth(90);
        controller.update(lightingAtMinute(1260));
        expect(draws[0]).toMatchObject({ frame: { name: 'wave' }, x: 44, y: 55, scaleX: 2, scaleY: 3,
            originX: 0.2, originY: 0.8, rotation: 0.5, flipX: true, depth: 90, alpha: 1 });
        for (let i = 0; i < 100; i++) controller.update(lightingAtMinute(1000 + i));
        expect(canvas.read).toHaveBeenCalledTimes(1); expect(scene.textures.create).toHaveBeenCalledTimes(1);
        expect(sprite.parentContainer).toBeNull(); expect(sprite.alpha).toBe(1);
        sprite.setAlpha(0.4);
        controller.update({ ...lightingAtMinute(600), duskMix: 0.5 });
        expect(sprite.alpha).toBe(0.4); expect(draws[0].alpha).toBe(0.2);
        controller.destroy(); expect(sprite.alpha).toBe(0.4);
        expect(draws[0].destroy).toHaveBeenCalledTimes(1); lightingCache(scene.textures).destroy();
    });
    it('resamples injected time after sleep/focus and handles clock jumps, with daytime override', () => {
        const { scene, events, gameEvents } = sceneFixture(), sprite = new LightingSpriteFixture();
        let date = newYorkTime(2026, 1, 1, 21);
        const controller = new TownLighting(scene, {}, () => date);
        controller.register({ kind: 'actor', sprite: sprite.asSprite() });
        expect(sprite.tintTopLeft).not.toBe(0xffffff);
        events.emit('sleep'); expect(sprite.tintTopLeft).toBe(0xffffff);
        date = newYorkTime(2026, 1, 2, 10); events.emit('wake'); expect(sprite.tintTopLeft).toBe(0xffffff);
        date = newYorkTime(2026, 1, 2, 21); gameEvents.emit('focus'); expect(sprite.tintTopLeft).not.toBe(0xffffff);
        date = newYorkTime(2026, 1, 2, 10); events.emit('postupdate'); expect(sprite.tintTopLeft).toBe(0xffffff);
        events.emit('shutdown'); gameEvents.emit('focus'); expect(sprite.tintTopLeft).toBe(0xffffff);
        expect(events.eventNames()).toEqual([]); expect(gameEvents.listenerCount('focus')).toBe(0);
        const day = new TownLighting(scene, { alwaysDaytime: true });
        day.register({ kind: 'actor', sprite: sprite.asSprite() }); day.update(lightingAtMinute(1260));
        expect(sprite.tintTopLeft).toBe(0xffffff); day.destroy(); controller.destroy();
    });
    it('uses the same emission threshold for windows and Ampharos and keeps authored depth bands', async () => {
        fakeCanvas();
        const { scene, draws } = sceneFixture(), surface = new LightingSpriteFixture(), ampharos = new LightingSpriteFixture();
        const controller = new TownLighting(scene, { reducedMotion: true, pools: [{ x: 4, y: 5, depth: 2 }] });
        controller.register({ kind: 'surface', sprite: surface.asSprite(), emissionDepth: 6,
            windows: [{ x: 2, y: 2, opening: { x: 1, y: 1, width: 3, height: 3 } }] });
        registerOutdoorPokemon(scene, ampharos.asSprite(), { emissive: true, lightDepth: 5 });
        await settled();
        controller.update({ ...lightingAtMinute(600), duskMix: 0.35 });
        for (const draw of draws.filter(draw => draw.depth !== surface.depth)) expect(draw.alpha).toBe(0);
        controller.update({ ...lightingAtMinute(1260), lightModulation: 0.5 });
        expect(draws.find(draw => draw.depth === 2)?.alpha).toBe(1);
        expect(draws.find(draw => draw.depth === 5)?.alpha).toBe(1);
        expect(draws.find(draw => draw.depth === 6)?.alpha).toBe(1);
        controller.destroy(); lightingCache(scene.textures).destroy();
    });
    it('projects only authored building footprints and actor shadows, leaving existing shadows alone', () => {
        const { scene, polygons } = sceneFixture(), sprite = new LightingSpriteFixture();
        const controller = new TownLighting(scene, { buildingShadows: [{ depth: 3, height: 1,
            points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }] }] }, () => newYorkTime(2026, 1, 1, 10));
        controller.register({ kind: 'actor', sprite: sprite.asSprite(), projectedShadow: true });
        expect(polygons).not.toHaveBeenCalled();
        controller.update(lightingAtMinute(960));
        expect(polygons).toHaveBeenCalledWith([{ x: 32, y: 12 }, { x: 42, y: 12 }, { x: 42, y: 22 }], true);
        expect(scene.children.moveBelow).toHaveBeenCalled(); expect(sprite.destroy).not.toHaveBeenCalled(); controller.destroy();
    });
    it('never resurrects a departed scene; cancels bakes and survives repeated teardown', async () => {
        const canvas = fakeCanvas(), { scene, draws } = sceneFixture();
        const controller = new TownLighting(scene, { pools: [{ x: 0, y: 0, depth: 2 }] });
        controller.register({ kind: 'surface', sprite: new LightingSpriteFixture().asSprite() });
        controller.destroy(); controller.destroy(); await settled();
        expect(draws).toHaveLength(0); expect(canvas.read).not.toHaveBeenCalled(); expect(lightingCache(scene.textures).bytes).toBe(0);
    });
    it('does not allocate a dusk copy for a renderer without separate blending or always-daytime mode', async () => {
        const canvas = fakeCanvas(), { scene } = sceneFixture(), sprite = new LightingSpriteFixture();
        const day = new TownLighting(scene, { alwaysDaytime: true });
        day.register({ kind: 'surface', sprite: sprite.asSprite() }); await settled();
        expect(canvas.read).not.toHaveBeenCalled(); day.destroy();
        Object.assign(scene.game, { renderer: {} });
        const fallback = new TownLighting(scene);
        fallback.register({ kind: 'surface', sprite: sprite.asSprite() }); await settled();
        fallback.update(lightingAtMinute(1260));
        expect(canvas.read).not.toHaveBeenCalled(); expect(sprite.alpha).toBe(1);
        expect(sprite.tintTopLeft).not.toBe(0xffffff); fallback.destroy();
    });
    it('retains tint-only lighting when canvas access fails' , async () => {
        vi.spyOn(document, 'createElement').mockImplementation(() => { throw new Error('allocation'); });
        const { scene, draws } = sceneFixture(), sprite = new LightingSpriteFixture();
        const controller = new TownLighting(scene); controller.register({ kind: 'surface', sprite: sprite.asSprite() });
        await settled(); controller.update(lightingAtMinute(1260));
        expect(draws).toHaveLength(0); expect(sprite.tintTopLeft).not.toBe(0xffffff); expect(sprite.alpha).toBe(1);
        controller.destroy(); expect(sprite.tintTopLeft).toBe(0xffffff);
    });
    it('lazily prepares surfaces once, uses the latest toggle and retains bounded leases until removal', async () => {
        const canvas = fakeCanvas(), { scene, draws } = sceneFixture(), sprite = new LightingSpriteFixture();
        const profile = { alwaysDaytime: true, reducedMotion: false };
        const controller = new TownLighting(scene, profile);
        const cache = lightingCache(scene.textures);
        const acquire = vi.spyOn(cache, 'acquire');
        const registration = controller.register({ kind: 'surface', sprite: sprite.asSprite(), emissionDepth: 6,
            windows: [{ x: 2, y: 2, opening: { x: 1, y: 1, width: 3, height: 3 } }] });
        await settled();
        expect(acquire).not.toHaveBeenCalled(); expect(draws).toHaveLength(0);
        profile.alwaysDaytime = false;
        controller.update(lightingAtMinute(1260));
        // Toggle back while both bakes are pending: completion must stay neutral.
        profile.alwaysDaytime = true;
        controller.update(lightingAtMinute(1260));
        await settled();
        expect(draws).toHaveLength(2); expect(draws.every(draw => draw.alpha === 0)).toBe(true);
        expect(sprite.tintTopLeft).toBe(0xffffff);
        const bytes = cache.bytes;
        expect(bytes).toBeGreaterThan(0); expect(bytes).toBeLessThanOrEqual(cache.budget);
        for (let i = 0; i < 5; i++) {
            profile.alwaysDaytime = false;
            profile.reducedMotion = true;
            controller.update({ ...lightingAtMinute(1260), lightModulation: 0.5 });
            expect(draws.map(draw => draw.alpha)).toEqual([1, 1]);
            profile.reducedMotion = false;
            controller.update({ ...lightingAtMinute(1260), lightModulation: 0.5 });
            expect(draws.find(draw => draw.depth === 6)?.alpha).toBe(0.5);
            profile.alwaysDaytime = true;
            controller.update(lightingAtMinute(1260));
            expect(draws.every(draw => draw.alpha === 0)).toBe(true);
        }
        expect(acquire).toHaveBeenCalledTimes(2); expect(canvas.read).toHaveBeenCalledTimes(2);
        expect(cache.bytes).toBe(bytes);
        // A full-budget reservation cannot evict live targets, but can after removal.
        const blocked = cache.acquire({}, cache.budget, () => { throw new Error('must not bake'); });
        expect(await blocked.ready).toBeNull(); blocked.release();
        registration.destroy();
        const reclaimed = cache.acquire({}, cache.budget, () => ({ bytes: cache.budget, destroy: vi.fn() }));
        expect(await reclaimed.ready).not.toBeNull();
        expect(scene.textures.remove).toHaveBeenCalledTimes(2);
        expect(draws.every(draw => draw.destroy.mock.calls.length === 1)).toBe(true);
        reclaimed.release(); controller.destroy(); cache.destroy();
        expect(cache.bytes).toBe(0);
    });

    it.each(['shutdown', 'sleep'] as const)('guards lazy surface completion across %s and scene reuse', async event => {
        fakeCanvas();
        const { scene, events, draws } = sceneFixture(), sprite = new LightingSpriteFixture();
        const profile = { alwaysDaytime: true };
        const controller = new TownLighting(scene, profile, () => newYorkTime(2026, 9, 3, 21));
        const target = { kind: 'surface' as const, sprite: sprite.asSprite(), emissionDepth: 6,
            windows: [{ x: 2, y: 2, opening: { x: 1, y: 1, width: 3, height: 3 } }] };
        controller.register(target);
        profile.alwaysDaytime = false;
        events.emit('postupdate');
        events.emit(event);
        if (event === 'shutdown') {
            // Reuse the same scene and texture manager before the old promises settle.
            const next = new TownLighting(scene, profile, () => newYorkTime(2026, 9, 3, 21));
            next.register(target);
            await settled();
            expect(draws).toHaveLength(2);
            expect(draws.every(draw => draw.alpha > 0)).toBe(true);
            controller.destroy();
            expect(draws.every(draw => draw.destroy.mock.calls.length === 0)).toBe(true);
            next.destroy();
        } else {
            await settled();
            expect(draws).toHaveLength(2);
            expect(draws.every(draw => draw.alpha === 0)).toBe(true);
            expect(sprite.tintTopLeft).toBe(0xffffff);
            events.emit('wake');
            expect(draws.every(draw => draw.alpha > 0)).toBe(true);
            controller.destroy();
        }
        expect(draws.every(draw => draw.destroy.mock.calls.length === 1)).toBe(true);
        // Every lease is released, even when the old visit lost an async race.
        const cache = lightingCache(scene.textures);
        const all = cache.acquire({}, BALANCE.lighting.derivedBudgetBytes,
            () => ({ bytes: cache.budget, destroy: vi.fn() }));
        expect(await all.ready).not.toBeNull(); all.release(); cache.destroy();
    });

});
