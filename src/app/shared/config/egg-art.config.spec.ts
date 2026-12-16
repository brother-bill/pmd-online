import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EGG_ART, EGG_HATCH_FRAMES } from './egg-art.config';

/**
 * EG-8's Egg (doc 91 §4, §9): the files staged for the CDN are the sizes the
 * config says, and the hatch dialog's styles, which cannot read the config,
 * carry the same numbers.
 */
const APP = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';
const STAGED = join(APP, 'docs/art/eggs/cdn');

/** A PNG's width and height, from its IHDR chunk. */
function pngSize(key: string): { width: number; height: number } {
    const bytes = readFileSync(join(STAGED, key));
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { width: view.getUint32(16), height: view.getUint32(20) };
}

describe('EGG_ART (EG-8)', () => {
    it('stages a 16 px item icon, the 24 px Eggs tab Egg and a strip of every frame', () => {
        expect(EGG_ART.icon).toMatch(/^item\/[A-Za-z_]+\.None\.png$/);
        expect(pngSize(EGG_ART.icon)).toEqual({ width: 16, height: 16 });
        expect(pngSize(EGG_ART.tab)).toEqual({ width: EGG_ART.tabPx, height: EGG_ART.tabPx });
        expect(pngSize(EGG_ART.hatch.path)).toEqual({
            width: EGG_ART.hatch.frameWidth * EGG_HATCH_FRAMES.count,
            height: EGG_ART.hatch.frameHeight,
        });
    });

    it('names every frame of the strip once, the wobble and crack runs in order', () => {
        const all = [...EGG_HATCH_FRAMES.wobble, ...EGG_HATCH_FRAMES.crack, EGG_HATCH_FRAMES.still];
        expect(all).toEqual(Array.from({ length: EGG_HATCH_FRAMES.count }, (_, i) => i));
    });

    it("matches the hatch dialog's frame window and its two runs of frames", () => {
        const source = readFileSync(
            join(APP, 'src/app/features/town/ui/dialog/egg-hatch-dialog/egg-hatch-dialog.component.ts'),
            'utf8',
        );
        const w = EGG_ART.hatch.frameWidth * EGG_ART.hatch.scale;
        const h = EGG_ART.hatch.frameHeight * EGG_ART.hatch.scale;
        const block = (selector: string) => source.slice(source.indexOf(selector), source.indexOf('}', source.indexOf(selector)));
        expect(block('.frames {')).toContain(`width: ${w}px;`);
        expect(block('.frames {')).toContain(`height: ${h}px;`);
        expect(block('.strip {')).toContain(`width: ${w * EGG_HATCH_FRAMES.count}px;`);
        expect(block('.strip {')).toContain(`height: ${h}px;`);
        const keyframes = (name: string) => source.slice(source.indexOf(`@keyframes ${name}`), source.indexOf('@keyframes', source.indexOf(`@keyframes ${name}`) + 1));
        const wobble = keyframes('egg-strip-wobble');
        expect(wobble).toContain(`translateX(-${EGG_HATCH_FRAMES.wobble[0] * w}px)`.replace('-0px', '0'));
        expect(wobble).toContain(`translateX(-${(EGG_HATCH_FRAMES.wobble.at(-1)! + 1) * w}px)`);
        expect(source).toContain(`steps(${EGG_HATCH_FRAMES.wobble.length}) infinite`);
        const open = source.slice(source.indexOf('@keyframes egg-strip-open'));
        expect(open).toContain(`translateX(-${EGG_HATCH_FRAMES.crack[0] * w}px)`);
        expect(open).toContain(`translateX(-${EGG_HATCH_FRAMES.crack.at(-1)! * w}px)`);
        expect(source).toContain(`steps(${EGG_HATCH_FRAMES.crack.length}, jump-none) forwards`);
    });
});
