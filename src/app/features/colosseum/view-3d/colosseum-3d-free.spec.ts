import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());
import { PmdSpriteSheets } from '../../../shared/lib/three/pmd-sprite-sheets';
import { MirrorTextures } from './colosseum-3d-cards';
import { Colosseum3dScene } from './colosseum-3d-scene';

/** What the 3D arena gives back, during a visit and at its end (Sentry PMD-ONLINE-HA). */

const call = (scene: object, method: string, ...args: unknown[]): unknown =>
    (Reflect.get(Colosseum3dScene.prototype, method) as (...a: unknown[]) => unknown).apply(scene, args);

describe('the sheets the 3D view mirrors', () => {
    const source = () => ({ image: {} as unknown, width: 8, height: 8 });

    it('lets a texture go once Phaser has freed its sheet, and keeps the drawn ones', () => {
        const textures = new MirrorTextures();
        const [left, stays] = [source(), source()];
        const freed = vi.fn();
        textures.get(left, 100).addEventListener('dispose', freed);
        const kept = textures.get(stays, 100);

        textures.prune(0);
        expect(textures.size).toBe(2);

        left.image = null; // `TextureSource.destroy`
        textures.prune(0);
        expect(freed).toHaveBeenCalledTimes(1);
        expect(textures.size).toBe(1);
        expect(textures.get(stays, 101)).toBe(kept);
    });
});

describe('the 3D stands\' guests', () => {
    let current: string;
    /** Every registry that was asked for a sheet, with what it was asked for, in order. */
    let asked: Map<PmdSpriteSheets, string[]>;
    let disposed: PmdSpriteSheets[];
    const stand = () =>
        Object.assign(Object.create(Colosseum3dScene.prototype) as object, {
            deps: {}, sheets: new PmdSpriteSheets({ resolveUrl: rel => rel }), guestSheets: null, crowd: [], crowdContacts: null, disposed: false,
            stands: { current: (key: string) => key === current },
        });
    const plan = (key: string, guest: string) => ({ key, bodies: [], sheets: [{ species: 'Pikachu', shiny: false }, { species: 'Pikachu', shiny: true }, { species: guest, shiny: false }] });

    beforeEach(() => {
        current = '';
        asked = new Map();
        disposed = [];
        vi.spyOn(PmdSpriteSheets.prototype, 'load').mockImplementation(function (this: PmdSpriteSheets, id: string) {
            asked.set(this, [...(asked.get(this) ?? []), id]);
            return Promise.reject(new Error('no sheets in a spec'));
        });
        vi.spyOn(PmdSpriteSheets.prototype, 'dispose').mockImplementation(function (this: PmdSpriteSheets) {
            disposed.push(this);
        });
    });
    afterEach(() => vi.restoreAllMocks());

    it('go with the bout they came for, and the common crowd stays', async () => {
        const scene = stand();
        current = 'one';
        await call(scene, 'buildCrowd', plan('one', 'Mew'));
        expect([...asked.values()]).toEqual([['0025'], ['0025', '0151']]);
        expect(disposed).toEqual([]);

        const [, firstGuests] = [...asked.keys()];
        current = 'two';
        await call(scene, 'buildCrowd', plan('two', 'Jirachi'));
        expect([...asked.values()][2]).toEqual(['0025', '0385']);
        expect(disposed).toHaveLength(1);
        expect(disposed[0]).toBe(firstGuests);
    });

    it('of a bout that was over before they loaded are freed at once', async () => {
        const scene = stand();
        current = 'two';
        await call(scene, 'buildCrowd', plan('one', 'Mew'));
        expect(disposed).toHaveLength(1);
        expect(disposed[0]).toBe([...asked.keys()][1]);
    });
});

it('leaving frees the sun\'s shadow map and the overlay, and gives the WebGL context back', () => {
    const order: string[] = [];
    const overlayCanvas = document.createElement('canvas');
    const part = () => ({ mesh: { material: { uniforms: {} } }, dispose: vi.fn() });
    const scene = Object.assign(Object.create(Colosseum3dScene.prototype) as object, {
        disposed: false, canvas: document.createElement('canvas'), overlayCanvas, cards: new Map(), crowd: [], crowdContacts: null, guestSheets: null,
        rings: part(), glows: part(), shadows: part(), lines: part(), placementMesh: null, flames: [], glowTexture: part(), arena: null,
        textures: part(), sheets: part(), tinted: new Map(),
        scene: new THREE.Scene(), sun: { dispose: () => order.push('sun') },
        renderer: { setAnimationLoop: () => undefined, dispose: () => order.push('renderer'), forceContextLoss: () => order.push('context') },
    });
    call(scene, 'dispose');
    call(scene, 'dispose');
    expect(order).toEqual(['sun', 'renderer', 'context']);
    expect([overlayCanvas.width, overlayCanvas.height]).toEqual([0, 0]);
});
