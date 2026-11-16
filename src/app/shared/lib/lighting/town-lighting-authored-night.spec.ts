import { afterEach, describe, expect, it, vi } from 'vitest';
import { newYorkTime } from '../../../../testing/civil-time';
import { sheetFrameName } from '../../../features/dungeon/lib/sheets/sheet-manifest';
import { houseNightFrame } from '../../../features/home/lib/house-visual';
import type { ResolvedHouseVisual } from '../../../features/home/lib/house-visual';
import { lightingAtMinute, mixTint } from './lighting-clock';
import { canvasFixture, LightingSpriteFixture, sceneFixture } from './lighting-test-fixtures';
import { lightingCache } from './lighting-textures';
import type { AuthoredNight, LightingTarget } from './lighting.types';
import { authoredNightBlend, composeLightingTint, TownLighting } from './town-lighting';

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

/** The accepted grid (`House_Normal_V2`), with day and night prefixes that differ. */
const DAY = 'House_Normal_V2.None', NIGHT = 'House_Normal_V2.Night';
const NIGHT_TEXTURE = `sheet:objects:${NIGHT}`;
const VISUAL: ResolvedHouseVisual = {
    day: DAY, night: NIGHT, doorRows: ['closed', 'ajar', 'open'], flickerColumns: 4, frame: { w: 112, h: 112 },
};
const ADD = 1;

function cells(texture: { add(name: string, i: number, x: number, y: number, w: number, h: number): unknown }, key: string): void {
    for (let row = 0; row < 3; row++) for (let col = 0; col < 4; col++) {
        texture.add(sheetFrameName(key, row, col), 0, col * 112, row * 112, 112, 112);
    }
}
/** A scene holding the loaded night sheet, and the day house standing on its closed, first-phase cell. */
function houseRig(options: { night?: boolean; crossfade?: boolean } = {}) {
    const rig = sceneFixture();
    if (options.crossfade === false) Object.assign(rig.scene.game, { renderer: {} });
    if (options.night !== false) {
        cells(rig.scene.textures.create(NIGHT_TEXTURE, [{ width: 448, height: 336 } as HTMLCanvasElement])!, NIGHT);
    }
    const sprite = new LightingSpriteFixture();
    cells(sprite.texture, DAY);
    sprite.setFrame(sheetFrameName(DAY, 0, 0));
    const authoredNight: AuthoredNight = { texture: NIGHT_TEXTURE, frameFor: name => houseNightFrame(VISUAL, name) };
    const target: LightingTarget = {
        sprite: sprite.asSprite(), kind: 'surface', authoredNight,
        // Everything the generated path would allocate for a house, so its absence is observable.
        windows: [{ x: 2, y: 2, opening: { x: 1, y: 1, width: 3, height: 3 } }], emissionDepth: 6,
        emissive: true, lightDepth: 5,
    };
    return { ...rig, sprite, target, authoredNight };
}
const NIGHT_MINUTE = 1260;
const nightTint = lightingAtMinute(NIGHT_MINUTE).tint;

