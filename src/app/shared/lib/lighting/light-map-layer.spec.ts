import { describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import { TestEventEmitter } from '../../../../testing/phaser.mock';
import type { LightSource } from './light-map';
import { LightMapLayer, lightStampTexture } from './light-map-layer';

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

/** What the light map draws, in order, on ground no light may reach (`LightMapLayerOptions.shade`). */

const light = (id: string, extra: Partial<LightSource> = {}): LightSource =>
    ({ id, x: 40, y: 40, radius: 20, colour: 0xffb070, level: 1, strength: 0.5, ...extra });

function draw(lights: LightSource[], { shadeLoaded = true } = {}) {
    const stamps: { key: string; tint?: number }[] = [];
    const rt: Record<string, unknown> = { stamp: (key: string, _frame: unknown, _x: number, _y: number, config: { tint?: number }) => void stamps.push({ key, tint: config.tint }) };
    for (const method of ['setOrigin', 'setDepth', 'setName', 'setBlendMode', 'setVisible', 'clear', 'fill', 'render', 'destroy']) rt[method] = () => rt;
    const scene = {
        events: new TestEventEmitter(),
        add: { renderTexture: () => rt },
        textures: { exists: (key: string) => shadeLoaded || key !== 'sea', createCanvas: () => null },
    };
    const layer = new LightMapLayer(scene as unknown as Phaser.Scene, {
        width: 100, height: 100, depth: 5, shade: { texture: 'sea', x: 0, y: 50 },
    });
    layer.update(0x4b4988, lights);
    return stamps;
}

describe('LightMapLayer: shade', () => {
    it("lies over the lights in the hour's own color, and what floats on the water lights it after that", () => {
        const stamps = draw([light('lantern', { overWater: true, colour: 0xffffff }), light('lamp')]);
        expect(stamps.map(stamp => stamp.key === 'sea')).toEqual([false, true, false]);
        expect(stamps[0].key).toContain('ffb070');
        expect(stamps[1].tint).toBe(0x4b4988);
        expect(stamps[2].key).toContain('ffffff');
    });

    it('is left out when its picture is not there: the map is whole without it', () => {
        expect(draw([light('lamp')], { shadeLoaded: false })).toHaveLength(1);
    });
});

it('bakes a soft light apart from an even one', () => {
    const textures = { exists: () => true } as unknown as Phaser.Textures.TextureManager;
    expect(lightStampTexture(textures, 20, 0xffffff, 1, true)).not.toBe(lightStampTexture(textures, 20, 0xffffff, 1));
});
