import { describe, expect, it, vi } from 'vitest';
// Real Phaser cannot be imported under jsdom (see `phaser.mock.ts`).
vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());

import type Phaser from 'phaser';
import { fakePhaserScene, makeSpriteManifest } from '../../../../../testing/phaser-scene.fake';
import type { OffsetData } from '../../../../shared/lib/sprites/accessory-pose';
import { FRAMES_PER_ROW, FRAME_PX, installCanvasTextures } from '../../../../shared/lib/pokemon-sprite/canvas-textures.fixture';
import { spottedAtlasKey } from '../../../../shared/lib/pokemon-sprite/spotted-atlas';
import { PhaserSpriteViewerStage } from './sprite-viewer-stage';
import type { SpriteViewerScene } from './sprite-viewer-stage';

/**
 * A spot seed on the sprite viewer's stage (doc 94 §19), over the fake scene:
 * the real `PokemonSpriteManager` paints it, the body plays the painted
 * sheet, and the last seed's textures go when the seed changes or the viewer
 * closes.
 */

const SPINDA = '0327';
/** Spinda's light fur: every pixel the fake reads back is paintable. */
const FUR = 0xffe79f;

function stage() {
    const fake = fakePhaserScene(makeSpriteManifest(['Idle', 'Walk'], { id: SPINDA, name: 'Spinda', variants: ['0000', '0000/0001'] }));
    const canvas = installCanvasTextures(fake.scene, { fill: FUR });
    const dots: OffsetData = Array.from({ length: 8 }, (_, direction) => ({
        direction,
        frames: Array.from({ length: FRAMES_PER_ROW }, () => ({ black: [{ x: 12, y: 16 }] })),
    }));
    for (const variant of ['0000', '0000/0001']) {
        for (const anim of ['Idle', 'Walk']) fake.seedJson(`${anim}_Offsets_${SPINDA}_${variant}`, dots);
    }
    const graphics = new Proxy({}, { get: (_target, prop) => (prop === 'then' ? undefined : () => graphics) }) as object;
    const scene = Object.assign(Object.create(fake.scene) as object, {
        add: { ...(fake.scene.add as object), graphics: () => graphics },
        cameras: { main: { zoom: 1, setZoom: vi.fn(), centerOn: vi.fn() } },
        tick: () => undefined,
    }) as unknown as SpriteViewerScene;
    const game = { destroy: vi.fn() };
    const made = new PhaserSpriteViewerStage(game as unknown as Phaser.Game, scene, {
        parent: document.createElement('div'),
        resolveUrl: rel => rel,
        onFrame: () => undefined,
    });
    const exists = (key: string) => fake.scene.textures.exists(key);
    const played = () => fake.sprites.filter(s => !s.destroyed).flatMap(s => s.played);
    return { fake, canvas, stage: made, exists, played };
}

const sheet = (anim: string, seed: number, variant = '0000') => spottedAtlasKey(`${anim}_Anim_${SPINDA}_${variant}`, seed);
const paintedKeys = (h: ReturnType<typeof stage>) => [...h.canvas.canvases.keys()].filter(key => h.exists(key));

async function spinda() {
    const h = stage();
    expect((await h.stage.loadSpecies(SPINDA)).ok).toBe(true);
    await h.stage.play('Walk', 'left');
    return h;
}

describe('a spot seed on the stage', () => {
    it('paints the animation playing, in the facing it had, and downloads no sheet twice', async () => {
        const h = await spinda();
        expect(paintedKeys(h)).toEqual([]);
        expect(await h.stage.setSpots(77)).toBe(true);
        expect(paintedKeys(h).sort()).toEqual([sheet('Idle', 77), sheet('Walk', 77)]);
        expect(h.played()).toContain('0327_0000:spots:77_Walk_left');
        expect(h.fake.loads.filter(call => call.key === `Walk_Anim_${SPINDA}_0000`)).toHaveLength(1);
        // Still measured off the sheet as downloaded, not the repacked copy.
        expect(h.stage.sheetSize('Walk')).toEqual({ width: FRAMES_PER_ROW * FRAME_PX, height: 8 * FRAME_PX });
        expect(h.stage.sheetDirections('Walk')).toHaveLength(8);
        expect(h.stage.sheetDirections('Swing')).toBeNull();
    });

    it('frees the last seed when it changes, all of them for the stock spots, and the rest on close', async () => {
        const h = await spinda();
        await h.stage.setSpots(77);
        await h.stage.setSpots(78);
        expect(paintedKeys(h).sort()).toEqual([sheet('Idle', 78), sheet('Walk', 78)]);
        await h.stage.setSpots(null);
        await vi.waitFor(() => expect(paintedKeys(h)).toEqual([]));
        expect(h.played()).toContain('0327_0000_Walk_left');

        await h.stage.setSpots(79);
        expect(paintedKeys(h)).toHaveLength(2);
        h.stage.destroy();
        await vi.waitFor(() => expect(paintedKeys(h)).toEqual([]));
        expect(h.exists(`Walk_Anim_${SPINDA}_0000`)).toBe(false);
    });

    it('keeps the seed in another coat, and draws only the last of several quick picks', async () => {
        const h = await spinda();
        const picks = await Promise.all([1, 2, 3].map(seed => h.stage.setSpots(seed)));
        expect(picks).toEqual([false, false, true]);
        await vi.waitFor(() => expect(paintedKeys(h).sort()).toEqual([sheet('Idle', 3), sheet('Walk', 3)]));
        expect(await h.stage.switchVariant('0000/0001')).toBe(true);
        expect(h.exists(sheet('Walk', 3, '0000/0001'))).toBe(true);
        expect(h.played()).toContain('0327_0000/0001:spots:3_Walk_left');
    });

    it('a coat picked while a seed paints is on the sprite with the seed', async () => {
        const h = await spinda();
        const [, coat] = await Promise.all([h.stage.setSpots(5), h.stage.switchVariant('0000/0001')]);
        expect(coat).toBe(true);
        expect(h.played()).toContain('0327_0000/0001:spots:5_Walk_left');
    });

    it('another species drops the seed that was still painting', async () => {
        const h = await spinda();
        const [spots] = await Promise.all([h.stage.setSpots(5), h.stage.loadSpecies(SPINDA)]);
        expect(spots).toBe(false);
        await vi.waitFor(() => expect(paintedKeys(h)).toEqual([]));
    });

    it('paints the gallery from one frame, one picture a seed, leaving no texture behind', async () => {
        const h = await spinda();
        const stills = h.stage.spotStills([1, 0xdeadbeef]);
        expect(stills.map(s => [s.seed, s.width, s.height])).toEqual([[1, FRAME_PX, FRAME_PX], [0xdeadbeef, FRAME_PX, FRAME_PX]]);
        expect(stills[0].pixels).not.toEqual(stills[1].pixels);
        expect(paintedKeys(h)).toEqual([]);
    });
});
