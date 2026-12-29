import { describe, expect, it } from 'vitest';
import type Phaser from 'phaser';
import { withoutStrayTexture } from './stray-texture';

/** Phaser 4.2.1's `RenderTexture` leaves one unowned GL texture behind each one it makes. */
function game(strays: number) {
    const held: object[] = [{ name: 'a sheet' }];
    const renderer = {
        glTextureWrappers: held,
        deleteTexture: (texture: object) => held.splice(held.indexOf(texture), 1),
    };
    const make = () => {
        for (let i = 0; i < strays; i++) held.push({ name: 'stray' });
        const own = { name: 'own' };
        held.push(own);
        return { texture: { drawingContext: { texture: own } } };
    };
    return { scene: { renderer } as unknown as Phaser.Scene, held, make };
}

describe('withoutStrayTexture', () => {
    it.each([1, 0])('keeps the texture drawn into and everything made before, with %i left behind', strays => {
        const { scene, held, make } = game(strays);
        const made = withoutStrayTexture(scene, make);
        expect(held).toEqual([{ name: 'a sheet' }, { name: 'own' }]);
        expect(held[1]).toBe(made.texture.drawingContext.texture);
    });

    it('takes a dynamic texture made without a game object, and a scene that makes nothing', () => {
        const { scene, held, make } = game(1);
        withoutStrayTexture(scene, () => make().texture);
        expect(held).toEqual([{ name: 'a sheet' }, { name: 'own' }]);
        expect(withoutStrayTexture(scene, () => undefined)).toBeUndefined();
    });

    it('leaves the Canvas renderer, which has no GL textures, alone', () => {
        const made = { texture: { drawingContext: null } };
        expect(withoutStrayTexture({ renderer: {} } as unknown as Phaser.Scene, () => made)).toBe(made);
    });
});