describe('authored night lighting', () => {
    it('maps the day frame to its night twin by row and column, never by copying the name', async () => {
        const canvas = fakeCanvas();
        const { scene, draws, sprite, target } = houseRig();
        const acquire = vi.spyOn(lightingCache(scene.textures), 'acquire');
        const controller = new TownLighting(scene);
        controller.register(target);
        await settled();
        controller.update(lightingAtMinute(NIGHT_MINUTE));
        // One paired draw, on the night sheet; no dusk bake, window mask, bloom or readback.
        expect(draws).toHaveLength(1);
        const night = draws[0];
        expect(night.texture.key).toBe(NIGHT_TEXTURE);
        expect(night.frame.name).toBe('House_Normal_V2.Night_000_000.png');
        expect(acquire).not.toHaveBeenCalled();
        expect(canvas.read).not.toHaveBeenCalled();
        // The crossfade mode is appended after the renderer's own modes, never ADD.
        expect(night.blendMode).toBe(scene.game.renderer.blendModes.length - 1);
        for (const [row, col] of [[1, 2], [2, 3], [0, 3]]) {
            sprite.setFrame(sheetFrameName(DAY, row, col));
            controller.update(lightingAtMinute(NIGHT_MINUTE));
            expect(night.frame.name).toBe(sheetFrameName(NIGHT, row, col));
            expect(night.visible).toBe(true);
        }
        // A frame the mapping does not know is not paired: no night draw, the day lit by tint.
        sprite.setFrame('__BASE');
        controller.update(lightingAtMinute(NIGHT_MINUTE));
        expect(night.visible).toBe(false);
        expect(sprite.tintTopLeft).not.toBe(0x000000);
        controller.destroy();
    });

    it('crossfades RGB through duskMix and preserves the day draw’s alpha, translucent edges included', async () => {
        const { scene, draws, sprite, target } = houseRig();
        const controller = new TownLighting(scene);
        controller.register(target);
        await settled();
        const night = draws[0];
        const crossfade = scene.game.renderer.blendModes.length - 1;
        sprite.setAlpha(0.4).setPosition(44, 55).setScale(2, 3).setOrigin(0.5, 1).setDepth(90);
        for (const mix of [0, 0.25, 0.5, 1]) {
            controller.update({ ...lightingAtMinute(600), duskMix: mix });
            expect(sprite.alpha).toBe(0.4);
            expect(night.alpha).toBeCloseTo(0.4 * mix);
            expect(night.blendMode).toBe(crossfade);
            expect(sprite.tintTopLeft).toBe(mixTint(0x000000, 0xffffff, 1 - mix));
        }
        expect(night).toMatchObject({ x: 44, y: 55, scaleX: 2, scaleY: 3, originX: 0.5, originY: 1, depth: 90, visible: true });
        expect(scene.children.moveAbove).toHaveBeenLastCalledWith(night, sprite);
        // Its night palette is the art's own: no grade and no ambient multiply on top of it.
        controller.update(lightingAtMinute(NIGHT_MINUTE));
        expect(night.tintTopLeft).toBe(0xffffff);
        expect(sprite.tintTopLeft).toBe(0x000000);
        sprite.setVisible(false);
        controller.update(lightingAtMinute(NIGHT_MINUTE));
        expect(night.visible).toBe(false);
        controller.destroy();
        expect(sprite.alpha).toBe(0.4);
    });

    it('carries the semantic tint onto both draws without grading it twice', async () => {
        const { scene, draws, sprite, target } = houseRig();
        const controller = new TownLighting(scene);
        const registration = controller.register(target);
        await settled();
        registration.setBaseTint([0x88bbcc, 0xffffff, 0x123456, 0xffccaa]);
        controller.update(lightingAtMinute(NIGHT_MINUTE));
        const night = draws[0];
        expect([night.tintTopLeft, night.tintTopRight, night.tintBottomLeft, night.tintBottomRight])
            .toEqual([0x88bbcc, 0xffffff, 0x123456, 0xffccaa]);
        for (let i = 0; i < 20; i++) controller.update(lightingAtMinute(NIGHT_MINUTE));
        expect(night.tintTopLeft).toBe(0x88bbcc);
        controller.update({ ...lightingAtMinute(NIGHT_MINUTE), duskMix: 0.5 });
        expect(sprite.tintTopLeft).toBe(composeLightingTint(0x88bbcc, mixTint(0x000000, nightTint, 0.5)));
        controller.update(lightingAtMinute(600));
        expect(sprite.tintTopLeft).toBe(0x88bbcc);
        expect(night.alpha).toBe(0);
        controller.destroy();
        expect(sprite.tintTopLeft).toBe(0x88bbcc);
    });

    it('hides the pair on suspend and restores it on resume, sampling the clock afresh', async () => {
        const { scene, draws, sprite, target, events } = houseRig();
        let date = newYorkTime(2026, 1, 1, 21);
        const controller = new TownLighting(scene, {}, () => date);
        controller.register(target);
        await settled();
        events.emit('postupdate');
        const night = draws[0];
        expect(night.visible).toBe(true);
        expect(night.alpha).toBe(1);
        events.emit('sleep');
        expect(night.visible).toBe(false);
        expect(sprite.tintTopLeft).toBe(0xffffff);
        // Updates while asleep change nothing.
        controller.update(lightingAtMinute(NIGHT_MINUTE));
        expect(night.visible).toBe(false);
        events.emit('wake');
        expect(night.visible).toBe(true);
        expect(night.frame.name).toBe('House_Normal_V2.Night_000_000.png');
        date = newYorkTime(2026, 1, 2, 10);
        events.emit('pause'); events.emit('resume');
        expect(night.alpha).toBe(0);
        expect(sprite.tintTopLeft).toBe(0xffffff);
        controller.destroy();
    });

    it('lets a replaced texture go back to plain tint, and destroys only its own draw with its owner', async () => {
        const { scene, draws, sprite, target } = houseRig();
        const controller = new TownLighting(scene);
        controller.register(target);
        await settled();
        controller.update(lightingAtMinute(NIGHT_MINUTE));
        const night = draws[0];
        const dayTexture = sprite.texture;
        sprite.texture = { ...dayTexture } as typeof dayTexture;
        controller.update(lightingAtMinute(NIGHT_MINUTE));
        expect(night.visible).toBe(false);
        expect(sprite.tintTopLeft).not.toBe(0x000000);
        sprite.texture = dayTexture;
        controller.update(lightingAtMinute(NIGHT_MINUTE));
        expect(night.visible).toBe(true);
        sprite.destroy();
        expect(night.destroy).toHaveBeenCalledTimes(1);
        // The sheet is the loader's: the renderer frees its draw, never the texture.
        expect(scene.textures.remove).not.toHaveBeenCalled();
        expect(scene.textures.exists(NIGHT_TEXTURE)).toBe(true);
        controller.update(lightingAtMinute(NIGHT_MINUTE));
        controller.destroy();
        expect(night.destroy).toHaveBeenCalledTimes(1);

        // Controller teardown destroys a live pair too, and a fresh registration of a new
        // sprite after replacement owns a new draw.
        const next = houseRig();
        const again = new TownLighting(next.scene);
        again.register(next.target);
        await settled();
        again.destroy();
        expect(next.draws[0].destroy).toHaveBeenCalledTimes(1);
        expect(next.sprite.tintTopLeft).toBe(0xffffff);
    });

    it('never enters the authored path for a failed night load or an unmapped frame', async () => {
        const canvas = fakeCanvas();
        // The night sheet never loaded: the existing generated dusk bake, exactly as before.
        const missing = houseRig({ night: false });
        const controller = new TownLighting(missing.scene);
        controller.register(missing.target);
        await settled();
        controller.update(lightingAtMinute(NIGHT_MINUTE));
        expect(canvas.read).toHaveBeenCalled();
        expect(missing.draws.every(draw => draw.texture.key !== NIGHT_TEXTURE)).toBe(true);
        expect(missing.draws.some(draw => draw.frame.name === sheetFrameName(DAY, 0, 0))).toBe(true);
        controller.destroy(); lightingCache(missing.scene.textures).destroy();

        // A mapping that answers nothing for the frame on screen is not a pair either.
        const unmapped = houseRig();
        const other = new TownLighting(unmapped.scene);
        other.register({ ...unmapped.target, authoredNight: { texture: NIGHT_TEXTURE, frameFor: () => undefined } });
        await settled();
        expect(unmapped.draws.every(draw => draw.texture.key !== NIGHT_TEXTURE)).toBe(true);
        other.destroy(); lightingCache(unmapped.scene.textures).destroy();

        // Actors never take authored night art, and always-daytime draws none.
        const actor = houseRig();
        const third = new TownLighting(actor.scene);
        third.register({ ...actor.target, kind: 'actor', emissive: false });
        const day = new TownLighting(houseRig().scene, { alwaysDaytime: true });
        await settled();
        expect(actor.draws).toHaveLength(0);
        third.destroy(); day.destroy();
    });

    it('without the crossfade mode, shows the mapped night frame at the night endpoint, never a halo or a blank', async () => {
        const canvas = fakeCanvas();
        const { scene, draws, sprite, target } = houseRig({ crossfade: false });
        const controller = new TownLighting(scene);
        controller.register(target);
        await settled();
        const night = draws[0];
        expect(night.texture.key).toBe(NIGHT_TEXTURE);
        expect(canvas.read).not.toHaveBeenCalled();
        sprite.setAlpha(0.6).setFrame(sheetFrameName(DAY, 1, 3));
        for (const mix of [0, 0.5, 0.99]) {
            controller.update({ ...lightingAtMinute(NIGHT_MINUTE), duskMix: mix });
            expect(night.visible).toBe(false);
            expect(sprite.tintTopLeft).not.toBe(0x000000);
        }
        controller.update(lightingAtMinute(NIGHT_MINUTE));
        expect(night).toMatchObject({ visible: true, alpha: 0.6, blendMode: 0, frame: { name: sheetFrameName(NIGHT, 1, 3) } });
        // The day stays drawn under it: a failed night draw can never leave a hole.
        expect(sprite.tintTopLeft).not.toBe(0x000000);
        expect(sprite.alpha).toBe(0.6);
        expect(draws.some(draw => draw.blendMode === ADD)).toBe(false);
        controller.destroy();
    });

    it('states the transition policy for both renderers', () => {
        expect(authoredNightBlend(0, true)).toEqual({ dayRgb: 1, nightAlpha: 0, crossfade: true });
        expect(authoredNightBlend(0.25, true)).toEqual({ dayRgb: 0.75, nightAlpha: 0.25, crossfade: true });
        expect(authoredNightBlend(1, true)).toEqual({ dayRgb: 0, nightAlpha: 1, crossfade: true });
        expect(authoredNightBlend(0.5, false)).toEqual({ dayRgb: 1, nightAlpha: 0, crossfade: false });
        expect(authoredNightBlend(1, false)).toEqual({ dayRgb: 1, nightAlpha: 1, crossfade: false });
        expect(authoredNightBlend(Number.NaN, true)).toEqual({ dayRgb: 1, nightAlpha: 0, crossfade: true });
        expect(authoredNightBlend(2, false).nightAlpha).toBe(1);
        expect(authoredNightBlend(-1, true).nightAlpha).toBe(0);
    });
});
