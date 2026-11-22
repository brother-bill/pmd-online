/**
 * Mount the shipped `WaterRenderer` over a decoded native painting with a
 * stand-in scene, so a sidecar spec reads what the visit budget actually
 * mounts (regions, textures, retained bytes, particles) instead of doing the
 * arithmetic itself. The scene stand-in carries only what the renderer calls.
 */
import type Phaser from 'phaser';
import { vi } from 'vitest';
import type { RgbaImage } from '../app/shared/lib/wardrobe/wardrobe-art';
import type { ZoneAmbienceDependencies, ZoneAmbienceDiagnostics, ZoneAmbienceSpec } from '../app/shared/lib/zone-ambience/zone-ambience-contract';
import { WaterRenderer, ZoneAmbienceBudget } from '../app/core/scenes/district-kit/ambience/water/water-renderer';

export async function mountedWaterDiagnostics(spec: ZoneAmbienceSpec, image: RgbaImage): Promise<{ ready: boolean; diagnostics: ZoneAmbienceDiagnostics }> {
    const sprite = () => {
        const object = {
            once: vi.fn(), destroy: vi.fn(), texture: { key: '' },
            setOrigin: () => object, setDepth: () => object, setName: () => object, setFrame: () => object,
            setTint: () => object, setPosition: () => object, setScale: () => object, setCrop: () => object,
            setVisible: () => object, setAlpha: () => object,
        };
        return object;
    };
    const textures = new Map<string, object>([['painting', {}]]);
    const scene = {
        events: { on: vi.fn(), once: vi.fn(), off: vi.fn() },
        add: { sprite: vi.fn(sprite) },
        textures: {
            exists: (key: string) => textures.has(key), get: (key: string) => textures.get(key),
            remove: (key: string) => textures.delete(key),
            createCanvas: (key: string) => {
                const texture = {
                    getContext: () => ({ createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData: vi.fn() }),
                    add: vi.fn(), refresh: vi.fn(),
                };
                textures.set(key, texture);
                return texture;
            },
        },
    } as unknown as Phaser.Scene;
    const dependencies: ZoneAmbienceDependencies = {
        isVisitValid: () => true, reducedMotion: () => false,
        lightingFrame: () => ({ tint: 0xffffff, duskMix: 0, nightStrength: 0, emissiveStrength: 0, shadow: { x: 0, y: 0 }, lightModulation: 1 }),
    };
    const renderer = new WaterRenderer(scene, spec, dependencies, {
        paintingKey: 'painting', budget: new ZoneAmbienceBudget(),
        pixels: { width: image.width, height: image.height, data: new Uint8ClampedArray(image.data) },
    });
    const ready = await renderer.ready;
    const diagnostics = renderer.diagnostics();
    renderer.destroy();
    return { ready, diagnostics };
}
