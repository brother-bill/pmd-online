import Phaser from 'phaser';
import type { FurnitureDef } from '../../../shared/config/furniture-registry';
import { boxViewKey, composeBoxView, composeFloorTop } from '../../../shared/lib/home-draw/box-views';

/** Compose once the base picture is loaded; each scene's registry owns its cache. */
export function ensureBoxViewTextures(scene: Phaser.Scene, def: FurnitureDef, baseKey: string): void {
    if (def.boxTop === undefined || !scene.textures.exists(baseKey)) return;
    if ([1, 2, 3].every(rot => scene.textures.exists(boxViewKey(def.id, rot)))) return;
    const frame = scene.textures.getFrame(baseKey);
    const canvas = document.createElement('canvas');
    canvas.width = frame.cutWidth;
    canvas.height = frame.cutHeight;
    const context = canvas.getContext('2d')!;
    context.imageSmoothingEnabled = false;
    context.drawImage(frame.source.image as CanvasImageSource, frame.cutX, frame.cutY, frame.cutWidth, frame.cutHeight, 0, 0, canvas.width, canvas.height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    for (const rot of [1, 2, 3]) {
        const key = boxViewKey(def.id, rot);
        if (scene.textures.exists(key)) continue;
        const view = composeBoxView(def, { width: canvas.width, height: canvas.height, data: new Uint8Array(pixels.data) }, rot);
        const target = document.createElement('canvas');
        target.width = view.width;
        target.height = view.height;
        const output = target.getContext('2d')!;
        output.putImageData(new ImageData(new Uint8ClampedArray(view.data), view.width, view.height), 0, 0);
        scene.textures.addCanvas(key, target)?.setFilter(Phaser.Textures.FilterMode.NEAREST);
    }
}

/** Rot-0 top extension is cached beside the original picture, scoped to its texture registry. */
export function ensureFloorTopTexture(scene: Phaser.Scene, def: FurnitureDef, baseKey: string): string {
    const key = `${baseKey}-floor-top`;
    if (scene.textures.exists(key)) return key;
    const frame = scene.textures.getFrame(baseKey);
    const canvas = document.createElement('canvas');
    canvas.width = frame.cutWidth;
    canvas.height = frame.cutHeight;
    const context = canvas.getContext('2d')!;
    context.imageSmoothingEnabled = false;
    context.drawImage(frame.source.image as CanvasImageSource, frame.cutX, frame.cutY, frame.cutWidth, frame.cutHeight, 0, 0, canvas.width, canvas.height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    const view = composeFloorTop(def, { width: canvas.width, height: canvas.height, data: new Uint8Array(pixels.data) });
    canvas.width = view.width;
    canvas.height = view.height;
    context.putImageData(new ImageData(new Uint8ClampedArray(view.data), view.width, view.height), 0, 0);
    // Preserve the original source's sampler (NEAREST in the pixel-art game).
    scene.textures.addCanvas(key, canvas)?.setFilter(frame.source.scaleMode);
    return key;
}
